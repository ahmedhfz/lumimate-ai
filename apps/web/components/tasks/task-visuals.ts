import { TASK_TIME_ZONE, addDaysToDateKey, isTaskDateKey, parseTaskDateKey, type TaskDateKey } from "@lumimate/shared";
import { categoryDefaultColor } from "@/lib/features/tasks/constants";
import type { AppTask, TaskColor, TaskFormValues, TaskPriority } from "@/lib/features/tasks/types";

// Görev panellerinin (detay, ekle/düzenle) ortak görsel eşlemeleri ve tarih/saat metinleri.
// Renkler prototipteki görev renkleridir (P2/P3 colorHex); iki temada da aynı kalır.

export const taskColorHex: Record<TaskColor, string> = {
  purple: "#6D4AFF",
  blue: "#4E8DF7",
  green: "#37C978",
  orange: "#F6A23A",
  pink: "#F06AA6",
  slate: "#6F6A8B",
};

export function taskHex(task: Pick<AppTask, "color" | "category">): string {
  return taskColorHex[task.color] ?? taskColorHex[categoryDefaultColor[task.category] ?? "purple"];
}

/** Mobil detaydaki öncelik hapı (P2 prioC): zemin + metin rengi. */
export const priorityPillClass: Record<TaskPriority, string> = {
  low: "bg-lm-help-soft text-lm-help-text",
  medium: "bg-[rgba(109,74,255,0.14)] text-lm-pri-text",
  high: "bg-[rgba(246,162,58,0.18)] text-lm-warn-text",
  urgent: "bg-[rgba(240,106,166,0.18)] text-lm-rose-text",
};

/** Web detaydaki öncelik chip'inin metin rengi (P3 prioFg). */
export const priorityTextClass: Record<TaskPriority, string> = {
  low: "text-lm-ink2",
  medium: "text-lm-ink",
  high: "text-lm-warn-text",
  urgent: "text-lm-rose-text",
};

// --- Saat -----------------------------------------------------------------

export const lastStepMinute = 23 * 60 + 45;

export function toMinutes(time: string): number {
  const match = /^(\d{1,2}):(\d{2})/.exec(time);
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function fromMinutes(minutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutes)));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

/** Süre (dk) = bitiş − başlangıç; bitiş başlangıçtan önce ya da eşitse 0. */
export function taskDurationMinutes(task: Pick<AppTask, "startTime" | "endTime">): number {
  if (!task.startTime || !task.endTime) return 0;
  return Math.max(0, toMinutes(task.endTime) - toMinutes(task.startTime));
}

/** Europe/Istanbul'da şu an (dakika). */
function istanbulNowMinutes(): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: TASK_TIME_ZONE,
  }).formatToParts(new Date());
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return value("hour") * 60 + value("minute");
}

/** Yeni görevin varsayılan saatleri: bugün için bir sonraki tam saat (1 saat), diğer günler 09:00–10:00. */
export function defaultTaskTimes(dateKey: string, todayKey: string): { startTime: string; endTime: string } {
  if (dateKey !== todayKey) return { startTime: "09:00", endTime: "10:00" };
  const start = Math.min(23 * 60, (Math.floor(istanbulNowMinutes() / 60) + 1) * 60);
  return { startTime: fromMinutes(start), endTime: fromMinutes(Math.min(lastStepMinute, start + 60)) };
}

// --- Tarih ----------------------------------------------------------------

function formatDateKey(dateKey: TaskDateKey, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("tr-TR", { ...options, timeZone: "UTC" }).format(parseTaskDateKey(dateKey));
}

function asDateKey(value: string): TaskDateKey | null {
  return isTaskDateKey(value) ? value : null;
}

/** "Pzt", "Sal" ... */
export function weekdayShort(dateKey: string): string {
  const key = asDateKey(dateKey);
  return key ? formatDateKey(key, { weekday: "short" }) : "";
}

/** "23" */
export function dayNumber(dateKey: string): string {
  const key = asDateKey(dateKey);
  return key ? String(parseTaskDateKey(key).getUTCDate()) : "";
}

/** "23 Ekim" (başka yıl ise "23 Ekim 2027"). */
export function shortDateLabel(dateKey: string, todayKey: string): string {
  const key = asDateKey(dateKey);
  if (!key) return dateKey;
  const sameYear = key.slice(0, 4) === todayKey.slice(0, 4);
  return formatDateKey(key, { day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) });
}

/** "20 Ekim Salı" (başka yıl ise "20 Ekim 2027 Çarşamba"). */
export function longDateLabel(dateKey: string, todayKey: string): string {
  const key = asDateKey(dateKey);
  if (!key) return dateKey;
  const sameYear = key.slice(0, 4) === todayKey.slice(0, 4);
  return formatDateKey(key, {
    day: "numeric",
    month: "long",
    weekday: "long",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

/** Bugün / Yarın / Dün ya da null. */
export function relativeDayLabel(dateKey: string, todayKey: string): "Bugün" | "Yarın" | "Dün" | null {
  if (!isTaskDateKey(todayKey)) return null;
  if (dateKey === todayKey) return "Bugün";
  if (dateKey === addDaysToDateKey(todayKey, 1)) return "Yarın";
  if (dateKey === addDaysToDateKey(todayKey, -1)) return "Dün";
  return null;
}

// Ay adlarının yönelme eki (Ekim’e, Kasım’a ...).
const monthDativeSuffix = ["a", "a", "a", "a", "a", "a", "a", "a", "e", "e", "a", "a"];

/** "bugüne" / "yarına" / "23 Ekim’e" (toast metinleri: "Görev yarına ertelendi"). */
export function dativeDayLabel(dateKey: string, todayKey: string): string {
  const key = asDateKey(dateKey);
  if (!key) return dateKey;
  if (key === todayKey) return "bugüne";
  if (isTaskDateKey(todayKey) && key === addDaysToDateKey(todayKey, 1)) return "yarına";
  const label = shortDateLabel(key, todayKey);
  // Başka yılda ek yıla bağlanır ("2027’ye"); okunaklı kalsın diye "tarihine" kullanılır.
  if (key.slice(0, 4) !== todayKey.slice(0, 4)) return `${label} tarihine`;
  return `${label}’${monthDativeSuffix[parseTaskDateKey(key).getUTCMonth()]}`;
}

// --- Form değerleri ---------------------------------------------------------

export function taskToFormValues(task: AppTask): TaskFormValues {
  return {
    title: task.title,
    description: task.description,
    category: task.category,
    color: task.color ?? categoryDefaultColor[task.category] ?? "purple",
    priority: task.priority,
    dueDate: task.dueDate,
    startTime: task.startTime,
    endTime: task.endTime,
    status: task.status,
  };
}
