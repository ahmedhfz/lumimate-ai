import { NextResponse } from "next/server";
import {
  cleanThreadId,
  cleanThreadTitleInput,
  createChatThread,
  deleteChatThread,
  getThreadDateKey,
  renameChatThread,
} from "@/lib/ai/chat-threads";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Sohbet listesi yönetimi. POST boş sohbet açar (web istemcisi artık sohbeti ilk mesajda /api/ai/chat ile açar; uç geriye
// uyumluluk için kalır). PATCH yeniden adlandırır, DELETE siler. Satır sahipliği user_id filtresi ve RLS ile korunur.
// Üçü de çerezli oturumla yazar: oturumdan sonra, gövde ve yazmadan önce aynı köken istenir (yoksa 403).

function isAuthSessionMissingError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.name === "AuthSessionMissingError" || error.message.toLowerCase().includes("auth session missing");
}

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

async function getAuthenticatedUser() {
  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);

  if (userError || !user) {
    if (userError && !isAuthSessionMissingError(userError)) {
      console.error("[api/ai/chat/threads] auth.getClaims", userError);
    }

    return { supabase, user: null };
  }

  return { supabase, user };
}

export async function POST(request: Request) {
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const body = await request.json().catch(() => null);
  const dateKey = getThreadDateKey(body?.date);
  const { thread, error } = await createChatThread(supabase, user.id, dateKey);

  if (error || !thread) {
    console.error("[api/ai/chat/threads] ai_threads.create", error);
    return errorResponse("Sohbet başlatılamadı.", 500);
  }

  return NextResponse.json({ thread });
}

export async function PATCH(request: Request) {
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const body = await request.json().catch(() => null);
  const threadId = cleanThreadId(body?.threadId);
  const title = cleanThreadTitleInput(body?.title);

  if (!threadId) {
    return errorResponse("Sohbet seçilmedi.", 400);
  }

  if (!title) {
    return errorResponse("Sohbet adı boş olamaz.", 400);
  }

  const { thread, error } = await renameChatThread(supabase, user.id, threadId, title);

  if (error) {
    console.error("[api/ai/chat/threads] ai_threads.rename", error);
    return errorResponse("Sohbet adı değiştirilemedi.", 500);
  }

  if (!thread) {
    return errorResponse("Sohbet bulunamadı. Silinmiş olabilir.", 404);
  }

  return NextResponse.json({ thread });
}

export async function DELETE(request: Request) {
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const threadId = cleanThreadId(new URL(request.url).searchParams.get("threadId"));

  if (!threadId) {
    return errorResponse("Sohbet seçilmedi.", 400);
  }

  const { deleted, error } = await deleteChatThread(supabase, user.id, threadId);

  if (error) {
    console.error("[api/ai/chat/threads] ai_threads.delete", error);
    return errorResponse("Sohbet silinemedi.", 500);
  }

  if (!deleted) {
    return errorResponse("Sohbet bulunamadı. Silinmiş olabilir.", 404);
  }

  return NextResponse.json({ ok: true });
}
