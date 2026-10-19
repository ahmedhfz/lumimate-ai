import Anthropic from "@anthropic-ai/sdk";

// AI route'larının ortak Anthropic client, hata eşleme ve token toplama yardımcıları.

const CLAUDE_REQUEST_TIMEOUT_MS = 60_000;

export const SERVER_SIDE_FALLBACK_BETA = "server-side-fallback-2026-07-01";

export function createClaudeClient(apiKey: string) {
  return new Anthropic({
    apiKey,
    // Serverless route'ta 10 dk varsayılan timeout ve iki retry, hata log/Sentry yolunu fonksiyon süre sınırının arkasına itmesin.
    timeout: CLAUDE_REQUEST_TIMEOUT_MS,
    maxRetries: 1,
    // ANTHROPIC_LOG=debug istek/cevap gövdesini, OTel content modu prompt'u span'e yazar; ikisi de env ile açılamasın.
    logLevel: "warn",
    openTelemetry: { traces: { contentMode: "metadata_only" } },
  });
}

// Typed SDK hataları mevcut provider_error/log/Sentry yollarına bağlanır; raw provider payload loglanmaz.
export function describeProviderError(error: unknown) {
  // APIConnectionError (timeout dahil) APIError alt sınıfıdır; status taşımadığı için önce ayrılır.
  if (error instanceof Anthropic.APIConnectionError) {
    return {
      errorType: "provider_fetch_failed",
      status: undefined,
      errorMessage: "Provider connection failed.",
      logDetails: { name: error.name, message: error.message },
    };
  }

  if (error instanceof Anthropic.APIError) {
    return {
      errorType: "provider_error",
      status: error.status,
      errorMessage: `Provider returned ${error.status ?? "unknown status"} ${error.type ?? "error"}.`,
      logDetails: { status: error.status, type: error.type, requestId: error.requestID },
    };
  }

  return {
    errorType: "provider_fetch_failed",
    status: undefined,
    errorMessage: "Provider request failed.",
    logDetails: error,
  };
}

type TokenCounts = Pick<
  Anthropic.Beta.BetaUsage,
  "input_tokens" | "output_tokens" | "cache_creation_input_tokens" | "cache_read_input_tokens"
>;

export function toTokenUsage(usage: TokenCounts & Partial<Pick<Anthropic.Beta.BetaUsage, "iterations">>) {
  // Fallback olursa top-level usage yalnız cevabı üreten denemeyi kapsar; deneme bazlı kaynak iterations'dır.
  const attempts: TokenCounts[] = (usage.iterations ?? []).filter(
    (iteration) => iteration.type === "message" || iteration.type === "fallback_message",
  );
  let inputTokens = 0;
  let outputTokens = 0;

  for (const attempt of attempts.length > 0 ? attempts : [usage]) {
    inputTokens +=
      attempt.input_tokens + (attempt.cache_creation_input_tokens ?? 0) + (attempt.cache_read_input_tokens ?? 0);
    outputTokens += attempt.output_tokens;
  }

  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
  };
}
