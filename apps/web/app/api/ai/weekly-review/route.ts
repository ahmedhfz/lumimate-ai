import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { isTaskDateKey } from "@lumimate/shared";
import { createAIChatLog } from "@/lib/ai/ai-logger";
import { createClaudeClient, describeProviderError } from "@/lib/ai/anthropic-client";
import { describeNutritionFailure, runStructuredNutritionRequest, type NutritionParseOutcome } from "@/lib/ai/nutrition/common";
import {
  WEEKLY_REVIEW_PROMPT_VERSION,
  buildWeeklyReviewRequest,
  getWeeklyReviewModel,
  validateWeeklyReviewReply,
  type WeeklyReviewReply,
} from "@/lib/ai/weekly-review";
import { getWeekStartDateKey } from "@/lib/features/date/range";
import {
  buildWeeklyReviewInput,
  buildWeeklyStats,
  isStoredReviewCurrent,
  parseWeeklyReviewPayload,
  weeklyReviewInputHash,
} from "@/lib/features/weekly-review/stats";
import { isReviewableWeek } from "@/lib/features/weekly-review/week";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Haftalık değerlendirmenin metnini yazar (İlerleme › Haftalık değerlendirme). Sayıları istemci RPC'den kendisi okur ve
// gösterir; bu route yalnız Lumi'nin gözlem ve önerisini üretir ve saklar.
//
// POST { week: "YYYY-MM-DD" (Pazartesi), regenerate?: boolean } → aynı köken + oturum.
//   1. Haftanın sayıları oturum sahibinin verisinden okunur (get_weekly_review); istemcinin sayılarına güvenilmez.
//   2. Saklı metin bu sayılardan üretildiyse (parmak izi aynı) ve regenerate yoksa model çağrılmadan döner.
//   3. Haftada hiç kayıt yoksa model çağrılmaz (422 no_data); istemci kural tabanlı metni gösterir.
//   4. Üretim hakkı model çağrısından ÖNCE atomik olarak alınır (claim_weekly_review_generation; kullanıcı + hafta başına
//      3). Günlük AI hakkı tüketilmez. Hak doluysa 429 limit.
//   5. Model (sohbetle aynı küçük model) yalnız hesaplanmış sayıları görür; metindeki her sayı girdide olmalı. Sonuç
//      save_weekly_review ile saklanır, ai_logs'a `weekly_review` yazılır (metin ve sayı loglanmaz).
// → 200 { review: { observations, suggestion, inputHash, generationCount, generationLimit, generatedAt, saved } }
// Hata durumlarında istemci kural tabanlı metne düşer; ekran AI'ya bağlı değildir.

const WEEKLY_REVIEW_ROUTE = "/api/ai/weekly-review";
// Haiku tipik olarak birkaç saniyede döner; istemci zaman aşımı ve SDK tavanı (60 sn, 1 retry) içinde kalır.
export const maxDuration = 60;
const NO_STORE = { "Cache-Control": "no-store" };

type ReviewBody = { week: string; regenerate: boolean };

function errorResponse(message: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: message, ...extra }, { status, headers: NO_STORE });
}

function readBody(value: unknown): ReviewBody | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some((key) => key !== "week" && key !== "regenerate")) return null;
  if (typeof body.week !== "string" || !isTaskDateKey(body.week) || getWeekStartDateKey(body.week) !== body.week) return null;
  if (body.regenerate !== undefined && typeof body.regenerate !== "boolean") return null;
  return { week: body.week, regenerate: body.regenerate === true };
}

function logError(scope: string, error: unknown) {
  // Yalnız hata özeti; sayılar, girdi ve metin bu fonksiyona hiç verilmez.
  console.error(`[api/ai/weekly-review] ${scope}`, error);
}

function captureReviewException(errorType: string, model: string, status?: number) {
  Sentry.withScope((scope) => {
    scope.setTag("route", WEEKLY_REVIEW_ROUTE);
    scope.setTag("ai_error_type", errorType);
    scope.setTag("model", model);
    scope.setTag("prompt_version", WEEKLY_REVIEW_PROMPT_VERSION);
    if (typeof status === "number") scope.setTag("provider_status", String(status));
    Sentry.captureException(new Error(errorType));
  });
}

function readClaim(value: unknown) {
  const claim = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const count = typeof claim.generation_count === "number" ? claim.generation_count : null;
  const limit = typeof claim.generation_limit === "number" ? claim.generation_limit : null;
  return { allowed: claim.allowed === true && count !== null, generationCount: count, generationLimit: limit };
}

export async function POST(request: Request) {
  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const startedAt = Date.now();
  const supabase = await createClient();
  const { user } = await getSessionUser(supabase);
  if (!user) return errorResponse("Oturum bulunamadı.", 401);

  const body = readBody(await request.json().catch(() => null));
  if (!body) return errorResponse("Hafta geçersiz.", 400);

  const model = getWeeklyReviewModel();
  const writeLog = (fields: Omit<Parameters<typeof createAIChatLog>[0], "supabase" | "userId" | "route" | "routeType" | "promptVersion" | "latencyMs">) =>
    createAIChatLog({
      supabase,
      userId: user.id,
      route: WEEKLY_REVIEW_ROUTE,
      routeType: "weekly_review",
      promptVersion: WEEKLY_REVIEW_PROMPT_VERSION,
      latencyMs: Math.max(0, Date.now() - startedAt),
      ...fields,
    });

  // 1. Sayılar: oturum sahibinin verisinden (RLS).
  const { data, error: readError } = await supabase.rpc("get_weekly_review", { p_week_start: body.week });
  if (readError) {
    if (readError.code === "22023") return errorResponse("Bu hafta değerlendirilemez.", 400);
    logError("get_weekly_review", readError.message);
    return errorResponse("Haftanın verileri okunamadı.", 500);
  }
  const payload = parseWeeklyReviewPayload(data);
  if (!payload) {
    logError("get_weekly_review", "unexpected payload");
    return errorResponse("Haftanın verileri okunamadı.", 500);
  }
  // Hafta bitmemiş (Pazar'ı gelmemiş) ya da pencerenin dışında: yazılmaz (veritabanı da aynı kuralla reddeder).
  if (!isReviewableWeek(body.week, payload.today)) return errorResponse("Bu hafta henüz değerlendirilemez.", 400);

  const stats = buildWeeklyStats(payload);
  const input = buildWeeklyReviewInput(stats);
  const inputHash = weeklyReviewInputHash(input);

  // 2. Saklı metin güncel: model çağrılmaz.
  const stored = payload.review;
  if (!body.regenerate && stored && isStoredReviewCurrent(stored, inputHash)) {
    return NextResponse.json(
      {
        review: {
          observations: stored.observations,
          suggestion: stored.suggestion,
          inputHash,
          generationCount: stored.generationCount,
          generationLimit: payload.generationLimit,
          generatedAt: stored.generatedAt,
          saved: true,
        },
      },
      { headers: NO_STORE },
    );
  }

  // 3. Söylenecek veri yok: model çağrılmaz.
  if (!stats.hasAnyData) return errorResponse("Bu hafta için kayıt yok.", 422, { code: "no_data" });

  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    logError("missing ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY is not configured.");
    await writeLog({ model, success: false, errorType: "missing_provider_config", errorMessage: "AI provider is not configured." });
    return errorResponse("Lumi şu an kullanılamıyor.", 503, { code: "unavailable" });
  }

  // 4. Üretim hakkı (atomik; model çağrısından önce).
  const { data: claimData, error: claimError } = await supabase.rpc("claim_weekly_review_generation", { p_week_start: body.week });
  if (claimError) {
    logError("claim_weekly_review_generation", claimError.message);
    await writeLog({ model, success: false, errorType: "weekly_review_claim_failed", errorMessage: "Weekly review claim failed." });
    return errorResponse("Lumi şu an kullanılamıyor.", claimError.code === "22023" ? 400 : 500, { code: "unavailable" });
  }
  const claim = readClaim(claimData);
  if (!claim.allowed) {
    await writeLog({ model, success: false, errorType: "weekly_review_limit_reached", errorMessage: "Weekly review generation limit reached." });
    return errorResponse("Bu hafta için Lumi'nin yazma hakkı doldu.", 429, {
      code: "limit",
      generationCount: claim.generationCount,
      generationLimit: claim.generationLimit ?? payload.generationLimit,
    });
  }

  // 5. Model. İstemci paneli kapatsa da üretim tamamlanıp saklanır (hak zaten alındı): istek sinyali modele verilmez.
  let outcome: NutritionParseOutcome<WeeklyReviewReply>;
  try {
    outcome = await runStructuredNutritionRequest(createClaudeClient(apiKey), buildWeeklyReviewRequest(model, input), (value) =>
      validateWeeklyReviewReply(value, input),
    );
  } catch (providerError) {
    const failure = describeProviderError(providerError);
    logError(`anthropic.${failure.errorType}`, failure.logDetails);
    captureReviewException(failure.errorType, model, failure.status);
    await writeLog({ model, success: false, errorType: failure.errorType, errorMessage: failure.errorMessage });
    return errorResponse("Lumi'den cevap alınamadı.", 502, { code: "unavailable" });
  }

  if (outcome.status !== "ok") {
    const failure = describeNutritionFailure(outcome);
    logError(`anthropic.${failure.errorType}`, {
      stopReason: outcome.stopReason,
      model: outcome.model,
      messageId: outcome.messageId,
      reason: outcome.status === "invalid_output" ? outcome.reason : undefined,
    });
    captureReviewException(failure.errorType, outcome.model);
    await writeLog({ model: outcome.model, ...outcome.tokenUsage, success: false, errorType: failure.errorType, errorMessage: failure.errorMessage });
    return errorResponse("Lumi'den cevap alınamadı.", 502, { code: "unavailable" });
  }

  const reply = outcome.data;
  if (reply.dropped > 0) logError("observations_dropped", reply.dropped);

  const { data: savedAt, error: saveError } = await supabase.rpc("save_weekly_review", {
    p_week_start: body.week,
    p_observations: reply.observations,
    p_suggestion: reply.suggestion,
    p_input_hash: inputHash,
    p_model: outcome.model,
    p_prompt_version: WEEKLY_REVIEW_PROMPT_VERSION,
  });
  // Saklanamadıysa metin yine döner (model zaten çağrıldı); sonraki açılış yeniden yazar (hak varsa).
  if (saveError) logError("save_weekly_review", saveError.message);

  await writeLog({
    model: outcome.model,
    ...outcome.tokenUsage,
    success: true,
    hasEnoughSignal: stats.tasks.coverage === "ok" || stats.nutrition.coverage === "ok",
  });

  return NextResponse.json(
    {
      review: {
        observations: reply.observations,
        suggestion: reply.suggestion,
        inputHash,
        generationCount: claim.generationCount,
        generationLimit: claim.generationLimit ?? payload.generationLimit,
        generatedAt: typeof savedAt === "string" ? savedAt : new Date().toISOString(),
        saved: !saveError,
      },
    },
    { headers: NO_STORE },
  );
}
