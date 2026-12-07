import type { SupabaseClient } from "@supabase/supabase-js";

export type AIChatRouteType =
  | "normal_chat"
  | "memory_remember"
  | "memory_forget"
  | "memory_ambiguous"
  | "memory_rejected"
  | "provider_error"
  | "validation_error"
  | "auth_error"
  | "nutrition_parse"
  | "nutrition_label"
  | "ai_action"
  | "weekly_review"
  | "memory_revision"
  | "memory_migration";

/**
 * Araç döngüsü sayaçları (migration 20261111160000). Yalnız sayı; araç adı, argüman ya da sonuç loglanmaz.
 * - toolCalls: çalıştırılan araç çağrısı, toolWrites: uygulanan yazma, toolFailures: hata dönen çağrı,
 *   iterations: yapılan model isteği.
 * - webSearchRequests: faturalanan web araması (migration 20261113180000). Yalnız web araması o turda modele
 *   verildiyse gönderilir: bayrak kapalıyken kolon migration'dan bağımsız kalır. Sorgu ve URL loglanmaz.
 */
export type AIToolLogCounters = {
  toolCalls?: number | null;
  toolWrites?: number | null;
  toolFailures?: number | null;
  iterations?: number | null;
  webSearchRequests?: number | null;
  /**
   * Bellek revizyonunun işlem sayıları (migration 20261118100000; yalnız `memory_revision` / `memory_migration`
   * satırlarında). Bellek içeriği loglanmaz.
   */
  memoryAdds?: number | null;
  memoryReplaces?: number | null;
  memoryDeletes?: number | null;
};

type CreateAIChatLogParams = {
  supabase: SupabaseClient;
  userId: string;
  threadId?: string | null;
  messageId?: string | null;
  route?: string;
  routeType: AIChatRouteType;
  model?: string | null;
  promptVersion?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  latencyMs?: number | null;
  success: boolean;
  errorType?: string | null;
  errorMessage?: string | null;
  memoryCount?: number | null;
  contextUnavailableCount?: number | null;
  hasEnoughSignal?: boolean | null;
} & AIToolLogCounters;

const AI_CHAT_ROUTE = "/api/ai/chat";

/**
 * Sayaç kolonları yalnız değer verildiğinde gönderilir: araçsız kayıtlar (bellek, doğrulama) migration'dan bağımsız
 * yazılmaya devam eder.
 */
function toolCounterColumns(params: AIToolLogCounters) {
  const columns: Record<string, number> = {};
  const entries: [string, number | null | undefined][] = [
    ["tool_calls", params.toolCalls],
    ["tool_writes", params.toolWrites],
    ["tool_failures", params.toolFailures],
    ["iterations", params.iterations],
    ["web_search_requests", params.webSearchRequests],
    ["memory_adds", params.memoryAdds],
    ["memory_replaces", params.memoryReplaces],
    ["memory_deletes", params.memoryDeletes],
  ];
  for (const [column, value] of entries) {
    const normalized = normalizeOptionalInteger(value);
    if (normalized !== null) columns[column] = normalized;
  }
  return columns;
}
const MAX_TEXT_LENGTH = 120;
const MAX_ERROR_MESSAGE_LENGTH = 300;

export async function createAIChatLog(params: CreateAIChatLogParams) {
  try {
    // Observability chat akisini dusurmemeli; log insert hatasi sadece server log'a duser.
    const { error } = await params.supabase.from("ai_logs").insert({
      user_id: params.userId,
      thread_id: params.threadId ?? null,
      message_id: params.messageId ?? null,
      route: params.route ?? AI_CHAT_ROUTE,
      route_type: params.routeType,
      model: normalizeText(params.model, MAX_TEXT_LENGTH),
      prompt_version: normalizeText(params.promptVersion, MAX_TEXT_LENGTH),
      input_tokens: normalizeOptionalInteger(params.inputTokens),
      output_tokens: normalizeOptionalInteger(params.outputTokens),
      total_tokens: normalizeOptionalInteger(params.totalTokens),
      latency_ms: normalizeOptionalInteger(params.latencyMs),
      success: params.success,
      error_type: normalizeText(params.errorType, 80),
      error_message: sanitizeErrorMessage(params.errorMessage),
      memory_count: normalizeInteger(params.memoryCount, 0),
      context_unavailable_count: normalizeInteger(params.contextUnavailableCount, 0),
      has_enough_signal: typeof params.hasEnoughSignal === "boolean" ? params.hasEnoughSignal : null,
      ...toolCounterColumns(params),
    });

    if (error) {
      console.error("[ai-logger] write_failed", sanitizeErrorMessage(error.message));
    }
  } catch (error) {
    console.error("[ai-logger] unexpected_write_failed", sanitizeErrorMessage(getErrorMessage(error)));
  }
}

export function sanitizeErrorMessage(message: string | null | undefined) {
  const normalizedMessage = collapseWhitespace(message ?? "");

  if (!normalizedMessage) {
    return null;
  }

  // Secret benzeri hata metinleri DB log'una aynen yazilmaz.
  if (containsSensitiveErrorSignal(normalizedMessage)) {
    return "Sensitive error redacted.";
  }

  return normalizedMessage.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

function normalizeText(value: string | null | undefined, maxLength: number) {
  const normalizedValue = collapseWhitespace(value ?? "");
  return normalizedValue ? normalizedValue.slice(0, maxLength) : null;
}

function normalizeOptionalInteger(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }

  return Math.max(0, Math.round(value));
}

function normalizeInteger(value: number | null | undefined, fallback: number) {
  return normalizeOptionalInteger(value) ?? fallback;
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  return typeof error === "string" ? error : "Unknown AI log write error.";
}

function containsSensitiveErrorSignal(value: string) {
  return /\b(api\s*key|x-api-key|authorization|bearer|token|password|secret|private\s*key|service\s*role|jwt)\b/i.test(
    value,
  );
}

function collapseWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}
