import { NextResponse, after } from "next/server";
import type Anthropic from "@anthropic-ai/sdk";
import * as Sentry from "@sentry/nextjs";
import type { Json } from "@lumimate/shared";
import { createAIChatLog } from "@/lib/ai/ai-logger";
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
import { buildUserAIContext } from "@/lib/ai/context-builder";
import { buildUserMemoryContext } from "@/lib/ai/memory-builder";
import { handleExplicitMemoryCommand, isExplicitMemoryCommand } from "@/lib/ai/memory-service";
import {
  type AiMessageRow,
  LUMI_REPLY_FAILED_MESSAGE,
  MAX_USER_MESSAGE_LENGTH,
  TODAY_ASSISTANT_PROMPT_VERSION,
  buildTodayAssistantRequest,
  buildUserAIContextMessage,
  buildUserMemoryContextMessage,
  createClaudeClient,
  describeProviderError,
  describeReplyFailure,
  resolveAssistantReply,
  toClaudeMessages,
  toTokenUsage,
} from "@/lib/ai/today-assistant";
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

const CLAUDE_MODEL = process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5";
// Akış + düşünme + istemci ayrıldıktan sonra `after()` ile tamamlanan kayıt: sağlayıcı isteği 60 sn zaman aşımı ve bir
// yeniden denemeyle ~2 dk sürebilir. Vercel Fluid'de (Hobby dahil) üst sınır ve projenin varsayılanı 300 sn.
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
 * akıştan ayrılsa da sunucu cevabı tamamlar. Sağlayıcı isteği 60 sn zaman aşımı ve bir yeniden denemeyle sürebilir.
 */
const REPLY_IN_FLIGHT_WINDOW_MS = 150_000;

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
  /** Mesajdan önceki geçmiş, eskiden yeniye. */
  historyRows: AiMessageRow[];
  startedAt: number;
  usage: ChatUsageSummary | null;
  regenerated: boolean;
  stream: boolean;
  request: Request;
};

type ReplyOutcome = { ok: true; reply: string; messageId: string | null } | { ok: false; error: string; status: number };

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

function mapChatHistoryMessages(messages: ChatHistoryMessageRow[]) {
  return messages.flatMap((message, index) => {
    // "Yeniden yanıtla" eski cevabın ardına yenisini yazar (metadata.regenerated): eski cevap gösterilmez.
    const next = messages[index + 1];
    if (message.role === "assistant" && next?.role === "assistant" && isRegeneratedReply(next.metadata)) {
      return [];
    }

    const memoryAction = getMemoryActionFromMetadata(message.metadata) ?? getMemoryActionFallback(message, messages[index - 1] ?? null);
    const memoryReply = message.role === "assistant" && (isMemoryCommandReply(message.metadata) || memoryAction !== null);

    return [
      {
        id: message.id,
        role: message.role,
        content: message.content,
        createdAt: message.created_at,
        memoryAction,
        ...(memoryReply ? { memoryReply: true } : {}),
      },
    ];
  });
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

function getContextUnavailableCount(
  aiContext: Awaited<ReturnType<typeof buildUserAIContext>>,
  memoryContext: Awaited<ReturnType<typeof buildUserMemoryContext>>,
) {
  return aiContext.unavailableSections.length + (memoryContext.unavailable ? 1 : 0);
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

async function recordProviderFailure(job: ReplyJob, providerError: unknown, contextSignals: ContextSignals) {
  const failure = describeProviderError(providerError);

  logAiChatError(`anthropic.${failure.errorType}`, failure.logDetails);
  captureAIChatException({
    errorType: failure.errorType,
    status: failure.status,
    ...contextSignals,
  });
  await createAIChatLog({
    supabase: job.supabase,
    userId: job.userId,
    threadId: job.threadId,
    routeType: "provider_error",
    model: CLAUDE_MODEL,
    promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
    latencyMs: getLatencyMs(job.startedAt),
    success: false,
    errorType: failure.errorType,
    errorMessage: failure.errorMessage,
    ...contextSignals,
  });
}

/** Tamamlanan sağlayıcı cevabını doğrular, kaydeder ve loglar (akışlı ve akışsız istek aynı yoldan geçer). */
async function completeReply(
  job: ReplyJob,
  claudeResponse: Anthropic.Beta.BetaMessage,
  { signals: contextSignals, memoryContextUnavailable }: ReplyContext,
): Promise<ReplyOutcome> {
  const { supabase, userId, threadId } = job;
  const servedModel = claudeResponse.model || CLAUDE_MODEL;
  const tokenUsage = toTokenUsage(claudeResponse.usage);
  const assistantReply = resolveAssistantReply(claudeResponse);

  if (assistantReply.status !== "ok") {
    const failure = describeReplyFailure(assistantReply);

    logAiChatError(`anthropic.${failure.errorType}`, {
      stopReason: claudeResponse.stop_reason,
      model: servedModel,
      messageId: claudeResponse.id,
    });
    captureAIChatException({
      errorType: failure.errorType,
      ...contextSignals,
    });
    await createAIChatLog({
      supabase,
      userId,
      threadId,
      routeType: "provider_error",
      model: servedModel,
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      ...tokenUsage,
      latencyMs: getLatencyMs(job.startedAt),
      success: false,
      errorType: failure.errorType,
      errorMessage: failure.errorMessage,
      ...contextSignals,
    });

    return { ok: false, error: failure.userMessage, status: failure.httpStatus };
  }

  const reply = assistantReply.text;
  const { data: assistantMessage, error: assistantMessageError } = await insertAssistantMessage({
    supabase,
    threadId,
    userId,
    content: reply,
    model: servedModel,
    tokenCount: tokenUsage.totalTokens,
    metadata: {
      source: "today",
      memoryContextUnavailable,
      memoryCount: contextSignals.memoryCount,
      ...(job.regenerated ? { regenerated: true } : {}),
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
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      ...tokenUsage,
      latencyMs: getLatencyMs(job.startedAt),
      success: false,
      errorType: "assistant_message_insert_failed",
      errorMessage: "Assistant message insert failed.",
      ...contextSignals,
    });

    return { ok: false, error: LUMI_REPLY_SAVE_FAILED_MESSAGE, status: 500 };
  }

  const messageId = (assistantMessage?.id as string | undefined) ?? null;

  await createAIChatLog({
    supabase,
    userId,
    threadId,
    messageId,
    routeType: "normal_chat",
    model: servedModel,
    promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
    ...tokenUsage,
    latencyMs: getLatencyMs(job.startedAt),
    success: true,
    ...contextSignals,
  });

  return { ok: true, reply, messageId };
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

/** Bağlam hazırlanır ve Claude akışı başlatılır. `onText` yalnız text block parçalarını alır (thinking gitmez). */
async function startProviderStream(job: ReplyJob, apiKey: string, onText?: (text: string) => void) {
  // App state ve memory ayrı builder'lardan gelir; biri düşerse diğeri chat akışını bozmaz.
  const [aiContext, memoryContext] = await Promise.all([
    buildUserAIContext({
      supabase: job.supabase,
      userId: job.userId,
      date: job.responseThread.threadDate,
    }),
    buildUserMemoryContext({
      supabase: job.supabase,
      userId: job.userId,
      latestMessage: job.message,
    }),
  ]);
  const userContext = [buildUserAIContextMessage(aiContext), buildUserMemoryContextMessage(memoryContext)].join("\n\n");
  const claudeMessages = toClaudeMessages(job.historyRows, job.message, userContext);
  const replyContext: ReplyContext = {
    signals: {
      memoryCount: memoryContext.memories.length,
      contextUnavailableCount: getContextUnavailableCount(aiContext, memoryContext),
      hasEnoughSignal: aiContext.contextMeta.hasEnoughSignal,
    },
    memoryContextUnavailable: memoryContext.unavailable,
  };

  const providerStream = createClaudeClient(apiKey).beta.messages.stream(
    buildTodayAssistantRequest(CLAUDE_MODEL, claudeMessages),
  );
  const finalMessage = providerStream.finalMessage() as Promise<Anthropic.Beta.BetaMessage>;
  // Hata çağıranda (bağlanırken ya da akış sonunda) ele alınır; erken reddedilen söz sahipsiz kalmasın.
  finalMessage.catch(() => undefined);

  if (onText) {
    providerStream.on("text", (text) => {
      if (text) onText(text);
    });
  }

  return { providerStream, finalMessage, replyContext };
}

const SSE_HEADERS = {
  "Content-Type": `${CHAT_SSE_CONTENT_TYPE}; charset=utf-8`,
  "Cache-Control": "no-cache, no-transform",
  // Ters vekil (nginx vb.) akışı tamponlamasın.
  "X-Accel-Buffering": "no",
};

/**
 * Akış, kullanıcı mesajı kaydedilip kota tüketilir tüketilmez açılır (`start`): istemci isteğin kabul edildiğini ve sohbeti
 * hemen öğrenir. Bağlam, sağlayıcı bağlantısı ve cevap akışın içinde gelir; bu aşamadaki hatalar `error` olayıdır
 * (`status`: 500 yapılandırma, 502 sağlayıcı, 422 red). İstemci ayrılınca yazma durur, sağlayıcı akışı ve kayıt sürer.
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

      const { providerStream, finalMessage, replyContext } = await startProviderStream(job, apiKey, (text) =>
        send("delta", { text }),
      );
      let claudeResponse: Anthropic.Beta.BetaMessage;

      try {
        await providerStream.withResponse();
        claudeResponse = await finalMessage;
      } catch (providerError) {
        await recordProviderFailure(job, providerError, replyContext.signals);
        send("error", { error: LUMI_REPLY_FAILED_MESSAGE, status: 502 });
        return;
      }

      const outcome = await completeReply(job, claudeResponse, replyContext);

      if (outcome.ok) {
        send("done", {
          reply: outcome.reply,
          threadId: job.threadId,
          thread: job.responseThread,
          messageId: outcome.messageId,
          usage: job.usage,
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

  const { providerStream, finalMessage, replyContext } = await startProviderStream(job, apiKey);
  let claudeResponse: Anthropic.Beta.BetaMessage;

  try {
    await providerStream.withResponse();
    claudeResponse = await finalMessage;
  } catch (providerError) {
    await recordProviderFailure(job, providerError, replyContext.signals);
    return threadErrorResponse(job, LUMI_REPLY_FAILED_MESSAGE, 502);
  }

  const outcome = await completeReply(job, claudeResponse, replyContext);

  if (!outcome.ok) {
    return threadErrorResponse(job, outcome.error, outcome.status);
  }

  return NextResponse.json({
    reply: outcome.reply,
    threadId: job.threadId,
    thread: job.responseThread,
    messageId: outcome.messageId,
    usage: job.usage,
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
  const replyFailure =
    lastRow?.role === "user"
      ? await readLastReplyFailure(supabase, user.id, activeThreadResult.thread.id, lastRow.created_at)
      : null;

  return NextResponse.json({
    threadId: activeThreadResult.thread.id,
    selectedDate: activeThreadResult.thread.threadDate,
    threads,
    messages: mapChatHistoryMessages(historyRows),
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
  const body = await request.json().catch(() => null);
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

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

    return NextResponse.json({
      reply: latestRow.content,
      threadId,
      thread,
      messageId: latestRow.id ?? null,
      alreadyAnswered: true,
      ...(memoryReply ? { memoryReply: true } : {}),
      ...(memoryAction ? { memoryAction } : {}),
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

  if (!reuseSavedMessage) {
    const { error: userMessageError } = await supabase.from("ai_messages").insert({
      thread_id: threadId,
      user_id: user.id,
      role: "user",
      content: message,
      model: CLAUDE_MODEL,
      metadata: { source: "today" },
    });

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

  // Explicit memory komutları AI sağlayıcısına gitmez; DB işlemi başarılıysa deterministic cevap döner.
  const memoryCommandResult = await handleExplicitMemoryCommand({
    supabase,
    userId: user.id,
    message,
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
        memoryAction:
          memoryCommandResult.status === "completed"
            ? {
                routeType: memoryCommandResult.routeType,
                status: memoryCommandResult.status,
                content: memoryCommandResult.memoryContent ?? null,
              }
            : null,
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

    await createAIChatLog({
      supabase,
      userId: user.id,
      threadId,
      messageId: (memoryAssistantMessage?.id as string | undefined) ?? null,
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
      messageId: (memoryAssistantMessage?.id as string | undefined) ?? null,
      memoryReply: true,
      memoryAction: {
        routeType: memoryCommandResult.routeType,
        status: memoryCommandResult.status,
        content: memoryCommandResult.memoryContent ?? null,
      },
    });
  }

  return answerWithClaude({
    supabase,
    userId: user.id,
    threadId,
    responseThread,
    message,
    historyRows: [...historyRows].reverse(),
    startedAt,
    usage,
    regenerated: false,
    stream,
    request,
  });
}
