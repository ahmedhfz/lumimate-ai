// Kişisel API'nin (ana ekran kısayolları: HTTP Shortcuts, Tasker) ortak sabitleri. Hem route'lar hem Ayarlar arayüzü
// kullanır; tarayıcıya güvenlidir (sır yok). Sınırlar veritabanındaki kurallarla aynıdır
// (supabase/migrations/20261113120000_add_personal_api_keys.sql); kanonik belge docs/PERSONAL_API.md.

export const PERSONAL_API_PATHS = {
  tasks: "/api/v1/tasks",
  water: "/api/v1/water",
} as const;

/** "lm_" + 32 rastgele baytın base64url'i (dolgusuz, 43 karakter). */
export const PERSONAL_API_KEY_PATTERN = /^lm_[A-Za-z0-9_-]{43}$/;

/** Listede gösterilen ön ek: anahtarın ilk 11 karakteri ("lm_" + 8). */
export const PERSONAL_API_KEY_PREFIX_LENGTH = 11;

export const PERSONAL_API_LIMITS = {
  /** Kullanıcı başına etkin anahtar. */
  maxActiveKeys: 5,
  /** 24 saatte üretilebilen anahtar (iptal edilenler dahil). */
  maxKeysPerDay: 10,
  keyNameMax: 40,
  /** Kullanıcı başına (bütün anahtarlar birlikte) başarılı istek. */
  requestsPerMinute: 10,
  requestsPerDay: 200,
  /** Görev metni (ham, ayrıştırmadan önce) ve başlık. */
  taskTextMax: 200,
  waterMinMl: 1,
  waterMaxMl: 2000,
  /** İstek gövdesi üst sınırı (bayt). */
  bodyMaxBytes: 4096,
} as const;

/** İsteğe bağlı "Idempotency-Key" başlığı: aynı değerle yeniden gelen istek yeni kayıt açmaz. */
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

export function isPersonalApiKey(value: unknown): value is string {
  return typeof value === "string" && PERSONAL_API_KEY_PATTERN.test(value);
}
