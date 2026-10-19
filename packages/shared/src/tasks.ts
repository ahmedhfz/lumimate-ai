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
