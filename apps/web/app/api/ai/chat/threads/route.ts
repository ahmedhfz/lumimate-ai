import { NextResponse } from "next/server";
import { createChatThread, getThreadDateKey } from "@/lib/ai/chat-threads";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

function isAuthSessionMissingError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.name === "AuthSessionMissingError" || error.message.toLowerCase().includes("auth session missing");
}

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);

  if (userError || !user) {
    if (userError && !isAuthSessionMissingError(userError)) {
      console.error("[api/ai/chat/threads] auth.getClaims", userError);
    }

    return errorResponse("Oturum bulunamadi.", 401);
  }

  const body = await request.json().catch(() => null);
  const dateKey = getThreadDateKey(body?.date);
  const { thread, error } = await createChatThread(supabase, user.id, dateKey);

  if (error || !thread) {
    console.error("[api/ai/chat/threads] ai_threads.create", error);
    return errorResponse("Sohbet oturumu olusturulamadi.", 500);
  }

  return NextResponse.json({ thread });
}
