/**
 * Google OAuth 2.0 (web sunucusu akışı) yardımcıları: yetki URL'si, şifreli durum çerezi, kod takası, access token
 * yenileme, iptal ve id_token okuma. Düz `fetch`; harici kütüphane yok.
 *
 * Kaynak: https://developers.google.com/identity/protocols/oauth2/web-server ve
 * https://developers.google.com/identity/openid-connect/openid-connect
 *
 * Güvenlik kuralları: token, kod, state, client secret ve e-posta hiçbir loga yazılmaz; Google'ın hata gövdesindeki
 * `error_description` okunmaz, yalnız bilinen `error` kodları sabit bir kümeye eşlenir. Çağırana ham Google hatası verilmez.
 */

import {
  GOOGLE_AUTHORIZATION_ENDPOINT,
  GOOGLE_CALENDAR_CALLBACK_PATH,
  GOOGLE_CALENDAR_REQUESTED_SCOPES,
  GOOGLE_CALENDAR_REQUIRED_SCOPES,
  GOOGLE_CALENDAR_USE_PKCE,
  GOOGLE_REVOKE_ENDPOINT,
  GOOGLE_TOKEN_ENDPOINT,
  type GoogleCalendarConfig,
} from "./config.ts";
import { openStateCookie, pkceChallenge, randomToken, sealStateCookie, timingSafeEqualString } from "./crypto.ts";

export const OAUTH_STATE_TTL_SECONDS = 10 * 60;
const STATE_FUTURE_SKEW_SECONDS = 60;
const OAUTH_REQUEST_TIMEOUT_MS = 10_000;
const MAX_STORED_SCOPES = 10;
const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;

export type OAuthFetchOptions = {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
};

// --- Durum çerezi -----------------------------------------------------------------------------------------------

/** Çerezin şifreli içeriği. `uid`: akışı başlatan LumiMate kullanıcısı; dönüşte o anki oturumla eşleşmeli. */
export type OAuthStatePayload = {
  state: string;
  verifier: string;
  uid: string;
  /** Unix saniyesi. */
  iat: number;
};

export type OAuthStateCookieOptions = {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: string;
  maxAge: number;
  expires?: Date;
};

/** https'te `__Secure-` önekli ad (tarayıcı yalnız Secure ve güvenli kökenden kabul eder); localhost http'de öneksiz. */
export function oauthStateCookieName(config: Pick<GoogleCalendarConfig, "secureCookies">): string {
  return config.secureCookies ? "__Secure-lumimate-gcal-oauth" : "lumimate-gcal-oauth";
}

/**
 * HttpOnly, SameSite=Lax (Google'dan dönüş üst düzey GET gezinmesidir; Lax çerezi gönderir), Path yalnız dönüş yolu,
 * ömür 10 dk. `maxAge: 0` silme içindir.
 */
export function oauthStateCookieOptions(
  config: Pick<GoogleCalendarConfig, "secureCookies">,
  maxAge = OAUTH_STATE_TTL_SECONDS,
): OAuthStateCookieOptions {
  const options: OAuthStateCookieOptions = {
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: "lax",
    path: GOOGLE_CALENDAR_CALLBACK_PATH,
    maxAge,
  };
  if (maxAge === 0) options.expires = new Date(0);
  return options;
}

function isStatePayload(value: unknown): value is OAuthStatePayload {
  if (!value || typeof value !== "object") return false;
  const { state, verifier, uid, iat } = value as Record<string, unknown>;
  return (
    typeof state === "string" &&
    state.length >= 32 &&
    state.length <= 256 &&
    typeof verifier === "string" &&
    PKCE_VERIFIER_PATTERN.test(verifier) &&
    typeof uid === "string" &&
    uid.length > 0 &&
    uid.length <= 64 &&
    typeof iat === "number" &&
    Number.isInteger(iat)
  );
}

/** Çerezi çözer ve doğrular; yoksa, bozuksa, süresi geçmişse ya da gelecekten geliyorsa null. */
export function readOAuthStateCookie(
  config: Pick<GoogleCalendarConfig, "tokenKey">,
  value: string | undefined | null,
  nowMs = Date.now(),
): OAuthStatePayload | null {
  const payload = openStateCookie(value, config.tokenKey);
  if (!isStatePayload(payload)) return null;
  const nowSeconds = Math.floor(nowMs / 1000);
  if (payload.iat > nowSeconds + STATE_FUTURE_SKEW_SECONDS) return null;
  if (nowSeconds - payload.iat > OAUTH_STATE_TTL_SECONDS) return null;
  return payload;
}

/** Dönüşteki `state` ile çerezdekini sabit zamanlı karşılaştırır. */
export function stateMatches(payload: OAuthStatePayload | null, stateParam: string | null): payload is OAuthStatePayload {
  if (!payload || typeof stateParam !== "string" || !stateParam) return false;
  return timingSafeEqualString(payload.state, stateParam);
}

// --- Yetki isteği -----------------------------------------------------------------------------------------------

export type AuthorizationRequest = {
  url: string;
  cookieName: string;
  cookieValue: string;
  cookieOptions: OAuthStateCookieOptions;
};

export type AuthorizationRequestOptions = {
  /**
   * Belirli bir hesabı yeniden bağlarken o hesabın e-postası: Google `login_hint` (hesap seçicide o hesap gelir ya da
   * giriş ekranında e-posta dolu gelir). Verilince `prompt=consent` (hesap seçici zorlanmaz); kullanıcı yine başka hesap
   * seçebilir, dönüş `sub`'a göre işlenir.
   */
  loginHint?: string | null;
};

const LOGIN_HINT_PATTERN = /^[^\s\u0000-\u001F\u007F]{1,320}$/;

/**
 * Yetki URL'sini ve şifreli durum çerezini üretir. Parametreler: response_type=code, access_type=offline (refresh
 * token), prompt="consent select_account" (her bağlanışta refresh token gelsin ve hesap seçilebilsin; `loginHint` ile
 * yalnız "consent"), include_granted_scopes=false (yalnız istenen kapsamlar), state, PKCE S256. Kapsamlar: takvim ikilisi
 * zorunlu, Google Tasks isteğe bağlı (`GOOGLE_CALENDAR_REQUESTED_SCOPES`).
 */
export function createAuthorizationRequest(
  config: GoogleCalendarConfig,
  userId: string,
  nowMs = Date.now(),
  options: AuthorizationRequestOptions = {},
): AuthorizationRequest {
  const payload: OAuthStatePayload = {
    state: randomToken(32),
    verifier: randomToken(32),
    uid: userId,
    iat: Math.floor(nowMs / 1000),
  };

  const url = new URL(GOOGLE_AUTHORIZATION_ENDPOINT);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_CALENDAR_REQUESTED_SCOPES.join(" "));
  url.searchParams.set("access_type", "offline");
  const loginHint = options.loginHint?.trim();
  if (loginHint && LOGIN_HINT_PATTERN.test(loginHint)) {
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("login_hint", loginHint);
  } else {
    url.searchParams.set("prompt", "consent select_account");
  }
  url.searchParams.set("include_granted_scopes", "false");
  url.searchParams.set("state", payload.state);
  if (GOOGLE_CALENDAR_USE_PKCE) {
    url.searchParams.set("code_challenge", pkceChallenge(payload.verifier));
    url.searchParams.set("code_challenge_method", "S256");
  }

  return {
    url: url.toString(),
    cookieName: oauthStateCookieName(config),
    cookieValue: sealStateCookie(payload, config.tokenKey),
    cookieOptions: oauthStateCookieOptions(config),
  };
}

// --- Token uç noktası -------------------------------------------------------------------------------------------

/** Token uç noktası hatalarının sabit kümesi; bilinmeyen kodlar `other`. */
export type TokenEndpointError =
  | "invalid_grant"
  | "invalid_client"
  | "unauthorized_client"
  | "invalid_request"
  | "invalid_scope"
  | "unavailable"
  | "bad_response"
  | "other";

const KNOWN_TOKEN_ERRORS = new Set<TokenEndpointError>([
  "invalid_grant",
  "invalid_client",
  "unauthorized_client",
  "invalid_request",
  "invalid_scope",
]);

type FormResponse = { status: number; body: unknown } | null;

/** application/x-www-form-urlencoded POST. Ağ hatası/zaman aşımında null. Yönlendirme izlenmez (gövde sır taşır). */
async function postForm(url: string, params: Record<string, string>, options: OAuthFetchOptions): Promise<FormResponse> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const timeoutSignal = AbortSignal.timeout(options.timeoutMs ?? OAUTH_REQUEST_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([timeoutSignal, options.signal]) : timeoutSignal;
  try {
    const response = await doFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams(params).toString(),
      redirect: "error",
      signal,
    });
    const text = await response.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text) as unknown;
      } catch {
        body = undefined;
      }
    }
    return { status: response.status, body };
  } catch {
    return null;
  }
}

function readTokenError(status: number, body: unknown): TokenEndpointError {
  if (status >= 500 || status === 429) return "unavailable";
  const code = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
  return typeof code === "string" && KNOWN_TOKEN_ERRORS.has(code as TokenEndpointError)
    ? (code as TokenEndpointError)
    : "other";
}

function readString(body: Record<string, unknown>, key: string): string | null {
  const value = body[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function readExpiresIn(body: Record<string, unknown>): number | null {
  const value = body.expires_in;
  const seconds = typeof value === "string" ? Number(value) : value;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

/** Boşlukla ayrılmış kapsam dizesini tekilleştirir; zorunlu takvim kapsamları önce gelir, en fazla 10 (DB sınırı). */
export function parseScopes(scope: unknown): string[] {
  if (typeof scope !== "string") return [];
  const unique = [...new Set(scope.split(/\s+/).filter((item) => item.length > 0 && item.length <= 255))];
  const required = unique.filter((item) => (GOOGLE_CALENDAR_REQUIRED_SCOPES as readonly string[]).includes(item));
  const others = unique.filter((item) => !required.includes(item));
  return [...required, ...others].slice(0, MAX_STORED_SCOPES);
}

export function hasRequiredCalendarScopes(scopes: readonly string[]): boolean {
  return GOOGLE_CALENDAR_REQUIRED_SCOPES.every((scope) => scopes.includes(scope));
}

export type AuthorizationTokens = {
  accessToken: string;
  /** `access_type=offline` + `prompt=consent` ile gelmesi beklenir; gelmezse null. */
  refreshToken: string | null;
  idToken: string | null;
  /** Kullanıcının GERÇEKTEN verdiği kapsamlar (ayrıntılı izinlerde istenenlerden az olabilir). */
  scopes: string[];
  expiresIn: number | null;
};

export type TokenResult<T> = { ok: true; tokens: T } | { ok: false; error: TokenEndpointError };

/** Yetki kodunu token'lara çevirir (client_secret + PKCE code_verifier). */
export async function exchangeAuthorizationCode(
  config: GoogleCalendarConfig,
  input: { code: string; codeVerifier: string },
  options: OAuthFetchOptions = {},
): Promise<TokenResult<AuthorizationTokens>> {
  const params: Record<string, string> = {
    grant_type: "authorization_code",
    code: input.code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
  };
  if (GOOGLE_CALENDAR_USE_PKCE) params.code_verifier = input.codeVerifier;

  const response = await postForm(GOOGLE_TOKEN_ENDPOINT, params, options);
  if (!response) return { ok: false, error: "unavailable" };
  if (response.status !== 200) return { ok: false, error: readTokenError(response.status, response.body) };
  if (!response.body || typeof response.body !== "object") return { ok: false, error: "bad_response" };

  const body = response.body as Record<string, unknown>;
  const accessToken = readString(body, "access_token");
  if (!accessToken) return { ok: false, error: "bad_response" };
  return {
    ok: true,
    tokens: {
      accessToken,
      refreshToken: readString(body, "refresh_token"),
      idToken: readString(body, "id_token"),
      scopes: parseScopes(body.scope),
      expiresIn: readExpiresIn(body),
    },
  };
}

export type RefreshedTokens = {
  accessToken: string;
  expiresIn: number | null;
  /** Google yenilemede refresh token'ı normalde döndürmez; dönerse (rotasyon) çağıran yenisini saklamalı. */
  refreshToken: string | null;
  /** Yanıtta `scope` yoksa null. */
  scopes: string[] | null;
};

/** Refresh token ile yeni access token alır. */
export async function refreshGoogleAccessToken(
  config: GoogleCalendarConfig,
  refreshToken: string,
  options: OAuthFetchOptions = {},
): Promise<TokenResult<RefreshedTokens>> {
  const response = await postForm(
    GOOGLE_TOKEN_ENDPOINT,
    {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    },
    options,
  );
  if (!response) return { ok: false, error: "unavailable" };
  if (response.status !== 200) return { ok: false, error: readTokenError(response.status, response.body) };
  if (!response.body || typeof response.body !== "object") return { ok: false, error: "bad_response" };

  const body = response.body as Record<string, unknown>;
  const accessToken = readString(body, "access_token");
  if (!accessToken) return { ok: false, error: "bad_response" };
  return {
    ok: true,
    tokens: {
      accessToken,
      expiresIn: readExpiresIn(body),
      refreshToken: readString(body, "refresh_token"),
      scopes: typeof body.scope === "string" ? parseScopes(body.scope) : null,
    },
  };
}

export type RevokeOutcome = "revoked" | "already_invalid" | "failed";

/**
 * Token'ı Google'da iptal eder (access ya da refresh token; refresh token iptali bütün izni kaldırır). 200 → revoked;
 * 400 `invalid_token` (zaten geçersiz/iptal) → already_invalid; ağ hatası ve diğerleri → failed.
 */
export async function revokeGoogleToken(token: string, options: OAuthFetchOptions = {}): Promise<RevokeOutcome> {
  const response = await postForm(GOOGLE_REVOKE_ENDPOINT, { token }, options);
  if (!response) return "failed";
  if (response.status === 200) return "revoked";
  const code = response.body && typeof response.body === "object" ? (response.body as { error?: unknown }).error : undefined;
  if (response.status === 400 && code === "invalid_token") return "already_invalid";
  return "failed";
}

// --- id_token ---------------------------------------------------------------------------------------------------

export type GoogleIdentity = { sub: string; email: string };

/**
 * id_token yükünü İMZA DOĞRULAMADAN okur. Bu yalnız id_token doğrudan Google'ın token uç noktasından, TLS üzerinden
 * ve client secret ile kimliği doğrulanmış bir istekle alındığı için güvenlidir (OpenID Connect rehberi: token
 * uç noktasından doğrudan alınan token'ın Google'dan geldiğinden emin olunabilir). Başka bir kaynaktan (tarayıcı,
 * istemci, URL) gelen id_token için bu fonksiyon KULLANILMAZ. Yine de `iss` ve `aud` tutarlılık için denetlenir.
 * Kimlik anahtarı e-posta değil `sub`'dır (e-posta değişebilir); e-posta yalnız gösterim içindir.
 */
export function decodeIdTokenClaims(idToken: string | null, clientId: string): GoogleIdentity | null {
  if (typeof idToken !== "string") return null;
  const parts = idToken.split(".");
  if (parts.length !== 3 || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return null;
  let claims: unknown;
  try {
    claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!claims || typeof claims !== "object") return null;
  const { iss, aud, sub, email } = claims as Record<string, unknown>;
  if (typeof iss !== "string" || !GOOGLE_ISSUERS.has(iss)) return null;
  const audienceOk = typeof aud === "string" ? aud === clientId : Array.isArray(aud) && aud.includes(clientId);
  if (!audienceOk) return null;
  if (typeof sub !== "string" || !sub.trim() || sub.length > 255) return null;
  if (typeof email !== "string" || !email.trim() || email.length > 320) return null;
  return { sub: sub.trim(), email: email.trim() };
}
