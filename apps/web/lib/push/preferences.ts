import type { Database } from "@lumimate/shared";

// Bildirim tercihleri (public.notification_preferences): RPC satırı ↔ ekran modeli. Saatler "HH:MM" (yerel,
// Europe/Istanbul). Varsayılanlar veritabanındakiyle aynıdır; okuma RPC'si satırı yoksa varsayılanlarla açar.

export type NotificationPreferences = {
  taskReminders: boolean;
  streakWarning: boolean;
  streakWarningTime: string;
  dailySummary: boolean;
  dailySummaryTime: string;
  quietHours: boolean;
  quietStart: string;
  quietEnd: string;
};

type PreferencesRow = Database["public"]["Functions"]["get_notification_preferences"]["Returns"][number];
type PreferencesArgs = Database["public"]["Functions"]["update_notification_preferences"]["Args"];

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  taskReminders: true,
  streakWarning: true,
  streakWarningTime: "21:00",
  dailySummary: true,
  dailySummaryTime: "08:00",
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

export function mapPreferencesRow(row: PreferencesRow | null | undefined): NotificationPreferences | null {
  if (!row) return null;
  const streakWarningTime = toClockTime(row.streak_warning_time);
  const dailySummaryTime = toClockTime(row.daily_summary_time);
  const quietStart = toClockTime(row.quiet_start);
  const quietEnd = toClockTime(row.quiet_end);
  if (!streakWarningTime || !dailySummaryTime || !quietStart || !quietEnd) return null;

  return {
    taskReminders: row.task_reminders,
    streakWarning: row.streak_warning,
    streakWarningTime,
    dailySummary: row.daily_summary,
    dailySummaryTime,
    quietHours: row.quiet_hours,
    quietStart,
    quietEnd,
  };
}

export function preferencesToArgs(preferences: NotificationPreferences): PreferencesArgs {
  return {
    p_task_reminders: preferences.taskReminders,
    p_streak_warning: preferences.streakWarning,
    p_streak_warning_time: preferences.streakWarningTime,
    p_daily_summary: preferences.dailySummary,
    p_daily_summary_time: preferences.dailySummaryTime,
    p_quiet_hours: preferences.quietHours,
    p_quiet_start: preferences.quietStart,
    p_quiet_end: preferences.quietEnd,
  };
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
