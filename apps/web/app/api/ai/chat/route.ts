import { NextResponse, after } from "next/server";
import type Anthropic from "@anthropic-ai/sdk";
import * as Sentry from "@sentry/nextjs";
import { TASK_TIME_ZONE, type Json } from "@lumimate/shared";
import { createAIChatLog, type AIToolLogCounters } from "@/lib/ai/ai-logger";
import {
  CHAT_SSE_CONTENT_TYPE,
  SSE_KEEPALIVE,
  encodeSseEvent,
  type ChatStreamEventMap,
  type ChatStreamEventName,
  type ChatUsageSummary,
} from "@/lib/ai/chat-sse";
import {
  AI_DAILY_LIMIT_REACHED_MESSAGE,
  AI_USAGE_CHECK_FAILED_MESSAGE,
  consumeAIUsage,
  toAIUsageSummary,
} from "@/lib/ai/rate-limit";
import { buildActionLedger, buildUserAIContext } from "@/lib/ai/context-builder";
import { isExplicitMemoryCommand } from "@/lib/ai/memory/commands";
import { buildMemoryContextMessage, loadMemoryForTurn, memorySignals } from "@/lib/ai/memory/context";
import { handleExplicitMemoryCommand } from "@/lib/ai/memory/explicit";
import {
  type AiMessageRow,
  DEFAULT_CHAT_MODEL,
  LUMI_REPLY_FAILED_MESSAGE,
  MAX_USER_MESSAGE_LENGTH,
  TODAY_ASSISTANT_PROMPT_VERSION,
  TODAY_ASSISTANT_WEB_PROMPT_VERSION,
  buildActionLedgerMessage,
  buildTodayAssistantRequest,
  buildUserAIContextMessage,
  buildWebSearchStatusMessage,
  createClaudeClient,
  describeProviderError,
  describeReplyFailure,
  toClaudeMessages,
  type WebSearchStatus,
  userAuthoredTexts,
} from "@/lib/ai/today-assistant";
import { planWebSearchTurn, recordWebSearchUsage, suspendWebSearch, type WebSearchTurnPlan } from "@/lib/ai/web-search";
import { parseWebSources, type WebSource } from "@/lib/ai/web-sources";
import type { ActionView, ToolDomain } from "@/lib/ai/tools/action-view";
import { linkToolCalls, listToolCallsForThread, toActionView, type ToolCallRow } from "@/lib/ai/tools/actions-store";
import { googleAccountsSnapshot } from "@/lib/ai/tools/google-accounts";
import {
  buildActionSummaryReply,
  changedDomains,
  hasSideEffects,
  readActionsForUserMessage,
  runAssistantLoop,
  type AssistantLoopResult,
  type LoopClient,
  type LoopEnd,
} from "@/lib/ai/tools/loop";
import { createTurnState } from "@/lib/ai/tools/policy";
import { toAnthropicTools, toolRegistry } from "@/lib/ai/tools/registry";
import type { ToolContext } from "@/lib/ai/tools/types";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";
import {
  cleanThreadId,
  createChatThread,
  createThreadTitleFromMessage,
  getThreadDateKey,
  isDefaultThreadTitle,
  listRecentChatThreads,
  readChatThread,
  readLatestChatThreadForDate,
  type AiSupabaseClient,
  type ChatThreadSummary,
} from "@/lib/ai/chat-threads";

const CLAUDE_MODEL = process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_CHAT_MODEL;
// Akış + düşünme + araç döngüsü (en fazla 4 model isteği, döngü bütçesi 230 sn) + istemci ayrıldıktan sonra `after()` ile
// tamamlanan kayıt. Vercel Fluid'de (Hobby dahil) üst sınır ve projenin varsayılanı 300 sn.
export const maxDuration = 300;
const MAX_CONTEXT_MESSAGES = 10;
const CHAT_HISTORY_PAGE_SIZE = 1000;
// Uzun düşünmede bağlantı boşta kalmasın (ara katmanlar boşta bağlantıyı kesebilir).
const SSE_KEEPALIVE_MS = 15_000;

const LUMI_UNAVAILABLE_MESSAGE = "Lumi şu an kullanılamıyor. Biraz sonra tekrar dene.";
const LUMI_REPLY_SAVE_FAILED_MESSAGE = "Lumi'nin cevabı kaydedilemedi. Tekrar dene.";
const HISTORY_READ_FAILED_MESSAGE = "Sohbet geçmişi okunamadı.";
const REPLY_IN_PROGRESS_MESSAGE = "Lumi hâlâ önceki mesajı yanıtlıyor. Cevap birazdan burada görünecek.";
/**
 * Cevapsız son kullanıcı mesajı bu kadar yeniyse (ve ardından başarısız log yoksa) cevabı hâlâ üretiliyor olabilir: istemci
 * akıştan ayrılsa da sunucu cevabı tamamlar. Araç döngüsü route süresinin tamamını kullanabilir: `maxDuration` ile aynı.
 */
const REPLY_IN_FLIGHT_WINDOW_MS = 300_000;

/**
 * send: yeni mesaj. retry: "Tekrar dene"; mesaj kaydedilip cevapsız kaldıysa (sağlayıcı hatası, kopan bağlantı) yeniden
 * kaydedilmez, yalnız cevap üretilir. regenerate: "Yeniden yanıtla"; son kullanıcı mesajına yeni cevap (eskisinin ardına
 * yazılır; geçmişte ve modele giden geçmişte yalnız en yenisi geçerlidir).
 */
type ChatMode = "send" | "retry" | "regenerate";

type MemoryActionPayload = {
  routeType: string;
  status: string;
  content: string | null;
};
type ChatHistoryMessageRow = AiMessageRow & {
  id: string;
  created_at: string;
  metadata?: unknown;
};

type ContextSignals = {
  memoryCount: number;
  contextUnavailableCount: number;
  hasEnoughSignal: boolean;
};

/** Sağlayıcı çağrısının bağlam özeti: log/Sentry sinyalleri ve asistan mesajı metadata'sı. */
type ReplyContext = {
  signals: ContextSignals;
  memoryContextUnavailable: boolean;
};

/** Sağlayıcıya gidecek tek cevap işi (normal mesaj, "Tekrar dene" ya da "Yeniden yanıtla"). */
type ReplyJob = {
  supabase: AiSupabaseClient;
  userId: string;
  threadId: string;
  responseThread: ChatThreadSummary;
  /** Cevaplanan kullanıcı mesajı (kaydedilmiş haliyle). */
  message: string;
  /**
   * Kayıtlı kullanıcı mesajının id'si: turun eylemleri buna bağlanır (idempotency çapası). Yoksa yazma araçları
   * `missing_action_anchor` ile reddedilir, okumalar çalışır.
   */
  userMessageId: string | null;
  /** "Tekrar dene": kayıtlı mesaj yeniden cevaplanıyor (önceki denemenin eylemleri olabilir). */
  reusedUserMessage: boolean;
  /** Mesajdan önceki geçmiş, eskiden yeniye. */
  historyRows: AiMessageRow[];
  startedAt: number;
  usage: ChatUsageSummary | null;
  regenerated: boolean;
  stream: boolean;
  request: Request;
};

type ReplyOutcome =
  | { ok: true; reply: string; messageId: string | null; actions: ActionView[]; changed: ToolDomain[]; sources: WebSource[] }
  | { ok: false; error: string; status: number };

function cleanUserMessage(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, MAX_USER_MESSAGE_LENGTH) : "";
}

function readChatMode(value: unknown): ChatMode {
  return value === "retry" || value === "regenerate" ? value : "send";
}

/** İstemci akış isterse (Accept: text/event-stream) cevap SSE ile gelir; aksi halde eski JSON sözleşmesi geçerlidir. */
function acceptsEventStream(request: Request) {
  return (request.headers.get("accept") ?? "").toLowerCase().includes(CHAT_SSE_CONTENT_TYPE);
}

function logAiChatError(scope: string, error: unknown) {
  console.error(`[api/ai/chat] ${scope}`, error);
}

function isAuthSessionMissingError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.name === "AuthSessionMissingError" || error.message.toLowerCase().includes("auth session missing");
}

function errorResponse(message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}


function normalizeMemoryActionPayload(value: unknown): MemoryActionPayload | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const action = value as {
    routeType?: unknown;
    status?: unknown;
    content?: unknown;
  };

  if (
    typeof action.routeType !== "string" ||
    typeof action.status !== "string" ||
    action.status !== "completed" ||
    (action.routeType !== "memory_remember" && action.routeType !== "memory_forget") ||
    typeof action.content !== "string" ||
    !action.content.trim()
  ) {
    return null;
  }

  return {
    routeType: action.routeType,
    status: action.status,
    content: action.content.trim().slice(0, 300),
  };
}

function getMemoryActionFromMetadata(metadata: unknown) {
  if (typeof metadata !== "object" || metadata === null) {
    return null;
  }

  return normalizeMemoryActionPayload((metadata as { memoryAction?: unknown }).memoryAction);
}

function isRegeneratedReply(metadata: unknown) {
  return typeof metadata === "object" && metadata !== null && (metadata as { regenerated?: unknown }).regenerated === true;
}

function isMemoryCommandReply(metadata: unknown) {
  return typeof metadata === "object" && metadata !== null && typeof (metadata as { memoryCommandStatus?: unknown }).memoryCommandStatus === "string";
}

/** Cevabın web kaynakları (`metadata.webSources`); satır istemciden yazılabildiği için yeniden doğrulanır. */
function webSourcesFromMetadata(metadata: unknown) {
  return typeof metadata === "object" && metadata !== null
    ? parseWebSources((metadata as { webSources?: unknown }).webSources)
    : undefined;
}

function extractRememberContent(message: string) {
  const cleanedMessage = message.replace(/\s+/g, " ").trim();
  const match =
    cleanedMessage.match(/^(?:bunu|şunu|sunu)\s+hatırla\s*[:：-]\s*(.+)$/i) ??
    cleanedMessage.match(/^hatırla\s*[:：-]\s*(.+)$/i);

  return match?.[1]?.trim().replace(/^["'`]+|["'`]+$/g, "").slice(0, 300) || null;
}

function getMemoryActionFallback(message: ChatHistoryMessageRow, previousMessage: ChatHistoryMessageRow | null) {
  if (message.role !== "assistant" || previousMessage?.role !== "user") {
    return null;
  }

  const assistantText = message.content.replace(/\s+/g, " ").trim().toLocaleLowerCase("tr-TR");

  if (assistantText !== "bunu hatırlayacağım." && assistantText !== "bunu zaten hatırlıyorum; notu güncelledim.") {
    return null;
  }

  const content = extractRememberContent(previousMessage.content);

  if (!content) {
    return null;
  }

  return {
    routeType: "memory_remember",
    status: "completed",
    content,
  };
}

function mapChatHistoryMessages(messages: ChatHistoryMessageRow[], actionsByMessage: Map<string, ActionView[]> = new Map()) {
  return messages.flatMap((message, index) => {
    // "Yeniden yanıtla" eski cevabın ardına yenisini yazar (metadata.regenerated): eski cevap gösterilmez.
    const next = messages[index + 1];
    if (message.role === "assistant" && next?.role === "assistant" && isRegeneratedReply(next.metadata)) {
      return [];
    }

    const memoryAction = getMemoryActionFromMetadata(message.metadata) ?? getMemoryActionFallback(message, messages[index - 1] ?? null);
    const memoryReply = message.role === "assistant" && (isMemoryCommandReply(message.metadata) || memoryAction !== null);
    const actions = message.role === "assistant" ? actionsByMessage.get(message.id) : undefined;
    const sources = message.role === "assistant" ? webSourcesFromMetadata(message.metadata) : undefined;

    return [
      {
        id: message.id,
        role: message.role,
        content: message.content,
        createdAt: message.created_at,
        memoryAction,
        ...(memoryReply ? { memoryReply: true } : {}),
        // Eylem kartları (güncel durum, süresi dolmuşluk sunucuda hesaplanır). Varsa "Yeniden yanıtla" sunulmaz.
        ...(actions && actions.length > 0 ? { actions } : {}),
        // Web araması kaynakları (cevabın altında "Kaynaklar"; yalnız http(s)).
        ...(sources ? { sources } : {}),
      },
    ];
  });
}

/**
 * Eylem kartları asistan mesajına bağlanır: `assistant_message_id` doluysa ona; bağ yazılamamışsa (link hatası) kartın
 * kullanıcı mesajının hemen ardından gelen asistan mesajına. Kullanıcı mesajı cevapsız kaldıysa (ardından yeni mesaj
 * geldi) kart hiçbir cevaba eklenmez.
 */
function groupActionsByAssistantMessage(messages: ChatHistoryMessageRow[], rows: ToolCallRow[], now: Date) {
  const answerOf = new Map<string, string>();
  messages.forEach((message, index) => {
    const next = messages[index + 1];
    if (message.role === "user" && next?.role === "assistant") answerOf.set(message.id, next.id);
  });

  const grouped = new Map<string, ActionView[]>();
  for (const row of rows) {
    const target = row.assistant_message_id ?? answerOf.get(row.user_message_id);
    if (!target) continue;
    grouped.set(target, [...(grouped.get(target) ?? []), toActionView(row, now)]);
  }
  return grouped;
}

/**
 * Geçmiş penceresindeki (son `MAX_CONTEXT_MESSAGES` mesaj) bir cevap güvenilmeyen harici içerik (takvim metni) okuyarak
 * üretildiyse o metin modele geçmiş olarak gider: bu turun bütün yazmaları da onaya düşer
 * (`createTurnState({ tainted: true })`). Devralınan kirlilik bu turun cevabını işaretlemez (zincir yok): işaretli cevap
 * pencereden çıkınca etki biter.
 */
function hasUntrustedHistory(rows: AiMessageRow[]) {
  return rows.some(
    (row) =>
      row.role === "assistant" &&
      typeof row.metadata === "object" &&
      row.metadata !== null &&
      (row.metadata as { untrustedContext?: unknown }).untrustedContext === true,
  );
}

/** JSON ve `done` olayında eylem alanları: boşsa hiç gönderilmez. */
function actionFields(actions: ActionView[], changed: ToolDomain[]) {
  return {
    ...(actions.length > 0 ? { actions } : {}),
    ...(changed.length > 0 ? { changed } : {}),
  };
}

/** Kullanıcı mesajının bağlı eylemi var mı ("Yeniden yanıtla" reddi). Okunamazsa hata: emin olunamıyorsa izin verilmez. */
async function userMessageHasActions(supabase: AiSupabaseClient, userId: string, userMessageId: string) {
  const { data, error } = await supabase
    .from("ai_tool_calls")
    .select("id")
    .eq("user_id", userId)
    .eq("user_message_id", userMessageId)
    .limit(1);

  return { hasActions: Array.isArray(data) && data.length > 0, error };
}

async function readThreadChatHistoryMessages(supabase: AiSupabaseClient, userId: string, threadId: string) {
  const messages: ChatHistoryMessageRow[] = [];
  let from = 0;

  while (true) {
    const to = from + CHAT_HISTORY_PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from("ai_messages")
      .select("id,role,content,created_at,metadata")
      .eq("user_id", userId)
      .eq("thread_id", threadId)
      .in("role", ["user", "assistant"])
      .order("created_at", { ascending: true })
      .range(from, to);

    if (error) {
      return { messages: null, error };
    }

    const page = (data ?? []) as ChatHistoryMessageRow[];
    messages.push(...page);

    if (page.length < CHAT_HISTORY_PAGE_SIZE) {
      return { messages, error: null };
    }

    from += CHAT_HISTORY_PAGE_SIZE;
  }
}

function getLatencyMs(startedAt: number) {
  return Math.max(0, Date.now() - startedAt);
}

function getContextUnavailableCount(aiContext: Awaited<ReturnType<typeof buildUserAIContext>>, memoryUnavailable: boolean) {
  return aiContext.unavailableSections.length + (memoryUnavailable ? 1 : 0);
}

function captureAIChatException({
  errorType,
  status,
  memoryCount,
  contextUnavailableCount,
  hasEnoughSignal,
}: {
  errorType: string;
  status?: number;
  memoryCount?: number;
  contextUnavailableCount?: number;
  hasEnoughSignal?: boolean;
}) {
  Sentry.withScope((scope) => {
    // Sentry sadece runtime hata sinyali alır; prompt/context/user message hiçbir extra'ya eklenmez.
    scope.setTag("route", "/api/ai/chat");
    scope.setTag("ai_error_type", errorType);
    scope.setTag("model", CLAUDE_MODEL);
    scope.setTag("prompt_version", TODAY_ASSISTANT_PROMPT_VERSION);

    if (typeof status === "number") {
      scope.setTag("provider_status", String(status));
    }

    scope.setContext("ai_chat", {
      memoryCount: memoryCount ?? null,
      contextUnavailableCount: contextUnavailableCount ?? null,
      hasEnoughSignal: hasEnoughSignal ?? null,
    });

    Sentry.captureException(new Error(errorType));
  });
}

async function getAuthenticatedUser() {
  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);

  if (userError || !user) {
    if (userError && !isAuthSessionMissingError(userError)) {
      logAiChatError("auth.getClaims", userError);
    }

    return { supabase, user: null };
  }

  return { supabase, user };
}

// Route orchestration sade kalsın diye thread create/read davranışı tek helper'da tutulur.
async function resolveChatThreadForWrite({
  supabase,
  userId,
  requestedThreadId,
  requestedDate,
}: {
  supabase: AiSupabaseClient;
  userId: string;
  requestedThreadId: string | null;
  requestedDate: string;
}) {
  if (requestedThreadId) {
    const { thread, error } = await readChatThread(supabase, userId, requestedThreadId);

    if (error) {
      logAiChatError("ai_threads.read_by_id", error);
      return { thread: null, error: "Sohbet okunamadı.", status: 500 };
    }

    if (!thread) {
      // Sohbet bu arada silinmiş olabilir (başka sekme).
      return { thread: null, error: "Sohbet bulunamadı. Silinmiş olabilir.", status: 404 };
    }

    return { thread, error: null, status: 200 };
  }

  const { thread, error } = await createChatThread(supabase, userId, requestedDate);

  if (error || !thread) {
    logAiChatError("ai_threads.create", error);
    return { thread: null, error: "Sohbet başlatılamadı.", status: 500 };
  }

  return { thread, error: null, status: 200 };
}

async function logThreadSetupFailure(supabase: AiSupabaseClient, userId: string, startedAt: number) {
  await createAIChatLog({
    supabase,
    userId,
    routeType: "validation_error",
    promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
    latencyMs: getLatencyMs(startedAt),
    success: false,
    errorType: "thread_setup_failed",
    errorMessage: "Chat thread setup failed.",
  });
}

async function logHistoryReadFailure(supabase: AiSupabaseClient, userId: string, threadId: string, startedAt: number, error: unknown) {
  logAiChatError("ai_messages.context_read", error);
  await createAIChatLog({
    supabase,
    userId,
    threadId,
    routeType: "validation_error",
    promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
    latencyMs: getLatencyMs(startedAt),
    success: false,
    errorType: "history_read_failed",
    errorMessage: "Chat history read failed.",
  });
}

/** Sağlayıcıya gidecek her istek (normal, "Tekrar dene", "Yeniden yanıtla") günlük kotadan bir hak tüketir. */
async function consumeChatUsage(
  supabase: AiSupabaseClient,
  userId: string,
  thread: ChatThreadSummary | null,
  startedAt: number,
): Promise<{ usage: ChatUsageSummary; response: null } | { usage: null; response: Response }> {
  const usage = await consumeAIUsage(supabase);
  const threadId = thread?.id ?? null;
  const threadFields = thread ? { threadId: thread.id, thread } : {};

  if (usage.error) {
    logAiChatError("ai_usage.consume", usage.error);
    await createAIChatLog({
      supabase,
      userId,
      threadId,
      routeType: "validation_error",
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      latencyMs: getLatencyMs(startedAt),
      success: false,
      errorType: "ai_usage_limit_check_failed",
      errorMessage: "AI usage limit check failed.",
    });

    return { usage: null, response: errorResponse(AI_USAGE_CHECK_FAILED_MESSAGE, 500, threadFields) };
  }

  if (!usage.data.allowed) {
    await createAIChatLog({
      supabase,
      userId,
      threadId,
      routeType: "validation_error",
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      latencyMs: getLatencyMs(startedAt),
      success: false,
      errorType: "ai_daily_limit_reached",
      errorMessage: "AI daily usage limit reached.",
    });

    return {
      usage: null,
      response: errorResponse(AI_DAILY_LIMIT_REACHED_MESSAGE, 429, { ...threadFields, usage: toAIUsageSummary(usage.data) }),
    };
  }

  return { usage: toAIUsageSummary(usage.data), response: null };
}

// Assistant cevabı tek yerden yazılır; normal chat ve memory command aynı persistence kontratını kullanır.
async function insertAssistantMessage({
  supabase,
  threadId,
  userId,
  content,
  model = CLAUDE_MODEL,
  tokenCount = null,
  metadata = { source: "today" },
}: {
  supabase: AiSupabaseClient;
  threadId: string;
  userId: string;
  content: string;
  model?: string;
  tokenCount?: number | null;
  metadata?: Json;
}) {
  return supabase
    .from("ai_messages")
    .insert({
      thread_id: threadId,
      user_id: userId,
      role: "assistant",
      content,
      model,
      token_count: tokenCount,
      metadata,
    })
    .select("id")
    .single();
}

/**
 * Akış sağlayıcı bağlandıktan sonra açılır; istemci ayrılsa da (sayfa değişti, bağlantı koptu) cevap tamamlanıp kaydedilir.
 * Kullanıcı mesajı ve kota zaten işlenmiştir; istemci geri dönünce cevabı geçmişten okur. Next `after` fonksiyonu iş
 * bitene kadar ayakta tutar.
 */
function keepAliveUntil(work: Promise<unknown>) {
  try {
    after(() => work);
  } catch {
    // Next istek kapsamı dışında (birim test): iş yine de sonuna kadar çalışır.
  }
}

/** Model cevabının tamamlanamama nedeni: log/Sentry ayrıntısı ve kullanıcıya gidecek güvenli metin. */
type TurnFailure = {
  errorType: string;
  errorMessage: string;
  userMessage: string;
  httpStatus: number;
  /** Bağlantı/HTTP hatası (log modeli istenen model; token yok) mı, sağlayıcının verdiği cevap mı. */
  source: "provider" | "reply" | "loop";
  providerStatus?: number;
  logDetails?: unknown;
};

function describeLoopFailure(end: LoopEnd): TurnFailure | null {
  switch (end.kind) {
    case "completed":
      return end.text ? null : { ...describeReplyFailure({ status: "empty" }), source: "reply" };
    case "refusal":
      return { ...describeReplyFailure({ status: "refusal", category: end.category }), source: "reply" };
    case "max_tokens":
      return { ...describeReplyFailure({ status: "max_tokens" }), source: "reply" };
    case "provider_error": {
      const failure = describeProviderError(end.error);
      return {
        errorType: failure.errorType,
        errorMessage: failure.errorMessage,
        userMessage: LUMI_REPLY_FAILED_MESSAGE,
        httpStatus: 502,
        source: "provider",
        providerStatus: failure.status,
        logDetails: failure.logDetails,
      };
    }
    case "incomplete":
      return {
        errorType: "tool_loop_incomplete",
        errorMessage: `Tool loop stopped before a final reply (${end.reason}).`,
        userMessage: LUMI_REPLY_FAILED_MESSAGE,
        httpStatus: 502,
        source: "loop",
      };
    case "internal_error":
      return {
        errorType: "chat_stream_failed",
        errorMessage: "Chat stream failed unexpectedly.",
        userMessage: LUMI_REPLY_FAILED_MESSAGE,
        httpStatus: 500,
        source: "loop",
        logDetails: end.error,
      };
  }
}

/**
 * Log sayaçları. Arama sayısı yalnız web araması bu turda modele verildiyse yazılır (bayrak kapalıyken log satırı
 * bugünküyle aynı kalır; kolon migration 20261113180000 ile gelir).
 */
function loopCounters(loop: AssistantLoopResult, webSearch: WebSearchTurnPlan): AIToolLogCounters {
  const webSearchOffered = webSearch.status === "available" || loop.server.webSearchRequests > 0;
  return { ...loop.telemetry, ...(webSearchOffered ? { webSearchRequests: loop.server.webSearchRequests } : {}) };
}

/** Modele mesajlarda giden web araması durumu; bayrak kapalıyken hiç gönderilmez. */
function webSearchStatus(plan: WebSearchTurnPlan): WebSearchStatus | null {
  if (plan.status === "off") return null;
  if (plan.status === "available") return { available: true, maxSearches: plan.allowance.maxUses };
  return { available: false, reason: plan.reason };
}

/** Adımlar boyunca toplanan token kullanımı; hiç cevap gelmediyse log'a token yazılmaz (bugünkü sağlayıcı hatası gibi). */
function loopTokenUsage(loop: AssistantLoopResult) {
  return loop.lastMessage ? loop.usage : {};
}

/** Konsol (ham sağlayıcı yükü olmadan) ve Sentry: prompt, bağlam ve araç verisi hiçbir zaman eklenmez. */
function reportTurnFailure(failure: TurnFailure, loop: AssistantLoopResult, contextSignals: ContextSignals) {
  if (failure.source === "provider") {
    logAiChatError(`anthropic.${failure.errorType}`, failure.logDetails);
  } else if (failure.source === "reply") {
    logAiChatError(`anthropic.${failure.errorType}`, {
      stopReason: loop.lastMessage?.stopReason ?? null,
      model: loop.servedModel ?? CLAUDE_MODEL,
      messageId: loop.lastMessage?.id ?? null,
    });
  } else {
    logAiChatError(failure.errorType === "chat_stream_failed" ? "stream.unexpected" : failure.errorType, failure.logDetails ?? "");
  }

  if (failure.errorType !== "chat_stream_failed") {
    captureAIChatException({ errorType: failure.errorType, status: failure.providerStatus, ...contextSignals });
  }
}

/** Sağlayıcı ve araç döngüsü için hazırlanan tur: bağlam, tur durumu (takma adlar) ve araç dizisi. */
type PreparedTurn = {
  client: LoopClient;
  ctx: ToolContext;
  tools: Anthropic.Beta.BetaToolUnion[];
  messages: Anthropic.Beta.BetaMessageParam[];
  replyContext: ReplyContext;
  /** Web araması planı (bayrak, günlük hak, sayaç). `off` ise istek bugünküyle aynı. */
  webSearch: WebSearchTurnPlan;
  /** Modele giden talimatın sürümü (web talimatı yalnız bayrak açıkken eklenir). */
  promptVersion: string;
};

/**
 * Bağlam ve tur durumu hazırlanır. Tur durumu bağlamdan önce kurulur: bugünkü görevler takma adla (`t1`) verilir ve
 * araçlar aynı görevi aynı turda aynı adla görür. Araç dizisi (ve web araması planı) bağlamla paralel hazırlanır ve tur
 * boyunca sabittir: web araması verildiyse istemci araçlarının sonundadır.
 */
async function prepareTurn(job: ReplyJob, apiKey: string): Promise<PreparedTurn> {
  const now = new Date();
  // Kullanıcının kendi metinleri (modelin gördüğü pencereyle aynı): WhatsApp taslağının numara koruması bunlara bakar.
  const turn = createTurnState({
    tainted: hasUntrustedHistory(job.historyRows),
    userTexts: userAuthoredTexts(job.historyRows, job.message),
  });
  const ctx: ToolContext = { db: job.supabase, userId: job.userId, now, timeZone: TASK_TIME_ZONE, origin: "chat", turn };

  // App state, bellek ve eylem defteri ayrı builder'lardan gelir; biri düşerse diğerleri chat akışını bozmaz. Google
  // hesapları notu, takvim ve Google Görevler araçlarının tur okumasını kullanır: hesap listesi turda bir kez okunur.
  // Bellek belgesi de turda bir kez okunur (bağlam ve `update_memory`'nin sunulup sunulmadığı aynı okumayı paylaşır) ve
  // TAMAMI modele gider.
  const [aiContext, memoryState, actionLedger, clientTools, webSearch] = await Promise.all([
    buildUserAIContext({
      supabase: job.supabase,
      userId: job.userId,
      date: job.responseThread.threadDate,
      refs: turn.refs,
      now,
      googleAccounts: () => googleAccountsSnapshot(ctx),
    }),
    loadMemoryForTurn(ctx),
    buildActionLedger({ supabase: job.supabase, userId: job.userId, threadId: job.threadId, now }),
    toAnthropicTools(ctx, toolRegistry),
    planWebSearchTurn(job.supabase),
  ]);
  const memory = memorySignals(memoryState);
  const searchStatus = webSearchStatus(webSearch);
  const userContext = [
    buildUserAIContextMessage(aiContext),
    buildMemoryContextMessage(memoryState),
    ...(actionLedger && actionLedger.length > 0 ? [buildActionLedgerMessage(actionLedger)] : []),
    ...(searchStatus ? [buildWebSearchStatusMessage(searchStatus)] : []),
  ].join("\n\n");

  return {
    client: createClaudeClient(apiKey),
    ctx,
    tools: webSearch.status === "available" ? [...clientTools, webSearch.tool] : clientTools,
    webSearch,
    promptVersion: webSearch.status === "off" ? TODAY_ASSISTANT_PROMPT_VERSION : TODAY_ASSISTANT_WEB_PROMPT_VERSION,
    messages: toClaudeMessages(job.historyRows, job.message, userContext),
    replyContext: {
      signals: {
        memoryCount: memory.memoryCount,
        contextUnavailableCount: getContextUnavailableCount(aiContext, memory.unavailable),
        hasEnoughSignal: aiContext.contextMeta.hasEnoughSignal,
      },
      memoryContextUnavailable: memory.unavailable,
    },
  };
}

type TurnSink = {
  onText?: (text: string) => void;
  onToolStart?: (event: { id: string; label: string }) => void;
  onAction?: (action: ActionView) => void;
};

/** Araç döngüsü çalışır, sonuç kaydedilir ve loglanır (akışlı ve akışsız istek aynı yoldan geçer). */
async function runTurn(job: ReplyJob, prepared: PreparedTurn, sink: TurnSink = {}): Promise<ReplyOutcome> {
  const webSearchInstructions = prepared.webSearch.status !== "off";
  const loop = await runAssistantLoop({
    client: prepared.client,
    buildRequest: (input) =>
      buildTodayAssistantRequest(CLAUDE_MODEL, input.messages, {
        tools: input.tools,
        toolChoice: input.toolChoice,
        webSearchInstructions,
      }),
    messages: prepared.messages,
    ctx: prepared.ctx,
    anchors: { threadId: job.threadId, userMessageId: job.userMessageId },
    registry: toolRegistry,
    tools: prepared.tools,
    onText: sink.onText,
    onToolStart: sink.onToolStart,
    onAction: sink.onAction,
    onServerToolsRejected: () => {
      // İlk istek web aramasıyla 400 aldı (ör. Console > Settings > Capabilities'te web araması kapalı ya da
      // user_location reddedildi): tur aramasız sürer, bu sunucu örneğinde araç bir süre verilmez, uyarı Sentry'ye gider.
      suspendWebSearch();
      logAiChatError("anthropic.web_search_rejected", "Request with web_search returned 400; retried without it.");
      captureAIChatException({ errorType: "web_search_rejected", status: 400, ...prepared.replyContext.signals });
    },
  });

  // Arama ücreti cevap kaydedilemese de ödenir: sayaç kayıttan önce ve turun her sonucunda artar.
  if (loop.server.webSearchRequests > 0) {
    await recordWebSearchUsage(job.supabase, loop.server.webSearchRequests);
  }

  return finalizeTurn(job, prepared, loop);
}

/**
 * Döngü sonucunu kaydeder. Model cevabı geldiyse o (bütün adımların metni); gelmediyse ve turda yan etki yoksa bugünkü
 * hata yolu (kayıt yok, "Tekrar dene" yeniden üretir). Yan etki varsa (uygulanmış ya da bekleyen eylem) tur HER ZAMAN
 * kayıtlı bir asistan mesajıyla biter: deterministik kısa özet yazılır ve eylemler ona bağlanır; "Tekrar dene" hak
 * harcamadan kayıtlı cevabı döner, yazma iki kez yapılmaz.
 */
async function finalizeTurn(job: ReplyJob, prepared: PreparedTurn, loop: AssistantLoopResult): Promise<ReplyOutcome> {
  const { supabase, userId, threadId } = job;
  const { signals: contextSignals, memoryContextUnavailable } = prepared.replyContext;
  const servedModel = loop.servedModel || CLAUDE_MODEL;
  const tokenUsage = loopTokenUsage(loop);
  const counters = loopCounters(loop, prepared.webSearch);
  const failure = describeLoopFailure(loop.end);
  const sideEffects = hasSideEffects(loop.actions);
  const { promptVersion } = prepared;

  if (failure) {
    reportTurnFailure(failure, loop, contextSignals);

    if (!sideEffects) {
      // Başarısız log, cevapsız kalan mesajın "hâlâ yanıtlıyor" sayılmasını önler (isReplyInFlight).
      await createAIChatLog({
        supabase,
        userId,
        threadId,
        routeType: "provider_error",
        model: failure.source === "provider" ? CLAUDE_MODEL : servedModel,
        promptVersion,
        ...tokenUsage,
        latencyMs: getLatencyMs(job.startedAt),
        success: false,
        errorType: failure.errorType,
        errorMessage: failure.errorMessage,
        ...contextSignals,
        ...counters,
      });

      return { ok: false, error: failure.userMessage, status: failure.httpStatus };
    }
  }

  const reply =
    failure || loop.end.kind !== "completed"
      ? buildActionSummaryReply(loop.actions, { interrupted: loop.end.kind !== "completed" })
      : loop.end.text;
  // Kaynaklar yalnız model metni kaydediliyorsa (deterministik özet web metni taşımaz).
  const sources = !failure && loop.end.kind === "completed" ? loop.server.webSources : [];
  const { data: assistantMessage, error: assistantMessageError } = await insertAssistantMessage({
    supabase,
    threadId,
    userId,
    content: reply,
    model: servedModel,
    tokenCount: loop.lastMessage ? loop.usage.totalTokens : null,
    metadata: {
      source: "today",
      memoryContextUnavailable,
      memoryCount: contextSignals.memoryCount,
      ...(job.regenerated ? { regenerated: true } : {}),
      ...(loop.actions.length > 0 ? { toolActions: loop.actions.length } : {}),
      // Yalnız bu turda harici içerik okunduysa (takvim, web araması; devralınan kirlilik işaretlemez; bkz.
      // hasUntrustedHistory).
      ...(prepared.ctx.turn.externalRead ? { untrustedContext: true } : {}),
      ...(sources.length > 0 ? { webSources: sources } : {}),
      ...(failure ? { fallbackReply: failure.errorType } : {}),
    },
  });

  if (assistantMessageError) {
    logAiChatError("ai_messages.assistant_insert", assistantMessageError);
    captureAIChatException({
      errorType: "assistant_message_insert_failed",
      ...contextSignals,
    });
    await createAIChatLog({
      supabase,
      userId,
      threadId,
      routeType: "validation_error",
      model: servedModel,
      promptVersion,
      ...tokenUsage,
      latencyMs: getLatencyMs(job.startedAt),
      success: false,
      errorType: "assistant_message_insert_failed",
      errorMessage: "Assistant message insert failed.",
      ...contextSignals,
      ...counters,
    });

    return { ok: false, error: LUMI_REPLY_SAVE_FAILED_MESSAGE, status: 500 };
  }

  const messageId = (assistantMessage?.id as string | undefined) ?? null;
  let actions = loop.actions;

  // Eylemler cevaba bağlanır (önceki denemenin bağlanmamış eylemleri dahil) ve kartlar DB'deki güncel haliyle döner:
  // kullanıcı tur sürerken kartı onayladıysa o hali.
  if (messageId && job.userMessageId && (loop.actions.length > 0 || job.reusedUserMessage)) {
    const linked = await linkToolCalls(supabase, job.userMessageId, messageId);
    if (!linked.ok) logAiChatError("ai_tool_calls.link", linked.error.code);
    actions = (await readActionsForUserMessage(supabase, userId, job.userMessageId, new Date())) ?? loop.actions;
  }

  await createAIChatLog({
    supabase,
    userId,
    threadId,
    messageId,
    routeType: failure ? "provider_error" : "normal_chat",
    model: servedModel,
    promptVersion,
    ...tokenUsage,
    latencyMs: getLatencyMs(job.startedAt),
    success: !failure,
    ...(failure ? { errorType: failure.errorType, errorMessage: failure.errorMessage } : {}),
    ...contextSignals,
    ...counters,
  });

  return { ok: true, reply, messageId, actions, changed: changedDomains(actions), sources };
}

/** JSON ve `done` olayında kaynaklar: boşsa hiç gönderilmez. */
function sourceFields(sources: WebSource[] | undefined) {
  return sources && sources.length > 0 ? { sources } : {};
}

/**
 * Sohbet kaydedildikten sonraki JSON hataları sohbeti de taşır: yeni sohbette istemci açılan sohbeti öğrenir, "Tekrar dene"
 * aynı sohbete gider (ikinci bir sohbet ve kopya mesaj oluşmaz).
 */
function threadErrorResponse(job: Pick<ReplyJob, "threadId" | "responseThread">, message: string, status: number) {
  return errorResponse(message, status, { threadId: job.threadId, thread: job.responseThread });
}

async function logMissingProviderConfig(job: ReplyJob) {
  logAiChatError("missing ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY is not configured.");
  await createAIChatLog({
    supabase: job.supabase,
    userId: job.userId,
    threadId: job.threadId,
    routeType: "provider_error",
    model: CLAUDE_MODEL,
    promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
    latencyMs: getLatencyMs(job.startedAt),
    success: false,
    errorType: "missing_provider_config",
    errorMessage: "AI provider is not configured.",
  });
}

const SSE_HEADERS = {
  "Content-Type": `${CHAT_SSE_CONTENT_TYPE}; charset=utf-8`,
  "Cache-Control": "no-cache, no-transform",
  // Ters vekil (nginx vb.) akışı tamponlamasın.
  "X-Accel-Buffering": "no",
};

/**
 * Akış, kullanıcı mesajı kaydedilip kota tüketilir tüketilmez açılır (`start`): istemci isteğin kabul edildiğini ve sohbeti
 * hemen öğrenir. Bağlam, sağlayıcı bağlantısı ve cevap akışın içinde gelir: `delta`, araç başlarken `tool_start`, her
 * eylem kartı için `action`, sonda `done` (kartlar ve değişen ekranlarla) ya da `error` (`status`: 500 yapılandırma,
 * 502 sağlayıcı, 422 red). İstemci ayrılınca yazma durur; araç döngüsü ve kayıt arka planda sürer.
 */
function streamReply(job: ReplyJob, apiKey: string | null) {
  const encoder = new TextEncoder();
  // Akışın denetleyicisi start() içinde atanır (tip daraltması null'da kalmasın diye `as`).
  let controllerRef = null as ReadableStreamDefaultController<Uint8Array> | null;
  let open = true;

  const write = (chunk: string) => {
    if (!open || !controllerRef) return;
    try {
      controllerRef.enqueue(encoder.encode(chunk));
    } catch {
      open = false;
    }
  };
  const send = <Name extends ChatStreamEventName>(event: Name, data: ChatStreamEventMap[Name]) =>
    write(encodeSseEvent(event, data));
  const detach = () => {
    open = false;
  };

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
      send("start", { threadId: job.threadId, thread: job.responseThread, usage: job.usage });
    },
    cancel() {
      detach();
    },
  });

  job.request.signal?.addEventListener("abort", detach, { once: true });

  const keepAlive = setInterval(() => write(SSE_KEEPALIVE), SSE_KEEPALIVE_MS);
  const work = (async () => {
    try {
      if (!apiKey) {
        await logMissingProviderConfig(job);
        send("error", { error: LUMI_UNAVAILABLE_MESSAGE, status: 500 });
        return;
      }

      const prepared = await prepareTurn(job, apiKey);
      const outcome = await runTurn(job, prepared, {
        onText: (text) => send("delta", { text }),
        onToolStart: (event) => send("tool_start", event),
        onAction: (action) => send("action", { action }),
      });

      if (outcome.ok) {
        send("done", {
          reply: outcome.reply,
          threadId: job.threadId,
          thread: job.responseThread,
          messageId: outcome.messageId,
          usage: job.usage,
          ...actionFields(outcome.actions, outcome.changed),
          ...sourceFields(outcome.sources),
        });
      } else {
        send("error", { error: outcome.error, status: outcome.status });
      }
    } catch (unexpectedError) {
      logAiChatError("stream.unexpected", unexpectedError);
      // Başarısız log, cevapsız kalan mesajın "hâlâ yanıtlıyor" sayılmasını önler (isReplyInFlight).
      await createAIChatLog({
        supabase: job.supabase,
        userId: job.userId,
        threadId: job.threadId,
        routeType: "provider_error",
        model: CLAUDE_MODEL,
        promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
        latencyMs: getLatencyMs(job.startedAt),
        success: false,
        errorType: "chat_stream_failed",
        errorMessage: "Chat stream failed unexpectedly.",
      });
      send("error", { error: LUMI_REPLY_FAILED_MESSAGE, status: 500 });
    } finally {
      clearInterval(keepAlive);
      job.request.signal?.removeEventListener("abort", detach);
      if (open && controllerRef) {
        open = false;
        try {
          controllerRef.close();
        } catch {
          // Akış zaten kapanmış.
        }
      }
    }
  })();

  keepAliveUntil(work);

  return new Response(body, { headers: SSE_HEADERS });
}

/** Claude cevabı: akış isteyen istemciye SSE, diğerlerine tek JSON. Kayıt ve log iki yolda aynıdır. */
async function answerWithClaude(job: ReplyJob): Promise<Response> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim() || null;

  if (job.stream) {
    return streamReply(job, apiKey);
  }

  if (!apiKey) {
    await logMissingProviderConfig(job);
    return threadErrorResponse(job, LUMI_UNAVAILABLE_MESSAGE, 500);
  }

  const prepared = await prepareTurn(job, apiKey);
  const outcome = await runTurn(job, prepared);

  if (!outcome.ok) {
    return threadErrorResponse(job, outcome.error, outcome.status);
  }

  return NextResponse.json({
    reply: outcome.reply,
    threadId: job.threadId,
    thread: job.responseThread,
    messageId: outcome.messageId,
    usage: job.usage,
    ...actionFields(outcome.actions, outcome.changed),
    ...sourceFields(outcome.sources),
  });
}

/** Cevapsız son kullanıcı mesajından sonra yazılmış başarısız log varsa cevap gelmeyecektir (sağlayıcı hatası, red). */
async function readLastReplyFailure(supabase: AiSupabaseClient, userId: string, threadId: string, since: string) {
  const { data, error } = await supabase
    .from("ai_logs")
    .select("success,error_type,created_at")
    .eq("user_id", userId)
    .eq("thread_id", threadId)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1);

  const log = ((data ?? []) as { success: boolean; error_type: string | null }[])[0];

  if (error || !log || log.success) {
    return null;
  }

  return { retryable: log.error_type !== "provider_refusal" };
}

/**
 * Son satır cevapsız ve yeni bir kullanıcı mesajıysa ve ondan sonra başarısız log yoksa cevabı hâlâ üretiliyordur (istemci
 * "Durdur"a bastı ya da sayfadan çıktı; sunucu cevabı tamamlıyor). Bu durumda yeni istek ikinci bir cevap ve ikinci bir
 * hak harcar, sırayı da bozar (user1, user2, a1, a2).
 */
async function isReplyInFlight(supabase: AiSupabaseClient, userId: string, threadId: string, latestRow: AiMessageRow | undefined) {
  if (latestRow?.role !== "user") {
    return false;
  }

  const age = Date.now() - Date.parse(latestRow.created_at);

  if (!Number.isFinite(age) || age >= REPLY_IN_FLIGHT_WINDOW_MS) {
    return false;
  }

  return (await readLastReplyFailure(supabase, userId, threadId, latestRow.created_at)) === null;
}

/** 409 + `code: "reply_in_progress"`: kota tüketilmez, mesaj yazılmaz; istemci cevabı geçmişten bekler. */
function replyInProgressResponse(thread: ChatThreadSummary) {
  return errorResponse(REPLY_IN_PROGRESS_MESSAGE, 409, { code: "reply_in_progress", threadId: thread.id, thread });
}

export async function GET(request: Request) {
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const url = new URL(request.url);
  const requestedDate = getThreadDateKey(url.searchParams.get("date"));
  const requestedThreadId = cleanThreadId(url.searchParams.get("threadId"));
  const { threads, error: threadsReadError } = await listRecentChatThreads(supabase, user.id);

  if (threadsReadError) {
    logAiChatError("ai_threads.list", threadsReadError);
    return errorResponse("Sohbet listesi okunamadı.", 500);
  }

  const activeThreadResult = requestedThreadId
    ? await readChatThread(supabase, user.id, requestedThreadId)
    : await readLatestChatThreadForDate(supabase, user.id, requestedDate);

  if (activeThreadResult.error) {
    logAiChatError("ai_threads.active_read", activeThreadResult.error);
    return errorResponse("Sohbet okunamadı.", 500);
  }

  if (!activeThreadResult.thread) {
    return NextResponse.json({
      threadId: null,
      selectedDate: requestedDate,
      threads,
      messages: [],
    });
  }

  const { messages, error: messagesReadError } = await readThreadChatHistoryMessages(supabase, user.id, activeThreadResult.thread.id);

  if (messagesReadError) {
    logAiChatError("ai_messages.history_read", messagesReadError);
    return errorResponse(HISTORY_READ_FAILED_MESSAGE, 500);
  }

  const historyRows = messages ?? [];
  const lastRow = historyRows.at(-1);
  const [replyFailure, toolCalls] = await Promise.all([
    lastRow?.role === "user"
      ? readLastReplyFailure(supabase, user.id, activeThreadResult.thread.id, lastRow.created_at)
      : Promise.resolve(null),
    historyRows.length > 0 ? listToolCallsForThread(supabase, user.id, activeThreadResult.thread.id) : null,
  ]);

  // Kartlar okunamazsa geçmiş kartsız döner (sohbet yine okunur); "Yeniden yanıtla"yı sunucu ayrıca reddeder.
  if (toolCalls && !toolCalls.ok) logAiChatError("ai_tool_calls.history_read", toolCalls.error.code);
  const actionsByMessage =
    toolCalls?.ok && toolCalls.value.length > 0 ? groupActionsByAssistantMessage(historyRows, toolCalls.value, new Date()) : undefined;

  return NextResponse.json({
    threadId: activeThreadResult.thread.id,
    selectedDate: activeThreadResult.thread.threadDate,
    threads,
    messages: mapChatHistoryMessages(historyRows, actionsByMessage),
    ...(replyFailure ? { replyFailure } : {}),
  });
}

/** "Yeniden yanıtla": son kullanıcı mesajına yeni cevap. Mesaj yeniden kaydedilmez; kota tüketilir. */
async function regenerateReply({
  supabase,
  userId,
  requestedThreadId,
  expectedMessage,
  startedAt,
  stream,
  request,
}: {
  supabase: AiSupabaseClient;
  userId: string;
  requestedThreadId: string | null;
  expectedMessage: string;
  startedAt: number;
  stream: boolean;
  request: Request;
}) {
  if (!requestedThreadId) {
    return errorResponse("Yeniden yanıtlanacak sohbet seçilmedi.", 400);
  }

  const activeThread = await resolveChatThreadForWrite({
    supabase,
    userId,
    requestedThreadId,
    requestedDate: getThreadDateKey(null),
  });

  if (!activeThread.thread) {
    await logThreadSetupFailure(supabase, userId, startedAt);
    return errorResponse(activeThread.error ?? "Sohbet okunamadı.", activeThread.status);
  }

  const thread = activeThread.thread;
  const historyError = () => threadErrorResponse({ threadId: thread.id, responseThread: thread }, HISTORY_READ_FAILED_MESSAGE, 500);
  const { data: latestRows, error: latestError } = await supabase
    .from("ai_messages")
    .select("id,role,content,created_at")
    .eq("user_id", userId)
    .eq("thread_id", thread.id)
    .order("created_at", { ascending: false })
    .limit(1);

  if (latestError) {
    await logHistoryReadFailure(supabase, userId, thread.id, startedAt, latestError);
    return historyError();
  }

  const latestRow = ((latestRows ?? []) as AiMessageRow[])[0];

  // Durdurulan cevap sunucuda sürüyorsa yenisi istenmez (iki cevap, iki hak).
  if (await isReplyInFlight(supabase, userId, thread.id, latestRow)) {
    return replyInProgressResponse(thread);
  }

  let lastUserMessage = latestRow?.role === "user" ? latestRow : undefined;

  if (!lastUserMessage) {
    const { data: lastUserRows, error: lastUserError } = await supabase
      .from("ai_messages")
      .select("id,role,content,created_at")
      .eq("user_id", userId)
      .eq("thread_id", thread.id)
      .eq("role", "user")
      .order("created_at", { ascending: false })
      .limit(1);

    if (lastUserError) {
      await logHistoryReadFailure(supabase, userId, thread.id, startedAt, lastUserError);
      return historyError();
    }

    lastUserMessage = ((lastUserRows ?? []) as AiMessageRow[])[0];
  }

  if (!lastUserMessage) {
    return errorResponse("Yeniden yanıtlanacak mesaj bulunamadı.", 400);
  }

  // İstemcinin gördüğü son mesaj sunucudakiyle aynı değilse (başka sekmede yazıldı) yanlış mesaja hak harcanmaz.
  if (expectedMessage && expectedMessage !== lastUserMessage.content) {
    return errorResponse("Sohbet bu arada değişti. Sayfayı yenileyip tekrar dene.", 409);
  }

  if (isExplicitMemoryCommand(lastUserMessage.content)) {
    return errorResponse("Bu mesaj yeniden yanıtlanamaz.", 400);
  }

  // Eylem içeren cevap yeniden yanıtlanamaz: yeni cevap aynı mesaja başka bir yazma yapabilir, eski kartlar asılı kalır.
  if (lastUserMessage.id) {
    const { hasActions, error: actionsError } = await userMessageHasActions(supabase, userId, lastUserMessage.id);

    if (actionsError) {
      await logHistoryReadFailure(supabase, userId, thread.id, startedAt, actionsError);
      return historyError();
    }

    if (hasActions) {
      return errorResponse("Bu mesaj yeniden yanıtlanamaz.", 400);
    }
  }

  const { data: earlierMessages, error: earlierError } = await supabase
    .from("ai_messages")
    .select("id,role,content,created_at,metadata")
    .eq("user_id", userId)
    .eq("thread_id", thread.id)
    .lt("created_at", lastUserMessage.created_at)
    .order("created_at", { ascending: false })
    .limit(MAX_CONTEXT_MESSAGES);

  if (earlierError) {
    await logHistoryReadFailure(supabase, userId, thread.id, startedAt, earlierError);
    return historyError();
  }

  const consumed = await consumeChatUsage(supabase, userId, thread, startedAt);

  if (consumed.response) {
    return consumed.response;
  }

  return answerWithClaude({
    supabase,
    userId,
    threadId: thread.id,
    responseThread: thread,
    message: lastUserMessage.content,
    userMessageId: lastUserMessage.id ?? null,
    reusedUserMessage: false,
    historyRows: ((earlierMessages ?? []) as AiMessageRow[]).reverse(),
    startedAt,
    usage: consumed.usage,
    regenerated: true,
    stream,
    request,
  });
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  // Çerezli oturumla veri yazabilen uç nokta (asistan araçları): CSRF'e karşı istek uygulamanın kendi kökeninden gelmeli.
  // Oturumdan sonra (/api/ai/actions ile aynı sıra), gövde, kota, mesaj kaydı ve sağlayıcıdan önce: 403 `{ error }`.
  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const body = await request.json().catch(() => null);
  const mode = readChatMode(body?.mode);
  const message = cleanUserMessage(body?.message);
  const requestedThreadId = cleanThreadId(body?.threadId);
  const stream = acceptsEventStream(request);

  if (mode === "regenerate") {
    return regenerateReply({
      supabase,
      userId: user.id,
      requestedThreadId,
      expectedMessage: message,
      startedAt,
      stream,
      request,
    });
  }

  if (!message) {
    return errorResponse("Mesaj boş olamaz.", 400);
  }

  const requestedDate = getThreadDateKey(body?.date);
  const isMemoryCommand = isExplicitMemoryCommand(message);
  let usage: ChatUsageSummary | null = null;
  let usageConsumed = false;

  // Yeni sohbet: kota sohbet açılmadan tüketilir; limit doluysa boş sohbet kaydı kalmaz.
  if (!requestedThreadId && !isMemoryCommand) {
    const consumed = await consumeChatUsage(supabase, user.id, null, startedAt);

    if (consumed.response) {
      return consumed.response;
    }

    usage = consumed.usage;
    usageConsumed = true;
  }

  const activeThread = await resolveChatThreadForWrite({
    supabase,
    userId: user.id,
    requestedThreadId,
    requestedDate,
  });

  if (!activeThread.thread) {
    await logThreadSetupFailure(supabase, user.id, startedAt);
    return errorResponse(activeThread.error ?? "Sohbet başlatılamadı.", activeThread.status);
  }

  const thread = activeThread.thread;
  const threadId = thread.id;

  const { data: previousMessages, error: messagesReadError } = await supabase
    .from("ai_messages")
    .select("id,role,content,created_at,metadata")
    .eq("user_id", user.id)
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .limit(MAX_CONTEXT_MESSAGES);

  if (messagesReadError) {
    await logHistoryReadFailure(supabase, user.id, threadId, startedAt, messagesReadError);
    // Yeni sohbet bu istekte açıldıysa istemci onu öğrenir: "Tekrar dene" ikinci bir sohbet açmaz.
    return threadErrorResponse({ threadId, responseThread: thread }, HISTORY_READ_FAILED_MESSAGE, 500);
  }

  const previousRows = (previousMessages ?? []) as AiMessageRow[];
  const [latestRow, rowBeforeLatest] = previousRows;

  // Önceki mesajın cevabı hâlâ üretiliyorsa (istemci "Durdur"a bastı ya da sayfadan çıktı) yeni mesaj, "Tekrar dene" ve
  // bellek komutu beklemeli: aksi halde iki cevap ve iki hak harcanır, sıra bozulur.
  if (await isReplyInFlight(supabase, user.id, threadId, latestRow)) {
    return replyInProgressResponse(thread);
  }

  const retrying = mode === "retry";
  // "Tekrar dene": son satır aynı metinli kullanıcı mesajıysa (kaydedildi ama cevap gelmedi) yeniden kaydedilmez.
  const reuseSavedMessage = retrying && latestRow?.role === "user" && latestRow.content === message;

  // "Tekrar dene": mesaj kaydedilmiş ve cevabı bu arada tamamlanmışsa (istemci akıştan ayrılmıştı) aynı cevap döner;
  // sağlayıcı çağrılmaz, kota tüketilmez, mesaj ve bellek komutu yeniden çalışmaz.
  if (retrying && latestRow?.role === "assistant" && rowBeforeLatest?.role === "user" && rowBeforeLatest.content === message) {
    const memoryAction = getMemoryActionFromMetadata(latestRow.metadata);
    const memoryReply = isMemoryCommand || isMemoryCommandReply(latestRow.metadata) || memoryAction !== null;
    // Cevabın eylem kartları da döner (istemci tur bitmeden ayrılmıştı; bellek komutunun "Bellek güncellendi" kartı
    // dahil); yazma yeniden yapılmaz.
    const actions = rowBeforeLatest.id
      ? ((await readActionsForUserMessage(supabase, user.id, rowBeforeLatest.id, new Date())) ?? [])
      : [];

    return NextResponse.json({
      reply: latestRow.content,
      threadId,
      thread,
      messageId: latestRow.id ?? null,
      alreadyAnswered: true,
      ...(memoryReply ? { memoryReply: true } : {}),
      ...(memoryAction ? { memoryAction } : {}),
      ...actionFields(actions, changedDomains(actions)),
      ...sourceFields(webSourcesFromMetadata(latestRow.metadata)),
    });
  }

  const historyRows = reuseSavedMessage ? previousRows.slice(1) : previousRows;
  const isFirstUserMessageInThread = !historyRows.some((row) => row.role === "user");
  const responseThread =
    isFirstUserMessageInThread && isDefaultThreadTitle(thread.title)
      ? {
          ...thread,
          title: createThreadTitleFromMessage(message),
        }
      : thread;

  if (!isMemoryCommand && !usageConsumed) {
    const consumed = await consumeChatUsage(supabase, user.id, responseThread, startedAt);

    if (consumed.response) {
      return consumed.response;
    }

    usage = consumed.usage;
  }

  // Kayıtlı kullanıcı mesajının id'si turun eylemlerinin çapasıdır ("Tekrar dene" aynı mesaja aynı yazmayı yapmaz).
  let userMessageId: string | null = reuseSavedMessage ? (latestRow?.id ?? null) : null;

  if (!reuseSavedMessage) {
    const { data: userMessageRow, error: userMessageError } = await supabase
      .from("ai_messages")
      .insert({
        thread_id: threadId,
        user_id: user.id,
        role: "user",
        content: message,
        model: CLAUDE_MODEL,
        metadata: { source: "today" },
      })
      .select("id")
      .single();

    userMessageId = (userMessageRow?.id as string | undefined) ?? null;

    if (userMessageError) {
      logAiChatError("ai_messages.user_insert", userMessageError);
      await createAIChatLog({
        supabase,
        userId: user.id,
        threadId,
        routeType: "validation_error",
        promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
        latencyMs: getLatencyMs(startedAt),
        success: false,
        errorType: "user_message_insert_failed",
        errorMessage: "User message insert failed.",
      });

      return threadErrorResponse({ threadId, responseThread }, "Mesajın kaydedilemedi. Tekrar dene.", 500);
    }
  }

  // Açık bellek komutları sohbet modeline gitmez ve günlük hak harcamaz; bellek revizyonundan geçer (sohbet aracıyla aynı
  // yol: korumalar, sürüm, "Bellek güncellendi" kartı ve geri al). Cevap deterministik ya da revizyonun özetidir.
  const memoryCommandResult = await handleExplicitMemoryCommand({
    supabase,
    userId: user.id,
    message,
    threadId,
    userMessageId,
  });

  if (memoryCommandResult.handled) {
    const { data: memoryAssistantMessage, error: memoryAssistantMessageError } = await insertAssistantMessage({
      supabase,
      threadId,
      userId: user.id,
      content: memoryCommandResult.reply,
      metadata: {
        source: "today",
        memoryCommandStatus: memoryCommandResult.status,
        ...(memoryCommandResult.action ? { toolActions: 1 } : {}),
      },
    });

    if (memoryAssistantMessageError) {
      logAiChatError("ai_messages.memory_assistant_insert", memoryAssistantMessageError);
      captureAIChatException({
        errorType: "memory_assistant_message_insert_failed",
      });
      await createAIChatLog({
        supabase,
        userId: user.id,
        threadId,
        routeType: "validation_error",
        promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
        latencyMs: getLatencyMs(startedAt),
        success: false,
        errorType: "memory_assistant_message_insert_failed",
        errorMessage: "Memory assistant message insert failed.",
      });

      return threadErrorResponse({ threadId, responseThread }, LUMI_REPLY_SAVE_FAILED_MESSAGE, 500);
    }

    const memoryMessageId = (memoryAssistantMessage?.id as string | undefined) ?? null;
    let memoryActions = memoryCommandResult.action ? [memoryCommandResult.action] : [];
    // Kart cevaba bağlanır (geçmişte cevabın altında yeniden çizilir) ve güncel haliyle döner.
    if (memoryMessageId && userMessageId && memoryActions.length > 0) {
      const linked = await linkToolCalls(supabase, userMessageId, memoryMessageId);
      if (!linked.ok) logAiChatError("ai_tool_calls.link", linked.error.code);
      memoryActions = (await readActionsForUserMessage(supabase, user.id, userMessageId, new Date())) ?? memoryActions;
    }

    await createAIChatLog({
      supabase,
      userId: user.id,
      threadId,
      messageId: memoryMessageId,
      routeType: memoryCommandResult.routeType,
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      latencyMs: getLatencyMs(startedAt),
      success: memoryCommandResult.status !== "failed",
      errorType: memoryCommandResult.status === "failed" ? "memory_command_failed" : null,
      errorMessage: memoryCommandResult.status === "failed" ? "Memory command failed." : null,
    });

    return NextResponse.json({
      reply: memoryCommandResult.reply,
      threadId,
      thread: responseThread,
      messageId: memoryMessageId,
      memoryReply: true,
      ...actionFields(memoryActions, memoryCommandResult.changed ? (["memory"] as ToolDomain[]) : []),
    });
  }

  return answerWithClaude({
    supabase,
    userId: user.id,
    threadId,
    responseThread,
    message,
    userMessageId,
    reusedUserMessage: reuseSavedMessage,
    historyRows: [...historyRows].reverse(),
    startedAt,
    usage,
    regenerated: false,
    stream,
    request,
  });
}
