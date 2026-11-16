// Takvim adresinin (gizli, salt-okunur iCalendar beslemesi) ortak sabitleri. Hem route hem Ayarlar arayüzü kullanır;
// tarayıcıya güvenlidir (sır yok). Sınırlar veritabanındaki kurallarla aynıdır
// (supabase/migrations/20261116120000_add_calendar_feeds.sql); kanonik belge docs/CALENDAR_FEED.md.

/** Adresin yolu: /api/v1/calendar/<belirteç>.ics (proxy.ts /api/v1/ yollarına girmez; çerezsiz). */
export const CALENDAR_FEED_PATH_PREFIX = "/api/v1/calendar/";
export const CALENDAR_FEED_EXTENSION = ".ics";

/** "lmc_" + 32 rastgele baytın base64url'i (dolgusuz, 43 karakter). */
export const CALENDAR_FEED_TOKEN_PATTERN = /^lmc_[A-Za-z0-9_-]{43}$/;

/** Ayarlar'da gösterilen ön ek: belirtecin ilk 12 karakteri ("lmc_" + 8). */
export const CALENDAR_FEED_TOKEN_PREFIX_LENGTH = 12;

export const CALENDAR_FEED_LIMITS = {
  /** Beslemedeki gün aralığı (İstanbul bugününe göre); veritabanı uygular. */
  pastDays: 30,
  futureDays: 365,
  /** En çok görev (en yakın günler önce); veritabanı uygular. */
  maxEvents: 2000,
  /** Kullanıcı başına başarılı okuma; veritabanı uygular. */
  readsPerMinute: 10,
  readsPerDay: 1000,
  /** Bitişi olmayan saatli görevin takvimdeki süresi (gün sonunu aşmaz). */
  defaultDurationMinutes: 30,
  /** Bozuk kayıtta takvimi şişirmesin diye saatli etkinliğin en uzun süresi. */
  maxDurationMinutes: 7 * 24 * 60,
} as const;

export function isCalendarFeedToken(value: unknown): value is string {
  return typeof value === "string" && CALENDAR_FEED_TOKEN_PATTERN.test(value);
}

/** Yol parçası ("lmc_….ics" ya da uzantısız) → belirteç; biçim tutmuyorsa null (veritabanına gidilmez). */
export function readCalendarFeedToken(segment: string | null | undefined): string | null {
  if (typeof segment !== "string") return null;
  const token = segment.endsWith(CALENDAR_FEED_EXTENSION) ? segment.slice(0, -CALENDAR_FEED_EXTENSION.length) : segment;
  return isCalendarFeedToken(token) ? token : null;
}

export function calendarFeedPath(token: string) {
  return `${CALENDAR_FEED_PATH_PREFIX}${token}${CALENDAR_FEED_EXTENSION}`;
}

/** Takvim uygulamasına verilecek tam adres (köken sayfanın ya da isteğin kökenidir). */
export function calendarFeedUrl(origin: string, token: string) {
  return `${origin.replace(/\/+$/, "")}${calendarFeedPath(token)}`;
}
