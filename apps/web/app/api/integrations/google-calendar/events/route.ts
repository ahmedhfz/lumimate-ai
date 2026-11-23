import { NextResponse, type NextRequest } from "next/server";
import { isTaskDateKey } from "@lumimate/shared";
import { createGoogleCalendarAuth } from "@/lib/integrations/google-calendar/auth";
import {
  listAccountsDisplayEvents,
  MAX_DISPLAY_RANGE_DAYS,
  type DisplayAccountOutcome,
} from "@/lib/integrations/google-calendar/client";
import { getGoogleCalendarConfig } from "@/lib/integrations/google-calendar/config";
import { isGoogleCalendarError } from "@/lib/integrations/google-calendar/errors";
import { listGoogleCalendarAccounts } from "@/lib/integrations/google-calendar/store";
import { dateKeyDiffDays } from "@/lib/integrations/google-calendar/time";
import type {
  AccountDisplayCalendar,
  AccountDisplayEvent,
  GoogleCalendarAccount,
  GoogleCalendarAccountStatus,
} from "@/lib/integrations/google-calendar/types";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Plan ve Bugün'ün Google Takvim etkinlikleri (salt okunur), BÜTÜN bağlı Google hesaplarının seçili takvimlerinden.
// Etkinlikler veritabanına yazılmaz: kullanıcının kendi oturumu ve her hesabın şifreli refresh token'ıyla Google'dan
// okunur, dar biçimde döner; istemci cihazda önbelleğe alır ve birkaç dakikada bir tazeler
// (docs/GOOGLE_CALENDAR_INTEGRATION.md > Plan ve Bugün'de etkinlikler).
//
// POST { from, to } (YYYY-MM-DD, iki uç dahil, en çok 62 gün) → aynı köken + oturum. Google'a gittiği (kota) için GET
// değildir: tarayıcı aynı kökenli GET'te Origin göndermez, köken denetimi yapılamaz.
// 200 → { enabled, status, accounts, events, calendars, partial, truncated, hidden }
//   - status: en az bir hesap etkin → "active"; hesap yok → "not_connected"; hepsi yenilenmeli → "needs_reauth".
//   - accounts: [{ id, email, status, hidden, partial, error }] hesap sırasıyla (en eski önce). Bir hesabın kimlik hatası
//     yalnız o hesabı "needs_reauth" yapar; geçici hatası (`error`: "unavailable" | "rate_limited") yalnız o hesabı
//     düşürür, diğerleri gelir (genel `partial: true`). `hidden`: hesapta seçili takvim yok.
//   - events[].accountId, calendars[].accountId/accountEmail: takvim ve etkinlik kimlikleri hesaplar arasında tekil
//     değildir (paylaşılan takvim). Aynı etkinlik iki hesapta görünüyorsa bir kez (karar 5; client.ts).
//   - Özellik kapalı: veritabanına ve Google'a gidilmez. Hesap yok / hepsi yenilenmeli / hiçbir takvim seçili değil
//     (`hidden: true`): Google'a gidilmez, `events: []`.
// 400 aralık geçersiz, 401 oturum yok, 403 köken, 500 hesaplar okunamadı, 503 okunması gereken hesapların HİÇBİRİ
// okunamadı (Google'a ulaşılamadı / hız sınırı; istemci önbellekteki etkinlikleri gösterir, sonra yeniden dener).
// Loglara yalnız sabit kodlar yazılır; etkinlik metni, takvim/hesap kimliği, e-posta ve belirteç yazılmaz.

const NO_STORE = { "Cache-Control": "no-store" };
const LOG_PREFIX = "[api/integrations/google-calendar/events]";

type Range = { from: string; to: string };
type OverallStatus = "not_connected" | "active" | "needs_reauth";
type AccountError = "unavailable" | "rate_limited";

type AccountResult = {
  id: string;
  email: string;
  status: GoogleCalendarAccountStatus;
  hidden: boolean;
  partial: boolean;
  error: AccountError | null;
};

type EventsBody = {
  enabled: boolean;
  status: OverallStatus;
  accounts: AccountResult[];
  events: AccountDisplayEvent[];
  calendars: AccountDisplayCalendar[];
  partial: boolean;
  truncated: boolean;
  hidden: boolean;
};

function errorResponse(message: string, status: number, code?: string) {
  return NextResponse.json(code ? { error: message, code } : { error: message }, { status, headers: NO_STORE });
}

function body(values: Partial<EventsBody> & Pick<EventsBody, "enabled" | "status">) {
  const full: EventsBody = {
    accounts: [],
    events: [],
    calendars: [],
    partial: false,
    truncated: false,
    hidden: false,
    ...values,
  };
  return NextResponse.json(full, { headers: NO_STORE });
}

function readRange(value: unknown): Range | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { from, to } = value as Record<string, unknown>;
  if (typeof from !== "string" || typeof to !== "string" || !isTaskDateKey(from) || !isTaskDateKey(to)) return null;
  const days = dateKeyDiffDays(from, to) + 1;
  if (days < 1 || days > MAX_DISPLAY_RANGE_DAYS) return null;
  return { from, to };
}

function isHiddenSelection(account: GoogleCalendarAccount): boolean {
  return account.calendarIds !== null && account.calendarIds.length === 0;
}

/** Okunmayan (yenilenmeli) hesabın satırı. */
function unreadAccount(account: GoogleCalendarAccount): AccountResult {
  return { id: account.id, email: account.email, status: account.status, hidden: isHiddenSelection(account), partial: false, error: null };
}

function accountResult(account: GoogleCalendarAccount, outcome: DisplayAccountOutcome): AccountResult {
  const base = { id: account.id, email: account.email, hidden: outcome.hidden };
  if (outcome.error === "reauth") return { ...base, status: "needs_reauth", partial: false, error: null };
  if (outcome.error) {
    return { ...base, status: "active", partial: false, error: outcome.error === "rate_limited" ? "rate_limited" : "unavailable" };
  }
  return { ...base, status: "active", partial: outcome.failedCalendarCount > 0, error: null };
}

function overallStatus(accounts: readonly AccountResult[]): OverallStatus {
  if (accounts.length === 0) return "not_connected";
  return accounts.some((account) => account.status === "active") ? "active" : "needs_reauth";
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
    return body({ enabled: false, status: "not_connected" });
  }

  let accounts: GoogleCalendarAccount[];
  try {
    accounts = await listGoogleCalendarAccounts(supabase);
  } catch {
    return errorResponse("Google Takvim durumu okunamadı.", 500);
  }

  // Yalnız etkin hesaplar okunur; seçimi boş hesap Google'a gitmeden "hidden" döner (client.ts). Hesap hataları
  // sonuçtadır; burada yalnız beklenmeyen bir hata yakalanır (aralık yukarıda doğrulandı).
  const readable = accounts.filter((account) => account.status === "active");
  let result: Awaited<ReturnType<typeof listAccountsDisplayEvents>>;
  try {
    result = await listAccountsDisplayEvents(
      readable.map((account) => ({
        accountId: account.id,
        email: account.email,
        isDefault: account.isDefault,
        auth: createGoogleCalendarAuth(supabase, user.id, { accountId: account.id, signal: request.signal }),
        calendarIds: account.calendarIds,
      })),
      range,
      { signal: request.signal },
    );
  } catch (error) {
    console.error(`${LOG_PREFIX} read_failed`, { code: isGoogleCalendarError(error) ? error.code : error instanceof Error ? error.name : "unknown" });
    if (isGoogleCalendarError(error) && error.code === "invalid") return errorResponse("Tarih aralığı geçersiz.", 400);
    return errorResponse("Google Takvim'e şu an ulaşılamıyor.", 503, "unavailable");
  }

  const outcomes = new Map(result.accounts.map((outcome) => [outcome.accountId, outcome]));
  const rows = accounts.map((account) => {
    const outcome = outcomes.get(account.id);
    return outcome ? accountResult(account, outcome) : unreadAccount(account);
  });

  for (const outcome of result.accounts) {
    if (outcome.error && outcome.error !== "reauth") console.error(`${LOG_PREFIX} account_read_failed`, { code: outcome.error });
  }

  // Okunması gereken (seçimi olan, kimliği geçerli) hesapların hiçbiri okunamadıysa 503: istemci önbellekteki etkinlikleri
  // korur ve yeniden dener (boş liste gösterilen etkinlikleri silerdi).
  const attempted = result.accounts.filter((outcome) => !outcome.hidden && outcome.error !== "reauth");
  if (attempted.length > 0 && attempted.every((outcome) => outcome.error !== null)) {
    const rateLimited = attempted.every((outcome) => outcome.error === "rate_limited");
    console.error(`${LOG_PREFIX} read_failed`, { code: rateLimited ? "rate_limited" : "unavailable" });
    return rateLimited
      ? errorResponse("Google Takvim şu an çok fazla istek aldı.", 503, "rate_limited")
      : errorResponse("Google Takvim'e şu an ulaşılamıyor.", 503, "unavailable");
  }

  const status = overallStatus(rows);
  const activeRows = rows.filter((row) => row.status === "active");
  return body({
    enabled: true,
    status,
    accounts: rows,
    events: status === "active" ? result.events : [],
    calendars: status === "active" ? result.calendars : [],
    partial: rows.some((row) => row.partial || row.error !== null),
    truncated: status === "active" && result.truncated,
    hidden: activeRows.length > 0 && activeRows.every((row) => row.hidden),
  });
}
