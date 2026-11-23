import { addDaysToDateKey, isTaskDateKey, parseTaskDateKey, type TaskDateKey } from "@lumimate/shared";
import { longDateLabel, relativeDayLabel, shortDateLabel } from "@/components/tasks/task-visuals";
import { getWeekStartDateKey } from "@/lib/features/date/range";
import type { AppTask } from "@/lib/features/tasks/types";

// Plan ekranının tarih yardımcıları. Anahtarlar "YYYY-MM-DD" (Europe/Istanbul takvim günü); biçimlendirme UTC
// üzerinden yapılır (anahtar zaten yerel gündür, saat dilimi kayması olmasın diye). Tam tarih uygulamanın ortak
// biçimindedir: `longDateLabel` ("20 Ekim Salı"; Bugün, Gün Akışı, görev ve etkinlik panelleriyle aynı).

export type PlanViewMode = "week" | "month";

/** Bir günün görevleri (saate göre sıralı). null: o gün yüklü aralığın dışında ya da veri henüz gelmedi. */
export type PlanDay = { key: string; tasks: AppTask[] | null };

const formatters = new Map<string, Intl.DateTimeFormat>();

function format(dateKey: string, options: Intl.DateTimeFormatOptions) {
  const cacheKey = JSON.stringify(options);
  let formatter = formatters.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("tr-TR", { ...options, timeZone: "UTC" });
    formatters.set(cacheKey, formatter);
  }
  return formatter.format(parseTaskDateKey(dateKey as TaskDateKey));
}

function parts(dateKey: string) {
  const date = parseTaskDateKey(dateKey as TaskDateKey);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth(), day: date.getUTCDate() };
}

function toKey(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

export function isDateKey(value: string | null | undefined): value is TaskDateKey {
  return typeof value === "string" && isTaskDateKey(value);
}

export function addDays(dateKey: string, amount: number): string {
  return addDaysToDateKey(dateKey as TaskDateKey, amount);
}

/** Seçili günün haftası (Pazartesi–Pazar), 7 anahtar. */
export function weekKeysOf(dateKey: string): string[] {
  const start = getWeekStartDateKey(dateKey);
  return Array.from({ length: 7 }, (_, index) => addDaysToDateKey(start, index));
}

/**
 * Ay ızgarası hücreleri: Pazartesi başlangıçlı; ay öncesi/sonrası günler boş (null). Son satır tamamlanır,
 * fazladan boş satır üretilmez (prototip: 3 boş + 31 gün + 1 boş = 35 hücre).
 */
export function monthCellsOf(dateKey: string): (string | null)[] {
  const { year, month } = parts(dateKey);
  const first = toKey(year, month, 1);
  const weekday = parseTaskDateKey(first as TaskDateKey).getUTCDay();
  const leading = weekday === 0 ? 6 : weekday - 1;
  const count = daysInMonth(year, month);
  const cells: (string | null)[] = Array.from({ length: leading }, () => null);
  for (let day = 1; day <= count; day += 1) cells.push(toKey(year, month, day));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** "Ekim 2026" */
export function monthYearLabel(dateKey: string): string {
  return format(dateKey, { month: "long", year: "numeric" });
}

// Tarih parçası içinde satır kırılmaz ("26 Ekim"); dar ekranda etiket yalnız tirenin yanından iki satıra iner.
const NBSP = String.fromCharCode(0xa0);
const keepTogether = (text: string) => text.replace(/ /g, NBSP);

/** "19 – 25 Ekim", "29 Eylül – 5 Ekim", yıl değişiyorsa "29 Aralık 2026 – 4 Ocak 2027". */
export function weekRangeLabel(keys: string[]): string {
  const first = keys[0];
  const last = keys[keys.length - 1];
  const a = parts(first);
  const b = parts(last);
  const withYear = a.year !== b.year;
  const options: Intl.DateTimeFormatOptions = withYear
    ? { day: "numeric", month: "long", year: "numeric" }
    : { day: "numeric", month: "long" };
  const end = keepTogether(format(last, options));
  if (withYear || a.month !== b.month) return `${keepTogether(format(first, options))} – ${end}`;
  return `${a.day}${NBSP}– ${end}`;
}

/** "Salı" */
export function weekdayLong(dateKey: string): string {
  return format(dateKey, { weekday: "long" });
}

/**
 * Seçili günün ajanda başlığı: "Bugün, 30 Ekim" / "Yarın, 31 Ekim" / "Dün, 29 Ekim" ya da tam tarih "2 Kasım Pazartesi"
 * (başka yılda "4 Ocak 2027 Pazartesi"). Göreli gün başlığın içindedir, üstte ayrı etiket yok.
 */
export function agendaTitleLabel(dateKey: string, todayKey: string): string {
  const relative = relativeDayLabel(dateKey, todayKey);
  return relative ? `${relative}, ${shortDateLabel(dateKey, todayKey)}` : longDateLabel(dateKey, todayKey);
}

/**
 * Ay ızgarası başlığı: hafta şeridi ve panosuyla aynı üç harf (Pzt Sal Çar …; prototipteki iki harf Hafta ⇄ Ay
 * geçişinde değişiyordu). Görseldir; gün düğmelerinin adı tam gün adını taşır.
 */
export const monthWeekdayLabels = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] as const;

/** Ay kaydırma: aynı gün numarası korunur, kısa ayda ayın son gününe sıkıştırılır (31 Ocak → 28/29 Şubat). */
export function shiftMonth(dateKey: string, amount: number): string {
  const { year, month, day } = parts(dateKey);
  const target = new Date(Date.UTC(year, month + amount, 1));
  const targetYear = target.getUTCFullYear();
  const targetMonth = target.getUTCMonth();
  return toKey(targetYear, targetMonth, Math.min(day, daysInMonth(targetYear, targetMonth)));
}

export function sameMonth(left: string, right: string): boolean {
  return left.slice(0, 7) === right.slice(0, 7);
}

/**
 * Gün düğmesinin erişilebilir adı: "20 Ekim Salı, bugün, 6 görev, 2 tamamlandı". Tamamlanan sayısı, şişedeki koyu
 * katmanın sözlü karşılığıdır.
 */
export function dayAriaLabel(day: PlanDay, todayKey: string): string {
  const base = longDateLabel(day.key, todayKey);
  const today = day.key === todayKey ? ", bugün" : "";
  if (!day.tasks) return `${base}${today}`;
  if (day.tasks.length === 0) return `${base}${today}, görev yok`;
  const done = day.tasks.filter((task) => task.status === "done").length;
  return `${base}${today}, ${day.tasks.length} görev${done > 0 ? `, ${done} tamamlandı` : ""}`;
}
