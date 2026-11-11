/**
 * Google Calendar istemcisinin tek hata tipi. Ham Google mesajı dışarı taşınmaz: `message` bizim Türkçe metnimizdir,
 * `reason` yalnız Google'ın makine-okur nedenidir (ör. "rateLimitExceeded"), `status` HTTP kodudur.
 *
 * Kodlar:
 * - reauth: erişim belirteci geçersiz ya da kapsam yetersiz; kullanıcının Google bağlantısını yenilemesi gerekir.
 * - forbidden: kullanıcının bu takvimde/etkinlikte yetkisi yok.
 * - not_found: takvim ya da etkinlik yok (ya da silinmiş).
 * - conflict: etkinlik bu arada değişti (412) ya da kimlik çakıştı (409).
 * - rate_limited: Google hız/kota sınırı.
 * - unavailable: 5xx, zaman aşımı, ağ hatası ya da okunamayan yanıt.
 * - invalid: girdi doğrulaması ya da Google 400.
 */
export type GoogleCalendarErrorCode =
  | "reauth"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "unavailable"
  | "invalid";

export const GOOGLE_CALENDAR_ERROR_MESSAGES: Record<GoogleCalendarErrorCode, string> = {
  reauth: "Google Takvim bağlantısının yenilenmesi gerekiyor.",
  forbidden: "Bu takvimde ya da etkinlikte değişiklik yetkin yok.",
  not_found: "Takvim ya da etkinlik bulunamadı.",
  conflict: "Etkinlik bu arada değişti; güncel hâlini görüp yeniden dene.",
  rate_limited: "Google Takvim şu an çok fazla istek aldı; biraz sonra yeniden dene.",
  unavailable: "Google Takvim'e şu an ulaşılamıyor.",
  invalid: "Takvim isteği geçersiz.",
};

export class GoogleCalendarError extends Error {
  readonly code: GoogleCalendarErrorCode;
  readonly status?: number;
  readonly reason?: string;

  constructor(
    code: GoogleCalendarErrorCode,
    message?: string,
    details: { status?: number; reason?: string; cause?: unknown } = {},
  ) {
    super(message ?? GOOGLE_CALENDAR_ERROR_MESSAGES[code], details.cause === undefined ? undefined : { cause: details.cause });
    this.name = "GoogleCalendarError";
    this.code = code;
    if (details.status !== undefined) this.status = details.status;
    if (details.reason !== undefined) this.reason = details.reason;
  }
}

export function isGoogleCalendarError(value: unknown): value is GoogleCalendarError {
  return value instanceof GoogleCalendarError;
}

/** Girdi doğrulama hatası kısayolu. */
export function invalidInput(message: string): GoogleCalendarError {
  return new GoogleCalendarError("invalid", message);
}

const RATE_LIMIT_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded"]);
const QUOTA_REASONS = new Set(["quotaExceeded", "dailyLimitExceeded"]);
const SCOPE_REASONS = new Set(["insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"]);

/** Google hata gövdesinden (`{ error: { errors: [{ reason }], details: [{ reason }], status, message } }`) nedenleri toplar. */
export function readGoogleErrorReasons(body: unknown): string[] {
  if (!body || typeof body !== "object") return [];
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== "object") return [];
  const reasons: string[] = [];
  const { errors, details, status } = error as { errors?: unknown; details?: unknown; status?: unknown };
  for (const list of [errors, details]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const reason = item && typeof item === "object" ? (item as { reason?: unknown }).reason : undefined;
      if (typeof reason === "string" && reason) reasons.push(reason);
    }
  }
  if (typeof status === "string" && status) reasons.push(status);
  return reasons;
}

function readGoogleErrorMessage(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== "object") return "";
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" ? message : "";
}

export type GoogleErrorClass =
  | { kind: "auth" }
  | { kind: "rate_limit" }
  | { kind: "server" }
  | { kind: "final"; code: GoogleCalendarErrorCode; reason?: string };

/**
 * HTTP durumu + hata gövdesini istemcinin karar sınıfına çevirir. Yeniden deneme kararını istemci verir:
 * auth → bir kez yenile; rate_limit → bir kez bekle; server → yalnız idempotent isteklerde bir kez tekrar.
 */
export function classifyGoogleError(status: number, body: unknown): GoogleErrorClass {
  const reasons = readGoogleErrorReasons(body);
  const primaryReason = reasons[0];

  if (status === 401) return { kind: "auth" };
  if (status === 429) return { kind: "rate_limit" };
  if (status === 403) {
    if (reasons.some((reason) => RATE_LIMIT_REASONS.has(reason))) return { kind: "rate_limit" };
    if (
      reasons.some((reason) => SCOPE_REASONS.has(reason)) ||
      /insufficient authentication scopes/i.test(readGoogleErrorMessage(body))
    ) {
      return { kind: "final", code: "reauth", reason: primaryReason };
    }
    if (reasons.some((reason) => QUOTA_REASONS.has(reason))) {
      return { kind: "final", code: "rate_limited", reason: primaryReason };
    }
    return { kind: "final", code: "forbidden", reason: primaryReason };
  }
  if (status === 404 || status === 410) return { kind: "final", code: "not_found", reason: primaryReason };
  if (status === 409 || status === 412) return { kind: "final", code: "conflict", reason: primaryReason };
  if (status === 400) return { kind: "final", code: "invalid", reason: primaryReason };
  if (status >= 500) return { kind: "server" };
  return { kind: "final", code: "unavailable", reason: primaryReason };
}
