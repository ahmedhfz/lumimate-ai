export const TASK_TIME_ZONE = "Europe/Istanbul";
export const DEFAULT_TASK_CATEGORY = "İş";
export const LEGACY_TASK_CATEGORY = "Is";

export const TASK_CATEGORIES = [
  DEFAULT_TASK_CATEGORY,
  "Kişisel",
  "Sağlık",
  "Öğrenme",
  "Ev",
  "Sosyal",
] as const;

export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const TASK_STATUSES = ["todo", "in_progress", "done"] as const;
export const TASK_COLORS = ["purple", "blue", "green", "orange", "pink", "slate"] as const;

export type CanonicalTaskCategory = (typeof TASK_CATEGORIES)[number];
export type TaskCategory = CanonicalTaskCategory | (string & {});
export type TaskDateKey = `${number}-${number}-${number}`;

export function normalizeTaskCategory(value: string | null | undefined): TaskCategory {
  const category = value?.trim();
  if (!category || category === LEGACY_TASK_CATEGORY) return DEFAULT_TASK_CATEGORY;
  return category;
}

export function getIstanbulDateKey(date = new Date()): TaskDateKey {
  const parts = new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: TASK_TIME_ZONE,
    year: "numeric",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return `${values.year}-${values.month}-${values.day}` as TaskDateKey;
}

export function isTaskDateKey(value: string): value is TaskDateKey {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function addDaysToDateKey(dateKey: TaskDateKey, amount: number): TaskDateKey {
  if (!isTaskDateKey(dateKey)) throw new Error("Geçersiz görev tarihi.");

  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + amount));

  return [
    String(date.getUTCFullYear()).padStart(4, "0"),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-") as TaskDateKey;
}

export function parseTaskDateKey(dateKey: TaskDateKey): Date {
  if (!isTaskDateKey(dateKey)) throw new Error("Geçersiz görev tarihi.");

  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

// Tekrarlayan görev kuralı. Sunucudaki karşılığı public.task_recurrences ve app_private.recurrence_matches_day'dir;
// buradaki eşleşme kuralı SQL ile aynıdır (istemci iyimser ilk örneği ve özet metni için kullanır).

export const TASK_RECURRENCE_KINDS = ["daily", "weekdays", "weekly", "monthly"] as const;
export type TaskRecurrenceKind = (typeof TASK_RECURRENCE_KINDS)[number];

/** ISO hafta günü: 1 = Pazartesi … 7 = Pazar (SQL `extract(isodow …)` ile aynı). */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const ISO_WEEKDAYS: readonly IsoWeekday[] = [1, 2, 3, 4, 5, 6, 7];

export type TaskRecurrenceRule = {
  kind: TaskRecurrenceKind;
  /** Yalnız `weekly`: seçilen günler (sıralı, tekil); diğer türlerde boş. */
  weekdays: IsoWeekday[];
  /** Yalnız `monthly`: ayın günü (1–31). Ayda o gün yoksa örnek ayın son gününe düşer. */
  monthDay: number | null;
  /** Son örnek günü (dahil); null = bitmez. */
  endsOn: TaskDateKey | null;
};

/** Sunucu örnekleri bugünden en fazla bu kadar gün ileriye üretir. */
export const RECURRENCE_HORIZON_DAYS = 92;

export function isTaskRecurrenceKind(value: unknown): value is TaskRecurrenceKind {
  return typeof value === "string" && (TASK_RECURRENCE_KINDS as readonly string[]).includes(value);
}

export function isIsoWeekday(value: unknown): value is IsoWeekday {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 7;
}

export function isoWeekdayOf(dateKey: TaskDateKey): IsoWeekday {
  const day = parseTaskDateKey(dateKey).getUTCDay();
  return (day === 0 ? 7 : day) as IsoWeekday;
}

export function dayOfMonth(dateKey: TaskDateKey): number {
  return parseTaskDateKey(dateKey).getUTCDate();
}

export function daysInMonth(dateKey: TaskDateKey): number {
  const date = parseTaskDateKey(dateKey);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
}

/** Kuralın türüne ait olmayan alanları temizler, günleri sıralar ve tekilleştirir. */
export function normalizeRecurrenceRule(rule: TaskRecurrenceRule): TaskRecurrenceRule {
  const weekdays =
    rule.kind === "weekly" ? [...new Set(rule.weekdays.filter(isIsoWeekday))].sort((left, right) => left - right) : [];
  return {
    kind: rule.kind,
    weekdays,
    monthDay: rule.kind === "monthly" ? rule.monthDay : null,
    endsOn: rule.endsOn && isTaskDateKey(rule.endsOn) ? rule.endsOn : null,
  };
}

/** Sunucunun kabul edeceği kural mı (haftalıkta en az bir gün, aylıkta 1–31). */
export function isRecurrenceRuleValid(rule: TaskRecurrenceRule): boolean {
  if (!isTaskRecurrenceKind(rule.kind)) return false;
  if (rule.kind === "weekly") return rule.weekdays.some(isIsoWeekday);
  if (rule.kind === "monthly") {
    return typeof rule.monthDay === "number" && Number.isInteger(rule.monthDay) && rule.monthDay >= 1 && rule.monthDay <= 31;
  }
  return true;
}

/** Gün kurala uyuyor mu (bitiş tarihi hariç). Aylıkta ayda olmayan gün ayın son gününe düşer. */
export function recurrenceMatchesDate(rule: TaskRecurrenceRule, dateKey: TaskDateKey): boolean {
  switch (rule.kind) {
    case "daily":
      return true;
    case "weekdays":
      return isoWeekdayOf(dateKey) <= 5;
    case "weekly":
      return rule.weekdays.includes(isoWeekdayOf(dateKey));
    case "monthly":
      return rule.monthDay !== null && dayOfMonth(dateKey) === Math.min(rule.monthDay, daysInMonth(dateKey));
    default:
      return false;
  }
}

/**
 * `fromKey` ya da sonrasındaki ilk örnek günü; bitiş tarihinden önce örnek yoksa (ya da kural geçersizse) null.
 * Geçerli bir kural en geç 31 gün içinde bir güne denk gelir (haftalık 7, aylık 31).
 */
export function firstRecurrenceDate(rule: TaskRecurrenceRule, fromKey: TaskDateKey): TaskDateKey | null {
  if (!isTaskDateKey(fromKey) || !isRecurrenceRuleValid(rule)) return null;
  for (let offset = 0; offset <= 31; offset += 1) {
    const dateKey = addDaysToDateKey(fromKey, offset);
    if (rule.endsOn && dateKey > rule.endsOn) return null;
    if (recurrenceMatchesDate(rule, dateKey)) return dateKey;
  }
  return null;
}
