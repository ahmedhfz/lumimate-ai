// Asistan araç döngüsü (yalnız sunucu): bir kullanıcı mesajının cevabını en fazla 4 model isteğinde üretir. SDK tool
// runner kullanılmaz; döngü elle yazılır çünkü her adımda metin istemciye akar, araçlar omurganın yürütücüsünden geçer
// (onay kartı, tekrar önleme, tavanlar) ve tur yarıda kalsa da yan etkiler kayda bağlanır.
//
// ADIM (tryBeginModelRequest ile en fazla MAX_MODEL_REQUESTS_PER_TURN):
//   1. İstek: `system` ve `tools` tur boyunca bayt bayt aynıdır; mesajlar append-only büyür. Son izinli istekte
//      `tool_choice: { type: "none" }` (Sonnet 5.5 / Opus 5.5 zorlanmış seçimi 400'ler; yalnız auto/none kullanılır).
//      Araç varken son kullanıcı mesajının son bloğuna `cache_control` konur: sonraki adım bu öneki önbellekten okur.
//   2. `client.beta.messages.stream(...)`: text delta'ları `onText`'e akar (adımlar arasında boş satır), sonra
//      `finalMessage()`. Adıma döngü bütçesinin kalanı kadar iptal sinyali verilir (SDK zaman aşımı yalnız yanıt
//      başlıklarına kadardır; uzun aramalı bir adım route süresini aşmasın). İptal `incomplete`/`deadline` biter.
//   3. Yanıt geldiğinde, bitiş nedenine bakılmadan ve araç çalıştırılmadan ÖNCE bütün içerik sunucu aracı sonuçları için
//      taranır: harici içerik (sonuçlu web araması) modele girdiyse tur kirlenir (`tainted`, `externalRead`). Tek yanıtta
//      "önce ara, sonra yazma aracı çağır" gelebildiği için tarama yanıt düzeyindedir.
//   4. `stop_reason === "tool_use"` ise her `tool_use` sırayla `runToolCall` ile çalışır; bütün `tool_result`'lar tek
//      user mesajında, `tool_use` sırasıyla döner. Asistan içeriği (thinking ve sunucu aracı blokları dahil)
//      değiştirilmeden geri gönderilir. Yanıtta sonucu olmayan `server_tool_use` varsa (karışık tur: arama ve istemci
//      aracı aynı grupta) API aramayı bir sonraki istekte yapar; user mesajı yine yalnız `tool_result`'tur, `tools` aynı.
//      Tek istisna referanstaki fallback kuralı: sunucu tarafı fallback yanıt ortasında model değiştirdiyse son `fallback`
//      bloğundan önceki thinking / redacted_thinking / connector_text / tool_use blokları ve sonucu olmayan
//      `server_tool_use` atılır, blok yerinde kalır ve yalnız ondan sonraki `tool_use`'lar çalışır.
//   5. `pause_turn` (sunucu aracı döngüsü yineleme sınırında durdu): duraklamış asistan içeriği aynen eklenir, yeni
//      kullanıcı mesajı EKLENMEZ, aynı `tools` ile devam edilir. Devam bir model isteğidir; en fazla
//      MAX_PAUSE_CONTINUATIONS kez. `pause_turn` istemci `tool_use`'u bırakmaz; bırakırsa araç çalışmaz, tur yarıda biter.
//   6. `refusal` / `max_tokens` ve diğer bitişlerde gelen araç çağrıları ÇALIŞTIRILMAZ.
// SÜRE: döngü başlangıcından LOOP_TIME_BUDGET_MS; yeni model isteği için en az MIN_MODEL_REQUEST_WINDOW_MS kalmalı.
// Kalmadıysa döngü `incomplete` biter (route yan etki varsa deterministik özet yazar). Araç çağrısı bütçe dolduktan
// sonra başlatılmaz.
// SUNUCU ARACI REDDİ: ilk istek (henüz hiçbir şey akmadan) sunucu aracı tanımlıyken 400 alırsa (ör. web araması
// Console'da kapalı) tur aynı mesajlarla sunucu aracı olmadan bir kez yeniden denenir; hata metni eşleştirilmez.
//
// Döngü kayıt (ai_messages / ai_logs) yazmaz; sonucu route işler. Ham argüman, sonuç, arama sorgusu, URL ya da araç
// metni loglanmaz.

import type Anthropic from "@anthropic-ai/sdk";
import { toTokenUsage } from "../anthropic-client.ts";
import { actionViewStatusLabel, type ActionStatus, type ActionView, type ToolDomain } from "./action-view.ts";
import { parseToolCallRow, toActionView } from "./actions-store.ts";
import { MAX_PAUSE_CONTINUATIONS, TOOL_ERROR } from "./constants.ts";
import { runToolCall } from "./executor.ts";
import { modelRequestsLeft, tryBeginModelRequest } from "./policy.ts";
import { toAnthropicTools, toolRegistry, type ToolRegistry } from "./registry.ts";
import {
  WEB_SEARCH_TOOL_NAME,
  carriesExternalContent,
  countWebSearches,
  createWebSourceCollector,
  isServerToolBlock,
  isWebSearchTool,
  pairedServerToolUseIds,
} from "./server-tools.ts";
import type { ToolCallAnchors, ToolContext, ToolDb } from "./types.ts";
import type { WebSource } from "../web-sources.ts";

/** Döngü başlangıcından itibaren toplam süre (route `maxDuration` 300 sn; kayıt ve log için pay kalır). */
export const LOOP_TIME_BUDGET_MS = 230_000;
/** Yeni bir model isteği ancak bu kadar süre kaldıysa başlatılır (60 sn istek zaman aşımı + pay). */
export const MIN_MODEL_REQUEST_WINDOW_MS = 65_000;

/** Adımların metni arasındaki ayraç: akışta ve kaydedilen cevapta aynı. */
const STEP_SEPARATOR = "\n\n";

/** Model web araması başlatınca `tool_start` etiketi. */
export const WEB_SEARCH_LABEL = "Web'de arıyor…";

type LoopStreamEvent = Anthropic.Beta.BetaRawMessageStreamEvent;

type LoopStream = {
  on(event: "text", listener: (delta: string) => void): unknown;
  on(event: "streamEvent", listener: (event: LoopStreamEvent) => void): unknown;
  withResponse(): Promise<unknown>;
  finalMessage(): Promise<Anthropic.Beta.BetaMessage>;
};

/** Gerçek Anthropic istemcisinin döngünün kullandığı kadarı (testte sahte akış). */
export type LoopClient = {
  beta: {
    messages: {
      stream(params: Anthropic.Beta.MessageCreateParamsNonStreaming, options?: { signal?: AbortSignal }): LoopStream;
    };
  };
};

export type LoopRequestInput = {
  messages: Anthropic.Beta.BetaMessageParam[];
  /** İstemci araçları ve (açıksa) web araması; tur boyunca aynı dizi. */
  tools: Anthropic.Beta.BetaToolUnion[];
  toolChoice: Anthropic.Beta.BetaToolChoiceNone | undefined;
};

export type AssistantLoopInput = {
  client: LoopClient;
  /** Adımın isteği: model, system, thinking, effort, fallback ayarı route'tan gelir ve adımlar boyunca sabittir. */
  buildRequest(input: LoopRequestInput): Anthropic.Beta.MessageCreateParamsNonStreaming;
  /** İlk istek mesajları (geçmiş + bağlam + son kullanıcı mesajı). Kopyalanır; çağıranın dizisi değişmez. */
  messages: Anthropic.Beta.BetaMessageParam[];
  ctx: ToolContext;
  anchors: ToolCallAnchors;
  registry?: ToolRegistry;
  /** Önceden hesaplanmış araç dizisi (route bağlamla paralel hazırlar); verilmezse `toAnthropicTools(ctx)`. */
  tools?: Anthropic.Beta.BetaToolUnion[];
  onText?(text: string): void;
  onToolStart?(event: { id: string; label: string }): void;
  onAction?(action: ActionView): void;
  /** İlk istek sunucu aracıyla 400 aldı; tur sunucu aracı olmadan yeniden deneniyor (route geçici olarak kapatır). */
  onServerToolsRejected?(): void;
  /** Süre bütçesi için saat (test). */
  clock?(): number;
};

export type LoopEnd =
  | { kind: "completed"; text: string }
  | { kind: "refusal"; category: string | null }
  | { kind: "max_tokens" }
  | { kind: "provider_error"; error: unknown }
  | { kind: "incomplete"; reason: "deadline" | "request_limit" | "pause_limit" | "invalid_pause" }
  | { kind: "internal_error"; error: unknown };

/** Sunucu aracı (web araması) özeti: sayılar log ve günlük sayaç içindir; sorgu ve URL taşımaz. */
export type LoopServerToolSummary = {
  /**
   * Faturalanan web araması: her adımda `usage.server_tool_use.web_search_requests` ile içerikteki başarılı sonuç
   * bloklarının büyüğü; yarıda kalan (iptal, bağlantı hatası) adımda akıştan sayılan başarılı sonuçlar.
   */
  webSearchRequests: number;
  /** `pause_turn` devamı sayısı. */
  pauseContinuations: number;
  /** İlk istek sunucu aracıyla 400 aldı ve tur sunucu aracı olmadan yeniden denendi. */
  serverToolsRejected: boolean;
  /** Cevabın altında gösterilecek kaynaklar (alıntılar; alıntı yoksa ilk sonuçlar). Web araması yoksa boş. */
  webSources: WebSource[];
};

export type LoopTelemetry = {
  /** Çalıştırılan araç çağrısı. */
  toolCalls: number;
  /** Uygulanan (doğrudan) yazma; onay bekleyen kart ve bağlantı kartı (WhatsApp taslağı) sayılmaz. */
  toolWrites: number;
  /** Hata dönen araç çağrısı. */
  toolFailures: number;
  /** Yapılan model isteği. */
  iterations: number;
};

export type AssistantLoopResult = {
  end: LoopEnd;
  /** Adımlar boyunca toplanan token kullanımı. */
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  /** Son cevabı üreten model (fallback'te farklı olabilir). */
  servedModel: string | null;
  /** Son model cevabının kimliği ve bitiş nedeni (log için). */
  lastMessage: { id: string; stopReason: string | null } | null;
  /** Bu turda oluşan eylem kartları, ilk görülme sırasıyla, en son bilinen durumlarıyla. */
  actions: ActionView[];
  telemetry: LoopTelemetry;
  server: LoopServerToolSummary;
};

const READ_LABELS: Record<ToolDomain, string> = {
  tasks: "Görevlere bakıyor…",
  nutrition: "Beslenme kayıtlarına bakıyor…",
  calendar: "Takvime bakıyor…",
  messaging: "Hazırlanıyor…",
  weather: "Hava durumuna bakıyor…",
  memory: "Belleğe bakıyor…",
};

/** `tool_start` olayının kısa Türkçe etiketi (aracın domain/kind bilgisinden). */
export function toolStartLabel(registry: ToolRegistry, name: string): string {
  const tool = registry.get(name);
  if (!tool) return "Hazırlanıyor…";
  // Google Görevler araçları takvimin domain'ini paylaşır (kart logosu, yenilenen veri); etiket kendi adlarıyla.
  if (tool.kind === "read" && tool.name.startsWith("google_tasks_")) return "Google Görevler'e bakıyor…";
  if (tool.kind === "read") return READ_LABELS[tool.domain];
  // Bağlantı aracı (WhatsApp taslağı) bir şey kaydetmez.
  if (tool.effect === "client_link") return "Taslak hazırlıyor…";
  return tool.effect === "memory" ? "Belleği güncelliyor…" : "Kaydediyor…";
}

const CACHEABLE_TAIL = new Set(["text", "tool_result"]);

/**
 * Son kullanıcı mesajının son bloğuna `cache_control` eklenmiş kopya (saklanan mesajlar değişmez). Kesme noktası her
 * adımda sona taşınır; önceki adımın yazdığı önek okunur. System bloğundaki kesme noktasıyla birlikte istek başına en
 * fazla 2. `pause_turn` devamında son mesaj duraklamış asistan içeriğidir: ona dokunulmaz (aynen gönderilir), kesme
 * noktası ondan önceki kullanıcı mesajında kalır.
 */
function withTailCacheBreakpoint(messages: Anthropic.Beta.BetaMessageParam[]): Anthropic.Beta.BetaMessageParam[] {
  const index = messages.findLastIndex((message) => message.role === "user");
  const target = messages[index];
  if (!target || typeof target.content === "string" || target.content.length === 0) return [...messages];
  const blocks = [...target.content];
  const tail = blocks[blocks.length - 1];
  if (!CACHEABLE_TAIL.has(tail.type)) return [...messages];
  blocks[blocks.length - 1] = { ...tail, cache_control: { type: "ephemeral" } } as Anthropic.Beta.BetaContentBlockParam;
  const copy = [...messages];
  copy[index] = { ...target, content: blocks };
  return copy;
}

const DROPPED_BEFORE_FALLBACK = new Set(["thinking", "redacted_thinking", "connector_text", "tool_use"]);

type ToolUse = Extract<Anthropic.Beta.BetaContentBlock, { type: "tool_use" }>;

/**
 * Geri gönderilecek asistan içeriği ve çalıştırılacak `tool_use`'lar. Fallback bloğu yoksa içerik olduğu gibi döner.
 * Varsa (yanıt ortasında model değişti) son fallback bloğundan önceki thinking / redacted_thinking / connector_text /
 * tool_use atılır; sunucu aracı çağrısı sonucuyla eşliyse kalır, eşsizse atılır (resmi doküman: refusals-and-fallback,
 * "Continuing the conversation"). Fallback bloğu yerinde kalır; yalnız sonraki `tool_use`'lar çalışır (reddeden modelin
 * yarım çağrısı çalışmaz).
 */
export function splitAssistantContent(content: readonly Anthropic.Beta.BetaContentBlock[]) {
  const boundary = content.findLastIndex((block) => block.type === "fallback");
  const toolUses = content.slice(boundary + 1).filter((block): block is ToolUse => block.type === "tool_use");
  if (boundary === -1) return { echo: [...content], toolUses };

  const paired = pairedServerToolUseIds(content);
  const echo = content.filter((block, index) => {
    if (index > boundary) return true;
    if (DROPPED_BEFORE_FALLBACK.has(block.type)) return false;
    if (block.type === "server_tool_use" || block.type === "mcp_tool_use") return paired.has(block.id);
    return true;
  });
  return { echo, toolUses };
}

/**
 * Yanıtın metni. Alıntılı cevap birden çok `text` bloğuna bölünür (cümle ortasından): bloklar araya bir şey konmadan
 * birleşir. Araya sunucu aracı bloğu (arama ve sonucu) girdiyse sonraki metin yeni paragraftır.
 */
function textOf(content: readonly Anthropic.Beta.BetaContentBlock[]) {
  let text = "";
  let gap = false;
  for (const block of content) {
    if (block.type === "text") {
      if (gap && text.trim() && !/\s$/.test(text)) text += STEP_SEPARATOR;
      gap = false;
      text += block.text;
    } else if (isServerToolBlock(block)) {
      gap = true;
    }
  }
  return text.trim();
}

/** Sağlayıcının 400 cevabı (SDK `BadRequestError`; durum koduyla, hata metni okunmadan). */
function isBadRequest(error: unknown) {
  return typeof error === "object" && error !== null && (error as { status?: unknown }).status === 400;
}

function skippedToolResult(toolUseId: string): Anthropic.Beta.BetaToolResultBlockParam {
  return {
    type: "tool_result",
    tool_use_id: toolUseId,
    is_error: true,
    content: JSON.stringify({ status: "error", error: "time_budget_exceeded", message: "Süre yetmediği için çalıştırılmadı." }),
  };
}

type StepHooks = {
  onDelta?: (delta: string) => void;
  onEvent: (event: LoopStreamEvent) => void;
  /** Döngü bütçesinin kalanı dolunca iptal edilir. */
  signal: AbortSignal;
};

async function requestStep(
  client: LoopClient,
  params: Anthropic.Beta.MessageCreateParamsNonStreaming,
  hooks: StepHooks,
): Promise<Anthropic.Beta.BetaMessage> {
  const stream = client.beta.messages.stream(params, { signal: hooks.signal });
  const finalMessage = stream.finalMessage();
  // Hata aşağıda (bağlanırken ya da akış sonunda) ele alınır; erken reddedilen söz sahipsiz kalmasın.
  finalMessage.catch(() => undefined);
  const { onDelta } = hooks;
  if (onDelta) {
    stream.on("text", (delta) => {
      if (delta) onDelta(delta);
    });
  }
  stream.on("streamEvent", hooks.onEvent);
  await stream.withResponse();
  return finalMessage;
}

/**
 * Turun model döngüsü. Hiçbir durumda fırlatmaz: sağlayıcı hatası, red, kesilme, süre ve beklenmeyen hata `end` ile
 * döner; o ana kadar oluşan eylem kartları her durumda `actions`'tadır (route yan etki varsa cevabı yine kaydeder).
 */
export async function runAssistantLoop(input: AssistantLoopInput): Promise<AssistantLoopResult> {
  const clock = input.clock ?? Date.now;
  const startedAt = clock();
  const registry = input.registry ?? toolRegistry;
  const { ctx, anchors } = input;
  const messages = [...input.messages];
  const texts: string[] = [];
  const actions = new Map<string, ActionView>();
  const telemetry = { toolCalls: 0, toolWrites: 0, toolFailures: 0 };
  const usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  const server = { webSearchRequests: 0, pauseContinuations: 0, serverToolsRejected: false };
  const sources = createWebSourceCollector();
  let servedModel: string | null = null;
  let lastMessage: AssistantLoopResult["lastMessage"] = null;
  let streamed = "";

  const finish = (end: LoopEnd): AssistantLoopResult => ({
    end,
    usage: { ...usage },
    servedModel,
    lastMessage,
    actions: [...actions.values()],
    telemetry: { ...telemetry, iterations: ctx.turn.modelRequests },
    server: { ...server, webSources: sources.list() },
  });

  try {
    // Tur boyunca aynı dizi. Tek istisna: ilk istek sunucu aracıyla 400 aldıysa (henüz hiçbir içerik yok) dizi sunucu
    // aracı çıkarılarak yeniden kurulur; bu yeni bir tur başlangıcıdır, bekleyen `server_tool_use` yoktur.
    let tools = input.tools ?? (await toAnthropicTools(ctx, registry));
    let steps = 0;

    while (true) {
      if (steps > 0 && LOOP_TIME_BUDGET_MS - (clock() - startedAt) < MIN_MODEL_REQUEST_WINDOW_MS) {
        return finish({ kind: "incomplete", reason: "deadline" });
      }
      if (!tryBeginModelRequest(ctx.turn)) return finish({ kind: "incomplete", reason: "request_limit" });
      steps += 1;

      // Son izinli istek: model araç isteyemez, sonucu işlenemezdi.
      const hasTools = tools.length > 0;
      const lastAllowed = modelRequestsLeft(ctx.turn) === 0;
      const params = input.buildRequest({
        messages: hasTools ? withTailCacheBreakpoint(messages) : [...messages],
        tools,
        toolChoice: hasTools && lastAllowed ? { type: "none" } : undefined,
      });

      let stepStarted = false;
      // Bu adımda metinden sonra sunucu aracı bloğu başladı: sonraki metin yeni paragraftır (kaydedilen metinle aynı).
      let serverGap = false;
      let stepEvents = 0;
      let streamedSearches = 0;
      const onText = input.onText;
      const onDelta = onText
        ? (delta: string) => {
            if (!stepStarted) {
              stepStarted = true;
              if (streamed.trim()) {
                streamed += STEP_SEPARATOR;
                onText(STEP_SEPARATOR);
              }
            } else if (serverGap && streamed.trim() && !/\s$/.test(streamed)) {
              streamed += STEP_SEPARATOR;
              onText(STEP_SEPARATOR);
            }
            serverGap = false;
            streamed += delta;
            onText(delta);
          }
        : undefined;
      const onEvent = (event: LoopStreamEvent) => {
        stepEvents += 1;
        if (event.type !== "content_block_start") return;
        const block = event.content_block;
        if (!isServerToolBlock(block)) return;
        if (stepStarted) serverGap = true;
        // Sonuç bloğu akışta tek parça gelir: yarıda kalan adımda faturalanan aramalar buradan sayılır.
        streamedSearches += countWebSearches([block]);
        if (block.type === "server_tool_use" && block.name === WEB_SEARCH_TOOL_NAME) {
          input.onToolStart?.({ id: block.id, label: WEB_SEARCH_LABEL });
        }
      };

      // Adım içi süre: SDK zaman aşımı yalnız yanıt başlıklarına kadardır; akış (uzun arama) döngü bütçesini aşmasın.
      const deadline = new AbortController();
      const timer = setTimeout(() => deadline.abort(), Math.max(0, LOOP_TIME_BUDGET_MS - (clock() - startedAt)));
      let message: Anthropic.Beta.BetaMessage;
      try {
        message = await requestStep(input.client, params, { onDelta, onEvent, signal: deadline.signal });
      } catch (error) {
        server.webSearchRequests += streamedSearches;
        if (deadline.signal.aborted) return finish({ kind: "incomplete", reason: "deadline" });
        // Sunucu aracı reddedildi (ör. Console'da kapalı): ilk istekte, hiçbir şey akmadan geldiyse araçsız bir kez daha.
        if (steps === 1 && stepEvents === 0 && !streamed && isBadRequest(error) && tools.some(isWebSearchTool)) {
          tools = tools.filter((tool) => !isWebSearchTool(tool));
          server.serverToolsRejected = true;
          input.onServerToolsRejected?.();
          continue;
        }
        return finish({ kind: "provider_error", error });
      } finally {
        clearTimeout(timer);
      }

      lastMessage = { id: message.id, stopReason: message.stop_reason ?? null };
      servedModel = message.model || servedModel;
      const stepUsage = toTokenUsage(message.usage);
      usage.inputTokens += stepUsage.inputTokens;
      usage.outputTokens += stepUsage.outputTokens;
      usage.totalTokens += stepUsage.totalTokens;
      server.webSearchRequests += Math.max(
        message.usage?.server_tool_use?.web_search_requests ?? 0,
        countWebSearches(message.content),
      );

      // Kirlilik: bitiş nedeninden ve araç çalıştırmadan ÖNCE, bütün yanıt üzerinde. Harici içerik modele girdiyse bu
      // turun sonraki bütün yazmaları onaya düşer ve cevap işaretlenir (geçmiş penceresinden devralınır).
      if (carriesExternalContent(message.content)) {
        ctx.turn.tainted = true;
        ctx.turn.externalRead = true;
      }
      sources.add(message.content);

      // İçerik okunmadan önce bitiş nedeni: red ve kesilmede metin kısmidir, araç girdisi yarım olabilir.
      if (message.stop_reason === "refusal") {
        return finish({ kind: "refusal", category: message.stop_details?.category ?? null });
      }
      if (message.stop_reason === "max_tokens") return finish({ kind: "max_tokens" });

      const stepText = textOf(message.content);
      if (stepText) texts.push(stepText);

      const { echo, toolUses } = splitAssistantContent(message.content);

      if (message.stop_reason === "pause_turn") {
        // Sunucu döngüsü yineleme sınırında durdu (sonu sonucu olmayan `server_tool_use` olabilir). Duraklamış içerik
        // aynen eklenir, yeni kullanıcı mesajı eklenmez, aynı `tools` ile devam edilir. Doküman `pause_turn`'ün
        // istemci `tool_use`'u bırakmadığını söyler; bırakırsa sonucu gönderilemez: çalıştırılmaz, tur yarıda biter.
        if (toolUses.length > 0) return finish({ kind: "incomplete", reason: "invalid_pause" });
        if (server.pauseContinuations >= MAX_PAUSE_CONTINUATIONS) return finish({ kind: "incomplete", reason: "pause_limit" });
        if (lastAllowed) return finish({ kind: "incomplete", reason: "request_limit" });
        server.pauseContinuations += 1;
        messages.push({ role: "assistant", content: echo as Anthropic.Beta.BetaContentBlockParam[] });
        continue;
      }

      if (message.stop_reason !== "tool_use" || toolUses.length === 0) {
        return finish({ kind: "completed", text: texts.join(STEP_SEPARATOR) });
      }
      // `tool_choice: none`'a rağmen araç istendiyse sonucu işlenemez: çalıştırılmaz.
      if (lastAllowed) return finish({ kind: "incomplete", reason: "request_limit" });

      const toolResults: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const block of toolUses) {
        if (clock() - startedAt >= LOOP_TIME_BUDGET_MS) {
          toolResults.push(skippedToolResult(block.id));
          continue;
        }

        input.onToolStart?.({ id: block.id, label: toolStartLabel(registry, block.name) });
        const outcome = await runToolCall({ toolUseId: block.id, name: block.name, input: block.input }, ctx, anchors, {
          registry,
        });
        telemetry.toolCalls += 1;
        if (outcome.telemetry.outcome === "applied") telemetry.toolWrites += 1;
        if (outcome.telemetry.outcome === "error") telemetry.toolFailures += 1;
        toolResults.push(outcome.toolResult);

        if (outcome.action) {
          actions.set(outcome.action.id, outcome.action);
          input.onAction?.(outcome.action);
        }
      }

      messages.push(
        { role: "assistant", content: echo as Anthropic.Beta.BetaContentBlockParam[] },
        { role: "user", content: toolResults },
      );
    }
  } catch (error) {
    return finish({ kind: "internal_error", error });
  }
}

// =====================================================================================================================
// Tur sonu yardımcıları (route)
// =====================================================================================================================

/** Sonucu bilinmeyen başarısız yazma: yan etki olmuş olabilir. */
const UNKNOWN_OUTCOME_CODES = new Set<string>([TOOL_ERROR.timeout, TOOL_ERROR.interrupted, TOOL_ERROR.previousAttemptUnknown]);

function mayHaveWritten(action: ActionView) {
  return action.status === "failed" && UNKNOWN_OUTCOME_CODES.has(action.errorCode ?? "");
}

/**
 * Turda kalıcı bir iz kaldı mı: uygulanmış ya da bekleyen eylem (ya da sonucu bilinmeyen yazma). Varsa tur sağlayıcı
 * hatasında bile kayıtlı bir asistan mesajıyla biter ("Tekrar dene" hak harcamadan kayıtlı cevabı döner).
 */
export function hasSideEffects(actions: readonly ActionView[]): boolean {
  return actions.some(
    (action) => (action.status !== "failed" && action.status !== "rejected" && action.status !== "expired") || mayHaveWritten(action),
  );
}

const CHANGED_STATUSES = new Set<ActionStatus>(["applied", "undoing", "undone", "undo_failed"]);

/**
 * Verisi değişmiş (ya da değişmiş olabilecek) ekranlar, tekil; istemci bunları yeniler. Bağlantı kartı (WhatsApp
 * taslağı) sunucuda veri değiştirmez, sayılmaz.
 */
export function changedDomains(actions: readonly ActionView[]): ToolDomain[] {
  const domains = new Set<ToolDomain>();
  for (const action of actions) {
    if (action.clientLink) continue;
    if (CHANGED_STATUSES.has(action.status) || mayHaveWritten(action)) domains.add(action.domain);
  }
  return [...domains];
}

/**
 * Model metni olmadan biten yan etkili tur için deterministik kısa özet: cevap yarıda kaldıysa (sağlayıcı hatası, red,
 * süre; `interrupted`) bunu söyler, model yalnız metin yazmadan bittiyse söylemez. Yalnız kart başlıkları ve durum
 * etiketleri; "Yapıldı" yalnız uygulanan eylemde görünür, taslak kartında "Taslak hazır".
 */
export function buildActionSummaryReply(actions: readonly ActionView[], { interrupted = true }: { interrupted?: boolean } = {}): string {
  const lines = actions.map((action) => `• ${action.title}: ${actionViewStatusLabel(action, action.status)}`);
  const pending = actions.some((action) => action.status === "pending");
  return [
    interrupted ? "Cevabımı tamamlayamadım; bu mesajda şu işlemler kaydedildi:" : "Bu mesajda şu işlemler kaydedildi:",
    ...lines,
    ...(pending ? ["Onay bekleyen işlemi karttan onaylayabilir ya da vazgeçebilirsin."] : []),
  ].join("\n");
}

const MAX_ACTIONS_PER_MESSAGE = 50;

/**
 * Bir kullanıcı mesajının bütün eylem kartları, güncel durumlarıyla (önceki deneme dahil; tur içinde kart onaylandıysa
 * o hali). Okunamazsa null: çağıran turdaki bilinen hallerle devam eder.
 */
export async function readActionsForUserMessage(
  db: ToolDb,
  userId: string,
  userMessageId: string,
  now: Date,
): Promise<ActionView[] | null> {
  try {
    const { data, error } = await db
      .from("ai_tool_calls")
      .select("*")
      .eq("user_id", userId)
      .eq("user_message_id", userMessageId)
      .order("created_at", { ascending: true })
      .limit(MAX_ACTIONS_PER_MESSAGE);
    if (error) {
      console.error("[ai-tools] loop.read_actions_failed", error.code ?? "");
      return null;
    }
    return (Array.isArray(data) ? data : []).flatMap((item) => {
      const row = parseToolCallRow(item);
      return row ? [toActionView(row, now)] : [];
    });
  } catch {
    console.error("[ai-tools] loop.read_actions_failed", "unexpected");
    return null;
  }
}
