import type Anthropic from "@anthropic-ai/sdk";
import { SERVER_SIDE_FALLBACK_BETA, toTokenUsage } from "../anthropic-client.ts";

// Öğün ve etiket ayrıştırıcılarının ortak request, cevap çözümleme ve sayı doğrulama parçaları.

export const DEFAULT_NUTRITION_MODEL = "claude-opus-5-6";
export const NUTRITION_MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
export const NUTRITION_TIME_ZONE = "Europe/Istanbul";

// Thinking max_tokens'a dahildir; 30 kalemlik çıktı ve medium effort düşünme için non-streaming güvenli tavan.
const NUTRITION_MAX_TOKENS = 16000;

export type NutritionMeal = (typeof NUTRITION_MEALS)[number];

export type NutritionClient = {
  beta: {
    messages: {
      create(
        params: Anthropic.Beta.MessageCreateParamsNonStreaming,
        options?: { signal?: AbortSignal },
      ): PromiseLike<Anthropic.Beta.BetaMessage>;
    };
  };
};

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; reason: string };

export type StructuredReply<T> =
  | { status: "ok"; data: T }
  | { status: "refusal"; category: string | null }
  | { status: "max_tokens" }
  | { status: "schema_failed" }
  | { status: "empty" }
  | { status: "invalid_output"; reason: string };

export type NutritionParseOutcome<T> = StructuredReply<T> & {
  model: string;
  messageId: string;
  stopReason: Anthropic.Beta.BetaMessage["stop_reason"];
  tokenUsage: ReturnType<typeof toTokenUsage>;
};

export function getNutritionModel(env: Record<string, string | undefined> = process.env) {
  return env.ANTHROPIC_NUTRITION_MODEL?.trim() || DEFAULT_NUTRITION_MODEL;
}

export function buildStructuredNutritionRequest({
  model,
  system,
  content,
  schema,
}: {
  model: string;
  system: string;
  content: Anthropic.Beta.BetaContentBlockParam[];
  schema: Record<string, unknown>;
}): Anthropic.Beta.MessageCreateParamsNonStreaming {
  // Opus 5.6'da thinking kapatılamaz; sampling, prefill ve zorlanmış tool_choice 400 döner. Doğruluk için effort medium.
  // Safety classifier reddi server-side fallback ile kategoriye uygun modelde tekrar denenir.
  return {
    model,
    max_tokens: NUTRITION_MAX_TOKENS,
    system,
    messages: [{ role: "user", content }],
    output_config: {
      effort: "medium",
      format: { type: "json_schema", schema },
    },
    betas: [SERVER_SIDE_FALLBACK_BETA],
    fallbacks: "default",
  };
}

export function resolveStructuredReply<T>(
  message: Pick<Anthropic.Beta.BetaMessage, "content" | "stop_reason" | "stop_details">,
  validate: (value: unknown) => ValidationResult<T>,
): StructuredReply<T> {
  // Content okunmadan önce stop_reason kontrol edilir; refusal, max_tokens ve şema hatası çıktısı şemaya uymayabilir.
  // Kurulu SDK'nın stop_reason tipi schema_enforcement_failed'ı henüz tanımıyor; bu yüzden düz metin olarak karşılaştırılır.
  const stopReason: string | null = message.stop_reason;

  if (message.stop_reason === "refusal") {
    return { status: "refusal", category: message.stop_details?.category ?? null };
  }

  if (message.stop_reason === "max_tokens") {
    return { status: "max_tokens" };
  }

  // Opus 5.6 / Sonnet 5.6 çıktıyı şemaya uyduramazsa HTTP 200 ile bunu döner; içerik yarım olabilir, okunmadan atılır.
  if (stopReason === "schema_enforcement_failed") {
    return { status: "schema_failed" };
  }

  const text = message.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("")
    .trim();

  if (!text) {
    return { status: "empty" };
  }

  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    return { status: "invalid_output", reason: "json_parse_failed" };
  }

  // Şema garantisi sayı aralıklarını kapsamaz; uygulama sınırları her durumda ayrıca doğrulanır.
  const validated = validate(value);

  return validated.ok ? { status: "ok", data: validated.value } : { status: "invalid_output", reason: validated.reason };
}

export async function runStructuredNutritionRequest<T>(
  client: NutritionClient,
  params: Anthropic.Beta.MessageCreateParamsNonStreaming,
  validate: (value: unknown) => ValidationResult<T>,
  signal?: AbortSignal,
): Promise<NutritionParseOutcome<T>> {
  // Provider hataları burada yakalanmaz; route describeProviderError ile log/Sentry yoluna bağlar. İstemci bağlantıyı
  // keserse (panel kapandı) çağrı da iptal edilir.
  const message = await client.beta.messages.create(params, signal ? { signal } : undefined);

  return {
    ...resolveStructuredReply(message, validate),
    model: message.model || params.model,
    messageId: message.id,
    stopReason: message.stop_reason,
    tokenUsage: toTokenUsage(message.usage),
  };
}

export function describeNutritionFailure(reply: Exclude<StructuredReply<unknown>, { status: "ok" }>) {
  // Kullanıcıya güvenli, kategori sızdırmayan mesaj döner; ayrıntı yalnız log'a gider.
  switch (reply.status) {
    case "refusal":
      return {
        errorType: "provider_refusal",
        errorMessage: `Provider refused the request (category: ${reply.category ?? "unknown"}).`,
        userMessage: "Bu girdiyi işleyemiyorum. Farklı bir şekilde yazıp tekrar deneyebilirsin.",
        httpStatus: 422,
      };
    case "max_tokens":
      return {
        errorType: "provider_max_tokens",
        errorMessage: "Provider reply hit max_tokens.",
        userMessage: "AI cevabı tamamlanamadı. Daha kısa yazıp tekrar deneyebilirsin.",
        httpStatus: 502,
      };
    case "schema_failed":
      return {
        errorType: "provider_schema_failed",
        errorMessage: "Provider reply did not match the schema (schema_enforcement_failed).",
        userMessage: "AI cevabı doğrulanamadı. Tekrar deneyebilirsin.",
        httpStatus: 502,
      };
    case "empty":
      return {
        errorType: "empty_provider_reply",
        errorMessage: "Provider returned empty reply.",
        userMessage: "Lumi'den cevap alınamadı. Biraz sonra tekrar dene.",
        httpStatus: 502,
      };
    case "invalid_output":
      return {
        errorType: "invalid_provider_output",
        errorMessage: `Provider output failed validation (${reply.reason}).`,
        userMessage: "AI cevabı doğrulanamadı. Tekrar deneyebilirsin.",
        httpStatus: 502,
      };
  }
}

export function formatIstanbulLocalTime(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("tr-TR", {
      timeZone: NUTRITION_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "long",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );

  return `${parts.year}-${parts.month}-${parts.day} ${parts.weekday} ${parts.hour}:${parts.minute}`;
}

/** İstanbul'daki takvim günü (YYYY-MM-DD). */
export function getIstanbulDayKey(now: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: NUTRITION_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Takvim gününün Türkçe gün adıyla gösterimi: "2026-10-29 Perşembe". */
export function formatDayKeyWithWeekday(dayKey: string) {
  const [year, month, day] = dayKey.split("-").map(Number);
  const weekday = new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", weekday: "long" }).format(new Date(Date.UTC(year, month - 1, day)));
  return `${dayKey} ${weekday}`;
}

// Sayı ve metin doğrulayıcıları: hata nedeni kullanıcı içeriği taşımaz, yalnız alan yolu ve kural adı içerir.

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type NumberBounds = { min?: number; max: number; exclusiveMin?: boolean; decimals?: number };

export function readNumber(
  value: unknown,
  path: string,
  { min = 0, max, exclusiveMin = false, decimals }: NumberBounds,
): ValidationResult<number> {
  if (value === undefined) {
    return { ok: false, reason: `${path}:missing` };
  }

  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { ok: false, reason: `${path}:not_finite_number` };
  }

  // Sınırlar yuvarlanmış değere uygulanır; 0.004 gibi bir miktar 0'a düşüp ">0" kuralını bozmasın.
  const rounded = decimals === undefined ? value : roundTo(value, decimals);

  if (exclusiveMin ? rounded <= min : rounded < min) {
    return { ok: false, reason: `${path}:below_min` };
  }

  if (rounded > max) {
    return { ok: false, reason: `${path}:above_max` };
  }

  return { ok: true, value: rounded };
}

export function readNullableNumber(value: unknown, path: string, bounds: NumberBounds): ValidationResult<number | null> {
  return value === null ? { ok: true, value: null } : readNumber(value, path, bounds);
}

export function readString(value: unknown, path: string, maxLength: number): ValidationResult<string> {
  if (value === undefined) {
    return { ok: false, reason: `${path}:missing` };
  }

  if (typeof value !== "string") {
    return { ok: false, reason: `${path}:not_string` };
  }

  const trimmed = value.trim();

  if (!trimmed) {
    return { ok: false, reason: `${path}:empty` };
  }

  if (trimmed.length > maxLength) {
    return { ok: false, reason: `${path}:too_long` };
  }

  return { ok: true, value: trimmed };
}

export function readNullableString(value: unknown, path: string, maxLength: number): ValidationResult<string | null> {
  if (value === null || (typeof value === "string" && !value.trim())) {
    return { ok: true, value: null };
  }

  return readString(value, path, maxLength);
}

export function roundTo(value: number, decimals: number) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export const NULLABLE_NUMBER_SCHEMA = { anyOf: [{ type: "number" }, { type: "null" }] };
export const NULLABLE_STRING_SCHEMA = { anyOf: [{ type: "string" }, { type: "null" }] };
