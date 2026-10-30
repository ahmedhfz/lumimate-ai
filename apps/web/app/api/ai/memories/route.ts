import { NextResponse } from "next/server";
import { createUserMemory, listUserMemories, softDeleteUserMemory } from "@/lib/ai/memory-service";
import type { UserMemoryType } from "@/lib/ai/memory-builder";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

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

export async function DELETE(request: Request) {
  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const memoryId = new URL(request.url).searchParams.get("id") ?? "";
  const result = await softDeleteUserMemory(supabase, user.id, memoryId);

  if ("error" in result) {
    return errorResponse(result.error, 400);
  }

  return NextResponse.json({ ok: true });
}
