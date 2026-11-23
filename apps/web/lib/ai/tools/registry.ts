// Araç kayıt defteri: araçları sabit, deterministik sırayla tutar, tanımları denetler ve Anthropic `tools` dizisine çevirir.
//
// ARAÇ EKLEMEK (tek toplama noktası aşağıdaki `REGISTERED_TOOLS`):
//   1. Araç dosyası tanım dizisini dışa aktarır:  `export const TASK_TOOLS: AnyToolDefinition[] = [findTasks, ...];`
//   2. Burada içe aktar ve diziye yay:            `import { TASK_TOOLS } from "./task-tools.ts";` → `...TASK_TOOLS,`
//   3. `node --test tests/unit/ai-tools-registry.test.mjs` gerçek defteri denetler (ad, şema, undo beyanı, strict bütçesi).
// Araç dosyaları `registry.ts` / `executor.ts` içe aktarmaz (döngü olur); yalnız types, validate, refs, action-view,
// client-link.
//
// SIRA: Modele giden `tools` dizisi bu sırayla gelir ve prompt önbelleğinin önekidir. Yeni aracı sona ekleyin; sırayı
// her istekte değiştiren bir şey (sıralama, rastgele, kullanıcıya göre yeniden dizme) eklemeyin. Kullanılabilirlik
// (`isAvailable`) yalnız eleme yapar, sırayı bozmaz (takvim kapalıyken ya da bağlı değilken takvim araçları düşer).

import type Anthropic from "@anthropic-ai/sdk";
import { CALENDAR_TOOLS } from "./calendar.ts";
import { STRICT_STRING_FORMATS, STRICT_TOOL_LIMITS, TOOL_NAME_PATTERN } from "./constants.ts";
import { GOOGLE_TASKS_TOOLS } from "./google-tasks.ts";
import { MEMORY_TOOLS } from "./memory.ts";
import { NUTRITION_TOOLS } from "./nutrition-tools.ts";
import { TASK_TOOLS } from "./task-tools.ts";
import type { AnyToolDefinition, JsonSchema, ToolContext } from "./types.ts";
import { WEATHER_TOOLS } from "./weather.ts";
import { WHATSAPP_TOOLS } from "./whatsapp.ts";

// =====================================================================================================================
// TOPLAMA NOKTASI: araç dosyalarının dizileri buraya, sabit sırayla eklenir (görev, beslenme, takvim, WhatsApp taslağı,
// hava durumu, bellek, Google Görevler).
// =====================================================================================================================
const REGISTERED_TOOLS: readonly AnyToolDefinition[] = [
  ...TASK_TOOLS,
  ...NUTRITION_TOOLS,
  ...CALENDAR_TOOLS,
  ...WHATSAPP_TOOLS,
  ...WEATHER_TOOLS,
  ...MEMORY_TOOLS,
  ...GOOGLE_TASKS_TOOLS,
];

export type ToolRegistry = {
  /** Kayıt sırasıyla bütün araçlar. */
  readonly tools: readonly AnyToolDefinition[];
  get(name: string): AnyToolDefinition | undefined;
};

const DOMAINS = new Set(["tasks", "nutrition", "calendar", "messaging", "weather", "memory"]);
const EFFECTS = new Set(["internal", "external", "client_link", "memory"]);

// ---------------------------------------------------------------------------------------------------------------------
// Şema yürüyüşü
// ---------------------------------------------------------------------------------------------------------------------

type SchemaVisit = (node: JsonSchema, path: string, isProperty: boolean) => void;

function isSchema(value: unknown): value is JsonSchema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function walkSchema(node: JsonSchema, path: string, visit: SchemaVisit, isProperty = false) {
  visit(node, path, isProperty);

  if (isSchema(node.properties)) {
    for (const [key, child] of Object.entries(node.properties)) {
      if (isSchema(child)) walkSchema(child, `${path}.${key}`, visit, true);
    }
  }
  if (isSchema(node.items)) walkSchema(node.items, `${path}[]`, visit);
  for (const keyword of ["anyOf", "allOf", "oneOf"]) {
    const branches = node[keyword];
    if (Array.isArray(branches)) {
      branches.forEach((branch, index) => {
        if (isSchema(branch)) walkSchema(branch, `${path}.${keyword}[${index}]`, visit);
      });
    }
  }
  for (const keyword of ["$defs", "definitions"]) {
    const defs = node[keyword];
    if (isSchema(defs)) {
      for (const [key, child] of Object.entries(defs)) {
        if (isSchema(child)) walkSchema(child, `${path}.${keyword}.${key}`, visit);
      }
    }
  }
}

const isObjectNode = (node: JsonSchema) => node.type === "object" || isSchema(node.properties);
const isUnionNode = (node: JsonSchema) => Array.isArray(node.anyOf) || Array.isArray(node.type);

/** Strict tool use'ta 400 döndüren anahtarlar (Anthropic structured outputs "Not supported"). */
const STRICT_FORBIDDEN_KEYWORDS = [
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "maxItems",
  "uniqueItems",
  "oneOf",
  "not",
  "if",
] as const;
/** Strict `pattern` alt kümesinde olmayanlar: geri başvuru, lookaround, kelime sınırı. */
const UNSUPPORTED_PATTERN = /\(\?[=!<]|\\[1-9]|\\[bB]/;

export type StrictBudget = { tools: number; optionalParams: number; unionParams: number };

/** Strict araçların Anthropic sınırlarına göre harcadığı bütçe (istek başına toplam). */
export function strictBudget(tools: readonly AnyToolDefinition[]): StrictBudget {
  const budget: StrictBudget = { tools: 0, optionalParams: 0, unionParams: 0 };

  for (const tool of tools) {
    if (!tool.strict) continue;
    budget.tools += 1;
    walkSchema(tool.inputSchema, tool.name, (node, _path, isProperty) => {
      if (isObjectNode(node) && isSchema(node.properties)) {
        const required = new Set(Array.isArray(node.required) ? node.required : []);
        budget.optionalParams += Object.keys(node.properties).filter((key) => !required.has(key)).length;
      }
      if (isProperty && isUnionNode(node)) budget.unionParams += 1;
    });
  }

  return budget;
}

function checkSchema(tool: AnyToolDefinition, problems: string[]) {
  const schema = tool.inputSchema as JsonSchema;
  if (!isSchema(schema) || schema.type !== "object") {
    problems.push(`${tool.name}: inputSchema kökü "object" olmalı.`);
    return;
  }

  walkSchema(schema, tool.name, (node, path) => {
    if (isObjectNode(node)) {
      if (node.additionalProperties !== false) problems.push(`${path}: nesnede additionalProperties: false olmalı.`);
      const properties = isSchema(node.properties) ? node.properties : {};
      if (Array.isArray(node.required)) {
        for (const key of node.required) {
          if (typeof key !== "string" || !Object.hasOwn(properties, key)) {
            problems.push(`${path}: required içindeki "${String(key)}" properties'te yok.`);
          }
        }
      }
    }

    if (!tool.strict) return;

    for (const keyword of STRICT_FORBIDDEN_KEYWORDS) {
      if (keyword in node) problems.push(`${path}: strict şemada "${keyword}" desteklenmez.`);
    }
    if (typeof node.minItems === "number" && node.minItems > 1) {
      problems.push(`${path}: strict şemada minItems yalnız 0 ya da 1 olabilir.`);
    }
    if (typeof node.format === "string" && !(STRICT_STRING_FORMATS as readonly string[]).includes(node.format)) {
      problems.push(`${path}: strict şemada format "${node.format}" desteklenmez.`);
    }
    if (typeof node.pattern === "string" && UNSUPPORTED_PATTERN.test(node.pattern)) {
      problems.push(`${path}: strict pattern geri başvuru, lookaround ya da \\b içeremez.`);
    }
  });
}

/** Tanım listesindeki sorunlar (boşsa geçerli). Kayıt defteri kurulurken ve testte çalışır. */
export function checkToolDefinitions(tools: readonly AnyToolDefinition[]): string[] {
  const problems: string[] = [];
  const names = new Set<string>();

  for (const tool of tools) {
    const name = typeof tool.name === "string" ? tool.name : "(adsız)";

    if (!TOOL_NAME_PATTERN.test(name)) problems.push(`${name}: ad ^[a-z_]{1,64}$ olmalı.`);
    if (names.has(name)) problems.push(`${name}: ad birden fazla araçta kullanılmış.`);
    names.add(name);

    if (!Number.isInteger(tool.version) || tool.version < 1) problems.push(`${name}: version 1 ya da büyük tam sayı olmalı.`);
    if (typeof tool.description !== "string" || !tool.description.trim()) problems.push(`${name}: description boş olamaz.`);
    if (!DOMAINS.has(tool.domain)) problems.push(`${name}: bilinmeyen domain "${String(tool.domain)}".`);
    if (!EFFECTS.has(tool.effect)) problems.push(`${name}: bilinmeyen effect "${String(tool.effect)}".`);
    if (tool.timeoutMs !== undefined && !(Number.isFinite(tool.timeoutMs) && tool.timeoutMs > 0)) {
      problems.push(`${name}: timeoutMs pozitif olmalı.`);
    }
    if (typeof tool.validate !== "function") problems.push(`${name}: validate fonksiyonu yok.`);
    for (const optional of ["isAvailable", "unavailableError"] as const) {
      if (tool[optional] !== undefined && typeof tool[optional] !== "function") {
        problems.push(`${name}: ${optional} verildiyse fonksiyon olmalı.`);
      }
    }

    if (tool.kind === "read") {
      if (typeof tool.run !== "function") problems.push(`${name}: okuma aracında run fonksiyonu yok.`);
      if (tool.effect === "external") problems.push(`${name}: okuma aracı dışarıya yan etki (effect: external) taşıyamaz.`);
      if (tool.effect === "client_link") problems.push(`${name}: bağlantı aracı (effect: client_link) yazma türünde olmalı.`);
      if (tool.effect === "memory") problems.push(`${name}: bellek aracı (effect: memory) yazma türünde olmalı.`);
    } else if (tool.kind === "write") {
      if (tool.risk !== "direct" && tool.risk !== "approval") problems.push(`${name}: risk "direct" ya da "approval" olmalı.`);
      if (tool.effect === "external" && tool.risk !== "approval") {
        problems.push(`${name}: dışarı giden yazma (effect: external) risk: "approval" olmalı.`);
      }
      // Bağlantı aracı sunucuda bir şey yapmaz: onay kartı ve geri alma anlamsızdır (kart "Taslak hazır" der).
      if (tool.effect === "client_link" && (tool.risk !== "direct" || tool.undoable !== false)) {
        problems.push(`${name}: bağlantı aracı (effect: client_link) risk: "direct" ve undoable: false olmalı.`);
      }
      // Bellek onaysız yazılır; kullanıcının tek emniyeti kart üzerindeki "Geri al"dır.
      if (tool.effect === "memory" && (tool.risk !== "direct" || typeof tool.undo !== "function")) {
        problems.push(`${name}: bellek aracı (effect: memory) risk: "direct" olmalı ve geri alınabilmeli (undo).`);
      }
      for (const method of ["prepare", "parseArgs", "execute"] as const) {
        if (typeof tool[method] !== "function") problems.push(`${name}: yazma aracında ${method} fonksiyonu yok.`);
      }
      if (tool.targetUnavailableError !== undefined && typeof tool.targetUnavailableError !== "function") {
        problems.push(`${name}: targetUnavailableError verildiyse fonksiyon olmalı.`);
      }
      const hasUndo = typeof tool.undo === "function";
      if (hasUndo === (tool.undoable === false)) {
        problems.push(`${name}: yazma aracı ya undo fonksiyonu ya da açıkça undoable: false taşımalı (ikisi birden değil).`);
      }
    } else {
      problems.push(`${name}: kind "read" ya da "write" olmalı.`);
    }

    checkSchema(tool, problems);
  }

  const budget = strictBudget(tools);
  if (budget.tools > STRICT_TOOL_LIMITS.tools) {
    problems.push(`strict araç sayısı ${budget.tools} > ${STRICT_TOOL_LIMITS.tools}.`);
  }
  if (budget.optionalParams > STRICT_TOOL_LIMITS.optionalParams) {
    problems.push(`strict şemalarda opsiyonel parametre ${budget.optionalParams} > ${STRICT_TOOL_LIMITS.optionalParams}.`);
  }
  if (budget.unionParams > STRICT_TOOL_LIMITS.unionParams) {
    problems.push(`strict şemalarda birleşik tipli parametre ${budget.unionParams} > ${STRICT_TOOL_LIMITS.unionParams}.`);
  }

  return problems;
}

/** Tanımları denetleyip kayıt defteri kurar; sorun varsa hata fırlatır (programlama hatası, testte yakalanır). */
export function createToolRegistry(tools: readonly AnyToolDefinition[]): ToolRegistry {
  const problems = checkToolDefinitions(tools);
  if (problems.length > 0) {
    throw new Error(`Geçersiz araç tanımları:\n- ${problems.join("\n- ")}`);
  }

  const frozen = Object.freeze([...tools]);
  const byName = new Map(frozen.map((tool) => [tool.name, tool]));
  return { tools: frozen, get: (name) => byName.get(name) };
}

/** Uygulamanın gerçek araç defteri. */
export const toolRegistry: ToolRegistry = createToolRegistry(REGISTERED_TOOLS);

/** `isAvailable` sonucu; tur içinde önbelleğe alınır, hata fırlatırsa araç sunulmaz. */
export async function isToolAvailable(tool: AnyToolDefinition, ctx: ToolContext): Promise<boolean> {
  const cached = ctx.turn.availability.get(tool.name);
  if (cached !== undefined) return cached;

  let available = true;
  if (tool.isAvailable) {
    try {
      available = (await tool.isAvailable(ctx)) === true;
    } catch (error) {
      console.error(`[ai-tools] ${tool.name}.is_available_threw`, error instanceof Error ? error.name : typeof error);
      available = false;
    }
  }

  ctx.turn.availability.set(tool.name, available);
  return available;
}

export function toAnthropicTool(tool: AnyToolDefinition): Anthropic.Beta.BetaTool {
  return {
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
    ...(tool.strict ? { strict: true } : {}),
  };
}

/**
 * Bu bağlamda kullanılabilir araçlar, kayıt sırasıyla, Anthropic `tools` dizisi olarak. Döngü her model isteğinde aynı
 * `ctx` ile çağırır (sonuç tur içinde sabittir). Önbellek için son araca `cache_control` eklemek çağıranın işidir.
 */
export async function toAnthropicTools(
  ctx: ToolContext,
  registry: ToolRegistry = toolRegistry,
): Promise<Anthropic.Beta.BetaTool[]> {
  const available = await Promise.all(registry.tools.map((tool) => isToolAvailable(tool, ctx)));
  return registry.tools.filter((_, index) => available[index]).map(toAnthropicTool);
}
