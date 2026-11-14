// Asistan araç döngüsü (yalnız sunucu): bir kullanıcı mesajının cevabını en fazla 4 model isteğinde üretir. SDK tool
// runner kullanılmaz; döngü elle yazılır çünkü her adımda metin istemciye akar, araçlar omurganın yürütücüsünden geçer
// (onay kartı, tekrar önleme, tavanlar) ve tur yarıda kalsa da yan etkiler kayda bağlanır.
//
// ADIM (tryBeginModelRequest ile en fazla MAX_MODEL_REQUESTS_PER_TURN):
//   1. İstek: `system` ve `tools` tur boyunca bayt bayt aynıdır; mesajlar append-only büyür. Son izinli istekte
//      `tool_choice: { type: "none" }` (Sonnet 5.5 / Opus 5.5 zorlanmış seçimi 400'ler; yalnız auto/none kullanılır).
//      Araç varken son bloğa `cache_control` konur: sonraki adım bu öneki önbellekten okur.
//   2. `client.beta.messages.stream(...)`: text delta'ları `onText`'e akar (adımlar arasında boş satır), sonra
//      `finalMessage()`.
//   3. `stop_reason === "tool_use"` ise her `tool_use` sırayla `runToolCall` ile çalışır; bütün `tool_result`'lar tek
//      user mesajında, `tool_use` sırasıyla döner. Asistan içeriği (thinking blokları dahil) değiştirilmeden geri
//      gönderilir. Tek istisna referanstaki fallback kuralı: sunucu tarafı fallback yanıt ortasında model değiştirdiyse
//      son `fallback` bloğundan önceki thinking / redacted_thinking / tool_use blokları atılır, blok yerinde kalır ve
//      yalnız ondan sonraki `tool_use`'lar çalışır.
//   4. `refusal` / `max_tokens` / `pause_turn` ve diğer bitişlerde gelen araç çağrıları ÇALIŞTIRILMAZ.
// SÜRE: döngü başlangıcından LOOP_TIME_BUDGET_MS; yeni model isteği için en az MIN_MODEL_REQUEST_WINDOW_MS kalmalı.
// Kalmadıysa döngü `incomplete` biter (route yan etki varsa deterministik özet yazar). Araç çağrısı bütçe dolduktan
// sonra başlatılmaz.
//
// Döngü kayıt (ai_messages / ai_logs) yazmaz; sonucu route işler. Ham argüman, sonuç ya da araç metni loglanmaz.

import type Anthropic from "@anthropic-ai/sdk";
import { toTokenUsage } from "../anthropic-client.ts";
import { actionViewStatusLabel, type ActionStatus, type ActionView, type ToolDomain } from "./action-view.ts";
import { parseToolCallRow, toActionView } from "./actions-store.ts";
import { TOOL_ERROR } from "./constants.ts";
import { runToolCall } from "./executor.ts";
import { modelRequestsLeft, tryBeginModelRequest } from "./policy.ts";
import { toAnthropicTools, toolRegistry, type ToolRegistry } from "./registry.ts";
import type { ToolCallAnchors, ToolContext, ToolDb } from "./types.ts";

/** Döngü başlangıcından itibaren toplam süre (route `maxDuration` 300 sn; kayıt ve log için pay kalır). */
export const LOOP_TIME_BUDGET_MS = 230_000;
/** Yeni bir model isteği ancak bu kadar süre kaldıysa başlatılır (60 sn istek zaman aşımı + pay). */
export const MIN_MODEL_REQUEST_WINDOW_MS = 65_000;

/** Adımların metni arasındaki ayraç: akışta ve kaydedilen cevapta aynı. */
const STEP_SEPARATOR = "\n\n";

type LoopStream = {
  on(event: "text", listener: (delta: string) => void): unknown;
  withResponse(): Promise<unknown>;
  finalMessage(): Promise<Anthropic.Beta.BetaMessage>;
};

/** Gerçek Anthropic istemcisinin döngünün kullandığı kadarı (testte sahte akış). */
export type LoopClient = {
  beta: {
    messages: {
      stream(params: Anthropic.Beta.MessageCreateParamsNonStreaming): LoopStream;
    };
  };
};

export type LoopRequestInput = {
  messages: Anthropic.Beta.BetaMessageParam[];
  tools: Anthropic.Beta.BetaTool[];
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
  tools?: Anthropic.Beta.BetaTool[];
  onText?(text: string): void;
  onToolStart?(event: { id: string; label: string }): void;
  onAction?(action: ActionView): void;
  /** Süre bütçesi için saat (test). */
  clock?(): number;
};

export type LoopEnd =
  | { kind: "completed"; text: string }
  | { kind: "refusal"; category: string | null }
  | { kind: "max_tokens" }
  | { kind: "provider_error"; error: unknown }
  | { kind: "incomplete"; reason: "deadline" | "request_limit" }
  | { kind: "internal_error"; error: unknown };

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
};

const READ_LABELS: Record<ToolDomain, string> = {
  tasks: "Görevlere bakıyor…",
  nutrition: "Beslenme kayıtlarına bakıyor…",
  calendar: "Takvime bakıyor…",
  messaging: "Hazırlanıyor…",
  weather: "Hava durumuna bakıyor…",
};

/** `tool_start` olayının kısa Türkçe etiketi (aracın domain/kind bilgisinden). */
export function toolStartLabel(registry: ToolRegistry, name: string): string {
  const tool = registry.get(name);
  if (!tool) return "Hazırlanıyor…";
  if (tool.kind === "read") return READ_LABELS[tool.domain];
  // Bağlantı aracı (WhatsApp taslağı) bir şey kaydetmez.
  return tool.effect === "client_link" ? "Taslak hazırlıyor…" : "Kaydediyor…";
}

const CACHEABLE_TAIL = new Set(["text", "tool_result"]);

/**
 * Son mesajın son bloğuna `cache_control` eklenmiş kopya (saklanan mesajlar değişmez). Kesme noktası her adımda sona
 * taşınır; önceki adımın yazdığı önek okunur. System bloğundaki kesme noktasıyla birlikte istek başına en fazla 2.
 */
function withTailCacheBreakpoint(messages: Anthropic.Beta.BetaMessageParam[]): Anthropic.Beta.BetaMessageParam[] {
  const last = messages.at(-1);
  if (!last || typeof last.content === "string" || last.content.length === 0) return [...messages];
  const blocks = [...last.content];
  const tail = blocks[blocks.length - 1];
  if (!CACHEABLE_TAIL.has(tail.type)) return [...messages];
  blocks[blocks.length - 1] = { ...tail, cache_control: { type: "ephemeral" } } as Anthropic.Beta.BetaContentBlockParam;
  return [...messages.slice(0, -1), { ...last, content: blocks }];
}

const DROPPED_BEFORE_FALLBACK = new Set(["thinking", "redacted_thinking", "tool_use"]);

type ToolUse = Extract<Anthropic.Beta.BetaContentBlock, { type: "tool_use" }>;

/**
 * Geri gönderilecek asistan içeriği ve çalıştırılacak `tool_use`'lar. Fallback bloğu yoksa içerik olduğu gibi döner.
 * Varsa (yanıt ortasında model değişti) son fallback bloğundan önceki thinking / redacted_thinking / tool_use atılır,
 * fallback bloğu yerinde kalır; yalnız sonraki `tool_use`'lar çalışır (reddeden modelin yarım çağrısı çalışmaz).
 */
export function splitAssistantContent(content: readonly Anthropic.Beta.BetaContentBlock[]) {
  const boundary = content.findLastIndex((block) => block.type === "fallback");
  const echo = boundary === -1 ? [...content] : content.filter((block, index) => index > boundary || !DROPPED_BEFORE_FALLBACK.has(block.type));
  const toolUses = content.slice(boundary + 1).filter((block): block is ToolUse => block.type === "tool_use");
  return { echo, toolUses };
}

function textOf(content: readonly Anthropic.Beta.BetaContentBlock[]) {
  return content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("")
    .trim();
}

function skippedToolResult(toolUseId: string): Anthropic.Beta.BetaToolResultBlockParam {
  return {
    type: "tool_result",
    tool_use_id: toolUseId,
    is_error: true,
    content: JSON.stringify({ status: "error", error: "time_budget_exceeded", message: "Süre yetmediği için çalıştırılmadı." }),
  };
}

async function requestStep(
  client: LoopClient,
  params: Anthropic.Beta.MessageCreateParamsNonStreaming,
  onDelta: ((delta: string) => void) | undefined,
): Promise<Anthropic.Beta.BetaMessage> {
  const stream = client.beta.messages.stream(params);
  const finalMessage = stream.finalMessage();
  // Hata aşağıda (bağlanırken ya da akış sonunda) ele alınır; erken reddedilen söz sahipsiz kalmasın.
  finalMessage.catch(() => undefined);
  if (onDelta) {
    stream.on("text", (delta) => {
      if (delta) onDelta(delta);
    });
  }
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
  });

  try {
    const tools = input.tools ?? (await toAnthropicTools(ctx, registry));
    const hasTools = tools.length > 0;
    let steps = 0;

    while (true) {
      if (steps > 0 && LOOP_TIME_BUDGET_MS - (clock() - startedAt) < MIN_MODEL_REQUEST_WINDOW_MS) {
        return finish({ kind: "incomplete", reason: "deadline" });
      }
      if (!tryBeginModelRequest(ctx.turn)) return finish({ kind: "incomplete", reason: "request_limit" });
      steps += 1;

      // Son izinli istek: model araç isteyemez, sonucu işlenemezdi.
      const lastAllowed = modelRequestsLeft(ctx.turn) === 0;
      const params = input.buildRequest({
        messages: hasTools ? withTailCacheBreakpoint(messages) : [...messages],
        tools,
        toolChoice: hasTools && lastAllowed ? { type: "none" } : undefined,
      });

      let stepStarted = false;
      const onText = input.onText;
      const onDelta = onText
        ? (delta: string) => {
            if (!stepStarted) {
              stepStarted = true;
              if (streamed.trim()) {
                streamed += STEP_SEPARATOR;
                onText(STEP_SEPARATOR);
              }
            }
            streamed += delta;
            onText(delta);
          }
        : undefined;

      let message: Anthropic.Beta.BetaMessage;
      try {
        message = await requestStep(input.client, params, onDelta);
      } catch (error) {
        return finish({ kind: "provider_error", error });
      }

      lastMessage = { id: message.id, stopReason: message.stop_reason ?? null };
      servedModel = message.model || servedModel;
      const stepUsage = toTokenUsage(message.usage);
      usage.inputTokens += stepUsage.inputTokens;
      usage.outputTokens += stepUsage.outputTokens;
      usage.totalTokens += stepUsage.totalTokens;

      // İçerik okunmadan önce bitiş nedeni: red ve kesilmede metin kısmidir, araç girdisi yarım olabilir.
      if (message.stop_reason === "refusal") {
        return finish({ kind: "refusal", category: message.stop_details?.category ?? null });
      }
      if (message.stop_reason === "max_tokens") return finish({ kind: "max_tokens" });

      const stepText = textOf(message.content);
      if (stepText) texts.push(stepText);

      const { echo, toolUses } = splitAssistantContent(message.content);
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
