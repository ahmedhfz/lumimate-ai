import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { getIstanbulDateKey, type NutritionDaySummary } from "@lumimate/shared";
import { createAIChatLog } from "@/lib/ai/ai-logger";
import { createClaudeClient, describeProviderError } from "@/lib/ai/anthropic-client";
import { AI_DAILY_LIMIT_REACHED_MESSAGE, consumeAIUsage } from "@/lib/ai/rate-limit";
import { describeNutritionFailure, getNutritionModel, type NutritionParseOutcome } from "@/lib/ai/nutrition/common";
import { MAX_LIBRARY_FOODS, toLibraryFoods, toTodaySummary } from "@/lib/ai/nutrition/context";
import { NUTRITION_LABEL_PROMPT_VERSION, parseNutritionLabel, type LabelParseResult } from "@/lib/ai/nutrition/label-parser";
import { NUTRITION_MEAL_PROMPT_VERSION, parseMealText, type MealParseResult } from "@/lib/ai/nutrition/meal-parser";
import { MAX_NUTRITION_REQUEST_BYTES, validateNutritionParseBody } from "@/lib/ai/nutrition/request-body";
import { createClient } from "@/lib/supabase/server";

const NUTRITION_PARSE_ROUTE = "/api/nutrition/parse";
const NUTRITION_MODEL = getNutritionModel();

type ParseKind = "meal" | "label";

const ROUTE_TYPES = { meal: "nutrition_parse", label: "nutrition_label" } as const;
const PROMPT_VERSIONS = { meal: NUTRITION_MEAL_PROMPT_VERSION, label: NUTRITION_LABEL_PROMPT_VERSION } as const;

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
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    if (userError && !isAuthSessionMissingError(userError)) {
      logNutritionError("auth.getUser", userError);
    }

    return { supabase, user: null };
  }

  return { supabase, user };
}

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

// Bağlam oturum sahibinin verisinden okunur (RLS + user_id filtresi); istemci gövdesindeki bağlama güvenilmez.
async function readMealParseContext(supabase: ServerSupabaseClient, userId: string) {
  const [dayResult, foodsResult] = await Promise.all([
    supabase.rpc("get_nutrition_day", { p_day: getIstanbulDateKey() }),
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
    todaySummary: toTodaySummary(Array.isArray(entries) ? entries : []),
    library: toLibraryFoods(foodsResult.data ?? []),
  };
}

function toResponseBody(kind: ParseKind, outcome: NutritionParseOutcome<MealParseResult | LabelParseResult> & { status: "ok" }) {
  return kind === "meal"
    ? { kind, ...(outcome.data as MealParseResult) }
    : { kind, label: outcome.data as LabelParseResult };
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
    return errorResponse("Oturum bulunamadi.", 401);
  }

  const body = await request.json().catch(() => null);
  const validation = validateNutritionParseBody(body);
  const requestedKind: ParseKind | null =
    body && typeof body === "object" && (body.kind === "meal" || body.kind === "label") ? body.kind : null;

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

    return errorResponse("AI servisi su an yapilandirilmamis.", 500);
  }

  // Bağlam okunamazsa kota tüketilmeden dönülür.
  const mealContext = kind === "meal" ? await readMealParseContext(supabase, user.id) : null;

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

    return errorResponse("AI kullanim limiti kontrol edilemedi.", 500);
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
            todaySummary: mealContext?.ok ? mealContext.todaySummary : [],
            library: mealContext?.ok ? mealContext.library : [],
          })
        : await parseNutritionLabel(client, {
            model: NUTRITION_MODEL,
            image: parseRequest.image,
            productName: parseRequest.productName,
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

    return errorResponse("AI cevabi alinamadi.", 502);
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
