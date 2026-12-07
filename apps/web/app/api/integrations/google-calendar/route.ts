import { NextResponse, type NextRequest } from "next/server";
import {
  GOOGLE_CALENDAR_MAX_ACCOUNTS,
  GOOGLE_CALENDAR_MAX_DISPLAY_CALENDARS_TOTAL,
  getGoogleCalendarConfig,
} from "@/lib/integrations/google-calendar/config";
import { decryptRefreshToken } from "@/lib/integrations/google-calendar/crypto";
import { revokeGoogleToken } from "@/lib/integrations/google-calendar/oauth";
import {
  deleteGoogleCalendarAccount,
  listGoogleCalendarAccounts,
  pickDefaultGoogleAccount,
  readGoogleCalendarAccountCredentials,
  setGoogleCalendarDefaultAccount,
  toGoogleCalendarAccountView,
  type GoogleCalendarDb,
} from "@/lib/integrations/google-calendar/store";
import type { GoogleCalendarAccount } from "@/lib/integrations/google-calendar/types";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Google hesapları (kullanıcı başına en çok 3). Sözleşme: docs/GOOGLE_CALENDAR_INTEGRATION.md.
// GET    → { enabled, accounts: [{ id, email, status, lastError, isDefault, connectedAt, capabilities: { calendar, tasks },
//          calendarIds }], maxAccounts, maxDisplayCalendars, status, email, lastError }. Hesaplar en eski önce; şifreli
//          metin ve Google kimliği (sub) dönmez. `status`/`email`/`lastError` varsayılan hesabın özetidir (eski istemci
//          uyumu; hesap yoksa "not_connected"). Özellik kapalıyken veritabanına gidilmez: enabled false, accounts [].
// PATCH  → aynı köken + oturum; gövde { defaultAccountId } → varsayılan hesap değişir, cevap GET ile aynı biçim.
//          400 gövde geçersiz, 404 hesap yok ({ code: "account_not_found" }).
// DELETE → aynı köken + oturum; ?accountId=<uuid>. Yoksa varsayılan hesap (eski istemci uyumu). Hesabın refresh token'ı
//          çözülür, Google'da iptal edilir (400 invalid_token yok sayılır), sonra satır silinir (varsayılan hesapsa kalan en
//          eski hesap varsayılan olur): { accountId, revoked, revokeAttempted, deleted }. İptal başarısız olsa da satır
//          silinir (revokeAttempted: true, revoked: false → arayüz Google hesap izinleri sayfasını gösterir). İptal
//          edilecek anahtar yoksa (needs_reauth hesapta anahtar zaten silinmiş) revokeAttempted: false. Hesap yoksa
//          { accountId: null, revoked: false, revokeAttempted: false, deleted: false }. 400 accountId biçimi geçersiz.

const NO_STORE = { "Cache-Control": "no-store" };
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function errorResponse(message: string, status: number, code?: string) {
  return NextResponse.json(code ? { error: message, code } : { error: message }, { status, headers: NO_STORE });
}

function accountsBody(enabled: boolean, accounts: GoogleCalendarAccount[]) {
  const defaultAccount = pickDefaultGoogleAccount(accounts);
  return {
    enabled,
    accounts: accounts.map(toGoogleCalendarAccountView),
    maxAccounts: GOOGLE_CALENDAR_MAX_ACCOUNTS,
    maxDisplayCalendars: GOOGLE_CALENDAR_MAX_DISPLAY_CALENDARS_TOTAL,
    status: defaultAccount?.status ?? "not_connected",
    email: defaultAccount?.email ?? null,
    lastError: defaultAccount?.lastError ?? null,
  };
}

async function readAccountsResponse(supabase: GoogleCalendarDb) {
  try {
    const accounts = await listGoogleCalendarAccounts(supabase);
    return NextResponse.json(accountsBody(true, accounts), { headers: NO_STORE });
  } catch {
    return errorResponse("Google hesapları okunamadı.", 500);
  }
}

export async function GET() {
  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);
  if (userError || !user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  if (!getGoogleCalendarConfig()) {
    return NextResponse.json(accountsBody(false, []), { headers: NO_STORE });
  }

  return readAccountsResponse(supabase);
}

export async function PATCH(request: NextRequest) {
  const config = getGoogleCalendarConfig();
  if (!config) {
    return errorResponse("Bulunamadı.", 404);
  }

  const crossOrigin = rejectCrossOriginRequest(request, [config.appOrigin]);
  if (crossOrigin) return crossOrigin;

  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);
  if (userError || !user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const body = (await request.json().catch(() => null)) as unknown;
  const defaultAccountId =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as { defaultAccountId?: unknown }).defaultAccountId
      : undefined;
  if (typeof defaultAccountId !== "string" || !UUID_PATTERN.test(defaultAccountId)) {
    return errorResponse("İstek geçersiz.", 400);
  }

  try {
    const changed = await setGoogleCalendarDefaultAccount(supabase, defaultAccountId.toLowerCase());
    if (!changed) return errorResponse("Google hesabı bulunamadı.", 404, "account_not_found");
  } catch {
    return errorResponse("Varsayılan hesap değiştirilemedi.", 500);
  }

  return readAccountsResponse(supabase);
}

export async function DELETE(request: NextRequest) {
  const config = getGoogleCalendarConfig();
  if (!config) {
    return errorResponse("Bulunamadı.", 404);
  }

  const crossOrigin = rejectCrossOriginRequest(request, [config.appOrigin]);
  if (crossOrigin) return crossOrigin;

  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);
  if (userError || !user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const requestedId = request.nextUrl.searchParams.get("accountId");
  if (requestedId !== null && !UUID_PATTERN.test(requestedId)) {
    return errorResponse("İstek geçersiz.", 400);
  }

  let credentials;
  try {
    // accountId yoksa varsayılan hesap çözülür; silme o çözülen hesaba yapılır (iptal edilen token'la aynı hesap).
    credentials = await readGoogleCalendarAccountCredentials(supabase, requestedId?.toLowerCase() ?? null);
  } catch {
    return errorResponse("Google hesabı okunamadı.", 500);
  }
  if (!credentials) {
    return NextResponse.json(
      { accountId: null, revoked: false, revokeAttempted: false, deleted: false },
      { headers: NO_STORE },
    );
  }

  let revoked = false;
  // Çözülemeyen anahtar da "denendi" sayılır: Google'daki izin büyük olasılıkla duruyor, kullanıcı ayrıca kaldırmalı.
  const revokeAttempted = Boolean(credentials.ciphertext);
  if (credentials.ciphertext) {
    try {
      const { plaintext } = decryptRefreshToken(credentials.ciphertext, user.id, {
        current: config.tokenKey,
        previous: config.previousTokenKey,
      });
      const outcome = await revokeGoogleToken(plaintext);
      revoked = outcome !== "failed";
      if (!revoked) console.error("[api/integrations/google-calendar] revoke_failed");
    } catch {
      // Çözülemeyen token Google'da iptal edilemez; kayıt yine silinir, arayüz Google izinleri sayfasını önerir.
      console.error("[api/integrations/google-calendar] revoke_skipped", { reason: "decrypt_failed" });
    }
  }

  try {
    const deleted = await deleteGoogleCalendarAccount(supabase, credentials.accountId);
    return NextResponse.json(
      { accountId: credentials.accountId, revoked, revokeAttempted, deleted },
      { headers: NO_STORE },
    );
  } catch {
    return errorResponse("Google hesabı kaldırılamadı.", 500);
  }
}
