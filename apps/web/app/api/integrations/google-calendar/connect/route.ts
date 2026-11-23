import { NextResponse, type NextRequest } from "next/server";
import { GOOGLE_CALENDAR_MAX_ACCOUNTS, getGoogleCalendarConfig } from "@/lib/integrations/google-calendar/config";
import { createAuthorizationRequest } from "@/lib/integrations/google-calendar/oauth";
import { listGoogleCalendarAccounts } from "@/lib/integrations/google-calendar/store";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// POST /api/integrations/google-calendar/connect → { url }
// Google yetki akışını başlatır. CSP `form-action 'self'` yüzünden tarayıcı Google'a form gönderemez: istemci bu
// uç noktayı fetch ile çağırır ve dönen `url`'ye `location.assign(url)` ile gider. Aynı köken + oturum zorunlu.
// Yanıt, dönüş yoluna kısıtlı, HttpOnly, şifreli bir durum çerezi yazar ({ state, verifier, uid, iat }; 10 dk).
//
// Gövde (isteğe bağlı, JSON): { accountId?: string }
// - accountId yok: yeni hesap ekleme. Hesap sınırı (3) doluysa 409 { error, code: "limit_reached" } (çerez yazılmaz).
// - accountId var: o hesabı yeniden bağlama (ör. needs_reauth ya da Görevler iznini ekleme). Yetki URL'si o hesabın
//   e-postasını `login_hint` olarak taşır; sınır denetlenmez (mevcut hesap). Hesap yoksa 404 { code: "account_not_found" }.
// Kullanıcı Google'da yine başka bir hesap seçebilir: dönüş her zaman Google `sub`'ına göre işlenir (callback).
// 400 gövde geçersiz, 401 oturum yok, 403 köken, 404 özellik kapalı, 500 hesaplar okunamadı.

const NO_STORE = { "Cache-Control": "no-store" };
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function errorResponse(message: string, status: number, code?: string) {
  return NextResponse.json(code ? { error: message, code } : { error: message }, { status, headers: NO_STORE });
}

/** Boş gövde = {}. Geçersiz JSON ya da biçim → null. */
async function readBody(request: NextRequest): Promise<{ accountId: string | null } | null> {
  const text = await request.text().catch(() => null);
  if (text === null) return null;
  if (!text.trim()) return { accountId: null };
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const value = (body as { accountId?: unknown }).accountId;
  if (value === undefined || value === null) return { accountId: null };
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) return null;
  return { accountId: value.toLowerCase() };
}

export async function POST(request: NextRequest) {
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

  const body = await readBody(request);
  if (!body) {
    return errorResponse("İstek geçersiz.", 400);
  }

  let accounts;
  try {
    accounts = await listGoogleCalendarAccounts(supabase);
  } catch {
    return errorResponse("Google hesapları okunamadı.", 500);
  }

  let loginHint: string | null = null;
  if (body.accountId) {
    const account = accounts.find((candidate) => candidate.id === body.accountId);
    if (!account) return errorResponse("Google hesabı bulunamadı.", 404, "account_not_found");
    loginHint = account.email;
  } else if (accounts.length >= GOOGLE_CALENDAR_MAX_ACCOUNTS) {
    return errorResponse(`En fazla ${GOOGLE_CALENDAR_MAX_ACCOUNTS} Google hesabı bağlanabilir.`, 409, "limit_reached");
  }

  const authorization = createAuthorizationRequest(config, user.id, Date.now(), { loginHint });
  const response = NextResponse.json({ url: authorization.url }, { headers: NO_STORE });
  response.cookies.set(authorization.cookieName, authorization.cookieValue, authorization.cookieOptions);
  return response;
}
