import { addDaysToDateKey, isTaskDateKey, TASK_TIME_ZONE, type TaskDateKey } from "@lumimate/shared";
import { localToInstant, toIstanbulLocal } from "@/lib/integrations/google-calendar/time";
import { CALENDAR_FEED_LIMITS } from "./constants";
import { buildIcsCalendar, type IcsEvent } from "./ics";

// Takvim adresi: veritabanının döndüğü görev satırları → iCalendar etkinlikleri (saf; route ve birim testleri kullanır).
//
// Kurallar (docs/CALENDAR_FEED.md):
// - Saatli görev, uygulamadaki gibi görevin gününde başlangıç saatinde başlar (İstanbul saati; saklanan başlangıcın
//   saati görevin gününe oturtulur). Bitiş varsa süre korunur (gece yarısını aşan görev ertesi güne uzanır, en çok 7
//   gün); yoksa ya da başlangıçtan sonra değilse 30 dakika, gün sonunu (ertesi gün 00:00) aşmadan.
// - Saatsiz görev tüm gün etkinliğidir.
// - Tamamlanan görev takvimde kalır, başlığı "✓ " ile başlar ve meşgul göstermez. Silinen görev veritabanından gelmez.
// - UID görev kimliğinden türer: görev düzenlenince aynı etkinlik güncellenir (çift kayıt olmaz). Tekrarlayan görevin
//   her örneği ayrı satır olduğu için ayrı etkinliktir (RRULE yazılmaz; örnek tek tek tamamlanır ve düzenlenir).
// - Yalnız başlık, gün/saat ve tamamlandı işareti dışarı çıkar; açıklama veritabanından hiç gelmez. Etkinlik açıklaması
//   yalnız uygulamada o günü açan bağlantıdır.

export type CalendarFeedTaskRow = {
  task_id: string;
  task_title: string;
  task_status: string;
  task_date: string;
  task_start: string | null;
  task_end: string | null;
  task_completed_at: string | null;
  task_created_at: string;
  task_updated_at: string;
};

export const CALENDAR_FEED_NAME = "LumiMate görevleri";
export const CALENDAR_FEED_PROD_ID = "-//LumiMate AI//Takvim adresi//TR";
export const COMPLETED_PREFIX = "✓ ";
const UNTITLED = "Adsız görev";
const MINUTE_MS = 60_000;
/** SEQUENCE: son değişikliğin bu andan bu yana saniyesi (düzenlemeyle artar; 2094'e kadar 32 bit içinde kalır). */
const SEQUENCE_EPOCH_MS = Date.UTC(2026, 0, 1);

const text = (value: unknown) => (typeof value === "string" ? value : null);

function parseMs(value: unknown): number | null {
  if (typeof value !== "string" || !value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** Uygulamada o günü açan adres (Plan ekranı). */
export function taskDayUrl(origin: string, dateKey: TaskDateKey) {
  return `${origin.replace(/\/+$/, "")}/dashboard/plan?date=${dateKey}`;
}

/** Tek görev satırı → etkinlik; tarihi ya da kimliği bozuk satır atlanır (null). */
export function taskToIcsEvent(row: unknown, origin: string): IcsEvent | null {
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  const id = text(record.task_id);
  const date = text(record.task_date);
  if (!id || !/^[0-9a-f-]{36}$/i.test(id) || !date || !isTaskDateKey(date)) return null;

  const title = (text(record.task_title) ?? "").replace(/\s+/g, " ").trim() || UNTITLED;
  const done = record.task_status === "done";
  const startRaw = parseMs(record.task_start);
  const endRaw = parseMs(record.task_end);
  const updatedMs = parseMs(record.task_updated_at);

  let start: IcsEvent["start"];
  let end: IcsEvent["end"];
  if (startRaw === null) {
    start = { allDay: true, date };
    end = { allDay: true, date: addDaysToDateKey(date, 1) };
  } else {
    const startMs = localToInstant(date, toIstanbulLocal(startRaw).time);
    const maxMs = CALENDAR_FEED_LIMITS.maxDurationMinutes * MINUTE_MS;
    if (endRaw !== null && endRaw > startRaw) {
      end = { allDay: false, ms: startMs + Math.min(endRaw - startRaw, maxMs) };
    } else {
      const dayEnd = localToInstant(addDaysToDateKey(date, 1), "00:00");
      end = { allDay: false, ms: Math.min(startMs + CALENDAR_FEED_LIMITS.defaultDurationMinutes * MINUTE_MS, dayEnd) };
    }
    start = { allDay: false, ms: startMs };
  }

  const dayUrl = taskDayUrl(origin, date);
  return {
    uid: `${id.toLowerCase()}@lumimate`,
    summary: done ? `${COMPLETED_PREFIX}${title}` : title,
    start,
    end,
    description: `LumiMate'te aç: ${dayUrl}`,
    url: dayUrl,
    createdMs: parseMs(record.task_created_at) ?? undefined,
    lastModifiedMs: updatedMs ?? undefined,
    sequence: updatedMs === null ? undefined : Math.max(0, Math.floor((updatedMs - SEQUENCE_EPOCH_MS) / 1000)),
    transparent: done || start.allDay,
  };
}

function sortKey(event: IcsEvent) {
  return event.start.allDay ? localToInstant(event.start.date, "00:00") - 1 : event.start.ms;
}

/** Satırlar → bütün .ics metni. Etkinlikler başlangıca göre sıralanır (aynı günde tüm gün önce). */
export function buildCalendarFeed(rows: unknown, options: { origin: string; now?: Date }): string {
  const list = Array.isArray(rows) ? rows : [];
  const events = list
    .map((row) => taskToIcsEvent(row, options.origin))
    .filter((event): event is IcsEvent => event !== null)
    .map((event) => ({ event, key: sortKey(event) }))
    .sort((left, right) => left.key - right.key || left.event.uid.localeCompare(right.event.uid))
    .map(({ event }) => event);

  return buildIcsCalendar({
    prodId: CALENDAR_FEED_PROD_ID,
    name: CALENDAR_FEED_NAME,
    description: "LumiMate'teki görevlerin (salt okunur). Değişiklikler takvim uygulamasının bir sonraki okumasında görünür.",
    timeZone: TASK_TIME_ZONE,
    refreshInterval: "PT1H",
    stampMs: (options.now ?? new Date()).getTime(),
    events,
  });
}
