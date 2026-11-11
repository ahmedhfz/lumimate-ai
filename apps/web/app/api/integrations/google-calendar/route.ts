import { NextResponse, type NextRequest } from "next/server";
import { getGoogleCalendarConfig } from "@/lib/integrations/google-calendar/config";
import { decryptRefreshToken } from "@/lib/integrations/google-calendar/crypto";
import { revokeGoogleToken } from "@/lib/integrations/google-calendar/oauth";
import {
  deleteGoogleCalendarConnection,
  readGoogleCalendarCredentials,
  readGoogleCalendarStatus,
} from "@/lib/integrations/google-calendar/store";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Google Takvim bağlantısı.
// GET    → { enabled, status: "not_connected" | "active" | "needs_reauth", email, lastError } (şifreli metin yok).
//          Özellik kapalıyken veritabanına gidilmez: { enabled: false, status: "not_connected", email: null, lastError: null }.
// DELETE → aynı köken + oturum. Refresh token çözülür, Google'da iptal edilir (400 invalid_token yok sayılır), sonra
//          satır silinir: { revoked, revokeAttempted, deleted }. İptal başarısız olsa da satır silinir
//          (revokeAttempted: true, revoked: false → arayüz kullanıcıyı Google hesap izinleri sayfasına yönlendirir).
//          İptal edilecek anahtar yoksa (bağlantı yok ya da "yeniden bağlanmalı" durumunda anahtar zaten silinmiş)
//          revokeAttempted: false: Google tarafında yapılacak bir şey yoktur, arayüz uyarı göstermez.

const NO_STORE = { "Cache-Control": "no-store" };

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

export async function GET() {
  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);
  if (userError || !user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  if (!getGoogleCalendarConfig()) {
    return NextResponse.json(
      { enabled: false, status: "not_connected", email: null, lastError: null },
      { headers: NO_STORE },
    );
  }

  try {
    const status = await readGoogleCalendarStatus(supabase);
    return NextResponse.json(
      { enabled: true, status: status.status, email: status.email, lastError: status.lastError },
      { headers: NO_STORE },
    );
  } catch {
    return errorResponse("Google Takvim durumu okunamadı.", 500);
  }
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

  let credentials;
  try {
    credentials = await readGoogleCalendarCredentials(supabase);
  } catch {
    return errorResponse("Google Takvim bağlantısı okunamadı.", 500);
  }

  let revoked = false;
  // Çözülemeyen anahtar da "denendi" sayılır: Google'daki izin büyük olasılıkla duruyor, kullanıcı ayrıca kaldırmalı.
  const revokeAttempted = Boolean(credentials?.ciphertext);
  if (credentials?.ciphertext) {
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
    const deleted = await deleteGoogleCalendarConnection(supabase);
    return NextResponse.json({ revoked, revokeAttempted, deleted }, { headers: NO_STORE });
  } catch {
    return errorResponse("Google Takvim bağlantısı kaldırılamadı.", 500);
  }
}
