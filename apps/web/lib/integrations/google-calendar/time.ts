import { addDaysToDateKey, isTaskDateKey, parseTaskDateKey, TASK_TIME_ZONE, type TaskDateKey } from "@lumimate/shared";

import { invalidInput } from "./errors.ts";
import type {
  CalendarEvent,
  CalendarEventTiming,
  CalendarMoment,
  FreeSlot,
  FreeSlotsComputation,
  FreeSlotsOptions,
} from "./types.ts";

/**
 * Takvim saat/tarih dönüşümleri. Kullanıcı İstanbul'dadır: girdiler yerel `YYYY-MM-DD` + `HH:MM`. Ofset sabit
 * yazılmaz (Türkiye 2016'dan beri yıl boyu +03:00 olsa da), anın ofseti Intl ile hesaplanır.
 */

export const CALENDAR_TIME_ZONE = TASK_TIME_ZONE;
export const MAX_RANGE_DAYS = 31;
export const MAX_TIMED_EVENT_MINUTES = 7 * 24 * 60;
export const MAX_ALL_DAY_EVENT_DAYS = 31;

const MINUTE_MS = 60000;
const DAY_MS = 86400000;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

const TURKISH_MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
] as const;

const PARTS_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: CALENDAR_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export type GoogleEventTime = { date?: string; dateTime?: string; timeZone?: string };

export type ResolvedTiming = {
  allDay: boolean;
  startDate: TaskDateKey;
  /** Saatli: bitişin yerel tarihi. Tüm gün: DAHİL son gün. */
  endDate: TaskDateKey;
  startTime: string | null;
  endTime: string | null;
  startMs: number;
  endMs: number;
  google: { start: GoogleEventTime; end: GoogleEventTime };
};

export function isTimeOfDay(value: unknown): value is string {
  return typeof value === "string" && TIME_PATTERN.test(value);
}

export function timeToMinutes(time: string): number {
  const match = TIME_PATTERN.exec(time);
  if (!match) throw invalidInput("Saat HH:MM biçiminde olmalı.");
  return Number(match[1]) * 60 + Number(match[2]);
}

export function minutesToTime(minutes: number): string {
  const normalized = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
}

export function assertDateKey(value: unknown, label = "Tarih"): TaskDateKey {
  if (typeof value !== "string" || !isTaskDateKey(value)) throw invalidInput(`${label} YYYY-AA-GG biçiminde geçerli bir tarih olmalı.`);
  return value;
}

export function assertTimeOfDay(value: unknown, label = "Saat"): string {
  if (!isTimeOfDay(value)) throw invalidInput(`${label} SS:DD biçiminde (00:00-23:59) olmalı.`);
  return value;
}

/** b - a, gün olarak (tarih anahtarları). */
export function dateKeyDiffDays(a: TaskDateKey, b: TaskDateKey): number {
  return Math.round((parseTaskDateKey(b).getTime() - parseTaskDateKey(a).getTime()) / DAY_MS);
}

/** ISO haftanın günü: 1 = Pazartesi … 7 = Pazar. */
export function isoWeekday(dateKey: TaskDateKey): number {
  const day = parseTaskDateKey(dateKey).getUTCDay();
  return day === 0 ? 7 : day;
}

/** "30 Aralık 2026" */
export function formatTurkishDate(dateKey: TaskDateKey): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return `${day} ${TURKISH_MONTHS[month - 1]} ${year}`;
}

function zonedParts(ms: number) {
  const values: Record<string, string> = {};
  for (const part of PARTS_FORMATTER.formatToParts(new Date(ms))) values[part.type] = part.value;
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour) % 24,
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function toMs(at: Date | number): number {
  const ms = typeof at === "number" ? at : at.getTime();
  if (!Number.isFinite(ms)) throw invalidInput("Geçersiz zaman.");
  return ms;
}

/** Verilen anda İstanbul'un UTC ofseti (dakika; ör. 180). */
export function istanbulOffsetMinutes(at: Date | number): number {
  const ms = Math.floor(toMs(at) / 1000) * 1000;
  const parts = zonedParts(ms);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return Math.round((asUtc - ms) / MINUTE_MS);
}

function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const absolute = Math.abs(minutes);
  return `${sign}${String(Math.floor(absolute / 60)).padStart(2, "0")}:${String(absolute % 60).padStart(2, "0")}`;
}

/** İstanbul yerel tarih + saat → UTC anı (ms). */
export function localToInstant(date: string, time: string): number {
  const dateKey = assertDateKey(date);
  const minutes = timeToMinutes(time);
  const [year, month, day] = dateKey.split("-").map(Number);
  const naive = Date.UTC(year, month - 1, day, Math.floor(minutes / 60), minutes % 60);
  const firstOffset = istanbulOffsetMinutes(naive);
  const instant = naive - firstOffset * MINUTE_MS;
  const secondOffset = istanbulOffsetMinutes(instant);
  return secondOffset === firstOffset ? instant : naive - secondOffset * MINUTE_MS;
}

/** UTC anı → İstanbul yerel `{ date, time }` (saniye atılır). */
export function toIstanbulLocal(at: Date | number): { date: TaskDateKey; time: string } {
  const parts = zonedParts(toMs(at));
  return {
    date: `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}` as TaskDateKey,
    time: `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`,
  };
}

/** UTC anı → İstanbul ofsetli RFC3339 (`2026-11-12T10:00:00+03:00`). */
export function toIstanbulRfc3339(at: Date | number): string {
  const ms = Math.floor(toMs(at) / 1000) * 1000;
  const parts = zonedParts(ms);
  const date = `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
  const time = `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}:${String(parts.second).padStart(2, "0")}`;
  return `${date}T${time}${formatOffset(istanbulOffsetMinutes(ms))}`;
}

/** Yerel tarih + saat → aralık sınırı için ofsetli RFC3339 (Google `timeMin`/`timeMax`). */
export function rangeBoundary(date: string, time = "00:00"): string {
  return toIstanbulRfc3339(localToInstant(date, time));
}

export type ResolvedDateRange = {
  from: TaskDateKey;
  to: TaskDateKey;
  days: number;
  timeMin: string;
  timeMax: string;
  startMs: number;
  endMs: number;
};

/** Gün aralığı (iki uç dahil) → Google sorgu sınırları. Ters ya da `maxDays`'ten uzun aralık reddedilir. */
export function resolveDateRange(from: unknown, to?: unknown, maxDays = MAX_RANGE_DAYS): ResolvedDateRange {
  const fromKey = assertDateKey(from, "Başlangıç tarihi");
  const toKey = to === undefined || to === null || to === "" ? fromKey : assertDateKey(to, "Bitiş tarihi");
  const days = dateKeyDiffDays(fromKey, toKey) + 1;
  if (days < 1) throw invalidInput("Bitiş tarihi başlangıç tarihinden önce olamaz.");
  if (days > maxDays) throw invalidInput(`Tarih aralığı en fazla ${maxDays} gün olabilir.`);
  const startMs = localToInstant(fromKey, "00:00");
  const endMs = localToInstant(addDaysToDateKey(toKey, 1), "00:00");
  return {
    from: fromKey,
    to: toKey,
    days,
    timeMin: toIstanbulRfc3339(startMs),
    timeMax: toIstanbulRfc3339(endMs),
    startMs,
    endMs,
  };
}

/**
 * Yazma zaman girdisini doğrular ve Google biçimine çevirir.
 * Saatli: `{ dateTime: "YYYY-MM-DDTHH:MM:00", timeZone: "Europe/Istanbul" }`.
 * Tüm gün: `{ date }`; `end.date` Google'da HARİÇ olduğu için dahil son günün bir sonrası.
 */
export function resolveTiming(timing: CalendarEventTiming): ResolvedTiming {
  if (!timing || typeof timing !== "object") throw invalidInput("Etkinlik zamanı eksik.");
  const startDate = assertDateKey(timing.date, "Etkinlik tarihi");

  if (timing.allDay === true) {
    const endDate = timing.endDate === undefined ? startDate : assertDateKey(timing.endDate, "Bitiş tarihi");
    const span = dateKeyDiffDays(startDate, endDate) + 1;
    if (span < 1) throw invalidInput("Bitiş tarihi başlangıç tarihinden önce olamaz.");
    if (span > MAX_ALL_DAY_EVENT_DAYS) throw invalidInput(`Tüm gün etkinlik en fazla ${MAX_ALL_DAY_EVENT_DAYS} gün sürebilir.`);
    const exclusiveEnd = addDaysToDateKey(endDate, 1);
    return {
      allDay: true,
      startDate,
      endDate,
      startTime: null,
      endTime: null,
      startMs: localToInstant(startDate, "00:00"),
      endMs: localToInstant(exclusiveEnd, "00:00"),
      google: { start: { date: startDate }, end: { date: exclusiveEnd } },
    };
  }

  if (timing.allDay !== false) throw invalidInput("Etkinliğin tüm gün olup olmadığı (allDay) belirtilmeli.");
  const startTime = assertTimeOfDay(timing.startTime, "Başlangıç saati");
  const endTime = assertTimeOfDay(timing.endTime, "Bitiş saati");
  const endDate = timing.endDate === undefined ? startDate : assertDateKey(timing.endDate, "Bitiş tarihi");
  const startMs = localToInstant(startDate, startTime);
  const endMs = localToInstant(endDate, endTime);
  if (endMs <= startMs) {
    throw invalidInput("Bitiş zamanı başlangıçtan sonra olmalı; gece yarısını geçiyorsa bitiş tarihini (endDate) ver.");
  }
  if (endMs - startMs > MAX_TIMED_EVENT_MINUTES * MINUTE_MS) throw invalidInput("Saatli etkinlik en fazla 7 gün sürebilir.");
  return {
    allDay: false,
    startDate,
    endDate,
    startTime,
    endTime,
    startMs,
    endMs,
    google: {
      start: { dateTime: `${startDate}T${startTime}:00`, timeZone: CALENDAR_TIME_ZONE },
      end: { dateTime: `${endDate}T${endTime}:00`, timeZone: CALENDAR_TIME_ZONE },
    },
  };
}

/** Zaman girdisinin süresi (dakika); tüm gün için gün sayısı × 1440. */
export function timingDurationMinutes(timing: CalendarEventTiming): number {
  const resolved = resolveTiming(timing);
  return Math.round((resolved.endMs - resolved.startMs) / MINUTE_MS);
}

function readGoogleTime(value: unknown): GoogleEventTime | null {
  if (!value || typeof value !== "object") return null;
  const { date, dateTime } = value as { date?: unknown; dateTime?: unknown };
  return {
    date: typeof date === "string" ? date : undefined,
    dateTime: typeof dateTime === "string" ? dateTime : undefined,
  };
}

export type ParsedGoogleTimes = {
  allDay: boolean;
  start: CalendarMoment;
  end: CalendarMoment;
  startMs: number;
  endMs: number;
};

/**
 * Google `start`/`end` → İstanbul yerel anlar. Saatli değerler hangi ofsetle gelirse gelsin İstanbul'a çevrilir.
 * Tüm gün `end.date` (hariç) bir gün geri alınıp dahil son güne çevrilir. Okunamayan zaman → null.
 */
export function fromGoogleEventTimes(start: unknown, end: unknown): ParsedGoogleTimes | null {
  const rawStart = readGoogleTime(start);
  const rawEnd = readGoogleTime(end);
  if (!rawStart) return null;

  if (rawStart.date && !rawStart.dateTime) {
    if (!isTaskDateKey(rawStart.date)) return null;
    const startDate = rawStart.date;
    let inclusiveEnd = startDate;
    if (rawEnd?.date && isTaskDateKey(rawEnd.date)) {
      const candidate = addDaysToDateKey(rawEnd.date, -1);
      if (dateKeyDiffDays(startDate, candidate) >= 0) inclusiveEnd = candidate;
    }
    return {
      allDay: true,
      start: { date: startDate, time: null, iso: startDate },
      end: { date: inclusiveEnd, time: null, iso: inclusiveEnd },
      startMs: localToInstant(startDate, "00:00"),
      endMs: localToInstant(addDaysToDateKey(inclusiveEnd, 1), "00:00"),
    };
  }

  if (!rawStart.dateTime) return null;
  const startMs = Date.parse(rawStart.dateTime);
  if (!Number.isFinite(startMs)) return null;
  const parsedEnd = rawEnd?.dateTime ? Date.parse(rawEnd.dateTime) : Number.NaN;
  const endMs = Number.isFinite(parsedEnd) && parsedEnd >= startMs ? parsedEnd : startMs;
  const startLocal = toIstanbulLocal(startMs);
  const endLocal = toIstanbulLocal(endMs);
  return {
    allDay: false,
    start: { date: startLocal.date, time: startLocal.time, iso: toIstanbulRfc3339(startMs) },
    end: { date: endLocal.date, time: endLocal.time, iso: toIstanbulRfc3339(endMs) },
    startMs,
    endMs,
  };
}

/** Normalize etkinliğin mutlak aralığı (ms, [başlangıç, bitiş)). */
export function eventIntervalMs(event: Pick<CalendarEvent, "allDay" | "start" | "end">): { startMs: number; endMs: number } {
  if (event.allDay) {
    return {
      startMs: localToInstant(event.start.date, "00:00"),
      endMs: localToInstant(addDaysToDateKey(assertDateKey(event.end.date), 1), "00:00"),
    };
  }
  return { startMs: Date.parse(event.start.iso), endMs: Date.parse(event.end.iso) };
}

export const MIN_SLOT_MINUTES = 15;
export const MAX_SLOT_MINUTES = 480;
export const MAX_FREE_SLOTS = 10;
const SLOT_START_ROUNDING_MINUTES = 15;

export type ResolvedFreeSlotOptions = {
  range: ResolvedDateRange;
  durationMinutes: number;
  dayStart: string;
  dayEnd: string;
  nowMs: number;
  allDayBusy: boolean;
  maxSlots: number;
};

/** Boş zaman seçeneklerini doğrular (ağa çıkmadan önce de çağrılır). */
export function resolveFreeSlotOptions(options: FreeSlotsOptions): ResolvedFreeSlotOptions {
  if (!options || typeof options !== "object") throw invalidInput("Boş zaman seçenekleri eksik.");
  const range = resolveDateRange(options.from, options.to);
  const durationMinutes = options.durationMinutes;
  if (!Number.isInteger(durationMinutes) || durationMinutes < MIN_SLOT_MINUTES || durationMinutes > MAX_SLOT_MINUTES) {
    throw invalidInput(`Süre ${MIN_SLOT_MINUTES} ile ${MAX_SLOT_MINUTES} dakika arasında bir tam sayı olmalı.`);
  }
  const dayStart = assertTimeOfDay(options.dayStart ?? "09:00", "Gün başlangıcı");
  const dayEnd = assertTimeOfDay(options.dayEnd ?? "18:00", "Gün sonu");
  const windowMinutes = timeToMinutes(dayEnd) - timeToMinutes(dayStart);
  if (windowMinutes <= 0) throw invalidInput("Gün sonu gün başlangıcından sonra olmalı.");
  if (windowMinutes < durationMinutes) throw invalidInput("İstenen süre gün aralığından uzun.");
  const now = options.now ?? new Date();
  const nowMs = now instanceof Date ? now.getTime() : Number.NaN;
  if (!Number.isFinite(nowMs)) throw invalidInput("Geçersiz şimdiki zaman.");
  const requestedMax = options.maxSlots ?? MAX_FREE_SLOTS;
  if (!Number.isInteger(requestedMax) || requestedMax < 1) throw invalidInput("En fazla aralık sayısı pozitif bir tam sayı olmalı.");
  return {
    range,
    durationMinutes,
    dayStart,
    dayEnd,
    nowMs,
    allDayBusy: options.allDayBusy === true,
    maxSlots: Math.min(requestedMax, MAX_FREE_SLOTS),
  };
}

function roundUpMs(ms: number, minutes: number): number {
  const step = minutes * MINUTE_MS;
  return Math.ceil(ms / step) * step;
}

/**
 * Etkinliklerden boş aralık hesaplar (saf fonksiyon). Her gün `dayStart`-`dayEnd` penceresinde, meşgul aralıkların
 * dışında kalan ve en az `durationMinutes` süren aralıklar döner (en fazla 10, kronolojik).
 *
 * Meşgul sayılmayanlar: `busy: false` olanlar (şeffaf/"müsait", reddedilmiş, çalışma yeri işareti) ve varsayılan olarak
 * tüm gün etkinlikler. Gerekçe: tüm gün kayıtların çoğu doğum günü, tatil, hatırlatma ya da "ofiste/evde" işaretidir;
 * Google arayüzü de yeni tüm gün etkinliği varsayılan olarak "müsait" açar. Ancak API ile ya da başka uygulamalardan
 * gelen tüm gün kayıtları "meşgul" işaretli olabilir; bunları sessizce yok saymamak için sayıları
 * `ignoredAllDayBusyCount` ile döner, `allDayBusy: true` ile hesaba katılabilir.
 * Şimdiden önceki zaman boş sayılmaz (şimdi 15 dakikaya yukarı yuvarlanır). Bitişik etkinlikler tek blok sayılır.
 */
export function computeFreeSlots(events: CalendarEvent[], options: FreeSlotsOptions): FreeSlotsComputation {
  const resolved = resolveFreeSlotOptions(options);
  const busy: Array<{ startMs: number; endMs: number }> = [];
  let ignoredAllDayBusyCount = 0;

  for (const event of events) {
    if (!event.busy) continue;
    if (event.allDay && !resolved.allDayBusy) {
      ignoredAllDayBusyCount += 1;
      continue;
    }
    const interval = eventIntervalMs(event);
    if (!Number.isFinite(interval.startMs) || !Number.isFinite(interval.endMs) || interval.endMs <= interval.startMs) continue;
    busy.push(interval);
  }

  busy.sort((a, b) => a.startMs - b.startMs);
  const merged: Array<{ startMs: number; endMs: number }> = [];
  for (const interval of busy) {
    const last = merged[merged.length - 1];
    if (last && interval.startMs <= last.endMs) last.endMs = Math.max(last.endMs, interval.endMs);
    else merged.push({ ...interval });
  }

  const slots: FreeSlot[] = [];
  const durationMs = resolved.durationMinutes * MINUTE_MS;
  const earliest = roundUpMs(resolved.nowMs, SLOT_START_ROUNDING_MINUTES);
  let truncated = false;

  const pushSlot = (startMs: number, endMs: number): boolean => {
    if (endMs - startMs < durationMs) return true;
    if (slots.length >= resolved.maxSlots) {
      truncated = true;
      return false;
    }
    const start = toIstanbulLocal(startMs);
    const end = toIstanbulLocal(endMs);
    slots.push({
      date: start.date,
      start: start.time,
      end: end.time,
      minutes: Math.round((endMs - startMs) / MINUTE_MS),
      startIso: toIstanbulRfc3339(startMs),
      endIso: toIstanbulRfc3339(endMs),
    });
    return true;
  };

  let day: TaskDateKey = resolved.range.from;
  for (let index = 0; index < resolved.range.days; index += 1, day = addDaysToDateKey(day, 1)) {
    const windowStart = localToInstant(day, resolved.dayStart);
    const windowEnd = localToInstant(day, resolved.dayEnd);
    let cursor = Math.max(windowStart, earliest);
    if (cursor >= windowEnd) continue;

    let keepGoing = true;
    for (const interval of merged) {
      if (interval.endMs <= cursor) continue;
      if (interval.startMs >= windowEnd) break;
      if (interval.startMs > cursor) {
        keepGoing = pushSlot(cursor, interval.startMs);
        if (!keepGoing) break;
      }
      cursor = Math.max(cursor, interval.endMs);
      if (cursor >= windowEnd) break;
    }
    if (keepGoing && cursor < windowEnd) keepGoing = pushSlot(cursor, windowEnd);
    if (!keepGoing) break;
  }

  return { slots, truncated, ignoredAllDayBusyCount };
}
