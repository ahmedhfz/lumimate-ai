import { NextResponse } from "next/server";
import { isOnboardingAnswers } from "@lumimate/shared";
import { mapPreferenceRow } from "@/lib/onboarding/preferences";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// AI tercihleri. GET okur; PATCH çerezli oturumla yazar: gövde ve oturumdan sonra, RPC'den önce aynı köken istenir
// (yoksa 403).

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const actualKeys = Object.keys(value);
  return actualKeys.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

async function getAuthenticatedClient() {
  const supabase = await createClient();
  const { user, error } = await getSessionUser(supabase);

  return { supabase, user: error ? null : user };
}

export async function GET() {
  const { supabase, user } = await getAuthenticatedClient();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const { data, error } = await supabase
    .from("user_preferences")
    .select("ai_tone,support_style,planning_style,motivation_driver,proactivity_level,main_struggle")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return errorResponse("Tercihler okunamadı.", 500);
  }

  return NextResponse.json({
    preferences: data ? mapPreferenceRow(data) : null,
  });
}

export async function PATCH(request: Request) {
  const body = await request.json().catch(() => null);
  if (!isRecord(body) || !hasExactKeys(body, ["preferences"])) {
    return errorResponse("Tercih biçimi geçersiz.", 400);
  }

  const preferences = body.preferences;

  if (!isOnboardingAnswers(preferences)) {
    return errorResponse("Tercih biçimi geçersiz.", 400);
  }

  const { supabase, user } = await getAuthenticatedClient();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const { error } = await supabase.rpc("update_user_preferences", {
    p_ai_tone: preferences.aiTone,
    p_support_style: preferences.supportStyle,
    p_planning_style: preferences.planningStyle,
    p_motivation_driver: preferences.motivationDriver,
    p_proactivity_level: preferences.proactivityLevel,
    p_main_struggle: preferences.mainStruggle,
    p_source_platform: "web",
  });

  if (error) {
    console.error("[api/user-preferences] rpc_failed", error);
    return errorResponse("Tercihler kaydedilemedi.", 400);
  }

  return NextResponse.json({ preferences });
}
