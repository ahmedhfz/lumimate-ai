import { NextResponse } from "next/server";
import {
  ONBOARDING_SCHEMA_VERSION,
  buildOnboardingPreview,
  isOnboardingAnswers,
  isOnboardingDraftId,
  isOnboardingDraftExpired,
  type OnboardingDraft,
  type OnboardingPreview,
} from "@lumimate/shared";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Girişten sonra tarayıcıdaki onboarding taslağını kaydeder. Çerezli oturumla yazar: gövde ve oturumdan sonra, RPC'den
// önce aynı köken istenir (yoksa 403; istemci taslağı silmez, sonraki açılışta yeniden dener).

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

function validateDraft(value: unknown): { ok: true; draft: OnboardingDraft } | { ok: false; status: number } {
  if (!isRecord(value)) return { ok: false, status: 400 };

  if (
    !hasExactKeys(value, [
      "draftId",
      "schemaVersion",
      "sourcePlatform",
      "answers",
      "preview",
      "createdAt",
      "expiresAt",
    ])
  ) {
    return { ok: false, status: 400 };
  }

  const draft = value as Partial<OnboardingDraft>;
  const expectedPreview = isOnboardingAnswers(draft.answers) ? buildOnboardingPreview(draft.answers) : null;

  if (
    !isOnboardingDraftId(draft.draftId) ||
    draft.schemaVersion !== ONBOARDING_SCHEMA_VERSION ||
    draft.sourcePlatform !== "web" ||
    typeof draft.createdAt !== "string" ||
    typeof draft.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(draft.createdAt)) ||
    !isOnboardingAnswers(draft.answers) ||
    !expectedPreview ||
    !isMatchingPreview(draft.preview, expectedPreview)
  ) {
    return { ok: false, status: 400 };
  }

  if (isOnboardingDraftExpired({ expiresAt: draft.expiresAt })) {
    return { ok: false, status: 410 };
  }

  return { ok: true, draft: draft as OnboardingDraft };
}

function isMatchingPreview(value: unknown, expected: OnboardingPreview | null) {
  if (!expected || typeof value !== "object" || value === null) return false;

  const preview = value as Partial<OnboardingPreview>;
  return (
    preview.title === expected.title &&
    preview.firstTaskSuggestion === expected.firstTaskSuggestion &&
    Array.isArray(preview.bullets) &&
    preview.bullets.length === expected.bullets.length &&
    preview.bullets.every((bullet, index) => bullet === expected.bullets[index])
  );
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!isRecord(body) || !hasExactKeys(body, ["draft"])) {
    return errorResponse("Onboarding payload geçersiz.", 400);
  }

  const validation = validateDraft(body.draft);
  if (validation.ok === false) {
    return errorResponse("Onboarding taslağı geçersiz ya da süresi dolmuş.", validation.status);
  }
  const { draft } = validation;

  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);

  if (userError || !user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const { data, error } = await supabase.rpc("complete_onboarding", {
    p_draft_id: draft.draftId,
    p_schema_version: draft.schemaVersion,
    p_answers: draft.answers,
    p_preview: draft.preview,
    p_source_platform: draft.sourcePlatform,
    p_draft_created_at: draft.createdAt,
    p_draft_expires_at: draft.expiresAt,
  });

  if (error) {
    console.error("[api/onboarding/complete] rpc_failed", error);
    return errorResponse("Onboarding kaydedilemedi.", 400);
  }

  return NextResponse.json({ result: data });
}
