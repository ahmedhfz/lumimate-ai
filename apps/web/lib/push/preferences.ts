import type { Database } from "@lumimate/shared";

// Bildirim tercihleri (public.notification_preferences): RPC satırı ↔ ekran modeli. Saatler "HH:MM" (yerel,
// Europe/Istanbul). Varsayılanlar veritabanındakiyle aynıdır; okuma RPC'si (get_notification_settings) satırı yoksa
// varsayılanlarla açar. Yeni türlerin hepsi (bitene kadar, günü kapat, haftalık, su, öğün) varsayılan kapalıdır; görev
// bildirimi varsayılan olarak saatinde gelir.

/** Görev bildiriminin başlangıçtan kaç dakika önce geleceği (0 = saatinde). Veritabanındaki check ile aynı. */
export const TASK_LEAD_OPTIONS = [0, 5, 10, 15, 30, 60] as const;
export type TaskLeadMinutes = (typeof TASK_LEAD_OPTIONS)[number];

/** "Bitene kadar hatırlat" aralığı (dakika). En çok 3 kez yeniden hatırlatılır (veritabanında sabit). */
export const TASK_REPEAT_OPTIONS = [10, 15, 30] as const;
export type TaskRepeatMinutes = (typeof TASK_REPEAT_OPTIONS)[number];
export const TASK_REPEAT_LIMIT = 3;

/** Su hatırlatmasında en çok kaç saat seçilebilir. */
export const WATER_TIMES_LIMIT = 6;

export type ReminderMeal = "breakfast" | "lunch" | "dinner";

/** Öğün açılınca önerilen saat (Beslenme'nin saat kuralıyla aynı öğüne düşer). */
export const MEAL_DEFAULT_TIMES: Record<ReminderMeal, string> = {
  breakfast: "09:30",
  lunch: "13:00",
  dinner: "19:30",
};

export const MEAL_LABELS: Record<ReminderMeal, string> = {
  breakfast: "Kahvaltı",
  lunch: "Öğle",
  dinner: "Akşam",
};

export type NotificationPreferences = {
  taskReminders: boolean;
  taskLeadMinutes: TaskLeadMinutes;
  taskRepeat: boolean;
  taskRepeatMinutes: TaskRepeatMinutes;
  streakWarning: boolean;
  dayClose: boolean;
  /** Akşam saati: seri uyarısı ile günü kapat bildiriminin ortak saati. */
  streakWarningTime: string;
  dailySummary: boolean;
  dailySummaryTime: string;
  weeklyReview: boolean;
  weeklyReviewTime: string;
  waterReminder: boolean;
  /** Sıralı ve tekil, 1-6 saat. */
  waterReminderTimes: string[];
  mealReminder: boolean;
  /** null = o öğün için hatırlatma yok. */
  mealTimes: Record<ReminderMeal, string | null>;
  quietHours: boolean;
  quietStart: string;
  quietEnd: string;
};

type SettingsRow = Database["public"]["Functions"]["get_notification_settings"]["Returns"][number];
type SettingsArgs = Database["public"]["Functions"]["save_notification_settings"]["Args"];

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  taskReminders: true,
  taskLeadMinutes: 0,
  taskRepeat: false,
  taskRepeatMinutes: 15,
  streakWarning: true,
  dayClose: false,
  streakWarningTime: "21:00",
  dailySummary: true,
  dailySummaryTime: "08:00",
  weeklyReview: false,
  weeklyReviewTime: "20:00",
  waterReminder: false,
  waterReminderTimes: ["11:00", "15:00", "19:00"],
  mealReminder: false,
  mealTimes: { breakfast: "09:30", lunch: "13:00", dinner: null },
  quietHours: true,
  quietStart: "23:00",
  quietEnd: "07:00",
};

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d(\.\d+)?)?$/;

/** "HH:MM" ya da "HH:MM:SS" → "HH:MM"; geçersizse null. */
export function toClockTime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = TIME_PATTERN.exec(value.trim());
  return match ? `${match[1]}:${match[2]}` : null;
}

export function isTaskLeadMinutes(value: unknown): value is TaskLeadMinutes {
  return typeof value === "number" && (TASK_LEAD_OPTIONS as readonly number[]).includes(value);
}

function isTaskRepeatMinutes(value: unknown): value is TaskRepeatMinutes {
  return typeof value === "number" && (TASK_REPEAT_OPTIONS as readonly number[]).includes(value);
}

/** Su saatleri: geçerliler, tekil ve sıralı. */
export function normalizeWaterTimes(values: readonly unknown[]): string[] {
  const times = values.map(toClockTime).filter((time): time is string => time !== null);
  return [...new Set(times)].sort();
}

/** Boş (null) ya da geçerli saat; bozuk değerde undefined. */
function optionalClock(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  return toClockTime(value) ?? undefined;
}

export function mapPreferencesRow(row: SettingsRow | null | undefined): NotificationPreferences | null {
  if (!row) return null;
  const streakWarningTime = toClockTime(row.streak_warning_time);
  const dailySummaryTime = toClockTime(row.daily_summary_time);
  const weeklyReviewTime = toClockTime(row.weekly_review_time);
  const quietStart = toClockTime(row.quiet_start);
  const quietEnd = toClockTime(row.quiet_end);
  const breakfast = optionalClock(row.meal_breakfast_time);
  const lunch = optionalClock(row.meal_lunch_time);
  const dinner = optionalClock(row.meal_dinner_time);
  const waterReminderTimes = normalizeWaterTimes(Array.isArray(row.water_reminder_times) ? row.water_reminder_times : []);
  if (
    !streakWarningTime ||
    !dailySummaryTime ||
    !weeklyReviewTime ||
    !quietStart ||
    !quietEnd ||
    breakfast === undefined ||
    lunch === undefined ||
    dinner === undefined ||
    waterReminderTimes.length === 0 ||
    !isTaskLeadMinutes(row.task_lead_minutes) ||
    !isTaskRepeatMinutes(row.task_repeat_minutes)
  ) {
    return null;
  }

  return {
    taskReminders: row.task_reminders,
    taskLeadMinutes: row.task_lead_minutes,
    taskRepeat: row.task_repeat,
    taskRepeatMinutes: row.task_repeat_minutes,
    streakWarning: row.streak_warning,
    dayClose: row.day_close,
    streakWarningTime,
    dailySummary: row.daily_summary,
    dailySummaryTime,
    weeklyReview: row.weekly_review,
    weeklyReviewTime,
    waterReminder: row.water_reminder,
    waterReminderTimes: waterReminderTimes.slice(0, WATER_TIMES_LIMIT),
    mealReminder: row.meal_reminder,
    mealTimes: { breakfast, lunch, dinner },
    quietHours: row.quiet_hours,
    quietStart,
    quietEnd,
  };
}

export function preferencesToArgs(preferences: NotificationPreferences): SettingsArgs {
  return {
    p_task_reminders: preferences.taskReminders,
    p_task_lead_minutes: preferences.taskLeadMinutes,
    p_task_repeat: preferences.taskRepeat,
    p_task_repeat_minutes: preferences.taskRepeatMinutes,
    p_streak_warning: preferences.streakWarning,
    p_day_close: preferences.dayClose,
    p_streak_warning_time: preferences.streakWarningTime,
    p_daily_summary: preferences.dailySummary,
    p_daily_summary_time: preferences.dailySummaryTime,
    p_weekly_review: preferences.weeklyReview,
    p_weekly_review_time: preferences.weeklyReviewTime,
    p_water_reminder: preferences.waterReminder,
    p_water_reminder_times: normalizeWaterTimes(preferences.waterReminderTimes),
    p_meal_reminder: preferences.mealReminder,
    p_meal_breakfast_time: preferences.mealTimes.breakfast,
    p_meal_lunch_time: preferences.mealTimes.lunch,
    p_meal_dinner_time: preferences.mealTimes.dinner,
    p_quiet_hours: preferences.quietHours,
    p_quiet_start: preferences.quietStart,
    p_quiet_end: preferences.quietEnd,
  };
}

/** Görev bildirimi zamanının kısa adı: "Saatinde", "10 dk önce", "1 saat önce". */
export function taskLeadLabel(minutes: TaskLeadMinutes): string {
  if (minutes === 0) return "Saatinde";
  if (minutes === 60) return "1 saat önce";
  return `${minutes} dk önce`;
}

function minutesOf(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * Saat sessiz aralıkta mı (app_private.in_quiet_hours ile aynı): başlangıç bitişten büyükse aralık gece yarısını
 * aşar; başlangıç = bitiş boş aralıktır.
 */
export function isInQuietHours(time: string, start: string, end: string) {
  const value = minutesOf(time);
  const from = minutesOf(start);
  const to = minutesOf(end);
  if (from === to) return false;
  return from < to ? value >= from && value < to : value >= from || value < to;
}
