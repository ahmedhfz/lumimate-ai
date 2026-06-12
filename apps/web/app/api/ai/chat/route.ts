import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createAIChatLog } from "@/lib/ai/ai-logger";
import { AI_DAILY_LIMIT_REACHED_MESSAGE, consumeAIUsage, refundAIUsage } from "@/lib/ai/rate-limit";
import { buildUserAIContext } from "@/lib/ai/context-builder";
import { buildUserMemoryContext } from "@/lib/ai/memory-builder";
import { handleExplicitMemoryCommand } from "@/lib/ai/memory-service";
import {
  AiMessageRow,
  GeminiResponse,
  TODAY_ASSISTANT_PROMPT_VERSION,
  TODAY_ASSISTANT_SYSTEM_INSTRUCTION,
  buildUserAIContextMessage,
  buildUserMemoryContextMessage,
  extractGeminiText,
  toGeminiHistory,
} from "@/lib/ai/today-assistant";
import { createClient } from "@/lib/supabase/server";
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
} from "@/lib/ai/chat-threads";

const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
const MAX_MESSAGE_LENGTH = 1200;
const MAX_CONTEXT_MESSAGES = 10;
const CHAT_HISTORY_PAGE_SIZE = 1000;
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

function cleanUserMessage(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, MAX_MESSAGE_LENGTH) : "";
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

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

async function refundConsumedAIUsage(supabase: AiSupabaseClient) {
  await refundAIUsage(supabase);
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
  return messages.map((message, index) => {
    const memoryAction = getMemoryActionFromMetadata(message.metadata) ?? getMemoryActionFallback(message, messages[index - 1] ?? null);

    return {
      id: message.id,
      role: message.role,
      content: message.content,
      createdAt: message.created_at,
      memoryAction,
    };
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
    scope.setTag("model", GEMINI_MODEL);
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
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    if (userError && !isAuthSessionMissingError(userError)) {
      logAiChatError("auth.getUser", userError);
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
      return { thread: null, error: "Sohbet oturumu okunamadi." };
    }

    if (!thread) {
      return { thread: null, error: "Sohbet oturumu bulunamadi." };
    }

    return { thread, error: null };
  }

  const { thread, error } = await createChatThread(supabase, userId, requestedDate);

  if (error || !thread) {
    logAiChatError("ai_threads.create", error);
    return { thread: null, error: "Sohbet oturumu olusturulamadi." };
  }

  return { thread, error: null };
}

// Assistant cevabı tek yerden yazılır; normal chat ve memory command aynı persistence kontratını kullanır.
async function insertAssistantMessage({
  supabase,
  threadId,
  userId,
  content,
  tokenCount = null,
  metadata = { source: "today" },
}: {
  supabase: AiSupabaseClient;
  threadId: string;
  userId: string;
  content: string;
  tokenCount?: number | null;
  metadata?: Record<string, unknown>;
}) {
  return supabase
    .from("ai_messages")
    .insert({
      thread_id: threadId,
      user_id: userId,
      role: "assistant",
      content,
      model: GEMINI_MODEL,
      token_count: tokenCount,
      metadata,
    })
    .select("id")
    .single();
}

export async function GET(request: Request) {
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadi.", 401);
  }

  const url = new URL(request.url);
  const requestedDate = getThreadDateKey(url.searchParams.get("date"));
  const requestedThreadId = cleanThreadId(url.searchParams.get("threadId"));
  const { threads, error: threadsReadError } = await listRecentChatThreads(supabase, user.id);

  if (threadsReadError) {
    logAiChatError("ai_threads.list", threadsReadError);
    return errorResponse("Sohbet listesi okunamadi.", 500);
  }

  const activeThreadResult = requestedThreadId
    ? await readChatThread(supabase, user.id, requestedThreadId)
    : await readLatestChatThreadForDate(supabase, user.id, requestedDate);

  if (activeThreadResult.error) {
    logAiChatError("ai_threads.active_read", activeThreadResult.error);
    return errorResponse("Sohbet oturumu okunamadi.", 500);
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
    return errorResponse("Sohbet gecmisi okunamadi.", 500);
  }

  return NextResponse.json({
    threadId: activeThreadResult.thread.id,
    selectedDate: activeThreadResult.thread.threadDate,
    threads,
    messages: mapChatHistoryMessages(messages ?? []),
  });
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const body = await request.json().catch(() => null);
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadi.", 401);
  }

  const message = cleanUserMessage(body?.message);

  if (!message) {
    return errorResponse("Mesaj bos olamaz.", 400);
  }

  const usage = await consumeAIUsage(supabase);

  if (usage.error) {
    logAiChatError("ai_usage.consume", usage.error);
    await createAIChatLog({
      supabase,
      userId: user.id,
      routeType: "validation_error",
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      latencyMs: getLatencyMs(startedAt),
      success: false,
      errorType: "ai_usage_limit_check_failed",
      errorMessage: "AI usage limit check failed.",
    });

    return errorResponse("AI kullanım limiti kontrol edilemedi.", 500);
  }

  if (!usage.data?.allowed) {
    await createAIChatLog({
      supabase,
      userId: user.id,
      routeType: "validation_error",
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      latencyMs: getLatencyMs(startedAt),
      success: false,
      errorType: "ai_daily_limit_reached",
      errorMessage: "AI daily usage limit reached.",
    });

    return errorResponse(AI_DAILY_LIMIT_REACHED_MESSAGE, 429);
  }

  const requestedThreadId = cleanThreadId(body?.threadId);
  const requestedDate = getThreadDateKey(body?.date);
  const activeThread = await resolveChatThreadForWrite({
    supabase,
    userId: user.id,
    requestedThreadId,
    requestedDate,
  });

  if (activeThread.error) {
    await refundConsumedAIUsage(supabase);
    await createAIChatLog({
      supabase,
      userId: user.id,
      routeType: "validation_error",
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      latencyMs: getLatencyMs(startedAt),
      success: false,
      errorType: "thread_setup_failed",
      errorMessage: "Chat thread setup failed.",
    });

    return errorResponse(activeThread.error, 500);
  }

  const thread = activeThread.thread;
  const threadId = thread?.id;

  if (!threadId) {
    await refundConsumedAIUsage(supabase);
    return errorResponse("Sohbet oturumu olusturulamadi.", 500);
  }

  const { data: previousMessages, error: messagesReadError } = await supabase
    .from("ai_messages")
    .select("role,content,created_at")
    .eq("user_id", user.id)
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .limit(MAX_CONTEXT_MESSAGES);

  if (messagesReadError) {
    await refundConsumedAIUsage(supabase);
    logAiChatError("ai_messages.context_read", messagesReadError);
    await createAIChatLog({
      supabase,
      userId: user.id,
      threadId,
      routeType: "validation_error",
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      latencyMs: getLatencyMs(startedAt),
      success: false,
      errorType: "history_read_failed",
      errorMessage: "Chat history read failed.",
    });

    return errorResponse("Sohbet gecmisi okunamadi.", 500);
  }

  const isFirstUserMessageInThread = !((previousMessages ?? []) as AiMessageRow[]).some((message) => message.role === "user");
  const responseThread =
    isFirstUserMessageInThread && isDefaultThreadTitle(thread.title)
      ? {
          ...thread,
          title: createThreadTitleFromMessage(message),
        }
      : thread;

  const { error: userMessageError } = await supabase.from("ai_messages").insert({
    thread_id: threadId,
    user_id: user.id,
    role: "user",
    content: message,
    model: GEMINI_MODEL,
    metadata: { source: "today" },
  });

  if (userMessageError) {
    await refundConsumedAIUsage(supabase);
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

    return errorResponse("Mesaj kaydedilemedi.", 500);
  }

  // Explicit memory komutları Gemini'ye gitmez; DB işlemi başarılıysa deterministic cevap döner.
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
      await refundConsumedAIUsage(supabase);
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

      return errorResponse("AI cevabi kaydedilemedi.", 500);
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
      memoryAction: {
        routeType: memoryCommandResult.routeType,
        status: memoryCommandResult.status,
        content: memoryCommandResult.memoryContent ?? null,
      },
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    await refundConsumedAIUsage(supabase);
    logAiChatError("missing GEMINI_API_KEY", "GEMINI_API_KEY is not configured.");
    await createAIChatLog({
      supabase,
      userId: user.id,
      threadId,
      routeType: "provider_error",
      model: GEMINI_MODEL,
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      latencyMs: getLatencyMs(startedAt),
      success: false,
      errorType: "missing_provider_config",
      errorMessage: "AI provider is not configured.",
    });

    return errorResponse("AI servisi su an yapilandirilmamis.", 500);
  }

  // App state ve memory ayrı builder'lardan gelir; biri düşerse diğeri chat akışını bozmaz.
  const [aiContext, memoryContext] = await Promise.all([
    buildUserAIContext({
      supabase,
      userId: user.id,
      date: thread.threadDate,
    }),
    buildUserMemoryContext({
      supabase,
      userId: user.id,
      latestMessage: message,
    }),
  ]);
  const userContext = [buildUserAIContextMessage(aiContext), buildUserMemoryContextMessage(memoryContext)].join("\n\n");
  const history = toGeminiHistory(((previousMessages ?? []) as AiMessageRow[]).reverse(), message, userContext);

  let geminiData: GeminiResponse;
  let geminiResponse: Response;

  try {
    geminiResponse = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: TODAY_ASSISTANT_SYSTEM_INSTRUCTION }],
          },
          contents: history,
          generationConfig: {
            temperature: 0.5,
            maxOutputTokens: 420,
          },
        }),
      },
    );
    geminiData = (await geminiResponse.json().catch(() => ({}))) as GeminiResponse;
  } catch (providerError) {
    await refundConsumedAIUsage(supabase);
    logAiChatError("gemini.fetch", providerError);
    captureAIChatException({
      errorType: "provider_fetch_failed",
      memoryCount: memoryContext.memories.length,
      contextUnavailableCount: getContextUnavailableCount(aiContext, memoryContext),
      hasEnoughSignal: aiContext.contextMeta.hasEnoughSignal,
    });
    await createAIChatLog({
      supabase,
      userId: user.id,
      threadId,
      routeType: "provider_error",
      model: GEMINI_MODEL,
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      latencyMs: getLatencyMs(startedAt),
      success: false,
      errorType: "provider_fetch_failed",
      errorMessage: "Provider fetch failed.",
      memoryCount: memoryContext.memories.length,
      contextUnavailableCount: getContextUnavailableCount(aiContext, memoryContext),
      hasEnoughSignal: aiContext.contextMeta.hasEnoughSignal,
    });

    return errorResponse("AI cevabi alinamadi.", 502);
  }

  if (!geminiResponse.ok) {
    await refundConsumedAIUsage(supabase);
    logAiChatError("gemini.provider_error", {
      status: geminiResponse.status,
      message: geminiData.error?.message,
    });
    captureAIChatException({
      errorType: "provider_error",
      status: geminiResponse.status,
      memoryCount: memoryContext.memories.length,
      contextUnavailableCount: getContextUnavailableCount(aiContext, memoryContext),
      hasEnoughSignal: aiContext.contextMeta.hasEnoughSignal,
    });
    await createAIChatLog({
      supabase,
      userId: user.id,
      threadId,
      routeType: "provider_error",
      model: GEMINI_MODEL,
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      latencyMs: getLatencyMs(startedAt),
      success: false,
      errorType: "provider_error",
      errorMessage: geminiData.error?.message ?? "Provider returned an error.",
      memoryCount: memoryContext.memories.length,
      contextUnavailableCount: getContextUnavailableCount(aiContext, memoryContext),
      hasEnoughSignal: aiContext.contextMeta.hasEnoughSignal,
    });

    return errorResponse("AI cevabi alinamadi.", 502);
  }

  const reply = extractGeminiText(geminiData);

  if (!reply) {
    await refundConsumedAIUsage(supabase);
    logAiChatError("gemini.empty_reply", geminiData);
    captureAIChatException({
      errorType: "empty_provider_reply",
      memoryCount: memoryContext.memories.length,
      contextUnavailableCount: getContextUnavailableCount(aiContext, memoryContext),
      hasEnoughSignal: aiContext.contextMeta.hasEnoughSignal,
    });
    await createAIChatLog({
      supabase,
      userId: user.id,
      threadId,
      routeType: "provider_error",
      model: GEMINI_MODEL,
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      inputTokens: geminiData.usageMetadata?.promptTokenCount ?? null,
      outputTokens: geminiData.usageMetadata?.candidatesTokenCount ?? null,
      totalTokens: geminiData.usageMetadata?.totalTokenCount ?? null,
      latencyMs: getLatencyMs(startedAt),
      success: false,
      errorType: "empty_provider_reply",
      errorMessage: "Provider returned empty reply.",
      memoryCount: memoryContext.memories.length,
      contextUnavailableCount: getContextUnavailableCount(aiContext, memoryContext),
      hasEnoughSignal: aiContext.contextMeta.hasEnoughSignal,
    });

    return errorResponse("AI cevabi alinamadi.", 502);
  }

  const { data: assistantMessage, error: assistantMessageError } = await insertAssistantMessage({
    supabase,
    threadId,
    userId: user.id,
    content: reply,
    tokenCount: geminiData.usageMetadata?.totalTokenCount ?? null,
    metadata: {
      source: "today",
      memoryContextUnavailable: memoryContext.unavailable,
      memoryCount: memoryContext.memories.length,
    },
  });

  if (assistantMessageError) {
    await refundConsumedAIUsage(supabase);
    logAiChatError("ai_messages.assistant_insert", assistantMessageError);
    captureAIChatException({
      errorType: "assistant_message_insert_failed",
      memoryCount: memoryContext.memories.length,
      contextUnavailableCount: getContextUnavailableCount(aiContext, memoryContext),
      hasEnoughSignal: aiContext.contextMeta.hasEnoughSignal,
    });
    await createAIChatLog({
      supabase,
      userId: user.id,
      threadId,
      routeType: "validation_error",
      model: GEMINI_MODEL,
      promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
      inputTokens: geminiData.usageMetadata?.promptTokenCount ?? null,
      outputTokens: geminiData.usageMetadata?.candidatesTokenCount ?? null,
      totalTokens: geminiData.usageMetadata?.totalTokenCount ?? null,
      latencyMs: getLatencyMs(startedAt),
      success: false,
      errorType: "assistant_message_insert_failed",
      errorMessage: "Assistant message insert failed.",
      memoryCount: memoryContext.memories.length,
      contextUnavailableCount: getContextUnavailableCount(aiContext, memoryContext),
      hasEnoughSignal: aiContext.contextMeta.hasEnoughSignal,
    });

    return errorResponse("AI cevabi kaydedilemedi.", 500);
  }

  await createAIChatLog({
    supabase,
    userId: user.id,
    threadId,
    messageId: (assistantMessage?.id as string | undefined) ?? null,
    routeType: "normal_chat",
    model: GEMINI_MODEL,
    promptVersion: TODAY_ASSISTANT_PROMPT_VERSION,
    inputTokens: geminiData.usageMetadata?.promptTokenCount ?? null,
    outputTokens: geminiData.usageMetadata?.candidatesTokenCount ?? null,
    totalTokens: geminiData.usageMetadata?.totalTokenCount ?? null,
    latencyMs: getLatencyMs(startedAt),
    success: true,
    memoryCount: memoryContext.memories.length,
    contextUnavailableCount: getContextUnavailableCount(aiContext, memoryContext),
    hasEnoughSignal: aiContext.contextMeta.hasEnoughSignal,
  });

  return NextResponse.json({ reply, threadId, thread: responseThread });
}
