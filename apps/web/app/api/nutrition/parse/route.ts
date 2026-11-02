import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { addDaysToDateKey, getIstanbulDateKey, type NutritionDaySummary } from "@lumimate/shared";
import { createAIChatLog } from "@/lib/ai/ai-logger";
import { createClaudeClient, describeProviderError } from "@/lib/ai/anthropic-client";
import { AI_DAILY_LIMIT_REACHED_MESSAGE, consumeAIUsage } from "@/lib/ai/rate-limit";
import { describeNutritionFailure, getNutritionModel, type NutritionParseOutcome } from "@/lib/ai/nutrition/common";
import {
  MAX_LIBRARY_FOODS,
  MAX_PORTION_ROWS,
  PORTION_HISTORY_DAYS,
  toLibraryFoods,
  toPortionHistory,
  toTodaySummary,
} from "@/lib/ai/nutrition/context";
import { groundMealParseResult } from "@/lib/ai/nutrition/grounding";
import { NUTRITION_LABEL_PROMPT_VERSION, parseNutritionLabel, type LabelParseResult } from "@/lib/ai/nutrition/label-parser";
import { NUTRITION_MEAL_PROMPT_VERSION, parseMealText, type MealParseResult } from "@/lib/ai/nutrition/meal-parser";
import { NUTRITION_PLATE_PROMPT_VERSION, parsePlatePhoto } from "@/lib/ai/nutrition/plate-parser";
import { MAX_NUTRITION_REQUEST_BYTES, resolveMealParseDay, validateNutritionParseBody } from "@/lib/ai/nutrition/request-body";
import { getReferenceIndex } from "@/lib/nutrition-reference/dataset";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

const NUTRITION_PARSE_ROUTE = "/api/nutrition/parse";
// Opus ayrıştırması tipik olarak 3-13 sn sürer (2026-10-30 ölçümü); istemci zaman aşımı 60 sn ve bir yeniden deneme.
export const maxDuration = 60;
const NUTRITION_MODEL = getNutritionModel();

type ParseKind = "meal" | "label" | "plate";

// Tabak fotoğrafı da öğün ayrıştırmasıdır: ai_logs route_type check'i değişmesin diye nutrition_parse olarak, kendi
// prompt sürümüyle loglanır.
const ROUTE_TYPES = { meal: "nutrition_parse", label: "nutrition_label", plate: "nutrition_parse" } as const;
const PROMPT_VERSIONS = {
  meal: NUTRITION_MEAL_PROMPT_VERSION,
  label: NUTRITION_LABEL_PROMPT_VERSION,
  plate: NUTRITION_PLATE_PROMPT_VERSION,
} as const;

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function logNutritionError(scope: string, error: unknown) {
  // Yalnız hata özeti loglanır; kullanıcı metni, görsel ve bağlam bu fonksiyona hiç verilmez.
  console.error(`[api/nutrition/parse] ${scope}`, error);
}

function getLatencyMs(startedAt: number) {
  return Math.max(0, Date.now() - startedAt);
}

function isAuthSessionMissingError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.name === "AuthSessionMissingError" || error.message.toLowerCase().includes("auth session missing");
}

function captureNutritionException({ errorType, kind, status }: { errorType: string; kind: ParseKind; status?: number }) {
  Sentry.withScope((scope) => {
    // Sentry sadece runtime hata sinyali alır; metin, görsel ve kütüphane bağlamı hiçbir extra'ya eklenmez.
    scope.setTag("route", NUTRITION_PARSE_ROUTE);
    scope.setTag("ai_error_type", errorType);
    scope.setTag("model", NUTRITION_MODEL);
    scope.setTag("prompt_version", PROMPT_VERSIONS[kind]);
    scope.setTag("nutrition_parse_kind", kind);

    if (typeof status === "number") {
      scope.setTag("provider_status", String(status));
    }

    Sentry.captureException(new Error(errorType));
  });
}

async function getAuthenticatedUser() {
  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);

  if (userError || !user) {
    if (userError && !isAuthSessionMissingError(userError)) {
      logNutritionError("auth.getClaims", userError);
    }

    return { supabase, user: null };
  }

  return { supabase, user };
}

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

// Bağlam oturum sahibinin verisinden okunur (RLS + user_id filtresi); istemci gövdesindeki bağlama güvenilmez.
// Gün kayıtları, kalemlerin ekleneceği seçili günden okunur ("bir tane daha" o günün kayıtlarına göre çözülür).
async function readMealParseContext(supabase: ServerSupabaseClient, userId: string, day: string) {
  const [dayResult, foodsResult] = await Promise.all([
    supabase.rpc("get_nutrition_day", { p_day: day }),
    supabase
      .from("foods")
      .select("id, name, aliases, serving_description, serving_grams, kcal, protein_g, carbs_g, fat_g")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(MAX_LIBRARY_FOODS),
  ]);

  if (dayResult.error || foodsResult.error) {
    return { ok: false as const, error: dayResult.error ?? foodsResult.error };
  }

  const entries = (dayResult.data as NutritionDaySummary | null)?.entries;

  return {
    ok: true as const,
    dayEntries: toTodaySummary(Array.isArray(entries) ? entries : []),
    library: toLibraryFoods(foodsResult.data ?? []),
  };
}

// Kullanıcının son kayıtlarından tipik porsiyonlar (öğün ve tabak ayrıştırmasında gram tahminini kişiselleştirir).
// Yalnız iyileştirmedir: okunamazsa loglanır ve boş listeyle devam edilir.
async function readPortionHistory(supabase: ServerSupabaseClient, userId: string) {
  const { data, error } = await supabase
    .from("meal_entries")
    .select("name, grams, quantity, unit")
    .eq("user_id", userId)
    .gte("eaten_on", addDaysToDateKey(getIstanbulDateKey(), -PORTION_HISTORY_DAYS))
    .not("grams", "is", null)
    .order("eaten_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(MAX_PORTION_ROWS);

  if (error) {
    logNutritionError("portion_history.read", error);
    return [];
  }
  return toPortionHistory(data ?? []);
}

function toResponseBody(kind: ParseKind, outcome: NutritionParseOutcome<MealParseResult | LabelParseResult> & { status: "ok" }) {
  // Öğün ve tabak kalemlerinin değerleri besin referansına bağlanır; eşleşmeyen kalem AI tahmini olarak işaretli döner.
  return kind === "label"
    ? { kind, label: outcome.data as LabelParseResult }
    : { kind, ...groundMealParseResult(outcome.data as MealParseResult, getReferenceIndex()) };
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const contentLength = Number(request.headers.get("content-length") ?? "0");

  // Büyük gövde JSON parse edilmeden reddedilir; Vercel de 4,5 MB üstünü keser.
  if (Number.isFinite(contentLength) && contentLength > MAX_NUTRITION_REQUEST_BYTES) {
    return errorResponse("İstek çok büyük.", 413);
  }

  const { supabase, user } = await getAuthenticatedUser();

  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const body = await request.json().catch(() => null);
  const validation = validateNutritionParseBody(body);
  const requestedKind: ParseKind | null =
    body && typeof body === "object" && (body.kind === "meal" || body.kind === "label" || body.kind === "plate") ? body.kind : null;

  const writeLog = (
    kind: ParseKind | null,
    fields: Omit<Parameters<typeof createAIChatLog>[0], "supabase" | "userId" | "route" | "routeType" | "promptVersion" | "latencyMs">,
  ) =>
    createAIChatLog({
      supabase,
      userId: user.id,
      route: NUTRITION_PARSE_ROUTE,
      routeType: kind ? ROUTE_TYPES[kind] : "validation_error",
      promptVersion: kind ? PROMPT_VERSIONS[kind] : null,
      latencyMs: getLatencyMs(startedAt),
      ...fields,
    });

  if (!validation.ok) {
    await writeLog(requestedKind, {
      success: false,
      errorType: validation.errorType,
      errorMessage: "Nutrition parse request validation failed.",
    });

    return errorResponse(validation.message, validation.status);
  }

  const parseRequest = validation.request;
  const kind = parseRequest.kind;
  const mealDay = parseRequest.kind === "meal" ? resolveMealParseDay(parseRequest.day, getIstanbulDateKey()) : null;
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();

  // Yapılandırma eksikse kota tüketilmeden dönülür.
  if (!apiKey) {
    logNutritionError("missing ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY is not configured.");
    await writeLog(kind, {
      model: NUTRITION_MODEL,
      success: false,
      errorType: "missing_provider_config",
      errorMessage: "AI provider is not configured.",
    });

    return errorResponse("Lumi şu an kullanılamıyor. Biraz sonra tekrar dene.", 500);
  }

  // Bağlam okunamazsa kota tüketilmeden dönülür.
  const [mealContext, portions] = await Promise.all([
    mealDay ? readMealParseContext(supabase, user.id, mealDay) : null,
    kind === "label" ? [] : readPortionHistory(supabase, user.id),
  ]);

  if (mealContext && !mealContext.ok) {
    logNutritionError("nutrition_context.read", mealContext.error);
    await writeLog(kind, {
      success: false,
      errorType: "nutrition_context_read_failed",
      errorMessage: "Nutrition context read failed.",
    });

    return errorResponse("Beslenme verileri okunamadı. Tekrar dene.", 500);
  }

  const usage = await consumeAIUsage(supabase);

  if (usage.error) {
    logNutritionError("ai_usage.consume", usage.error);
    await writeLog(kind, {
      success: false,
      errorType: "ai_usage_limit_check_failed",
      errorMessage: "AI usage limit check failed.",
    });

    return errorResponse("Günlük AI hakkın kontrol edilemedi. Biraz sonra tekrar dene.", 500);
  }

  if (!usage.data?.allowed) {
    await writeLog(kind, {
      success: false,
      errorType: "ai_daily_limit_reached",
      errorMessage: "AI daily usage limit reached.",
    });

    return errorResponse(AI_DAILY_LIMIT_REACHED_MESSAGE, 429);
  }

  const client = createClaudeClient(apiKey);
  let outcome: NutritionParseOutcome<MealParseResult | LabelParseResult>;

  try {
    outcome =
      parseRequest.kind === "meal"
        ? await parseMealText(client, {
            model: NUTRITION_MODEL,
            text: parseRequest.text,
            now: new Date(),
            day: mealDay ?? undefined,
            dayEntries: mealContext?.ok ? mealContext.dayEntries : [],
            library: mealContext?.ok ? mealContext.library : [],
            portions,
            signal: request.signal,
          })
        : parseRequest.kind === "plate"
          ? await parsePlatePhoto(client, { model: NUTRITION_MODEL, image: parseRequest.image, now: new Date(), portions, signal: request.signal })
          : await parseNutritionLabel(client, {
              model: NUTRITION_MODEL,
              image: parseRequest.image,
              productName: parseRequest.productName,
              signal: request.signal,
            });
  } catch (providerError) {
    const failure = describeProviderError(providerError);

    logNutritionError(`anthropic.${failure.errorType}`, failure.logDetails);
    captureNutritionException({ errorType: failure.errorType, kind, status: failure.status });
    await writeLog(kind, {
      model: NUTRITION_MODEL,
      success: false,
      errorType: failure.errorType,
      errorMessage: failure.errorMessage,
    });

    return errorResponse("Lumi'den cevap alınamadı. Biraz sonra tekrar dene.", 502);
  }

  if (outcome.status !== "ok") {
    const failure = describeNutritionFailure(outcome);

    logNutritionError(`anthropic.${failure.errorType}`, {
      stopReason: outcome.stopReason,
      model: outcome.model,
      messageId: outcome.messageId,
      reason: outcome.status === "invalid_output" ? outcome.reason : undefined,
    });
    captureNutritionException({ errorType: failure.errorType, kind });
    await writeLog(kind, {
      model: outcome.model,
      ...outcome.tokenUsage,
      success: false,
      errorType: failure.errorType,
      errorMessage: failure.errorMessage,
    });

    return errorResponse(failure.userMessage, failure.httpStatus);
  }

  await writeLog(kind, {
    model: outcome.model,
    ...outcome.tokenUsage,
    success: true,
  });

  return NextResponse.json(toResponseBody(kind, outcome));
}
