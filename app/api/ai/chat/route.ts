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

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const MAX_MESSAGE_LENGTH = 1200;

function cleanUserMessage(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, MAX_MESSAGE_LENGTH) : "";
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const message = cleanUserMessage(body?.message);

  if (!message) {
    return NextResponse.json({ error: "Mesaj bos olamaz." }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json({ error: "Oturum bulunamadi." }, { status: 401 });
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return NextResponse.json({ error: "Gemini API anahtari tanimli degil." }, { status: 500 });
  }

  const todayKey = getTodayDateKey();
  const [{ tasks }, profile] = await Promise.all([
    fetchTaskBundle(supabase),
    fetchDashboardProfile(supabase),
  ]);

  const { data: existingThread, error: threadReadError } = await supabase
    .from("ai_threads")
    .select("id")
    .eq("user_id", user.id)
    .eq("thread_date", todayKey)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (threadReadError) {
    return NextResponse.json({ error: "Sohbet oturumu okunamadi." }, { status: 500 });
  }

  let threadId = existingThread?.id as string | undefined;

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
      return NextResponse.json({ error: "Sohbet oturumu olusturulamadi." }, { status: 500 });
    }

    threadId = createdThread.id as string;
  }

  const { data: previousMessages, error: messagesReadError } = await supabase
    .from("ai_messages")
    .select("role,content,created_at")
    .eq("user_id", user.id)
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .limit(8);

  if (messagesReadError) {
    return NextResponse.json({ error: "Sohbet gecmisi okunamadi." }, { status: 500 });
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
    return NextResponse.json({ error: "Mesaj kaydedilemedi." }, { status: 500 });
  }

  const taskContext = buildTodayTaskContext(tasks);
  const streak = buildStreakData(tasks, profile);
  const userContext = buildTodayUserContext({ profile, taskContext, streak });
  const history = toGeminiHistory(((previousMessages ?? []) as AiMessageRow[]).reverse(), message, userContext);

  const geminiResponse = await fetch(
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

  const geminiData = (await geminiResponse.json().catch(() => ({}))) as GeminiResponse;

  if (!geminiResponse.ok) {
    return NextResponse.json(
      { error: geminiData.error?.message || "Gemini cevabi alinamadi." },
      { status: 502 },
    );
  }

  const reply = extractGeminiText(geminiData);

  if (!reply) {
    return NextResponse.json({ error: "Gemini bos cevap dondu." }, { status: 502 });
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
    return NextResponse.json({ error: "AI cevabi kaydedilemedi." }, { status: 500 });
  }

  return NextResponse.json({ reply, threadId });
}
