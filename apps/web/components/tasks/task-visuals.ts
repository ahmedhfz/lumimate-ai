import { TASK_TIME_ZONE, addDaysToDateKey, isTaskDateKey, parseTaskDateKey, type TaskDateKey } from "@lumimate/shared";
import { withRelativeDay } from "@/lib/features/date/relative-day";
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

/** Formdaki ±15 dk adımının üst sınırı (saat kutusunun "+" düğmesi burada durur). */
export const lastStepMinute = 23 * 60 + 45;

/**
 * Günün son dakikası (23:59). Bitişi bu olan görev gün sonuna kadar sürer: 23:59'da da "Şimdi"dir, kaçırılmış sayılmaz
 * (today-model > isTaskMissed). Gün sonunu aşan bitiş burada kesilir (varsayılan saat, hızlı ekleme, "Bugüne al").
 */
export const DAY_LAST_MINUTE = 23 * 60 + 59;

/** Bugüne yeni yerleşen görevin en geç başlangıcı: günün son yarım saati (yeni görevin varsayılanı ve "Bugüne al"). */
export const LATEST_SLOT_START = 23 * 60 + 30;

/**
 * Şu andan sonraki ilk yarım saat (17:10 → 17:30, 17:30 → 18:00). Günde yer kalmadıysa (23:30'dan sonra) 23:30: o
 * zaman yerleşen görev hemen başlamış olur ve gün sonuna kadar sürer.
 */
export function nextSlotStart(nowMinutes: number): number {
  return Math.min(LATEST_SLOT_START, (Math.floor(nowMinutes / 30) + 1) * 30);
}

export function toMinutes(time: string): number {
  const match = /^(\d{1,2}):(\d{2})/.exec(time);
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function fromMinutes(minutes: number): string {
  const clamped = Math.max(0, Math.min(DAY_LAST_MINUTE, Math.round(minutes)));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

type TaskTimes = Pick<AppTask, "startTime" | "endTime" | "hasEndTime">;

/**
 * Görevin gerçek bitiş saati; kayıtta bitiş yoksa (end_time null → mapper varsayılanı) ya da boşsa null.
 * Aralık, süre ve kalan süre yalnız buna göre yazılır ("13:30–10:00" gibi yanlış aralık çıkmaz).
 */
export function taskEndTime(task: Pick<AppTask, "endTime" | "hasEndTime">): string | null {
  return task.hasEndTime === false || !task.endTime ? null : task.endTime;
}

/** "11:30 – 12:30"; bitiş saati yoksa yalnız "11:30". */
export function timeRangeLabel(task: TaskTimes, separator = " – "): string {
  const end = taskEndTime(task);
  return end ? `${task.startTime}${separator}${end}` : task.startTime;
}

/** Süre (dk) = bitiş − başlangıç; bitiş saati yoksa ya da başlangıçtan önce/eşitse 0. */
export function taskDurationMinutes(task: TaskTimes): number {
  const end = taskEndTime(task);
  if (!task.startTime || !end) return 0;
  return Math.max(0, toMinutes(end) - toMinutes(task.startTime));
}

/**
 * Formdaki saat kutusunun bir adımı (±15 dk). Sınırda (00:00 / 23:45) aynı nesne döner (form yeniden render olmaz).
 * Bitiş boşsa (bitişsiz görev) "+" bitişi başlangıçtan 1 saat sonraya koyar (en geç 23:45, başlangıçtan önce değil);
 * "−" bir şey yapmaz.
 */
export function stepFormTime(values: TaskFormValues, key: "startTime" | "endTime", delta: number): TaskFormValues {
  const current = values[key];
  if (!current) {
    if (key !== "endTime" || delta <= 0) return values;
    const start = toMinutes(values.startTime);
    return { ...values, endTime: fromMinutes(Math.max(start, Math.min(lastStepMinute, start + 60))) };
  }
  const now = toMinutes(current);
  // Üst sınır 23:45; daha geç kayıtlı bir saat (ör. 23:50) artırılınca geri düşmez.
  const next = fromMinutes(Math.min(Math.max(lastStepMinute, now), Math.max(0, now + delta)));
  return next === current ? values : { ...values, [key]: next };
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

/**
 * Yeni görevin varsayılan saatleri: bugün için şu andan sonraki ilk yarım saat (17:10 → 17:30, 17:40 → 18:00), 1 saat
 * süreli, gün sonunu aşarsa 23:59'da biter (22:40 → 23:00–23:59). Günde yarım saat kalmadıysa (23:30'dan sonra)
 * 23:30–23:59: görev eklendiği an "Şimdi"dir, gece yarısına kadar kaçırılmış sayılmaz (Bugün'de "Sıradaki" olur).
 * Diğer günler 09:00–10:00.
 */
export function defaultTaskTimes(
  dateKey: string,
  todayKey: string,
  nowMinutes: number = istanbulNowMinutes(),
): { startTime: string; endTime: string } {
  if (dateKey !== todayKey) return { startTime: "09:00", endTime: "10:00" };
  const start = nextSlotStart(nowMinutes);
  return { startTime: fromMinutes(start), endTime: fromMinutes(Math.min(DAY_LAST_MINUTE, start + 60)) };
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

/**
 * Göreli günlü tam tarih: "Yarın · 24 Kasım Salı", "Dün · 22 Kasım Pazar", "Bugün · 23 Kasım Pazartesi"; diğer günler
 * yalnız tam tarih ("25 Kasım Çarşamba", başka yılda yıl da yazılır). Plan ajanda başlığı ve Gün Akışı (bugün dışında).
 */
export function relativeLongDateLabel(dateKey: string, todayKey: string): string {
  const relative = relativeDayLabel(dateKey, todayKey);
  const date = longDateLabel(dateKey, todayKey);
  return relative ? withRelativeDay(relative, date) : date;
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

/**
 * Kayıtlı görevin form değerleri (düzenleme, erteleme ve ertelemeyi geri alma). Bitiş saati olmayan görevde bitiş boş
 * kalır: servis boş bitişi null yazar, mapper'ın varsayılan bitişi ("10:00") kayda geçmez.
 */
export function taskToFormValues(task: AppTask): TaskFormValues {
  return {
    title: task.title,
    description: task.description,
    category: task.category,
    color: task.color ?? categoryDefaultColor[task.category] ?? "purple",
    priority: task.priority,
    dueDate: task.dueDate,
    startTime: task.startTime,
    endTime: taskEndTime(task) ?? "",
    status: task.status,
  };
}
