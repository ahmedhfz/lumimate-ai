// Görev araçlarının saf yardımcıları (veritabanına ve yürütücüye bağımlı değil): okunur tarih/saat etiketleri, DB
// saatinin `HH:MM`'ye çevrilmesi, saat aritmetiği, etiket adı eşleme ve Türkçe arama. `task-tools.ts` kullanır; test
// doğrudan içe aktarır.

import { TASK_TIME_ZONE, isTaskDateKey, type TaskDateKey } from "@lumimate/shared";
import { foldText } from "../../nutrition-reference/search.ts";

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const WEEKDAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

const DAY_MS = 86_400_000;
const LAST_MINUTE = 23 * 60 + 59;

function utcDay(dateKey: string): number {
  const [year, month, day] = dateKey.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

/** Verilen andaki takvim günü (`timeZone` diliminde) `YYYY-MM-DD`. */
export function dateKeyIn(now: Date, timeZone: string): TaskDateKey {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}` as TaskDateKey;
}

/** `to - from` gün farkı (ikisi de `YYYY-MM-DD`). */
export function daysBetween(from: string, to: string): number {
  return Math.round((utcDay(to) - utcDay(from)) / DAY_MS);
}

/** Kullanıcıya gösterilen gün: "Bugün", "Yarın", "Dün" ya da "12 Kasım Perşembe" (başka yılda "5 Ocak 2027 Salı"). */
export function dayLabel(dateKey: string, todayKey: string): string {
  if (!isTaskDateKey(dateKey)) return dateKey;
  if (isTaskDateKey(todayKey)) {
    const offset = daysBetween(todayKey, dateKey);
    if (offset === 0) return "Bugün";
    if (offset === 1) return "Yarın";
    if (offset === -1) return "Dün";
  }
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(utcDay(dateKey)).getUTCDay()];
  const yearText = todayKey.slice(0, 4) === dateKey.slice(0, 4) ? "" : ` ${year}`;
  return `${day} ${MONTHS[month - 1]}${yearText} ${weekday}`;
}

/** "10:00-11:00", yalnız başlangıç "10:00"; saat yoksa null. Başlangıçla aynı bitiş ayrıca yazılmaz. */
export function timeRangeLabel(start: string | null, end: string | null): string | null {
  if (start && end && end !== start) return `${start}-${end}`;
  if (start) return start;
  if (end) return `bitiş ${end}`;
  return null;
}

/** Gün + saat: "Yarın 10:00-11:00", "12 Kasım Perşembe". */
export function whenLabel(dateKey: string | null, start: string | null, end: string | null, todayKey: string): string {
  const day = dateKey ? dayLabel(dateKey, todayKey) : "Tarihsiz";
  const time = timeRangeLabel(start, end);
  return time ? `${day} ${time}` : day;
}

const CLOCK_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: TASK_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * DB'deki `timestamptz` saatini görev saat dilimindeki `HH:MM`'ye çevirir. Görev RPC'leri saati
 * `(gün + saat) at time zone 'Europe/Istanbul'` diye yazar; bu onun tersidir (aynı sabit dilim).
 */
export function clockFromTimestamp(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = Object.fromEntries(CLOCK_FORMAT.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.hour}:${parts.minute}`;
}

export function clockToMinutes(clock: string): number {
  const [hour, minute] = clock.split(":").map(Number);
  return hour * 60 + minute;
}

/** Dakikayı `HH:MM`'ye çevirir; gün dışına taşan değer 00:00-23:59 aralığına kırpılır (görev tek güne aittir). */
export function minutesToClock(minutes: number): string {
  const clamped = Math.max(0, Math.min(LAST_MINUTE, Math.round(minutes)));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

/**
 * Etiket adı aynı mı. DB'de etiket `(user_id, lower(name))` ile benzersizdir; `lower`'ın İ/ı davranışı kesin
 * bilinmediği için Türkçe ve kök küçük harf ikisi de denenir ("İŞ" ~ "iş", "IS" ~ "is").
 */
export function sameLabelName(a: string, b: string): boolean {
  const left = a.trim();
  const right = b.trim();
  return (
    left === right ||
    left.toLocaleLowerCase("tr-TR") === right.toLocaleLowerCase("tr-TR") ||
    left.toLowerCase() === right.toLowerCase()
  );
}

/**
 * Arama: sorgudaki her kelime alanlardan birinde (birleşik metinde) geçmeli. Büyük/küçük harf ve Türkçe karakter
 * duyarsız ("ISIK" ~ "ışık", "İlaç" ~ "ilac"). Katlanınca boş kalan sorgu her şeyle eşleşir.
 */
export function matchesQuery(query: string, fields: readonly (string | null | undefined)[]): boolean {
  const tokens = foldText(query).split(" ").filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = ` ${fields.map((field) => foldText(field ?? "")).join(" ")} `;
  return tokens.every((token) => haystack.includes(token));
}

/** Metni `max` karakterde keser ("…" ile). */
export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…` : text;
}
