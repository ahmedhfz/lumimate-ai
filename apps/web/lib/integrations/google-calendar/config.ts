/**
 * Google Calendar entegrasyonunun yapılandırması (yalnız sunucu). Özellik bayrağı da buradan verilir: dört env birden
 * tanımlı ve geçerliyse özellik açıktır, değilse kapalıdır (`isGoogleCalendarEnabled`).
 *
 * Bu akış girişte kullanılan Google OAuth client'ından AYRI bir GCP projesindeki "Web application" client'ını kullanır;
 * Supabase'in `provider_token` yoluna dokunulmaz. Sırlar (client secret, şifreleme anahtarları) hiçbir loga yazılmaz:
 * yapılandırma nesnesi `toJSON`/`util.inspect` ile yazdırılsa bile yalnız gizli olmayan alanlar görünür.
 */

import { inspect } from "node:util";

export const GOOGLE_AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
export const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";

export const GOOGLE_CALENDAR_EVENTS_SCOPE = "https://www.googleapis.com/auth/calendar.events";
export const GOOGLE_CALENDAR_CALENDARLIST_READONLY_SCOPE = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";

/**
 * Google Tasks (asistanın görev araçları). İSTEĞE BAĞLI: ayrıntılı izinlerde kullanıcı vermezse bağlantı yine kurulur,
 * yalnız o hesapta görev araçları kapalıdır (`capabilities.tasks === false`); "Yeniden bağla" ile eklenebilir.
 */
export const GOOGLE_TASKS_SCOPE = "https://www.googleapis.com/auth/tasks";

/** İstenen kapsamlar, sırasıyla. `openid email` kimlik (sub) ve gösterim e-postası içindir. */
export const GOOGLE_CALENDAR_REQUESTED_SCOPES = [
  "openid",
  "email",
  GOOGLE_CALENDAR_EVENTS_SCOPE,
  GOOGLE_CALENDAR_CALENDARLIST_READONLY_SCOPE,
  GOOGLE_TASKS_SCOPE,
] as const;

/** Ayrıntılı izinlerde (granular consent) kullanıcı bunlardan birini vermezse bağlantı kurulmaz. */
export const GOOGLE_CALENDAR_REQUIRED_SCOPES = [
  GOOGLE_CALENDAR_EVENTS_SCOPE,
  GOOGLE_CALENDAR_CALENDARLIST_READONLY_SCOPE,
] as const;

/** Kullanıcı başına en çok bağlı Google hesabı (veritabanı da uygular: `save_google_calendar_account` → 54000). */
export const GOOGLE_CALENDAR_MAX_ACCOUNTS = 3;

/**
 * Plan/Bugün'de gösterilecek takvimlerin BÜTÜN hesaplardaki toplamı (veritabanı da uygular:
 * `set_google_calendar_account_display_calendars` → 54000). Seçimi null olan hesap (birincil takvim) 1 sayılır.
 */
export const GOOGLE_CALENDAR_MAX_DISPLAY_CALENDARS_TOTAL = 10;

/**
 * PKCE (S256). Google'ın web sunucusu rehberi `code_challenge`'ı web client'lar için ayrıca belgelemiyor; OpenID
 * discovery belgesi (`code_challenge_methods_supported: ["plain","S256"]`) sunucu düzeyinde desteği ilan ediyor.
 * Google bir gün web client'ta PKCE'yi reddederse (yetki dönüşünde ya da token takasında `invalid_request`) yalnız
 * bu bayrak kapatılır; state + çerez + client secret korumaları ayrıca durur.
 */
export const GOOGLE_CALENDAR_USE_PKCE = true;

/** Dönüş route'u. Durum çerezi yalnız bu yola gönderilir; env'deki dönüş adresinin yolu bununla aynı olmalıdır. */
export const GOOGLE_CALENDAR_CALLBACK_PATH = "/api/integrations/google-calendar/callback";

/** Bütün sonuçlar ayarlar ekranının AI sekmesine döner (`SettingsTab = "general" | "ai"`). */
export const GOOGLE_CALENDAR_RETURN_PATH = "/dashboard/settings";
export const GOOGLE_CALENDAR_RETURN_TAB = "ai";

export const GOOGLE_CALENDAR_ENV_KEYS = [
  "GOOGLE_CALENDAR_CLIENT_ID",
  "GOOGLE_CALENDAR_CLIENT_SECRET",
  "GOOGLE_CALENDAR_REDIRECT_URI",
  "INTEGRATION_TOKEN_KEY",
] as const;

export const INTEGRATION_TOKEN_KEY_PREVIOUS_ENV = "INTEGRATION_TOKEN_KEY_PREVIOUS";

export type GoogleCalendarConfig = {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Google konsolunda kayıtlı dönüş adresiyle birebir aynı (env'den; Host başlığından türetilmez). */
  readonly redirectUri: string;
  /** Dönüş adresinin kökeni; uygulamanın kanonik kökeni olarak da kullanılır (ayarlar ekranına yönlendirme). */
  readonly appOrigin: string;
  /** Dönüş adresi https ise çerezler Secure ve `__Secure-` önekli; yalnız localhost'ta http ile çalışılır. */
  readonly secureCookies: boolean;
  /** AES-256-GCM anahtarı (32 bayt). */
  readonly tokenKey: Buffer;
  /** Anahtar döndürme sırasında eski anahtar; yoksa null. */
  readonly previousTokenKey: Buffer | null;
};

type EnvSource = Record<string, string | undefined>;

const LOCALHOST_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const BASE64_KEY_PATTERN = /^[A-Za-z0-9+/_-]+={0,2}$/;

function readEnv(env: EnvSource, key: string): string {
  return env[key]?.trim() ?? "";
}

/** base64 (ya da base64url) metni çözer; tam 32 bayt değilse null. */
export function parseIntegrationKey(value: string): Buffer | null {
  const trimmed = value.trim();
  if (!trimmed || !BASE64_KEY_PATTERN.test(trimmed)) return null;
  const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
  const key = Buffer.from(normalized, "base64");
  return key.length === 32 ? key : null;
}

/** Dönüş adresi: https (yalnız localhost'ta http), sorgu/parça yok, yol dönüş route'u. Geçersizse null. */
export function parseRedirectUri(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  const isLocalhost = LOCALHOST_NAMES.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocalhost)) return null;
  if (url.search || url.hash || url.username || url.password) return null;
  if (url.pathname !== GOOGLE_CALENDAR_CALLBACK_PATH) return null;
  return url;
}

let reportedInvalidConfig = false;

function reportInvalidConfig(reason: string) {
  // Yalnız sabit bir neden kodu yazılır; değerler asla.
  if (reportedInvalidConfig) return;
  reportedInvalidConfig = true;
  console.error("[google-calendar] config_invalid", { reason });
}

/**
 * Yapılandırmayı env'den okur. Dört değişkenden hiçbiri yoksa sessizce null (özellik kapalı); bir kısmı varsa ya da
 * biri geçersizse null döner ve bir kez sabit bir neden kodu loglanır (`scripts/validate-env.mjs` aynı kuralı uygular).
 */
export function getGoogleCalendarConfig(env: EnvSource = process.env): GoogleCalendarConfig | null {
  const values = GOOGLE_CALENDAR_ENV_KEYS.map((key) => readEnv(env, key));
  const definedCount = values.filter(Boolean).length;
  if (definedCount === 0) return null;
  if (definedCount < GOOGLE_CALENDAR_ENV_KEYS.length) {
    reportInvalidConfig("partial_env");
    return null;
  }

  const [clientId, clientSecret, redirectUriValue, tokenKeyValue] = values;
  const redirectUri = parseRedirectUri(redirectUriValue);
  if (!redirectUri) {
    reportInvalidConfig("redirect_uri");
    return null;
  }

  const tokenKey = parseIntegrationKey(tokenKeyValue);
  if (!tokenKey) {
    reportInvalidConfig("token_key");
    return null;
  }

  const previousValue = readEnv(env, INTEGRATION_TOKEN_KEY_PREVIOUS_ENV);
  let previousTokenKey: Buffer | null = null;
  if (previousValue) {
    previousTokenKey = parseIntegrationKey(previousValue);
    if (!previousTokenKey) {
      reportInvalidConfig("previous_token_key");
      return null;
    }
    if (previousTokenKey.equals(tokenKey)) previousTokenKey = null;
  }

  const config: GoogleCalendarConfig = {
    clientId,
    clientSecret,
    // Ham (kırpılmış) değer: Google konsoluna kayıtlı adresle birebir eşleşmeli; URL normalizasyonu onu değiştirebilir.
    redirectUri: redirectUriValue,
    appOrigin: redirectUri.origin,
    secureCookies: redirectUri.protocol === "https:",
    tokenKey,
    previousTokenKey,
  };

  // Yanlışlıkla loglanırsa (console, Sentry normalize, JSON.stringify) sırlar görünmesin.
  const publicView = () => ({ clientId, redirectUri: config.redirectUri, appOrigin: config.appOrigin });
  Object.defineProperties(config, {
    toJSON: { value: publicView, enumerable: false },
    [inspect.custom]: { value: publicView, enumerable: false },
  });

  return Object.freeze(config);
}

export function isGoogleCalendarEnabled(env: EnvSource = process.env): boolean {
  return getGoogleCalendarConfig(env) !== null;
}

/**
 * Ayarlar ekranındaki dönüş adresi; `calendar` sonucu arayüzün göstereceği durumdur.
 * - connected: hesap eklendi ya da yeniden bağlandı (`account` = hesap kimliği).
 * - limit_reached: yeni bir Google hesabı seçildi ama sınır (3) dolu; yeni izin Google'da iptal edildi, kayıt yok.
 * - denied / scope_missing / account_mismatch / error: docs/GOOGLE_CALENDAR_INTEGRATION.md > Hata durumları.
 */
export type GoogleCalendarConnectResult =
  | "connected"
  | "limit_reached"
  | "denied"
  | "scope_missing"
  | "account_mismatch"
  | "error";

export function buildSettingsReturnUrl(
  appOrigin: string,
  result: GoogleCalendarConnectResult,
  accountId?: string | null,
): string {
  const url = new URL(GOOGLE_CALENDAR_RETURN_PATH, appOrigin);
  url.searchParams.set("tab", GOOGLE_CALENDAR_RETURN_TAB);
  url.searchParams.set("calendar", result);
  if (result === "connected" && accountId) url.searchParams.set("account", accountId);
  return url.toString();
}
