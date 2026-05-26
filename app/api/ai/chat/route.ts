import { NextResponse } from "next/server";
import { buildStreakData, fetchDashboardProfile, fetchTaskBundle } from "@/lib/dashboard-data";
import {
  AiMessageRow,
  GeminiResponse,
  TODAY_ASSISTANT_SYSTEM_INSTRUCTION,
  buildTodayTaskContext,
  buildTodayUserContext,
  extractGeminiText,
  toGeminiHistory,
} from "@/lib/ai/today-assistant";
import { createClient } from "@/lib/supabase/server";
import { getTodayDateKey } from "@/lib/task-data";

const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
const MAX_MESSAGE_LENGTH = 1200;
const MAX_HISTORY_MESSAGES = 10;

function cleanUserMessage(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, MAX_MESSAGE_LENGTH) : "";
}

function logAiChatError(scope: string, error: unknown) {
  console.error(`[api/ai/chat] ${scope}`, error);
}

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

async function getAuthenticatedUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    if (userError) logAiChatError("auth.getUser", userError);
    return { supabase, user: null };
  }

  return { supabase, user };
}

async function getTodayThreadId(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const todayKey = getTodayDateKey();

  const { data: existingThread, error: threadReadError } = await supabase
    .from("ai_threads")
    .select("id")
    .eq("user_id", userId)
    .eq("thread_date", todayKey)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (threadReadError) {
    logAiChatError("ai_threads.read", threadReadError);
    return { threadId: null, error: "Sohbet oturumu okunamadi." };
  }

  return { threadId: existingThread?.id as string | undefined, error: null };
}

export async function GET() {
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadi.", 401);
  }

  const { threadId, error } = await getTodayThreadId(supabase, user.id);

  if (error) {
    return errorResponse(error, 500);
  }

  if (!threadId) {
    return NextResponse.json({ threadId: null, messages: [] });
  }

  const { data: messages, error: messagesReadError } = await supabase
    .from("ai_messages")
    .select("id,role,content,created_at")
    .eq("user_id", user.id)
    .eq("thread_id", threadId)
    .in("role", ["user", "assistant"])
    .order("created_at", { ascending: false })
    .limit(MAX_HISTORY_MESSAGES);

  if (messagesReadError) {
    logAiChatError("ai_messages.history_read", messagesReadError);
    return errorResponse("Sohbet gecmisi okunamadi.", 500);
  }

  return NextResponse.json({
    threadId,
    messages: (messages ?? []).reverse().map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      createdAt: message.created_at,
    })),
  });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadi.", 401);
  }

  const message = cleanUserMessage(body?.message);

  if (!message) {
    return errorResponse("Mesaj bos olamaz.", 400);
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    logAiChatError("missing GEMINI_API_KEY", "GEMINI_API_KEY is not configured.");
    return errorResponse("AI servisi su an yapilandirilmamis.", 500);
  }

  const todayKey = getTodayDateKey();

  let tasks: Awaited<ReturnType<typeof fetchTaskBundle>>["tasks"];
  let profile: Awaited<ReturnType<typeof fetchDashboardProfile>>;

  try {
    [{ tasks }, profile] = await Promise.all([
      fetchTaskBundle(supabase),
      fetchDashboardProfile(supabase),
    ]);
  } catch (contextError) {
    logAiChatError("today_context", contextError);
    return errorResponse("Bugun baglami okunamadi.", 500);
  }

  const todayThread = await getTodayThreadId(supabase, user.id);

  if (todayThread.error) {
    return errorResponse(todayThread.error, 500);
  }

  let threadId = todayThread.threadId;

  if (!threadId) {
    const { data: createdThread, error: threadCreateError } = await supabase
      .from("ai_threads")
      .insert({
        user_id: user.id,
        title: "Bugunun sohbeti",
        thread_date: todayKey,
      })
      .select("id")
      .single();

    if (threadCreateError) {
      logAiChatError("ai_threads.create", threadCreateError);
      return errorResponse("Sohbet oturumu olusturulamadi.", 500);
    }

    threadId = createdThread.id as string;
  }

  const { data: previousMessages, error: messagesReadError } = await supabase
    .from("ai_messages")
    .select("role,content,created_at")
    .eq("user_id", user.id)
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .limit(MAX_HISTORY_MESSAGES);

  if (messagesReadError) {
    logAiChatError("ai_messages.context_read", messagesReadError);
    return errorResponse("Sohbet gecmisi okunamadi.", 500);
  }

  const { error: userMessageError } = await supabase.from("ai_messages").insert({
    thread_id: threadId,
    user_id: user.id,
    role: "user",
    content: message,
    model: GEMINI_MODEL,
    metadata: { source: "today" },
  });

  if (userMessageError) {
    logAiChatError("ai_messages.user_insert", userMessageError);
    return errorResponse("Mesaj kaydedilemedi.", 500);
  }

  const taskContext = buildTodayTaskContext(tasks);
  const streak = buildStreakData(tasks, profile);
  const userContext = buildTodayUserContext({ profile, taskContext, streak });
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
    logAiChatError("gemini.fetch", providerError);
    return errorResponse("AI cevabi alinamadi.", 502);
  }

  if (!geminiResponse.ok) {
    logAiChatError("gemini.provider_error", {
      status: geminiResponse.status,
      message: geminiData.error?.message,
    });
    return errorResponse("AI cevabi alinamadi.", 502);
  }

  const reply = extractGeminiText(geminiData);

  if (!reply) {
    logAiChatError("gemini.empty_reply", geminiData);
    return errorResponse("AI cevabi alinamadi.", 502);
  }

  const { error: assistantMessageError } = await supabase.from("ai_messages").insert({
    thread_id: threadId,
    user_id: user.id,
    role: "assistant",
    content: reply,
    model: GEMINI_MODEL,
    token_count: geminiData.usageMetadata?.totalTokenCount ?? null,
    metadata: { source: "today" },
  });

  if (assistantMessageError) {
    logAiChatError("ai_messages.assistant_insert", assistantMessageError);
    return errorResponse("AI cevabi kaydedilemedi.", 500);
  }

  return NextResponse.json({ reply, threadId });
}
