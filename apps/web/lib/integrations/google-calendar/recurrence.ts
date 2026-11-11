import type { TaskDateKey } from "@lumimate/shared";

import { invalidInput } from "./errors.ts";
import { assertDateKey, dateKeyDiffDays, formatTurkishDate, isoWeekday, localToInstant } from "./time.ts";
import type { RecurrenceFrequency, RecurrenceInput } from "./types.ts";

/**
 * Basit tekrar kuralı → RFC 5545 RRULE. Kural sunucuda üretilir; modelin yazdığı ham RRULE dizesi kabul edilmez
 * (girdi yapılandırılmış nesne olmalı, bilinmeyen alan reddedilir).
 *
 * UNTIL: saatli etkinlikte UTC zaman damgası (bitiş gününün İstanbul 23:59:59'u, o gündeki örnek dahil kalsın diye),
 * tüm gün etkinlikte tarih (`YYYYMMDD`). RFC 5545 §3.3.10: DTSTART tarih ise UNTIL tarih, DTSTART yerel saat +
 * TZID ise UNTIL UTC olmalıdır. Google örneği: `RRULE:FREQ=WEEKLY;UNTIL=20110701T170000Z`.
 */

export const MIN_RECURRENCE_COUNT = 2;
export const MAX_RECURRENCE_COUNT = 365;

const FREQUENCIES: Record<RecurrenceFrequency, string> = { daily: "DAILY", weekly: "WEEKLY", monthly: "MONTHLY" };
const BYDAY = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
const TURKISH_WEEKDAYS = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"] as const;
const ALLOWED_KEYS = new Set(["frequency", "weekdays", "until", "count"]);

export type ResolvedRecurrence = {
  frequency: RecurrenceFrequency;
  /** Yalnız haftalıkta dolu; sıralı, tekil (1 = Pazartesi). */
  weekdays: number[];
  until?: TaskDateKey;
  count?: number;
  startDate: TaskDateKey;
};

/** 1 = Pazartesi … 7 = Pazar → Türkçe gün adı. */
export function weekdayName(weekday: number): string {
  const name = TURKISH_WEEKDAYS[weekday - 1];
  if (!name) throw invalidInput("Haftanın günü 1 (Pazartesi) ile 7 (Pazar) arasında olmalı.");
  return name;
}

/** Kuralı doğrular, varsayılanları uygular. Başlangıç tarihi etkinliğin (ilk örneğin) yerel tarihidir. */
export function resolveRecurrence(rule: unknown, start: { date: string }): ResolvedRecurrence {
  if (!rule || typeof rule !== "object" || Array.isArray(rule)) {
    throw invalidInput("Tekrar kuralı yapılandırılmış olmalı (frequency, weekdays, until, count); ham RRULE kabul edilmez.");
  }
  for (const key of Object.keys(rule)) {
    if (!ALLOWED_KEYS.has(key)) throw invalidInput(`Tekrar kuralında bilinmeyen alan: ${key.slice(0, 40)}.`);
  }
  const input = rule as Partial<RecurrenceInput>;
  const startDate = assertDateKey(start.date, "Etkinlik tarihi");

  const frequency = input.frequency;
  if (frequency !== "daily" && frequency !== "weekly" && frequency !== "monthly") {
    throw invalidInput("Tekrar sıklığı daily, weekly ya da monthly olmalı.");
  }

  let weekdays: number[] = [];
  if (input.weekdays !== undefined) {
    if (frequency !== "weekly") throw invalidInput("Gün seçimi yalnız haftalık tekrarda kullanılabilir.");
    if (!Array.isArray(input.weekdays) || input.weekdays.length === 0) {
      throw invalidInput("Haftalık tekrar için en az bir gün seçilmeli.");
    }
    for (const day of input.weekdays) {
      if (!Number.isInteger(day) || day < 1 || day > 7) {
        throw invalidInput("Haftanın günü 1 (Pazartesi) ile 7 (Pazar) arasında olmalı.");
      }
    }
    weekdays = Array.from(new Set(input.weekdays)).sort((a, b) => a - b);
  }
  if (frequency === "weekly") {
    const startWeekday = isoWeekday(startDate);
    if (weekdays.length === 0) weekdays = [startWeekday];
    else if (!weekdays.includes(startWeekday)) {
      throw invalidInput(
        `Başlangıç tarihi (${weekdayName(startWeekday)}) seçili günlerden birine denk gelmeli; ilk tekrar gününden başlat.`,
      );
    }
  }

  if (input.until !== undefined && input.count !== undefined) {
    throw invalidInput("Tekrar için bitiş tarihi ya da tekrar sayısından yalnız biri verilebilir.");
  }

  let until: TaskDateKey | undefined;
  if (input.until !== undefined) {
    until = assertDateKey(input.until, "Tekrar bitiş tarihi");
    if (dateKeyDiffDays(startDate, until) < 0) throw invalidInput("Tekrar bitiş tarihi etkinlik tarihinden önce olamaz.");
  }

  let count: number | undefined;
  if (input.count !== undefined) {
    if (!Number.isInteger(input.count) || input.count < MIN_RECURRENCE_COUNT || input.count > MAX_RECURRENCE_COUNT) {
      throw invalidInput(`Tekrar sayısı ${MIN_RECURRENCE_COUNT} ile ${MAX_RECURRENCE_COUNT} arasında bir tam sayı olmalı.`);
    }
    count = input.count;
  }

  return { frequency, weekdays, until, count, startDate };
}

function formatUntil(until: TaskDateKey, allDay: boolean): string {
  if (allDay) return until.replace(/-/g, "");
  const lastSecond = new Date(localToInstant(until, "23:59") + 59000);
  return lastSecond.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/**
 * Tekrar kuralı → Google `recurrence` dizisi (`["RRULE:..."]`).
 * `start.time` null ise etkinlik tüm gündür (UNTIL tarih biçiminde yazılır).
 */
export function buildRecurrence(rule: unknown, start: { date: string; time: string | null }): string[] {
  const resolved = resolveRecurrence(rule, start);
  const parts = [`FREQ=${FREQUENCIES[resolved.frequency]}`];
  if (resolved.frequency === "weekly") parts.push(`BYDAY=${resolved.weekdays.map((day) => BYDAY[day - 1]).join(",")}`);
  if (resolved.frequency === "monthly") parts.push(`BYMONTHDAY=${Number(resolved.startDate.slice(8, 10))}`);
  if (resolved.until) parts.push(`UNTIL=${formatUntil(resolved.until, start.time === null)}`);
  if (resolved.count !== undefined) parts.push(`COUNT=${resolved.count}`);
  return [`RRULE:${parts.join(";")}`];
}

const ONES = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const TENS = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];

/** Sayının okunuşundaki son sözcük (yönelme eki ünlü uyumu için). */
function lastSpokenWord(value: number): string {
  if (value === 0) return "sıfır";
  if (value % 1000 === 0) return "bin";
  if (value % 100 === 0) return "yüz";
  if (value % 10 === 0) return TENS[(value % 100) / 10];
  return ONES[value % 10];
}

/** Sayıya yönelme hâli eki: 2026 → "'ya", 2025 → "'e", 2027 → "'ye", 2030 → "'a". */
export function turkishDativeSuffix(value: number): string {
  const word = lastSpokenWord(Math.abs(Math.trunc(value)));
  const vowels = word.match(/[aıoueiöü]/g) ?? [];
  const lastVowel = vowels[vowels.length - 1] ?? "e";
  const suffixVowel = "aıou".includes(lastVowel) ? "a" : "e";
  const endsWithVowel = /[aıoueiöü]$/.test(word);
  return `'${endsWithVowel ? "y" : ""}${suffixVowel}`;
}

function joinTurkishList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ve ${items[items.length - 1]}`;
}

/**
 * Onay kartı için kısa Türkçe açıklama: "Her hafta Pazartesi ve Çarşamba, 30 Aralık 2026'ya kadar".
 * Kural `resolveRecurrence` ile aynı biçimde doğrulanır.
 */
export function describeRecurrence(rule: unknown, startDate: string): string {
  const resolved = resolveRecurrence(rule, { date: startDate });
  let text: string;
  if (resolved.frequency === "daily") text = "Her gün";
  else if (resolved.frequency === "weekly") {
    const days = resolved.weekdays;
    if (days.length === 7) text = "Her gün";
    else if (days.join(",") === "1,2,3,4,5") text = "Hafta içi her gün";
    else text = `Her hafta ${joinTurkishList(days.map(weekdayName))}`;
  } else {
    const dayOfMonth = Number(resolved.startDate.slice(8, 10));
    text = `Her ayın ${dayOfMonth}. günü`;
    if (dayOfMonth > 28) text += " (bu gün olmayan aylar atlanır)";
  }

  if (resolved.until) {
    const year = Number(resolved.until.slice(0, 4));
    text += `, ${formatTurkishDate(resolved.until)}${turkishDativeSuffix(year)} kadar`;
  } else if (resolved.count !== undefined) {
    text += `, toplam ${resolved.count} kez`;
  }
  return text;
}
