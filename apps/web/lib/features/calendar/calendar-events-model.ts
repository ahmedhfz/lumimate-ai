import { addDaysToDateKey, isTaskDateKey, type TaskDateKey } from "@lumimate/shared";
import type { AccountDisplayCalendar, AccountDisplayEvent } from "@/lib/integrations/google-calendar/types";

// Plan ve Bugün'deki Google Takvim etkinliklerinin saf modeli (React ve ağ yok, birim testli):
// - sunucu cevabının doğrulanması (`parseCalendarEventsResponse`; birden çok Google hesabı: etkinlik ve takvim
//   `accountId` taşır, hesap başına durum `accounts`'ta),
// - bir etkinliğin hangi günde nasıl görüneceği (`eventsOnDay`, `eventsByDate`): tüm gün ve çok günlü etkinlikler her
//   gününde; gece yarısını geçen saatli etkinlik iki günde (ilkinde başlangıç saatiyle, ertesinde "devam"),
// - satır ve panel metinleri, Bugün'ün seçimi (biten etkinlik düşer, süren "Şimdi"), ajandada görevlerle birleştirme.
// Etkinlikler görev değildir: hiçbir sayaca, seriye ya da yüzdeye girmez. Tarihler İstanbul takvim günüdür
// (sunucu `timeZone=Europe/Istanbul` ile çevirir); burada saat dilimi hesabı yoktur, yalnız tarih/saat karşılaştırılır.

/** Cihaz önbelleğindeki bütün takvim girdilerinin öneki (geçersizleme bununla yapılır; eski sürümlü girdiler de silinir). */
export const CALENDAR_EVENTS_CACHE_PREFIX = "calendar-events:";
/**
 * Önbellek biçim sürümü (anahtarın parçası). 2: çok hesap (etkinlik ve takvim `accountId`, yük `accounts` taşır). Biçim
 * değişince artırılır: eski girdiler okunmaz (ilk geçersizlemede ya da 45 gün sonra silinir).
 */
export const CALENDAR_EVENTS_CACHE_VERSION = 2;
/** Bu süreden yeni etkinlik listesi yeniden okunmaz ("dakikalar düzeyinde" tazelik; her açılışta Google'a gidilmez). */
export const CALENDAR_FRESH_MS = 5 * 60_000;
/** Başarısız okumadan sonra aynı aralık için en erken yeniden deneme. */
export const CALENDAR_RETRY_MS = 60_000;
/** Bağlı değil / yenilenmeli durumu bu süre boyunca yeniden sorulmaz (kendi işlemlerin olayla hemen yeniler). */
export const CALENDAR_INACTIVE_RECHECK_MS = 30 * 60_000;

export type CalendarRange = { from: string; to: string };

export function calendarEventsCacheKey(range: CalendarRange): string {
  return `${CALENDAR_EVENTS_CACHE_PREFIX}v${CALENDAR_EVENTS_CACHE_VERSION}:${range.from}:${range.to}`;
}

/**
 * Genel durum (bütün hesaplar): unknown henüz sunucuya sorulmadı (ör. çevrimdışı açılış); disabled özellik bu ortamda
 * kapalı; active en az bir hesap etkin; needs_reauth hesapların hepsi yenilenmeli. Hesap başına durum `accounts`'ta.
 */
export type CalendarConnectionState = "unknown" | "disabled" | "not_connected" | "active" | "needs_reauth";

/** Bir Google hesabının bu okumadaki durumu (sunucu `accounts[]`). */
export type CalendarAccountState = {
  id: string;
  email: string;
  status: "active" | "needs_reauth";
  /** Hesapta seçili takvim yok. */
  hidden: boolean;
  /** Hesabın seçili takvimlerinden biri okunamadı. */
  partial: boolean;
  /** Hesap bu okumada okunamadı (geçici); diğer hesaplar geldi. */
  error: "unavailable" | "rate_limited" | null;
};

/**
 * İstemcideki etkinlik ve takvim hep bir hesaba aittir (`accountId`; eski biçimli cevapta boş dize). Takvim kimliği
 * hesaplar arasında tekil değildir: takvim `(accountId, id)`, etkinlik `(accountId, calendarId, id)` ile tanınır.
 */
export type DisplayEvent = AccountDisplayEvent;
export type DisplayCalendar = AccountDisplayCalendar;

export type CalendarEventsPayload = {
  events: DisplayEvent[];
  calendars: DisplayCalendar[];
  /** Bu okumadaki hesaplar (hesap sırasıyla). */
  accounts: CalendarAccountState[];
  /** Seçili takvimlerden en az biri okunamadı. */
  partial: boolean;
  truncated: boolean;
  /** Ayarlar'da hiçbir takvim seçili değil. */
  hidden: boolean;
};

export type CalendarEventsResponse = {
  connection: Exclude<CalendarConnectionState, "unknown">;
  /** Bütün hesaplar (genel durum etkin olmasa da: yenilenmesi gereken hesaplar adlarıyla söylenir). */
  accounts: CalendarAccountState[];
  payload: CalendarEventsPayload;
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const LINK_HOSTS = new Set(["www.google.com", "calendar.google.com"]);
const STATUSES = new Set(["not_connected", "active", "needs_reauth"]);
const ACCOUNT_ERRORS = new Set(["unavailable", "rate_limited"]);
const MAX_TEXT = 300;
const MAX_ID = 1024;
const MAX_EMAIL = 320;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, max = MAX_TEXT): string | null {
  return typeof value === "string" ? value.slice(0, max) : null;
}

function readMoment(value: unknown, allDay: boolean): DisplayEvent["start"] | null {
  if (!isRecord(value) || typeof value.date !== "string" || !isTaskDateKey(value.date)) return null;
  if (allDay) return value.time === null || value.time === undefined ? { date: value.date, time: null } : null;
  return typeof value.time === "string" && TIME_PATTERN.test(value.time) ? { date: value.date, time: value.time } : null;
}

function safeLink(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && LINK_HOSTS.has(url.hostname) ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Tek etkinliği doğrular; bozuk olan atılır (bütün liste düşmez). */
export function parseDisplayEvent(value: unknown): DisplayEvent | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, MAX_ID);
  const calendarId = text(value.calendarId, MAX_ID);
  const title = text(value.title);
  if (!id || !calendarId || title === null || typeof value.allDay !== "boolean") return null;
  const start = readMoment(value.start, value.allDay);
  const end = readMoment(value.end, value.allDay);
  if (!start || !end || compareMoment(end, start) < 0) return null;
  const event: DisplayEvent = {
    id,
    // Eski biçimli (hesapsız) cevap: tek, adsız hesap.
    accountId: text(value.accountId, MAX_ID) ?? "",
    calendarId,
    title,
    allDay: value.allDay,
    start,
    end,
    recurring: value.recurring === true,
  };
  const location = text(value.location);
  if (location) event.location = location;
  const link = safeLink(value.link);
  if (link) event.link = link;
  if (value.tentative === true) event.tentative = true;
  return event;
}

function parseCalendar(value: unknown): DisplayCalendar | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, MAX_ID);
  const name = text(value.name, 100);
  if (!id || name === null) return null;
  return {
    id,
    name: name || "Takvim",
    primary: value.primary === true,
    accountId: text(value.accountId, MAX_ID) ?? "",
    accountEmail: text(value.accountEmail, MAX_EMAIL) ?? "",
  };
}

function parseAccount(value: unknown): CalendarAccountState | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, MAX_ID);
  const email = text(value.email, MAX_EMAIL);
  if (!id || email === null || (value.status !== "active" && value.status !== "needs_reauth")) return null;
  return {
    id,
    email,
    status: value.status,
    hidden: value.hidden === true,
    partial: value.partial === true,
    error: typeof value.error === "string" && ACCOUNT_ERRORS.has(value.error) ? (value.error as CalendarAccountState["error"]) : null,
  };
}

function parseAccounts(value: unknown): CalendarAccountState[] {
  if (!Array.isArray(value)) return [];
  const accounts: CalendarAccountState[] = [];
  for (const item of value) {
    const account = parseAccount(item);
    if (account && !accounts.some((existing) => existing.id === account.id)) accounts.push(account);
  }
  return accounts;
}

function emptyPayload(accounts: CalendarAccountState[]): CalendarEventsPayload {
  return { events: [], calendars: [], accounts, partial: false, truncated: false, hidden: false };
}

/** POST /api/integrations/google-calendar/events cevabı. Beklenen biçimde değilse null (okuma hatası sayılır). */
export function parseCalendarEventsResponse(value: unknown): CalendarEventsResponse | null {
  if (!isRecord(value) || typeof value.enabled !== "boolean") return null;
  if (!value.enabled) return { connection: "disabled", accounts: [], payload: emptyPayload([]) };
  if (typeof value.status !== "string" || !STATUSES.has(value.status)) return null;
  const connection = value.status as CalendarEventsResponse["connection"];
  const accounts = connection === "not_connected" ? [] : parseAccounts(value.accounts);
  if (connection !== "active") return { connection, accounts, payload: emptyPayload(accounts) };
  if (!Array.isArray(value.events)) return null;
  return {
    connection,
    accounts,
    payload: {
      events: value.events.map(parseDisplayEvent).filter((event): event is DisplayEvent => event !== null),
      calendars: Array.isArray(value.calendars)
        ? value.calendars.map(parseCalendar).filter((calendar): calendar is DisplayCalendar => calendar !== null)
        : [],
      accounts,
      partial: value.partial === true,
      truncated: value.truncated === true,
      hidden: value.hidden === true,
    },
  };
}

/** Önbellekten okunan yükü doğrular (sürüm değişikliğine ve bozuk girdiye karşı). */
export function parseCachedPayload(value: unknown): CalendarEventsPayload | null {
  if (!isRecord(value) || !Array.isArray(value.events)) return null;
  const parsed = parseCalendarEventsResponse({ enabled: true, status: "active", ...value });
  return parsed?.payload ?? null;
}

/**
 * Bu okumada geçici hatayla okunamayan hesapların (`error`) etkinlik ve takvimleri bir önceki yükten taşınır: bir
 * hesabın anlık hatası onun etkinliklerini ekrandan silmez (diğer hesaplar tazelenir). Yenilenmesi gereken hesabınkiler
 * taşınmaz (izin kaldırılmış olabilir). Önceki yükte aynı Google kimliğiyle gelen etkinlik (aynı etkinlik iki hesapta;
 * sunucu kopyalardan birini seçer) yeni yükte zaten varsa taşınmaz.
 */
export function carryOverFailedAccounts(next: CalendarEventsPayload, previous: CalendarEventsPayload | null): CalendarEventsPayload {
  if (!previous) return next;
  const failed = new Set(next.accounts.filter((account) => account.error !== null).map((account) => account.id));
  if (failed.size === 0) return next;
  const presentIds = new Set(next.events.map((event) => event.id));
  const events = previous.events.filter((event) => failed.has(event.accountId) && !presentIds.has(event.id));
  const calendars = previous.calendars.filter(
    (calendar) =>
      failed.has(calendar.accountId) &&
      !next.calendars.some((existing) => existing.accountId === calendar.accountId && existing.id === calendar.id),
  );
  if (events.length === 0 && calendars.length === 0) return next;
  return { ...next, events: [...next.events, ...events], calendars: [...next.calendars, ...calendars] };
}

/** Okumada geçici hatayla okunamayan hesap var: yük eksik, kısa süre sonra yeniden okunmalı. */
export function hasFailedAccounts(payload: CalendarEventsPayload): boolean {
  return payload.accounts.some((account) => account.error !== null);
}

// ---------------------------------------------------------------------------------------------------------------
// Günlere yerleştirme

function compareMoment(a: DisplayEvent["start"], b: DisplayEvent["start"]): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const left = a.time ?? "00:00";
  const right = b.time ?? "00:00";
  return left === right ? 0 : left < right ? -1 : 1;
}

function minutesOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

/** Etkinliğin bir gündeki görünümü. */
export type DayEvent = {
  /** Gün içinde tekil anahtar (React). */
  key: string;
  event: DisplayEvent;
  dateKey: string;
  /** Bu günde tüm gün satırı: tüm gün etkinlik ya da günü baştan sona kaplayan saatli etkinlik. */
  allDay: boolean;
  /** Bu günde başlıyorsa başlangıç saati; önceki günden devam ediyorsa null. */
  startTime: string | null;
  /** Bu günde (ya da tam gece yarısında) bitiyorsa bitiş saati; sonraki güne taşıyorsa null. */
  endTime: string | null;
  /** Önceki günden devam ediyor. */
  continued: boolean;
  /** Sonraki güne taşıyor. */
  continues: boolean;
  /** Sıralama dakikası: tüm gün −1, önceki günden devam eden 0, diğerleri başlangıç. */
  sortMinutes: number;
};

/** Etkinliğin tekil anahtarı: hesap + takvim + Google kimliği (paylaşılan takvim iki hesapta da okunabilir). */
export function eventKey(event: Pick<DisplayEvent, "accountId" | "calendarId" | "id">): string {
  return `${event.accountId}\u0000${event.calendarId}\u0000${event.id}`;
}

/**
 * Etkinlik bu günde görünüyor mu, nasıl? Tüm gün: başlangıç ile (dahil) son gün arası. Saatli: [başlangıç, bitiş)
 * aralığı günle kesişiyorsa; tam gece yarısında biten etkinlik ertesi güne düşmez; sıfır süreli etkinlik başladığı
 * gündedir.
 */
export function eventOnDay(event: DisplayEvent, dateKey: string): DayEvent | null {
  const base = { key: eventKey(event), event, dateKey };
  if (event.allDay) {
    if (dateKey < event.start.date || dateKey > event.end.date) return null;
    return {
      ...base,
      allDay: true,
      startTime: null,
      endTime: null,
      continued: dateKey > event.start.date,
      continues: dateKey < event.end.date,
      sortMinutes: -1,
    };
  }
  const startTime = event.start.time ?? "00:00";
  const endTime = event.end.time ?? "00:00";
  if (dateKey < event.start.date || dateKey > event.end.date) return null;
  const startsHere = dateKey === event.start.date;
  // Gece yarısında (00:00) biten etkinlik o günü kaplamaz: önceki günün sonunda biter.
  const endsAtMidnightHere = dateKey === event.end.date && endTime === "00:00" && !startsHere;
  if (endsAtMidnightHere) return null;
  const nextDay = addDaysToDateKey(dateKey as TaskDateKey, 1);
  const endsHere = dateKey === event.end.date || (event.end.date === nextDay && endTime === "00:00");
  if (!startsHere && !endsHere) {
    return { ...base, allDay: true, startTime: null, endTime: null, continued: true, continues: true, sortMinutes: -1 };
  }
  return {
    ...base,
    allDay: false,
    startTime: startsHere ? startTime : null,
    endTime: endsHere ? endTime : null,
    continued: !startsHere,
    continues: !endsHere,
    sortMinutes: startsHere ? minutesOf(startTime) : 0,
  };
}

function compareDayEvents(a: DayEvent, b: DayEvent): number {
  if (a.sortMinutes !== b.sortMinutes) return a.sortMinutes - b.sortMinutes;
  const aEnd = a.endTime ? minutesOf(a.endTime) || 24 * 60 : 24 * 60;
  const bEnd = b.endTime ? minutesOf(b.endTime) || 24 * 60 : 24 * 60;
  if (aEnd !== bEnd) return aEnd - bEnd;
  return a.event.title.localeCompare(b.event.title, "tr");
}

/** Bir günün etkinlikleri: önce tüm gün satırları, sonra saate göre. */
export function eventsOnDay(events: readonly DisplayEvent[], dateKey: string): DayEvent[] {
  const day: DayEvent[] = [];
  for (const event of events) {
    const item = eventOnDay(event, dateKey);
    if (item) day.push(item);
  }
  return day.sort(compareDayEvents);
}

/** Aralığın her günü için etkinlikler (yalnız etkinliği olan günler haritada). */
export function eventsByDate(events: readonly DisplayEvent[], range: CalendarRange): Map<string, DayEvent[]> {
  const map = new Map<string, DayEvent[]>();
  if (!isTaskDateKey(range.from) || !isTaskDateKey(range.to)) return map;
  for (const event of events) {
    let day = (event.start.date > range.from ? event.start.date : range.from) as TaskDateKey;
    const last = event.end.date < range.to ? event.end.date : range.to;
    for (let guard = 0; day <= last && guard < 400; guard += 1, day = addDaysToDateKey(day, 1)) {
      const item = eventOnDay(event, day);
      if (!item) continue;
      const list = map.get(day);
      if (list) list.push(item);
      else map.set(day, [item]);
    }
  }
  for (const list of map.values()) list.sort(compareDayEvents);
  return map;
}

// ---------------------------------------------------------------------------------------------------------------
// Metinler

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatDate(dateKey: string, options: Intl.DateTimeFormatOptions): string {
  const cacheKey = JSON.stringify(options);
  let formatter = formatters.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("tr-TR", { ...options, timeZone: "UTC" });
    formatters.set(cacheKey, formatter);
  }
  const [year, month, day] = dateKey.split("-").map(Number);
  return formatter.format(new Date(Date.UTC(year, month - 1, day)));
}

/** "17 Kasım" */
function dayMonth(dateKey: string): string {
  return formatDate(dateKey, { day: "numeric", month: "long" });
}

/** "17 Kasım Salı" */
function dayMonthWeekday(dateKey: string): string {
  return formatDate(dateKey, { day: "numeric", month: "long", weekday: "long" }).replace(/,/g, "");
}

export function eventTitle(event: Pick<DisplayEvent, "title">): string {
  return event.title.trim() || "(başlıksız)";
}

/** Tüm gün etkinliğin gün aralığı: "17 – 19 Kasım", "30 Kasım – 2 Aralık". */
function dateSpanLabel(from: string, to: string): string {
  if (from === to) return dayMonth(from);
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8, 10))} – ${dayMonth(to)}`;
  return `${dayMonth(from)} – ${dayMonth(to)}`;
}

/**
 * Satırın ikinci satırı (saat aralığı), satırın gününe göre: "10:00 – 11:00", "22:00 – ertesi gün 02:00",
 * "Önceki günden · bitiş 02:00", "Tüm gün", "Tüm gün · 17 – 19 Kasım", "Devam ediyor".
 */
export function dayEventRangeLabel(item: DayEvent): string {
  const { event } = item;
  if (event.allDay) {
    return event.start.date === event.end.date ? "Tüm gün" : `Tüm gün · ${dateSpanLabel(event.start.date, event.end.date)}`;
  }
  if (item.allDay) return "Devam ediyor";
  if (item.startTime && item.endTime) return `${item.startTime} – ${item.endTime}`;
  if (item.startTime) {
    const nextDay = addDaysToDateKey(item.dateKey as TaskDateKey, 1);
    const end = event.end.date === nextDay ? "ertesi gün" : dayMonth(event.end.date);
    return `${item.startTime} – ${end} ${event.end.time ?? ""}`.trim();
  }
  return `Önceki günden · bitiş ${item.endTime ?? ""}`.trim();
}

/** Satırın saat sütunu: başlangıç saati ya da "Tüm gün" / "Devam". */
export function dayEventTimeLabel(item: DayEvent): string {
  if (item.allDay) return item.event.allDay ? "Tüm gün" : "Devam";
  return item.startTime ?? "Devam";
}

/** Panelin açıklaması (mutlak): "Tüm gün · 17 Kasım Salı", "17 Kasım Salı · 10:00 – 11:00", "17 Kasım 22:00 – 18 Kasım 02:00". */
export function eventWhenLabel(event: DisplayEvent): string {
  if (event.allDay) {
    return event.start.date === event.end.date
      ? `Tüm gün · ${dayMonthWeekday(event.start.date)}`
      : `Tüm gün · ${dateSpanLabel(event.start.date, event.end.date)}`;
  }
  const nextDay = addDaysToDateKey(event.start.date as TaskDateKey, 1);
  if (event.start.date === event.end.date || (event.end.date === nextDay && event.end.time === "00:00")) {
    return `${dayMonthWeekday(event.start.date)} · ${event.start.time} – ${event.end.time}`;
  }
  return `${dayMonth(event.start.date)} ${event.start.time} – ${dayMonth(event.end.date)} ${event.end.time}`;
}

/** Satırın erişilebilir adı: başlık, zaman, takvim; görevden ayrıldığı söylenir. */
export function dayEventA11yLabel(item: DayEvent, calendarName: string | null): string {
  const parts = [eventTitle(item.event), dayEventRangeLabel(item)];
  if (calendarName) parts.push(calendarName);
  if (item.event.tentative) parts.push("yanıt bekliyor");
  return `Takvim etkinliği: ${parts.join(", ")}. Ayrıntıları aç`;
}

/** Etkinliğin takvimi: takvim kimliği hesaplar arasında tekil olmadığı için hesapla birlikte eşleştirilir. */
export function calendarOf(
  calendars: readonly DisplayCalendar[],
  event: Pick<DisplayEvent, "accountId" | "calendarId">,
): DisplayCalendar | null {
  return calendars.find((calendar) => calendar.accountId === event.accountId && calendar.id === event.calendarId) ?? null;
}

export function calendarNameOf(
  calendars: readonly DisplayCalendar[],
  event: Pick<DisplayEvent, "accountId" | "calendarId">,
): string | null {
  return calendarOf(calendars, event)?.name ?? null;
}

/** Etkinliğin hesabının e-postası (takvim listesinden, yoksa hesap listesinden); bilinmiyorsa null. */
export function accountEmailOf(
  calendars: readonly DisplayCalendar[],
  accounts: readonly CalendarAccountState[],
  event: Pick<DisplayEvent, "accountId" | "calendarId">,
): string | null {
  const fromCalendar = calendarOf(calendars, event)?.accountEmail;
  if (fromCalendar) return fromCalendar;
  return accounts.find((account) => account.id === event.accountId)?.email || null;
}

/**
 * Ayrıntı panelinde takvim adının yanında gösterilecek hesap e-postası: yalnız birden çok hesap bağlıyken ve takvim adı
 * zaten o e-posta değilken (birincil takvimin adı çoğu zaman hesabın e-postasıdır). Tek hesapta null: panel bugünkü gibi.
 */
export function sheetAccountLabel(
  calendarName: string | null,
  accountEmail: string | null,
  multipleAccounts: boolean,
): string | null {
  if (!multipleAccounts || !accountEmail) return null;
  if (calendarName && calendarName.trim().toLowerCase() === accountEmail.trim().toLowerCase()) return null;
  return accountEmail;
}

/**
 * "Google Takvim'de aç" bağlantısı etkinliğin okunduğu hesapta açılsın: Google `authuser=<e-posta>` ile tarayıcıda
 * oturumu açık hesaplardan o hesabı seçer (açık değilse o hesapla girişe yönlendirir). E-posta bilinmiyorsa bağlantı
 * olduğu gibi kalır. Bağlantı yalnız Google alan adlarında kabul edilir.
 */
export function eventLinkFor(link: string | undefined, accountEmail: string | null): string | undefined {
  const safe = safeLink(link);
  if (!safe || !accountEmail) return safe;
  const url = new URL(safe);
  url.searchParams.set("authuser", accountEmail);
  return url.toString();
}

/** Bağlantısı yenilenmesi gereken hesaplar (yeniden bağlanma notu adlarını söyler). */
export function reauthAccountsOf(accounts: readonly CalendarAccountState[]): CalendarAccountState[] {
  return accounts.filter((account) => account.status === "needs_reauth");
}

/**
 * Yeniden bağlanma notunun cümlesi (arkasından "Ayarlar" bağlantısı gelir). Türkçe ek doğrudan e-postaya yapışmasın diye
 * "hesabının / hesaplarının" ile söylenir. Hesap bilinmiyorsa (eski biçimli cevap) genel cümle.
 */
export function reauthNoteText(emails: readonly string[]): string {
  const list = emails.filter(Boolean);
  if (list.length === 0) return "Takvim etkinlikleri için Google Takvim bağlantısı yenilenmeli.";
  if (list.length === 1) return `${list[0]} hesabının Google Takvim bağlantısı yenilenmeli.`;
  return `${list.slice(0, -1).join(", ")} ve ${list[list.length - 1]} hesaplarının Google Takvim bağlantısı yenilenmeli.`;
}

/** Gün düğmesinin adına eklenen etkinlik sayısı (", 2 etkinlik"); etkinlik yoksa boş. */
export function eventCountLabel(count: number): string {
  return count > 0 ? `, ${count} takvim etkinliği` : "";
}

// ---------------------------------------------------------------------------------------------------------------
// Bugün

export type TodayEventsView = {
  /** Tüm gün satırları ve henüz bitmemiş saatli etkinlikler (sırayla). */
  items: DayEvent[];
  /** Şu an süren etkinliklerin anahtarları. */
  ongoing: ReadonlySet<string>;
};

/**
 * Bugün'ün takvim bölümü: biten saatli etkinlik düşer (gün geçmişe bakmaz; tam liste Plan'da), süren etkinlik
 * "Şimdi" olur. Saat bilinmiyorsa (`nowMinutes` null) hepsi gösterilir.
 */
export function todayEventsView(dayEvents: readonly DayEvent[], nowMinutes: number | null): TodayEventsView {
  const ongoing = new Set<string>();
  const items = dayEvents.filter((item) => {
    if (item.allDay || nowMinutes === null) return true;
    const start = item.startTime ? minutesOf(item.startTime) : 0;
    // Gece yarısında biten (endTime "00:00", ertesi gün) ve sonraki güne taşıyan etkinlik gün sonuna kadar sürer.
    const end = item.endTime && !(item.endTime === "00:00" && item.event.end.date !== item.dateKey) ? minutesOf(item.endTime) : 24 * 60;
    if (end <= nowMinutes && !(start === end && start === nowMinutes)) return false;
    if (start <= nowMinutes) ongoing.add(item.key);
    return true;
  });
  return { items, ongoing };
}

// ---------------------------------------------------------------------------------------------------------------
// Ajanda: görevlerle birleştirme

export type AgendaEntry<Task> = { kind: "task"; task: Task } | { kind: "event"; item: DayEvent };

/**
 * Plan ajandası: tüm gün etkinlikleri en üstte, sonra görevler ve saatli etkinlikler saat sırasıyla (aynı saatte
 * etkinlik önce: toplantı sabittir). Görev sırası korunur (zaten saate göre sıralı gelir).
 */
export function mergeAgenda<Task extends { startTime: string }>(
  tasks: readonly Task[],
  dayEvents: readonly DayEvent[],
): AgendaEntry<Task>[] {
  const entries: AgendaEntry<Task>[] = [];
  const timed = dayEvents.filter((item) => !item.allDay);
  for (const item of dayEvents) if (item.allDay) entries.push({ kind: "event", item });
  let eventIndex = 0;
  for (const task of tasks) {
    const taskMinutes = TIME_PATTERN.test(task.startTime) ? minutesOf(task.startTime) : 24 * 60;
    while (eventIndex < timed.length && timed[eventIndex].sortMinutes <= taskMinutes) {
      entries.push({ kind: "event", item: timed[eventIndex] });
      eventIndex += 1;
    }
    entries.push({ kind: "task", task });
  }
  for (; eventIndex < timed.length; eventIndex += 1) entries.push({ kind: "event", item: timed[eventIndex] });
  return entries;
}

/** Hafta panosu kolonundaki "+N" metni: yalnız görev, yalnız etkinlik ya da karışık. */
export function moreLabel(hiddenTasks: number, hiddenEvents: number): string | null {
  const total = hiddenTasks + hiddenEvents;
  if (total <= 0) return null;
  if (hiddenEvents === 0) return `+${total} görev`;
  if (hiddenTasks === 0) return `+${total} etkinlik`;
  return `+${total} daha`;
}
