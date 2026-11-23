import { NextResponse, type NextRequest } from "next/server";
import { createGoogleCalendarAuth } from "@/lib/integrations/google-calendar/auth";
import { listCalendars } from "@/lib/integrations/google-calendar/client";
import {
  GOOGLE_CALENDAR_MAX_ACCOUNTS,
  GOOGLE_CALENDAR_MAX_DISPLAY_CALENDARS_TOTAL,
  getGoogleCalendarConfig,
} from "@/lib/integrations/google-calendar/config";
import { isGoogleCalendarError } from "@/lib/integrations/google-calendar/errors";
import {
  displaySelectionCount,
  GoogleCalendarStoreError,
  isGoogleCalendarLimitError,
  listGoogleCalendarAccounts,
  saveGoogleCalendarDisplaySelections,
  type GoogleCalendarDisplaySelection,
} from "@/lib/integrations/google-calendar/store";
import type {
  CalendarSummary,
  GoogleCalendarAccount,
  GoogleCalendarAccountStatus,
} from "@/lib/integrations/google-calendar/types";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Ayarlar › AI › Bağlantılar › "Plan ve Bugün'de gösterilecek takvimler" (bütün Google hesapları).
// POST → aynı köken + oturum (Google'a gider, bu yüzden GET değil). Hesap hesap takvim listesi ve seçim:
//        { enabled, maxDisplayCalendars, accounts: [{ id, email, status, isDefault, calendars: [{ id, name, primary,
//        shown }], selection: string[] | null, error: null | "unavailable" | "rate_limited" }] }. Hesaplar en eski önce,
//        paralel okunur; her hesap kendi kimliğiyle. `selection` null: o hesabın birincil takvimi. Yenilenmeli hesap
//        Google'a gitmeden `calendars: []` ile gelir (seçimi korunur, toplama girer); okuma sırasında kimlik hatası
//        alan hesap da `status: "needs_reauth"` olur. Bir hesabın geçici hatası yalnız o hesabın `error`'ıdır
//        (`calendars: []`); diğer hesaplar gelir. Hesap yoksa `accounts: []`. 500 hesaplar okunamadı.
// PUT  → aynı köken + oturum; gövde { selections: [{ accountId, calendarIds: string[] | null }] } (1-3 hesap, tekil;
//        null = o hesabın birincil takvimi, [] = hiçbiri). Bütün hesaplar TEK işlemde yazılır (hesaplar arasında takvim
//        taşırken ara toplam 10'u aşmasın); listede olmayan hesapların seçimi değişmez ve toplama girer. Google'a
//        gidilmez; takvim kimlikleri yalnız biçim olarak denetlenir (listede olmayan takvim etkinlik okumasında atlanır).
//        200 { selections } (kimlikler küçük harf, tekrarlar atılmış) · 400 gövde · 404 { code: "account_not_found" }
//        (hesaplardan biri yok; hiçbir şey yazılmadı) · 409 { code: "display_limit", maxDisplayCalendars } (bütün
//        hesaplarda toplam 10 aşılır; null = 1 sayılır) · 500.
// Özellik kapalıyken: POST { enabled: false, maxDisplayCalendars, accounts: [] }, PUT 404.

const NO_STORE = { "Cache-Control": "no-store" };
const LOG_PREFIX = "[api/integrations/google-calendar/calendars]";
const CALENDAR_ID_PATTERN = /^[^\s\u0000-\u001F\u007F]{1,1024}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TOTAL = GOOGLE_CALENDAR_MAX_DISPLAY_CALENDARS_TOTAL;

type CalendarOption = { id: string; name: string; primary: boolean; shown: boolean };

type AccountCalendars = {
  id: string;
  email: string;
  status: GoogleCalendarAccountStatus;
  isDefault: boolean;
  calendars: CalendarOption[];
  selection: string[] | null;
  error: "unavailable" | "rate_limited" | null;
};

function errorResponse(message: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: message, ...extra }, { status, headers: NO_STORE });
}

async function authenticate() {
  const supabase = await createClient();
  const { user, error } = await getSessionUser(supabase);
  return { supabase, user: error ? null : user };
}

/**
 * Seçim panelinin satırları. Yalnız meşgul/boş bilgisini görebildiğin takvim (freeBusyReader) etkinlik başlığı vermez:
 * listelenmez. Birincil önce, sonra Google'da görünür olanlar, sonra ada göre.
 */
function calendarOptions(calendars: readonly CalendarSummary[], selection: readonly string[] | null): CalendarOption[] {
  const shown = (calendar: CalendarSummary) => (selection === null ? calendar.primary : selection.includes(calendar.id));
  return calendars
    .filter((calendar) => calendar.access !== "freeBusyReader")
    .sort(
      (a, b) =>
        Number(b.primary) - Number(a.primary) ||
        Number(b.selected) - Number(a.selected) ||
        a.name.localeCompare(b.name, "tr"),
    )
    .map((calendar) => ({ id: calendar.id, name: calendar.name, primary: calendar.primary, shown: shown(calendar) }));
}

export async function POST(request: NextRequest) {
  const config = getGoogleCalendarConfig();
  const crossOrigin = rejectCrossOriginRequest(request, config ? [config.appOrigin] : []);
  if (crossOrigin) return crossOrigin;

  const { supabase, user } = await authenticate();
  if (!user) return errorResponse("Oturum bulunamadı.", 401);

  if (!config) {
    return NextResponse.json({ enabled: false, maxDisplayCalendars: MAX_TOTAL, accounts: [] }, { headers: NO_STORE });
  }

  let accounts: GoogleCalendarAccount[];
  try {
    accounts = await listGoogleCalendarAccounts(supabase);
  } catch {
    return errorResponse("Google hesapları okunamadı.", 500);
  }

  const rows = await Promise.all(
    accounts.map(async (account): Promise<AccountCalendars> => {
      const base = {
        id: account.id,
        email: account.email,
        isDefault: account.isDefault,
        selection: account.calendarIds,
      };
      if (account.status !== "active") return { ...base, status: account.status, calendars: [], error: null };
      try {
        const calendars = await listCalendars(
          createGoogleCalendarAuth(supabase, user.id, { accountId: account.id, signal: request.signal }),
          { signal: request.signal },
        );
        return { ...base, status: "active", calendars: calendarOptions(calendars, account.calendarIds), error: null };
      } catch (error) {
        if (isGoogleCalendarError(error) && error.code === "reauth") {
          return { ...base, status: "needs_reauth", calendars: [], error: null };
        }
        const code = isGoogleCalendarError(error) ? error.code : error instanceof Error ? error.name : "unknown";
        console.error(`${LOG_PREFIX} list_failed`, { code });
        return { ...base, status: "active", calendars: [], error: code === "rate_limited" ? "rate_limited" : "unavailable" };
      }
    }),
  );

  return NextResponse.json({ enabled: true, maxDisplayCalendars: MAX_TOTAL, accounts: rows }, { headers: NO_STORE });
}

type ParsedSelections =
  | { ok: true; value: GoogleCalendarDisplaySelection[] }
  | { ok: false; reason: "invalid" | "limit" };

/** PUT gövdesi. Biçim hatası `invalid`; tek hesapta 10'dan fazla kimlik ya da toplam aşımı `limit` (biçim önce denetlenir). */
function readSelections(value: unknown): ParsedSelections {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ok: false, reason: "invalid" };
  const items = (value as { selections?: unknown }).selections;
  if (!Array.isArray(items) || items.length === 0 || items.length > GOOGLE_CALENDAR_MAX_ACCOUNTS) {
    return { ok: false, reason: "invalid" };
  }
  const selections: GoogleCalendarDisplaySelection[] = [];
  let overLimit = false;
  for (const item of items) {
    if (typeof item !== "object" || item === null || Array.isArray(item) || !("calendarIds" in item)) {
      return { ok: false, reason: "invalid" };
    }
    const { accountId, calendarIds } = item as { accountId?: unknown; calendarIds: unknown };
    if (typeof accountId !== "string" || !UUID_PATTERN.test(accountId)) return { ok: false, reason: "invalid" };
    const id = accountId.toLowerCase();
    if (selections.some((selection) => selection.accountId === id)) return { ok: false, reason: "invalid" };
    if (calendarIds === null) {
      selections.push({ accountId: id, calendarIds: null });
      continue;
    }
    if (!Array.isArray(calendarIds)) return { ok: false, reason: "invalid" };
    if (calendarIds.length > MAX_TOTAL) {
      // Tek hesapta bile tavan aşılıyor: kimliklere bakmadan sınır hatası (büyük gövde dolaşılmaz).
      overLimit = true;
      selections.push({ accountId: id, calendarIds: [] });
      continue;
    }
    const ids: string[] = [];
    for (const calendarId of calendarIds) {
      if (typeof calendarId !== "string" || !CALENDAR_ID_PATTERN.test(calendarId)) return { ok: false, reason: "invalid" };
      if (!ids.includes(calendarId)) ids.push(calendarId);
    }
    selections.push({ accountId: id, calendarIds: ids });
  }
  if (overLimit) return { ok: false, reason: "limit" };
  const total = selections.reduce((sum, selection) => sum + displaySelectionCount(selection.calendarIds), 0);
  // Listedeki hesapların toplamı sonucun alt sınırıdır (listede olmayanlar da sayılır): aşıyorsa veritabanına gidilmez.
  if (total > MAX_TOTAL) return { ok: false, reason: "limit" };
  return { ok: true, value: selections };
}

function limitResponse() {
  return errorResponse(`Plan ve Bugün'de en fazla ${MAX_TOTAL} takvim gösterilebilir.`, 409, {
    code: "display_limit",
    maxDisplayCalendars: MAX_TOTAL,
  });
}

export async function PUT(request: NextRequest) {
  const config = getGoogleCalendarConfig();
  if (!config) return errorResponse("Bulunamadı.", 404);

  const crossOrigin = rejectCrossOriginRequest(request, [config.appOrigin]);
  if (crossOrigin) return crossOrigin;

  const { supabase, user } = await authenticate();
  if (!user) return errorResponse("Oturum bulunamadı.", 401);

  const parsed = readSelections(await request.json().catch(() => null));
  if (!parsed.ok) {
    return parsed.reason === "limit" ? limitResponse() : errorResponse("Takvim seçimi geçersiz.", 400);
  }

  try {
    const saved = await saveGoogleCalendarDisplaySelections(supabase, parsed.value);
    if (!saved) return errorResponse("Google hesabı bulunamadı.", 404, { code: "account_not_found" });
    return NextResponse.json({ selections: parsed.value }, { headers: NO_STORE });
  } catch (error) {
    if (isGoogleCalendarLimitError(error)) return limitResponse();
    if (error instanceof GoogleCalendarStoreError && error.dbCode === "22023") {
      return errorResponse("Takvim seçimi geçersiz.", 400);
    }
    return errorResponse("Seçim kaydedilemedi.", 500);
  }
}
