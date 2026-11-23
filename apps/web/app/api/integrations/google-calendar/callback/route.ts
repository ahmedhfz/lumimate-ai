import { NextResponse, type NextRequest } from "next/server";
import {
  buildSettingsReturnUrl,
  getGoogleCalendarConfig,
  type GoogleCalendarConfig,
  type GoogleCalendarConnectResult,
} from "@/lib/integrations/google-calendar/config";
import { encryptRefreshToken } from "@/lib/integrations/google-calendar/crypto";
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
  isGoogleCalendarLimitError,
  listGoogleCalendarAccounts,
  markGoogleCalendarAccountNeedsReauth,
  readGoogleCalendarAccountCredentials,
  saveGoogleCalendarAccount,
  type GoogleCalendarDb,
  type GoogleCalendarReauthReason,
} from "@/lib/integrations/google-calendar/store";
import type { GoogleCalendarAccount } from "@/lib/integrations/google-calendar/types";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// GET /api/integrations/google-calendar/callback?code=…&state=… (Google'dan dönüş)
// Sonuç her durumda /dashboard/settings?tab=ai&calendar=<connected|limit_reached|denied|scope_missing|account_mismatch|
// error> adresine 303 ile yönlenir (connected'da ayrıca &account=<hesap kimliği>) ve durum çerezi her durumda silinir.
// Sıra: çerez + state (sabit zamanlı) → Google hatası (access_denied → denied) → o anki oturum çerezdeki uid ile
// eşleşmeli (eşleşmezse kod HİÇ takas edilmez) → kod takası (client secret + PKCE) → zorunlu takvim kapsamları (eksikse
// token iptal, kayıt yok; aynı Google hesabının kayıtlı satırı iptalle öldüğü için needs_reauth) → refresh token zorunlu
// → id_token'dan sub/e-posta → şifreli kayıt (upsert user + sub):
//   - aynı Google hesabı: o satır güncellenir, Plan/Bugün seçimi ve varsayılanlık korunur;
//   - yeni Google hesabı: yeni satır (ilk hesap varsayılan); sınır (3) doluysa yeni izin Google'da iptal edilir →
//     limit_reached.
// Google Tasks kapsamı isteğe bağlıdır: verilmezse bağlantı yine kurulur (hesabın görev yeteneği kapalı). Başka bir
// hesabın token'ı hiçbir durumda iptal edilmez (her Google hesabı ayrı izindir).
// Loglara yalnız sabit olay/neden kodları yazılır; kod, state, token, e-posta ve hesap kimliği yazılmaz.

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

type CallbackOutcome = { result: GoogleCalendarConnectResult; accountId?: string };

function logEvent(event: string, reason?: string) {
  console.error(`${LOG_PREFIX} ${event}`, reason ? { reason } : {});
}

/** Hesap listesi; okunamazsa null (hangi hesapların kayıtlı olduğu bilinmiyor). */
async function readAccounts(db: GoogleCalendarDb): Promise<GoogleCalendarAccount[] | null> {
  try {
    return await listGoogleCalendarAccounts(db);
  } catch {
    return null;
  }
}

async function revokeBestEffort(token: string, event: string) {
  const outcome = await revokeGoogleToken(token);
  if (outcome === "failed") logEvent(event);
}

/**
 * Google'da iptal bütün izni (bu Google hesabı + bu client) kaldırır; aynı Google hesabının KAYITLI token'ı da ölür.
 * Satır bunu yansıtsın diye, yalnız hâlâ iptalden önce okunan şifreli metni taşıyorsa needs_reauth'a çekilir.
 */
async function revokeAndMarkSameAccount(
  db: GoogleCalendarDb,
  token: string,
  revokeEvent: string,
  existing: GoogleCalendarAccount | null,
  reason: GoogleCalendarReauthReason,
) {
  let expectedCiphertext: string | null = null;
  if (existing?.status === "active") {
    try {
      expectedCiphertext = (await readGoogleCalendarAccountCredentials(db, existing.id))?.ciphertext ?? null;
    } catch {
      // store.ts kodu logladı; işaretlenmezse bir sonraki kullanımda invalid_grant aynı işi yapar.
    }
  }
  await revokeBestEffort(token, revokeEvent);
  if (!existing || !expectedCiphertext) return;
  try {
    await markGoogleCalendarAccountNeedsReauth(db, existing.id, reason, expectedCiphertext);
  } catch {
    // store.ts kodu logladı; bir sonraki kullanımda invalid_grant ile aynı işaretleme yapılır.
  }
}

async function handleCallback(request: NextRequest, config: GoogleCalendarConfig): Promise<CallbackOutcome> {
  const params = request.nextUrl.searchParams;
  const payload = readOAuthStateCookie(config, request.cookies.get(oauthStateCookieName(config))?.value);

  if (!stateMatches(payload, params.get("state"))) {
    logEvent("state_rejected", payload ? "mismatch" : "missing_or_expired");
    return { result: "error" };
  }

  const authorizationError = params.get("error");
  if (authorizationError) {
    if (authorizationError === "access_denied") return { result: "denied" };
    logEvent("authorization_failed", KNOWN_AUTHORIZATION_ERRORS.has(authorizationError) ? authorizationError : "other");
    return { result: "error" };
  }

  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);
  if (userError || !user || user.id !== payload.uid) {
    // Akışı başlatan LumiMate kullanıcısı değil: Google hesabı başka bir LumiMate hesabına bağlanmasın diye kod takas edilmez.
    logEvent("account_mismatch");
    return { result: "account_mismatch" };
  }

  const code = params.get("code");
  if (!code || code.length > MAX_CODE_LENGTH) {
    logEvent("code_missing");
    return { result: "error" };
  }

  const exchange = await exchangeAuthorizationCode(config, { code, codeVerifier: payload.verifier });
  if (!exchange.ok) {
    logEvent("token_exchange_failed", exchange.error);
    return { result: "error" };
  }

  const { tokens } = exchange;
  const identity = decodeIdTokenClaims(tokens.idToken, config.clientId);
  const accounts = await readAccounts(supabase);
  const existing = identity ? (accounts?.find((account) => account.googleSub === identity.sub) ?? null) : null;

  if (!hasRequiredCalendarScopes(tokens.scopes)) {
    // Ayrıntılı izinlerde takvim kapsamlarından biri verilmedi: token iptal edilir, kayıt yapılmaz.
    await revokeAndMarkSameAccount(
      supabase,
      tokens.refreshToken ?? tokens.accessToken,
      "revoke_failed_scope_missing",
      existing,
      "scope_missing",
    );
    return { result: "scope_missing" };
  }

  if (!tokens.refreshToken) {
    await revokeAndMarkSameAccount(supabase, tokens.accessToken, "revoke_failed_no_refresh_token", existing, "invalid_grant");
    logEvent("refresh_token_missing");
    return { result: "error" };
  }

  if (!identity) {
    await revokeBestEffort(tokens.refreshToken, "revoke_failed_no_identity");
    logEvent("id_token_invalid");
    return { result: "error" };
  }

  try {
    const encrypted = encryptRefreshToken(tokens.refreshToken, user.id, config.tokenKey);
    const saved = await saveGoogleCalendarAccount(supabase, {
      googleSub: identity.sub,
      googleEmail: identity.email,
      scopes: tokens.scopes,
      ciphertext: encrypted.ciphertext,
      keyId: encrypted.keyId,
    });
    return { result: "connected", accountId: saved.accountId };
  } catch (error) {
    if (isGoogleCalendarLimitError(error)) {
      // Sınır yalnız YENİ Google hesabında doğar: bu izin hiçbir satıra bağlı değil, iptal kayıtlı hesaplara dokunmaz.
      await revokeBestEffort(tokens.refreshToken, "revoke_failed_limit_reached");
      logEvent("account_limit_reached");
      return { result: "limit_reached" };
    }
    // Aynı Google hesabının kayıtlı bağlantısı varsa (ya da liste okunamadıysa bilinmiyorsa) iptal onu da öldürürdü;
    // yalnız kayıtlı karşılığı olmadığı BİLİNEN yeni izin iptal edilir.
    if (accounts !== null && !existing) {
      await revokeBestEffort(tokens.refreshToken, "revoke_failed_after_save_error");
    }
    logEvent("save_failed");
    return { result: "error" };
  }
}

export async function GET(request: NextRequest) {
  const config = getGoogleCalendarConfig();
  if (!config) {
    return NextResponse.json({ error: "Bulunamadı." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  let outcome: CallbackOutcome;
  try {
    outcome = await handleCallback(request, config);
  } catch (error) {
    // Yalnız hata türü: mesaj ya da yığın istek verisi taşıyabilir.
    logEvent("unexpected_error", error instanceof Error ? error.name : "unknown");
    outcome = { result: "error" };
  }

  const response = NextResponse.redirect(buildSettingsReturnUrl(config.appOrigin, outcome.result, outcome.accountId), 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  // Tek kullanımlık: sonuç ne olursa olsun durum çerezi silinir (aynı ad, yol ve özelliklerle, maxAge 0).
  response.cookies.set(oauthStateCookieName(config), "", oauthStateCookieOptions(config, 0));
  return response;
}
