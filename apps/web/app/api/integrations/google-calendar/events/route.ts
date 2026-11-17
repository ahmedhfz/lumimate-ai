import { NextResponse, type NextRequest } from "next/server";
import { isTaskDateKey } from "@lumimate/shared";
import { createGoogleCalendarAuth } from "@/lib/integrations/google-calendar/auth";
import { listDisplayEvents, MAX_DISPLAY_RANGE_DAYS } from "@/lib/integrations/google-calendar/client";
import { getGoogleCalendarConfig } from "@/lib/integrations/google-calendar/config";
import { isGoogleCalendarError } from "@/lib/integrations/google-calendar/errors";
import { readGoogleCalendarDisplaySettings } from "@/lib/integrations/google-calendar/store";
import { dateKeyDiffDays } from "@/lib/integrations/google-calendar/time";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Plan ve Bugün'ün Google Takvim etkinlikleri (salt okunur). Etkinlikler veritabanına yazılmaz: kullanıcının kendi
// oturumu ve şifreli refresh token'ıyla Google'dan okunur, dar biçimde döner; istemci cihazda önbelleğe alır ve birkaç
// dakikada bir tazeler (docs/GOOGLE_CALENDAR_INTEGRATION.md > Plan ve Bugün'de etkinlikler).
//
// POST { from, to } (YYYY-MM-DD, iki uç dahil, en çok 62 gün) → aynı köken + oturum. Google'a gittiği (kota) için GET
// değildir: tarayıcı aynı kökenli GET'te Origin göndermez, köken denetimi yapılamaz.
// 200 → { enabled, status: "not_connected" | "active" | "needs_reauth", events, calendars, partial, truncated, hidden }
//   - Özellik kapalı ya da bağlantı etkin değil: veritabanına (durum) gidilir, Google'a gidilmez; `events: []`.
//   - Ayarlar'da hiçbir takvim seçili değil: `hidden: true`, Google'a gidilmez.
//   - Google kimlik hatası (izin kaldırılmış, kapsam eksik): `status: "needs_reauth"`.
// 400 aralık geçersiz, 401 oturum yok, 403 köken, 500 durum okunamadı, 503 Google'a ulaşılamadı / hız sınırı
// (istemci önbellekteki etkinlikleri gösterir, sonra yeniden dener).
// Loglara yalnız sabit kodlar yazılır; etkinlik metni, takvim kimliği ve belirteç yazılmaz.

const NO_STORE = { "Cache-Control": "no-store" };

type Range = { from: string; to: string };

function errorResponse(message: string, status: number, code?: string) {
  return NextResponse.json(code ? { error: message, code } : { error: message }, { status, headers: NO_STORE });
}

function emptyResponse(enabled: boolean, status: "not_connected" | "active" | "needs_reauth", extra: Record<string, unknown> = {}) {
  return NextResponse.json(
    { enabled, status, events: [], calendars: [], partial: false, truncated: false, hidden: false, ...extra },
    { headers: NO_STORE },
  );
}

function readRange(body: unknown): Range | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { from, to } = body as Record<string, unknown>;
  if (typeof from !== "string" || typeof to !== "string" || !isTaskDateKey(from) || !isTaskDateKey(to)) return null;
  const days = dateKeyDiffDays(from, to) + 1;
  if (days < 1 || days > MAX_DISPLAY_RANGE_DAYS) return null;
  return { from, to };
}

export async function POST(request: NextRequest) {
  const config = getGoogleCalendarConfig();
  const crossOrigin = rejectCrossOriginRequest(request, config ? [config.appOrigin] : []);
  if (crossOrigin) return crossOrigin;

  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);
  if (userError || !user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const range = readRange(await request.json().catch(() => null));
  if (!range) {
    return errorResponse("Tarih aralığı geçersiz.", 400);
  }

  if (!config) {
    return emptyResponse(false, "not_connected");
  }

  let settings;
  try {
    settings = await readGoogleCalendarDisplaySettings(supabase);
  } catch {
    return errorResponse("Google Takvim durumu okunamadı.", 500);
  }

  if (settings.status !== "active") {
    return emptyResponse(true, settings.status);
  }
  if (settings.calendarIds !== null && settings.calendarIds.length === 0) {
    return emptyResponse(true, "active", { hidden: true });
  }

  try {
    const result = await listDisplayEvents(
      createGoogleCalendarAuth(supabase, user.id),
      { from: range.from, to: range.to, calendarIds: settings.calendarIds },
      { signal: request.signal },
    );
    return NextResponse.json(
      {
        enabled: true,
        status: "active",
        events: result.events,
        calendars: result.calendars,
        partial: result.failedCalendarCount > 0,
        truncated: result.truncated,
        hidden: false,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    if (isGoogleCalendarError(error)) {
      if (error.code === "reauth") return emptyResponse(true, "needs_reauth");
      console.error("[api/integrations/google-calendar/events] read_failed", { code: error.code, status: error.status ?? null });
      if (error.code === "rate_limited") {
        return errorResponse("Google Takvim şu an çok fazla istek aldı.", 503, "rate_limited");
      }
      if (error.code === "invalid") return errorResponse("Takvim isteği geçersiz.", 400);
      return errorResponse("Google Takvim'e şu an ulaşılamıyor.", 503, "unavailable");
    }
    // İstemci koptu (iptal) ya da beklenmeyen hata: yalnız hata adı.
    console.error("[api/integrations/google-calendar/events] read_failed", { code: error instanceof Error ? error.name : "unknown" });
    return errorResponse("Google Takvim'e şu an ulaşılamıyor.", 503, "unavailable");
  }
}
