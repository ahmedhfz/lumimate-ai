import { NextResponse } from "next/server";
import { createUserMemory, listUserMemories, softDeleteUserMemory, updateUserMemory } from "@/lib/ai/memory-service";
import type { UserMemoryType } from "@/lib/ai/memory-builder";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Kullanıcının kayıtlı bilgileri (Ayarlar > AI). GET okur; POST/PATCH/DELETE çerezli oturumla yazar: oturumdan sonra,
// yazmadan önce aynı köken istenir (yoksa 403).

const MEMORY_TYPES = new Set<UserMemoryType>([
  "preference",
  "behavior_pattern",
  "long_term_goal",
  "communication_style",
  "constraint",
]);

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function isAuthSessionMissingError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.name === "AuthSessionMissingError" || error.message.toLowerCase().includes("auth session missing");
}

function normalizeMemoryType(value: unknown): UserMemoryType | undefined {
  return typeof value === "string" && MEMORY_TYPES.has(value as UserMemoryType) ? (value as UserMemoryType) : undefined;
}

async function getAuthenticatedUser() {
  const supabase = await createClient();
  const { user, error } = await getSessionUser(supabase);

  if (error && !isAuthSessionMissingError(error)) {
    console.error("[api/ai/memories] auth.getClaims", error);
  }

  return { supabase, user };
}

export async function GET() {
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const result = await listUserMemories(supabase, user.id);

  if ("error" in result) {
    return errorResponse(result.error, 500);
  }

  return NextResponse.json({ memories: result.memories });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const result = await createUserMemory({
    supabase,
    userId: user.id,
    content: typeof body?.content === "string" ? body.content : null,
    type: normalizeMemoryType(body?.type),
    source: "manual_seed",
  });

  if ("error" in result) {
    return errorResponse(result.error, 400);
  }

  return NextResponse.json({ memory: result.memory });
}

/**
 * Kullanıcının kendi memory kaydını düzenler. Gövde: { id, content?, type? } (en az biri). İçerik POST ile aynı
 * doğrulamadan ve hassas içerik korumasından geçer. 200 { memory }, 400 geçersiz girdi, 401 oturum yok, 404 kayıt yok
 * (silinmiş ya da başkasının), 409 aynı türde aynı içerik zaten kayıtlı, 500 okuma/yazma hatası.
 */
export async function PATCH(request: Request) {
  const body = await request.json().catch(() => null);
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  if (typeof body !== "object" || body === null) {
    return errorResponse("İstek gövdesi geçersiz.", 400);
  }

  const memoryId = typeof body.id === "string" ? body.id : "";
  const hasContent = Object.hasOwn(body, "content");
  const hasType = Object.hasOwn(body, "type");

  if (hasContent && typeof body.content !== "string") {
    return errorResponse("Bellek notu metin olmalı.", 400);
  }

  const type = hasType ? normalizeMemoryType(body.type) : undefined;

  if (hasType && !type) {
    return errorResponse("Bellek türü geçersiz.", 400);
  }

  const result = await updateUserMemory({
    supabase,
    userId: user.id,
    memoryId,
    content: hasContent ? (body.content as string) : undefined,
    type,
  });

  if (!result.ok) {
    if (result.status === 500) {
      console.error("[api/ai/memories] user_memories.update failed");
    }

    return errorResponse(result.error, result.status);
  }

  return NextResponse.json({ memory: result.memory });
}

export async function DELETE(request: Request) {
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const memoryId = new URL(request.url).searchParams.get("id") ?? "";
  const result = await softDeleteUserMemory(supabase, user.id, memoryId);

  if ("error" in result) {
    return errorResponse(result.error, 400);
  }

  return NextResponse.json({ ok: true });
}
