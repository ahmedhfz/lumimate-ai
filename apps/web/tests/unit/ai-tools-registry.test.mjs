import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Araç kayıt defteri: gerçek defterin kuralları, tanım denetimleri, Anthropic strict sınırları ve deterministik sıra.
registerRouteHooks();

const { checkToolDefinitions, createToolRegistry, strictBudget, toAnthropicTools, toolRegistry } = await import(
  "../../lib/ai/tools/registry.ts"
);
const { createTurnState } = await import("../../lib/ai/tools/policy.ts");
const { arrayOf, dateKey, integer, nullable, object, optional, ref, string, timeOfDay } = await import(
  "../../lib/ai/tools/validate.ts"
);

const okResult = (value) => ({ ok: true, value });
const emptyInput = object({});

function readTool(overrides = {}) {
  return {
    name: "list_tasks",
    version: 1,
    description: "Görevleri listeler.",
    inputSchema: emptyInput.schema,
    domain: "tasks",
    effect: "internal",
    kind: "read",
    validate: (raw) => emptyInput.parse(raw),
    run: async () => okResult([]),
    ...overrides,
  };
}

function writeTool(overrides = {}) {
  return {
    name: "add_task",
    version: 1,
    description: "Görev ekler.",
    inputSchema: emptyInput.schema,
    domain: "tasks",
    effect: "internal",
    kind: "write",
    risk: "direct",
    validate: (raw) => emptyInput.parse(raw),
    prepare: async () => okResult({ args: {}, preview: { title: "x", lines: [], warnings: [], undoable: true } }),
    parseArgs: (stored) => okResult(stored),
    execute: async () => okResult({ modelResult: null }),
    undo: async () => okResult(null),
    ...overrides,
  };
}

function ctx() {
  return { db: {}, userId: "user-1", now: new Date("2026-11-11T09:00:00.000Z"), timeZone: "Europe/Istanbul", origin: "chat", turn: createTurnState() };
}

/** Strict şemaya `count` opsiyonel / birleşik parametre ekleyen yardımcı. */
function strictTool(name, { optionalCount = 0, unionCount = 0 } = {}) {
  const fields = {};
  for (let i = 0; i < optionalCount; i += 1) fields[`o${i}`] = optional(string({ max: 5 }));
  for (let i = 0; i < unionCount; i += 1) fields[`u${i}`] = nullable(string({ max: 5 }));
  const input = object(fields);
  return readTool({ name, strict: true, inputSchema: input.schema, validate: (raw) => input.parse(raw) });
}

const letterName = (index) => `tool_${String.fromCharCode(97 + Math.floor(index / 26))}${String.fromCharCode(97 + (index % 26))}`;

const TASK_NAMES = ["find_tasks", "create_task", "set_task_done", "update_task", "delete_task", "move_tasks"];
const NUTRITION_NAMES = ["get_nutrition_day", "log_water", "log_weight", "add_meal", "update_meal_entry", "delete_nutrition_record"];
const CALENDAR_NAMES = [
  "calendar_list_calendars",
  "calendar_list_events",
  "calendar_get_event",
  "calendar_find_free_time",
  "calendar_create_event",
  "calendar_update_event",
  "calendar_delete_event",
];
const WHATSAPP_NAMES = ["draft_whatsapp_message"];
const WEATHER_NAMES = ["get_weather"];
const MEMORY_NAMES = ["update_memory"];
const GOOGLE_TASKS_NAMES = ["google_tasks_list", "google_tasks_create_task", "google_tasks_set_task_done"];

test("uygulamanın gerçek araç defteri bütün kurallardan geçer", () => {
  assert.deepEqual(checkToolDefinitions(toolRegistry.tools), []);
  const names = toolRegistry.tools.map((tool) => tool.name);
  assert.equal(new Set(names).size, names.length);
  for (const tool of toolRegistry.tools) {
    assert.match(tool.name, /^[a-z_]{1,64}$/);
    if (tool.kind === "write") {
      assert.ok(typeof tool.undo === "function" || tool.undoable === false, `${tool.name}: undo ya da undoable:false`);
    }
  }
});

test("gerçek defter: görev, beslenme, takvim, WhatsApp taslağı, hava durumu, bellek ve Google Görevler araçları sabit sırayla kayıtlı; strict bütçesi sınırların altında", () => {
  assert.deepEqual(
    toolRegistry.tools.map((tool) => tool.name),
    [...TASK_NAMES, ...NUTRITION_NAMES, ...CALENDAR_NAMES, ...WHATSAPP_NAMES, ...WEATHER_NAMES, ...MEMORY_NAMES, ...GOOGLE_TASKS_NAMES],
  );
  // Anthropic istek başına sınır: 20 strict araç, 24 opsiyonel, 16 birleşik tipli parametre.
  assert.deepEqual(strictBudget(toolRegistry.tools), { tools: 8, optionalParams: 15, unionParams: 0 });
  assert.deepEqual(
    toolRegistry.tools.filter((tool) => tool.strict).map((tool) => tool.name),
    ["create_task", "set_task_done", "update_task", "log_water", "log_weight", "add_meal", "draft_whatsapp_message", "update_memory"],
  );
  // Bellek aracı onaysız yazar (kullanıcı kararı) ama her zaman geri alınabilir; kendi ekranındadır.
  const memoryTools = toolRegistry.tools.filter((tool) => tool.effect === "memory");
  assert.deepEqual(
    memoryTools.map((tool) => [tool.name, tool.kind, tool.risk, tool.domain, typeof tool.undo]),
    [["update_memory", "write", "direct", "memory", "function"]],
  );
  // Yazma araçlarında geri alma kuralı: ya undo ya açıkça undoable:false (takvim silmesi ve taslak).
  const notUndoable = toolRegistry.tools.filter((tool) => tool.kind === "write" && tool.undoable === false).map((tool) => tool.name);
  assert.deepEqual(notUndoable, ["calendar_delete_event", "draft_whatsapp_message"]);
  // Dışarı giden her yazma onaylıdır.
  for (const tool of toolRegistry.tools) {
    if (tool.kind === "write" && tool.effect === "external") assert.equal(tool.risk, "approval", tool.name);
  }
  // Bağlantı aracı yalnız WhatsApp taslağıdır: doğrudan, geri alınamaz, kendi ekranında (veri yenilemez).
  const links = toolRegistry.tools.filter((tool) => tool.effect === "client_link");
  assert.deepEqual(
    links.map((tool) => [tool.name, tool.kind, tool.risk, tool.domain]),
    [["draft_whatsapp_message", "write", "direct", "messaging"]],
  );
});

test("gerçek defter: takvim kapalıyken (env yok) modele yalnız görev, beslenme, taslak ve hava durumu araçları gider, veritabanına gidilmez", async () => {
  for (const key of ["GOOGLE_CALENDAR_CLIENT_ID", "GOOGLE_CALENDAR_CLIENT_SECRET", "GOOGLE_CALENDAR_REDIRECT_URI", "INTEGRATION_TOKEN_KEY"]) {
    delete process.env[key];
  }
  const rpcCalls = [];
  const context = { ...ctx(), db: { rpc: async (name) => (rpcCalls.push(name), { data: null, error: null }) } };

  const tools = await toAnthropicTools(context);
  assert.deepEqual(
    tools.map((tool) => tool.name),
    [...TASK_NAMES, ...NUTRITION_NAMES, ...WHATSAPP_NAMES, ...WEATHER_NAMES],
  );
  assert.deepEqual(rpcCalls, []);
  assert.equal(tools.filter((tool) => tool.strict).length, 7);

  // Zamanlanmış işte taslağı açacak kullanıcı yok: taslak aracı sunulmaz (hava okuması kalır).
  const scheduled = await toAnthropicTools({ ...context, origin: "scheduled", turn: createTurnState() });
  assert.deepEqual(
    scheduled.map((tool) => tool.name),
    [...TASK_NAMES, ...NUTRITION_NAMES, ...WEATHER_NAMES],
  );
});

test("geçerli tanımlar kayıt sırasını korur ve ada göre bulunur", () => {
  const registry = createToolRegistry([writeTool(), readTool(), readTool({ name: "get_weekly_summary" })]);
  assert.deepEqual(
    registry.tools.map((tool) => tool.name),
    ["add_task", "list_tasks", "get_weekly_summary"],
  );
  assert.equal(registry.get("list_tasks").kind, "read");
  assert.equal(registry.get("nope"), undefined);
});

test("ad, sürüm, undo beyanı ve dış etki kuralları denetlenir", () => {
  const problems = (tools) => checkToolDefinitions(tools).join("\n");

  assert.match(problems([readTool({ name: "AddTask" })]), /AddTask: ad/);
  assert.match(problems([readTool({ name: "add-task" })]), /ad \^/);
  assert.match(problems([readTool({ name: "a".repeat(65) })]), /ad \^/);
  assert.match(problems([readTool(), readTool()]), /birden fazla/);
  assert.match(problems([readTool({ version: 0 })]), /version/);
  assert.match(problems([readTool({ description: " " })]), /description/);
  assert.match(problems([readTool({ domain: "finance" })]), /domain/);
  assert.match(problems([readTool({ effect: "external" })]), /okuma aracı dışarıya/);
  assert.match(problems([readTool({ unavailableError: "takvim" })]), /unavailableError verildiyse fonksiyon/);
  assert.match(problems([readTool({ isAvailable: true })]), /isAvailable verildiyse fonksiyon/);

  assert.match(problems([writeTool({ undo: undefined })]), /undo fonksiyonu ya da açıkça undoable: false/);
  assert.match(problems([writeTool({ undoable: false })]), /ikisi birden değil/);
  assert.deepEqual(checkToolDefinitions([writeTool({ undo: undefined, undoable: false })]), []);
  assert.match(problems([writeTool({ effect: "external" })]), /risk: "approval" olmalı/);
  assert.deepEqual(checkToolDefinitions([writeTool({ effect: "external", risk: "approval" })]), []);
  assert.match(problems([writeTool({ execute: undefined })]), /execute fonksiyonu yok/);
  assert.match(problems([writeTool({ targetUnavailableError: "hesap" })]), /targetUnavailableError verildiyse fonksiyon/);
  assert.deepEqual(checkToolDefinitions([writeTool({ targetUnavailableError: async () => null })]), []);

  // Bağlantı aracı (client_link): yazma türünde, doğrudan ve geri alınamaz olmalı.
  assert.match(problems([readTool({ effect: "client_link" })]), /bağlantı aracı \(effect: client_link\) yazma türünde/);
  assert.match(problems([writeTool({ effect: "client_link" })]), /risk: "direct" ve undoable: false/);
  assert.match(
    problems([writeTool({ effect: "client_link", risk: "approval", undo: undefined, undoable: false })]),
    /risk: "direct" ve undoable: false/,
  );
  assert.deepEqual(checkToolDefinitions([writeTool({ effect: "client_link", domain: "messaging", undo: undefined, undoable: false })]), []);

  assert.throws(() => createToolRegistry([readTool(), readTool()]), /Geçersiz araç tanımları/);
});

test("şema: kök nesne, her nesnede additionalProperties:false, required alanları var", () => {
  const problems = (schema) => checkToolDefinitions([readTool({ inputSchema: schema })]).join("\n");

  assert.match(problems({ type: "object", properties: {} }), /additionalProperties: false/);
  assert.match(
    problems({ type: "object", properties: { a: { type: "object", properties: {} } }, additionalProperties: false }),
    /list_tasks\.a: nesnede additionalProperties/,
  );
  assert.match(problems({ type: "object", properties: {}, required: ["x"], additionalProperties: false }), /"x" properties'te yok/);
  assert.match(problems({ type: "string" }), /kökü "object"/);
});

test("strict şemada desteklenmeyen anahtarlar yakalanır; kurucuların ürettiği şema temizdir", () => {
  const strictProblems = (properties) =>
    checkToolDefinitions([
      readTool({ strict: true, inputSchema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false } }),
    ]).join("\n");

  assert.match(strictProblems({ a: { type: "string", maxLength: 5 } }), /"maxLength" desteklenmez/);
  assert.match(strictProblems({ a: { type: "integer", minimum: 1 } }), /"minimum" desteklenmez/);
  assert.match(strictProblems({ a: { type: "array", items: { type: "string" }, minItems: 2 } }), /minItems yalnız 0 ya da 1/);
  assert.match(strictProblems({ a: { type: "string", format: "phone" } }), /format "phone"/);
  assert.match(strictProblems({ a: { type: "string", pattern: "^(?=a)b$" } }), /lookaround/);
  assert.equal(strictProblems({ a: { type: "string", format: "date", pattern: "^[0-9]+$" } }), "");

  const input = object({
    title: string({ max: 120 }),
    due: optional(dateKey()),
    start: optional(nullable(timeOfDay())),
    count: integer({ min: 1, max: 9 }),
    tasks: arrayOf(ref("task"), { min: 1, max: 20 }),
  });
  assert.deepEqual(checkToolDefinitions([readTool({ strict: true, inputSchema: input.schema })]), []);
});

test("strict bütçesi: 20 araç, 24 opsiyonel, 16 birleşik tipli parametre (iç içe dahil)", () => {
  const twenty = Array.from({ length: 20 }, (_, index) => strictTool(letterName(index)));
  assert.deepEqual(checkToolDefinitions(twenty), []);
  assert.match(checkToolDefinitions([...twenty, strictTool("tool_extra")]).join("\n"), /strict araç sayısı 21 > 20/);
  assert.deepEqual(checkToolDefinitions([...twenty, readTool({ name: "not_strict" })]), []);

  const optionalOk = [strictTool("tool_a", { optionalCount: 12 }), strictTool("tool_b", { optionalCount: 12 })];
  assert.deepEqual(checkToolDefinitions(optionalOk), []);
  assert.match(
    checkToolDefinitions([...optionalOk, strictTool("tool_c", { optionalCount: 1 })]).join("\n"),
    /opsiyonel parametre 25 > 24/,
  );

  const unionOk = [strictTool("tool_a", { unionCount: 16 })];
  assert.deepEqual(checkToolDefinitions(unionOk), []);
  assert.match(checkToolDefinitions([strictTool("tool_a", { unionCount: 17 })]).join("\n"), /birleşik tipli parametre 17 > 16/);

  const nested = object({ outer: optional(object({ a: optional(string({ max: 3 })), b: nullable(string({ max: 3 })) })) });
  assert.deepEqual(strictBudget([readTool({ strict: true, inputSchema: nested.schema })]), {
    tools: 1,
    optionalParams: 2,
    unionParams: 1,
  });
});

test("toAnthropicTools sırayı korur, kullanılamayanı (ve hata fırlatanı) eler, kararı tur içinde saklar", async () => {
  let calendarChecks = 0;
  const registry = createToolRegistry([
    writeTool(),
    readTool({
      name: "list_events",
      domain: "calendar",
      isAvailable: async () => {
        calendarChecks += 1;
        return false;
      },
    }),
    readTool({ strict: true }),
    readTool({
      name: "broken_check",
      isAvailable: () => {
        throw new Error("boom");
      },
    }),
  ]);
  const context = ctx();
  const originalError = console.error;
  console.error = () => {};
  try {
    const tools = await toAnthropicTools(context, registry);
    assert.deepEqual(
      tools.map((tool) => tool.name),
      ["add_task", "list_tasks"],
    );
    assert.equal(tools[0].strict, undefined);
    assert.equal(tools[1].strict, true);
    assert.deepEqual(tools[1].input_schema, emptyInput.schema);
    await toAnthropicTools(context, registry);
    assert.equal(calendarChecks, 1);
  } finally {
    console.error = originalError;
  }
});
