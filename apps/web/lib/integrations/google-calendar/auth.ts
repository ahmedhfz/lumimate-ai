/**
 * `GoogleCalendarAuth` üreticisi: bir Google hesabının şifreli refresh token'ından bir istek/tur boyunca geçerli access
 * token.
 *
 * - Hesap: `options.accountId` (`list_google_calendar_accounts` kimliği). Verilmezse VARSAYILAN hesap (hesapsız eski
 *   asistan kayıtları buna düşer). İlk okumada çözülen hesaba sabitlenir: tur ortasında varsayılan değişse de CAS,
 *   işaretleme ve yeniden okuma aynı hesaba gider. Verilen kimlikte hesap yoksa (silinmiş ya da başka kullanıcının) ya
 *   da hesap needs_reauth ise `GoogleCalendarError("reauth")`.
 * - Access token veritabanına YAZILMAZ; yalnız bu nesnenin belleğinde tutulur. `getAccessToken` ilk çağrıda yeniler ve
 *   önbelleğe alır (süresine 60 sn kalana dek); `refreshAccessToken` zorla yeniler. Eşzamanlı çağrılar tek yenilemede
 *   birleşir.
 * - Önceki anahtarla (`INTEGRATION_TOKEN_KEY_PREVIOUS`) şifrelenmiş kayıt mevcut anahtarla yeniden şifrelenip CAS ile
 *   yazılır (tembel geçiş). Google yanıtında yeni bir refresh token gelirse o da CAS ile yazılır.
 * - `invalid_grant` → `mark_google_calendar_account_needs_reauth(hesap, 'invalid_grant', expected)`; çözülemeyen kayıt →
 *   `('decrypt_failed', expected)`; yenilemede takvim kapsamı eksikse → `('scope_missing', expected)`. Üçünde de çağırana
 *   `GoogleCalendarError("reauth")`. `expected` = bu turun okuduğu şifreli metin: arada yenilenmiş bağlantı bozulmaz.
 * - Ağ/zaman aşımı, Google 5xx ve client yapılandırma hataları (`invalid_client`) → `GoogleCalendarError("unavailable")`;
 *   kullanıcının bağlantısına dokunulmaz.
 *
 * `userId` bu `db` istemcisinin oturum sahibinin kimliği OLMALIDIR (şifreleme AAD'si hesaptan bağımsız
 * `gcal:v1:<user_id>`); RPC'ler `auth.uid()` ile çalışır.
 */

import { getGoogleCalendarConfig, type GoogleCalendarConfig } from "./config.ts";
import { decryptRefreshToken, encryptRefreshToken, TokenCryptoError } from "./crypto.ts";
import { GoogleCalendarError } from "./errors.ts";
import { hasRequiredCalendarScopes, refreshGoogleAccessToken, type OAuthFetchOptions } from "./oauth.ts";
import {
  markGoogleCalendarAccountNeedsReauth,
  readGoogleCalendarAccountCredentials,
  replaceGoogleCalendarAccountToken,
  type GoogleCalendarDb,
  type GoogleCalendarReauthReason,
} from "./store.ts";
import type { GoogleCalendarAuth } from "./types.ts";

const EXPIRY_MARGIN_MS = 60_000;
const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 3600;

export type CreateGoogleCalendarAuthOptions = OAuthFetchOptions & {
  /** Test için; varsayılan env'den okunur. */
  config?: GoogleCalendarConfig | null;
  now?: () => number;
  /** Google hesabı. null/undefined/boş → varsayılan hesap. */
  accountId?: string | null;
};

type LoadedRefreshToken = {
  /** Çözülen (sabitlenen) hesap. */
  accountId: string;
  plaintext: string;
  /** Satırdaki güncel şifreli metin (CAS ve needs_reauth işaretlemesi için beklenen değer). */
  ciphertext: string;
};

function logAuthEvent(event: string, details: Record<string, string | null> = {}) {
  // Yalnız sabit olay/neden kodları; token, e-posta, kullanıcı ya da hesap kimliği yazılmaz.
  console.error(`[google-calendar] ${event}`, details);
}

export function createGoogleCalendarAuth(
  db: GoogleCalendarDb,
  userId: string,
  options: CreateGoogleCalendarAuthOptions = {},
): GoogleCalendarAuth {
  const now = options.now ?? Date.now;
  const fetchOptions: OAuthFetchOptions = { fetch: options.fetch, signal: options.signal, timeoutMs: options.timeoutMs };
  let config: GoogleCalendarConfig | null | undefined = options.config;
  // null: henüz çözülmedi (varsayılan hesap istenecek). İlk okumadan sonra çözülen hesabın kimliği.
  let accountId: string | null = options.accountId || null;
  let loaded: LoadedRefreshToken | null = null;
  let cached: { token: string; expiresAt: number } | null = null;
  let inflight: Promise<string> | null = null;

  function requireConfig(): GoogleCalendarConfig {
    if (config === undefined) config = getGoogleCalendarConfig();
    if (!config) throw new GoogleCalendarError("unavailable", "Google Takvim entegrasyonu yapılandırılmamış.");
    return config;
  }

  async function markNeedsReauth(reason: GoogleCalendarReauthReason, targetAccountId: string, expectedCiphertext: string) {
    try {
      await markGoogleCalendarAccountNeedsReauth(db, targetAccountId, reason, expectedCiphertext);
    } catch {
      // store.ts kodu logladı; kullanıcıya yine "yeniden bağlan" denir, bir sonraki turda aynı hata tekrar işaretler.
    }
    loaded = null;
    cached = null;
  }

  async function storeRotatedToken(
    cfg: GoogleCalendarConfig,
    current: LoadedRefreshToken,
    plaintext: string,
  ): Promise<LoadedRefreshToken> {
    try {
      const encrypted = encryptRefreshToken(plaintext, userId, cfg.tokenKey);
      const replaced = await replaceGoogleCalendarAccountToken(db, current.accountId, {
        ciphertext: encrypted.ciphertext,
        keyId: encrypted.keyId,
        expectedCiphertext: current.ciphertext,
      });
      // CAS kaybedildiyse satır arada değişti (yeniden bağlanma/kesme): bu tur bellekteki token'la sürer, satıra dokunulmaz.
      if (replaced) return { accountId: current.accountId, plaintext, ciphertext: encrypted.ciphertext };
      logAuthEvent("token_cas_lost");
      return { accountId: current.accountId, plaintext, ciphertext: current.ciphertext };
    } catch {
      return { accountId: current.accountId, plaintext, ciphertext: current.ciphertext };
    }
  }

  async function loadRefreshToken(cfg: GoogleCalendarConfig): Promise<LoadedRefreshToken> {
    if (loaded) return loaded;
    let credentials;
    try {
      credentials = await readGoogleCalendarAccountCredentials(db, accountId);
    } catch {
      throw new GoogleCalendarError("unavailable", "Google Takvim bağlantısı okunamadı.");
    }
    if (credentials) accountId = credentials.accountId;
    if (!credentials || credentials.status !== "active" || !credentials.ciphertext) {
      throw new GoogleCalendarError("reauth", "Google Takvim bağlı değil ya da bağlantının yenilenmesi gerekiyor.");
    }

    let decrypted;
    try {
      decrypted = decryptRefreshToken(credentials.ciphertext, userId, {
        current: cfg.tokenKey,
        previous: cfg.previousTokenKey,
      });
    } catch (error) {
      logAuthEvent("decrypt_failed", { reason: error instanceof TokenCryptoError ? error.code : "unknown" });
      await markNeedsReauth("decrypt_failed", credentials.accountId, credentials.ciphertext);
      throw new GoogleCalendarError("reauth");
    }

    let current: LoadedRefreshToken = {
      accountId: credentials.accountId,
      plaintext: decrypted.plaintext,
      ciphertext: credentials.ciphertext,
    };
    if (decrypted.usedPreviousKey) {
      current = await storeRotatedToken(cfg, current, decrypted.plaintext);
    }
    loaded = current;
    return current;
  }

  async function refresh(): Promise<string> {
    const cfg = requireConfig();
    const current = await loadRefreshToken(cfg);
    const result = await refreshGoogleAccessToken(cfg, current.plaintext, fetchOptions);

    if (!result.ok) {
      if (result.error === "invalid_grant") {
        logAuthEvent("refresh_rejected", { reason: "invalid_grant" });
        await markNeedsReauth("invalid_grant", current.accountId, current.ciphertext);
        throw new GoogleCalendarError("reauth");
      }
      // invalid_client / unauthorized_client: client kimliği ya da secret'ı bozuk (yapılandırma); kullanıcının
      // bağlantısı silinmez. Ağ, 5xx ve okunamayan yanıt da geçici sayılır.
      logAuthEvent("refresh_failed", { reason: result.error });
      throw new GoogleCalendarError("unavailable");
    }

    const { tokens } = result;
    if (tokens.scopes && !hasRequiredCalendarScopes(tokens.scopes)) {
      logAuthEvent("refresh_rejected", { reason: "scope_missing" });
      await markNeedsReauth("scope_missing", current.accountId, current.ciphertext);
      throw new GoogleCalendarError("reauth");
    }

    if (tokens.refreshToken && tokens.refreshToken !== current.plaintext) {
      loaded = await storeRotatedToken(cfg, current, tokens.refreshToken);
    }

    const ttlSeconds = tokens.expiresIn ?? DEFAULT_ACCESS_TOKEN_TTL_SECONDS;
    cached = { token: tokens.accessToken, expiresAt: now() + ttlSeconds * 1000 };
    return tokens.accessToken;
  }

  function startRefresh(): Promise<string> {
    if (!inflight) {
      inflight = refresh().finally(() => {
        inflight = null;
      });
    }
    return inflight;
  }

  return {
    getAccessToken() {
      if (cached && cached.expiresAt - EXPIRY_MARGIN_MS > now()) return Promise.resolve(cached.token);
      return startRefresh();
    },
    refreshAccessToken() {
      cached = null;
      return startRefresh();
    },
  };
}
