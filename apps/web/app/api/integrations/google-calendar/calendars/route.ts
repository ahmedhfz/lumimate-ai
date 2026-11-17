import { NextResponse, type NextRequest } from "next/server";
import { createGoogleCalendarAuth } from "@/lib/integrations/google-calendar/auth";
import { listCalendars, MAX_DISPLAY_CALENDARS } from "@/lib/integrations/google-calendar/client";
import { getGoogleCalendarConfig } from "@/lib/integrations/google-calendar/config";
import { isGoogleCalendarError } from "@/lib/integrations/google-calendar/errors";
import {
  readGoogleCalendarDisplaySettings,
  saveGoogleCalendarDisplayCalendars,
} from "@/lib/integrations/google-calendar/store";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Ayarlar › AI › Bağlantılar › "Plan ve Bugün'de gösterilecek takvimler".
// POST → aynı köken + oturum (Google'a gider, bu yüzden GET değil). Takvim listesi ve seçim:
//        { enabled, status, calendars: [{ id, name, primary, shown }], selection: string[] | null }.
//        `selection` null: varsayılan (yalnız birincil takvim). Bağlantı etkin değilse Google'a gidilmez, liste boş.
//        Google kimlik hatası → status "needs_reauth"; 503 Google'a ulaşılamadı.
// PUT  → aynı köken + oturum; gövde { calendarIds: string[] | null } (en çok 10; null = varsayılana dön). Google'a
//        gidilmez; kimlikler yalnız biçim olarak denetlenir (listede olmayan takvim etkinlik okumasında atlanır).
//        → { selection }. 409 bağlantı yok, 400 geçersiz gövde.
// Özellik kapalıyken: POST { enabled: false, ... }, PUT 404.

const NO_STORE = { "Cache-Control": "no-store" };
const CALENDAR_ID_PATTERN = /^[^\s\u0000-\u001F\u007F]{1,1024}$/;

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

async function authenticate() {
  const supabase = await createClient();
  const { user, error } = await getSessionUser(supabase);
  return { supabase, user: error ? null : user };
}

export async function POST(request: NextRequest) {
  const config = getGoogleCalendarConfig();
  const crossOrigin = rejectCrossOriginRequest(request, config ? [config.appOrigin] : []);
  if (crossOrigin) return crossOrigin;

  const { supabase, user } = await authenticate();
  if (!user) return errorResponse("Oturum bulunamadı.", 401);

  if (!config) {
    return NextResponse.json({ enabled: false, status: "not_connected", calendars: [], selection: null }, { headers: NO_STORE });
  }

  let settings;
  try {
    settings = await readGoogleCalendarDisplaySettings(supabase);
  } catch {
    return errorResponse("Google Takvim durumu okunamadı.", 500);
  }
  if (settings.status !== "active") {
    return NextResponse.json(
      { enabled: true, status: settings.status, calendars: [], selection: settings.calendarIds },
      { headers: NO_STORE },
    );
  }

  try {
    const calendars = await listCalendars(createGoogleCalendarAuth(supabase, user.id), { signal: request.signal });
    const selection = settings.calendarIds;
    const shown = (id: string, primary: boolean) => (selection === null ? primary : selection.includes(id));
    // Yalnız meşgul/boş bilgisini görebildiğin takvim (freeBusyReader) etkinlik başlığı vermez: listelenmez.
    // Birincil önce, sonra Google'da görünür olanlar, sonra ada göre.
    const sorted = calendars.filter((calendar) => calendar.access !== "freeBusyReader").sort(
      (a, b) =>
        Number(b.primary) - Number(a.primary) ||
        Number(b.selected) - Number(a.selected) ||
        a.name.localeCompare(b.name, "tr"),
    );
    return NextResponse.json(
      {
        enabled: true,
        status: "active",
        calendars: sorted.map((calendar) => ({
          id: calendar.id,
          name: calendar.name,
          primary: calendar.primary,
          shown: shown(calendar.id, calendar.primary),
        })),
        selection,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    if (isGoogleCalendarError(error) && error.code === "reauth") {
      return NextResponse.json(
        { enabled: true, status: "needs_reauth", calendars: [], selection: settings.calendarIds },
        { headers: NO_STORE },
      );
    }
    console.error("[api/integrations/google-calendar/calendars] list_failed", {
      code: isGoogleCalendarError(error) ? error.code : error instanceof Error ? error.name : "unknown",
    });
    return errorResponse("Google Takvim'e şu an ulaşılamıyor.", 503);
  }
}

function readSelection(body: unknown): { ok: true; value: string[] | null } | { ok: false } {
  if (typeof body !== "object" || body === null || Array.isArray(body) || !("calendarIds" in body)) return { ok: false };
  const value = (body as { calendarIds: unknown }).calendarIds;
  if (value === null) return { ok: true, value: null };
  if (!Array.isArray(value) || value.length > MAX_DISPLAY_CALENDARS) return { ok: false };
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !CALENDAR_ID_PATTERN.test(item)) return { ok: false };
    if (!ids.includes(item)) ids.push(item);
  }
  return { ok: true, value: ids };
}

export async function PUT(request: NextRequest) {
  const config = getGoogleCalendarConfig();
  if (!config) return errorResponse("Bulunamadı.", 404);

  const crossOrigin = rejectCrossOriginRequest(request, [config.appOrigin]);
  if (crossOrigin) return crossOrigin;

  const { supabase, user } = await authenticate();
  if (!user) return errorResponse("Oturum bulunamadı.", 401);

  const selection = readSelection(await request.json().catch(() => null));
  if (!selection.ok) return errorResponse(`En fazla ${MAX_DISPLAY_CALENDARS} takvim seçilebilir.`, 400);

  try {
    const saved = await saveGoogleCalendarDisplayCalendars(supabase, selection.value);
    if (!saved) return errorResponse("Google Takvim bağlı değil.", 409);
    return NextResponse.json({ selection: selection.value }, { headers: NO_STORE });
  } catch {
    return errorResponse("Seçim kaydedilemedi.", 500);
  }
}
