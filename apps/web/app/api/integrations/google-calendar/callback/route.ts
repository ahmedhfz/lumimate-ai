import { NextResponse, type NextRequest } from "next/server";
import {
  buildSettingsReturnUrl,
  getGoogleCalendarConfig,
  type GoogleCalendarConfig,
  type GoogleCalendarConnectResult,
} from "@/lib/integrations/google-calendar/config";
import { decryptRefreshToken, encryptRefreshToken } from "@/lib/integrations/google-calendar/crypto";
import {
  decodeIdTokenClaims,
  exchangeAuthorizationCode,
  hasRequiredCalendarScopes,
  oauthStateCookieName,
  oauthStateCookieOptions,
  readOAuthStateCookie,
  revokeGoogleToken,
  stateMatches,
} from "@/lib/integrations/google-calendar/oauth";
import {
  markGoogleCalendarNeedsReauth,
  readGoogleCalendarCredentials,
  saveGoogleCalendarConnection,
  type GoogleCalendarCredentials,
  type GoogleCalendarDb,
  type GoogleCalendarReauthReason,
} from "@/lib/integrations/google-calendar/store";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// GET /api/integrations/google-calendar/callback?code=…&state=… (Google'dan dönüş)
// Sonuç her durumda /dashboard/settings?tab=ai&calendar=<connected|denied|scope_missing|account_mismatch|error>
// adresine 303 ile yönlenir ve durum çerezi her durumda silinir.
// Sıra: çerez + state (sabit zamanlı) → Google hatası (access_denied → denied) → o anki oturum çerezdeki uid ile
// eşleşmeli (eşleşmezse kod HİÇ takas edilmez) → kod takası (client secret + PKCE) → kapsam denetimi (eksikse token
// iptal, kayıt yok) → refresh token zorunlu → id_token'dan sub/e-posta → şifreli kayıt → farklı Google hesabından
// eski bağlantı varsa eski token best-effort iptal.
// Loglara yalnız sabit olay/neden kodları yazılır; kod, state, token ve e-posta yazılmaz.

const LOG_PREFIX = "[api/integrations/google-calendar/callback]";
const MAX_CODE_LENGTH = 2048;
const KNOWN_AUTHORIZATION_ERRORS = new Set([
  "access_denied",
  "admin_policy_enforced",
  "disallowed_useragent",
  "org_internal",
  "invalid_client",
  "invalid_grant",
  "redirect_uri_mismatch",
  "invalid_request",
  "invalid_scope",
  "server_error",
  "temporarily_unavailable",
]);

function logEvent(event: string, reason?: string) {
  console.error(`${LOG_PREFIX} ${event}`, reason ? { reason } : {});
}

async function readExistingCredentials(db: GoogleCalendarDb): Promise<GoogleCalendarCredentials | null> {
  try {
    return await readGoogleCalendarCredentials(db);
  } catch {
    return null;
  }
}

async function revokeBestEffort(token: string, event: string) {
  const outcome = await revokeGoogleToken(token);
  if (outcome === "failed") logEvent(event);
}

/**
 * Google'da iptal bütün izni (aynı kullanıcı + bu client) kaldırır; aynı Google hesabının KAYITLI token'ı da ölür.
 * Satır bunu yansıtsın diye, yalnız hâlâ o şifreli metni taşıyorsa needs_reauth'a çekilir.
 */
async function markExistingRevoked(
  db: GoogleCalendarDb,
  existing: GoogleCalendarCredentials | null,
  googleSub: string | null,
  reason: GoogleCalendarReauthReason,
) {
  if (!existing?.ciphertext || !googleSub || existing.googleSub !== googleSub) return;
  try {
    await markGoogleCalendarNeedsReauth(db, reason, existing.ciphertext);
  } catch {
    // store.ts kodu logladı; bir sonraki kullanımda invalid_grant ile aynı işaretleme yapılır.
  }
}

async function handleCallback(request: NextRequest, config: GoogleCalendarConfig): Promise<GoogleCalendarConnectResult> {
  const params = request.nextUrl.searchParams;
  const payload = readOAuthStateCookie(config, request.cookies.get(oauthStateCookieName(config))?.value);

  if (!stateMatches(payload, params.get("state"))) {
    logEvent("state_rejected", payload ? "mismatch" : "missing_or_expired");
    return "error";
  }

  const authorizationError = params.get("error");
  if (authorizationError) {
    if (authorizationError === "access_denied") return "denied";
    logEvent("authorization_failed", KNOWN_AUTHORIZATION_ERRORS.has(authorizationError) ? authorizationError : "other");
    return "error";
  }

  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);
  if (userError || !user || user.id !== payload.uid) {
    // Akışı başlatan LumiMate kullanıcısı değil: Google hesabı başka bir LumiMate hesabına bağlanmasın diye kod takas edilmez.
    logEvent("account_mismatch");
    return "account_mismatch";
  }

  const code = params.get("code");
  if (!code || code.length > MAX_CODE_LENGTH) {
    logEvent("code_missing");
    return "error";
  }

  const exchange = await exchangeAuthorizationCode(config, { code, codeVerifier: payload.verifier });
  if (!exchange.ok) {
    logEvent("token_exchange_failed", exchange.error);
    return "error";
  }

  const { tokens } = exchange;
  const identity = decodeIdTokenClaims(tokens.idToken, config.clientId);
  const existing = await readExistingCredentials(supabase);

  if (!hasRequiredCalendarScopes(tokens.scopes)) {
    // Ayrıntılı izinlerde takvim kapsamlarından biri verilmedi: token iptal edilir, kayıt yapılmaz.
    await revokeBestEffort(tokens.refreshToken ?? tokens.accessToken, "revoke_failed_scope_missing");
    await markExistingRevoked(supabase, existing, identity?.sub ?? null, "scope_missing");
    return "scope_missing";
  }

  if (!tokens.refreshToken) {
    await revokeBestEffort(tokens.accessToken, "revoke_failed_no_refresh_token");
    await markExistingRevoked(supabase, existing, identity?.sub ?? null, "invalid_grant");
    logEvent("refresh_token_missing");
    return "error";
  }

  if (!identity) {
    await revokeBestEffort(tokens.refreshToken, "revoke_failed_no_identity");
    logEvent("id_token_invalid");
    return "error";
  }

  try {
    const encrypted = encryptRefreshToken(tokens.refreshToken, user.id, config.tokenKey);
    await saveGoogleCalendarConnection(supabase, {
      googleSub: identity.sub,
      googleEmail: identity.email,
      scopes: tokens.scopes,
      ciphertext: encrypted.ciphertext,
      keyId: encrypted.keyId,
    });
  } catch {
    // Aynı Google hesabının kayıtlı bağlantısı varsa iptal onu da öldürürdü; yalnız yeni (sahipsiz) izin iptal edilir.
    if (existing?.googleSub !== identity.sub) {
      await revokeBestEffort(tokens.refreshToken, "revoke_failed_after_save_error");
    }
    logEvent("save_failed");
    return "error";
  }

  if (existing?.ciphertext && existing.googleSub !== identity.sub) {
    // Farklı Google hesabına geçildi: eski hesabın izni artık kullanılmıyor, best-effort iptal.
    try {
      const previous = decryptRefreshToken(existing.ciphertext, user.id, {
        current: config.tokenKey,
        previous: config.previousTokenKey,
      });
      await revokeBestEffort(previous.plaintext, "revoke_failed_previous_account");
    } catch {
      logEvent("revoke_skipped_previous_account", "decrypt_failed");
    }
  }

  return "connected";
}

export async function GET(request: NextRequest) {
  const config = getGoogleCalendarConfig();
  if (!config) {
    return NextResponse.json({ error: "Bulunamadı." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  let result: GoogleCalendarConnectResult;
  try {
    result = await handleCallback(request, config);
  } catch (error) {
    // Yalnız hata türü: mesaj ya da yığın istek verisi taşıyabilir.
    logEvent("unexpected_error", error instanceof Error ? error.name : "unknown");
    result = "error";
  }

  const response = NextResponse.redirect(buildSettingsReturnUrl(config.appOrigin, result), 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  // Tek kullanımlık: sonuç ne olursa olsun durum çerezi silinir (aynı ad, yol ve özelliklerle, maxAge 0).
  response.cookies.set(oauthStateCookieName(config), "", oauthStateCookieOptions(config, 0));
  return response;
}
