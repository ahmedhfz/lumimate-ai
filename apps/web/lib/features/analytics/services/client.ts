import type { SupabaseClient } from "@supabase/supabase-js";
import {
  getIstanbulDateKey,
  isTaskDateKey,
  parseTaskDateKey,
  type DataResult,
  type Database,
  type Json,
  type TaskDateKey,
} from "@lumimate/shared";
import type { TaskAnalytics } from "@/lib/features/analytics/types";

type SupabaseAppClient = SupabaseClient<Database>;

type DayAggregate = {
  date: TaskDateKey;
  totalCount: number;
  completedCount: number;
  xp: number;
};

type RecentAggregate = {
  date: TaskDateKey;
  completedCount: number;
};

function asRecord(value: Json): Record<string, Json | undefined> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, Json | undefined>)
    : null;
}

function parseWeekDays(value: Json): DayAggregate[] | null {
  if (!Array.isArray(value) || value.length !== 14) return null;

  const rows: DayAggregate[] = [];
  for (const item of value) {
    const row = asRecord(item);
    if (
      !row ||
      typeof row.date !== "string" ||
      !isTaskDateKey(row.date) ||
      typeof row.total_count !== "number" ||
      typeof row.completed_count !== "number" ||
      typeof row.xp !== "number"
    ) {
      return null;
    }

    rows.push({
      date: row.date,
      totalCount: row.total_count,
      completedCount: row.completed_count,
      xp: row.xp,
    });
  }

  return rows;
}

function parseRecentDays(value: Json): RecentAggregate[] | null {
  if (!Array.isArray(value) || value.length !== 10) return null;

  const rows: RecentAggregate[] = [];
  for (const item of value) {
    const row = asRecord(item);
    if (
      !row ||
      typeof row.date !== "string" ||
      !isTaskDateKey(row.date) ||
      typeof row.completed_count !== "number"
    ) {
      return null;
    }

    rows.push({ date: row.date, completedCount: row.completed_count });
  }

  return rows;
}

function buildAnalytics(
  totalXp: number,
  currentStreak: number,
  bestStreak: number,
  weekDays: DayAggregate[],
  recentDays: RecentAggregate[],
  today: TaskDateKey,
): TaskAnalytics {
  const previousWeek = weekDays.slice(0, 7);
  const currentWeek = weekDays.slice(7);
  const currentTotal = currentWeek.reduce((total, day) => total + day.totalCount, 0);
  const completedThisWeek = currentWeek.reduce((total, day) => total + day.completedCount, 0);
  const previousWeekCompleted = previousWeek.reduce((total, day) => total + day.completedCount, 0);
  const xpThisWeek = currentWeek.reduce((total, day) => total + day.xp, 0);
  const previousWeekXp = previousWeek.reduce((total, day) => total + day.xp, 0);
  const completionRate = currentTotal ? Math.round((completedThisWeek / currentTotal) * 100) : 0;
  const averageDailyScore = Math.round((completionRate * 0.7) + (Math.min(completedThisWeek, 7) / 7) * 30);
  const productiveDays = currentWeek
    .filter((day) => day.completedCount > 0)
    .map((day) => ({
      day: new Intl.DateTimeFormat("tr-TR", { weekday: "long", timeZone: "UTC" }).format(parseTaskDateKey(day.date)),
      count: day.completedCount,
    }))
    .sort((left, right) => right.count - left.count)
    .slice(0, 5);
  const bestDay = productiveDays[0]?.day;

  return {
    reports: {
      days: weekDays.map((day) => ({
        date: day.date,
        totalCount: day.totalCount,
        completedCount: day.completedCount,
        xp: day.xp,
      })),
      completionRate,
      averageDailyScore,
      totalXp,
      completedThisWeek,
      previousWeekCompleted,
      xpThisWeek,
      previousWeekXp,
      productiveDays,
      taskChartData: currentWeek.map((day) => ({
        day: new Intl.DateTimeFormat("tr-TR", { weekday: "short", timeZone: "UTC" }).format(parseTaskDateKey(day.date)),
        value: day.completedCount,
      })),
      xpChartData: currentWeek.map((day) => ({
        day: new Intl.DateTimeFormat("tr-TR", { weekday: "short", timeZone: "UTC" }).format(parseTaskDateKey(day.date)),
        value: day.xp,
      })),
      insights: [
        bestDay ? `${bestDay} bu haftanın en üretken günü.` : "Henüz üretken gün verisi oluşmadı.",
        completionRate >= 70 ? "Haftalık tamamlama ritmin güçlü." : "Haftalık ritmi güçlendirmek için bugüne küçük bir görev ekle.",
        completedThisWeek > 0 ? `${completedThisWeek} görev bu hafta tamamlandı.` : "İlk tamamlanan görev raporları başlatacak.",
        "Yoğun günleri tek büyük hedefle sadeleştirmek iyi çalışır.",
      ],
    },
    streak: {
      currentStreak,
      bestStreak,
      days: recentDays.map((day) => ({
        date: day.date,
        label: new Intl.DateTimeFormat("tr-TR", {
          weekday: "short",
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        }).format(parseTaskDateKey(day.date)),
        state: day.completedCount > 0 ? "done" : "missed",
        today: day.date === today,
      })),
    },
  };
}

export async function fetchTaskAnalytics(
  supabase: SupabaseAppClient,
  today = getIstanbulDateKey(),
): Promise<DataResult<TaskAnalytics>> {
  const { data, error } = await supabase.rpc("get_task_dashboard_analytics", { p_today: today });

  if (error) return { status: "error", error: error.message };

  const row = data?.[0];
  if (!row) return { status: "incomplete", reason: "Analytics profile satırı bulunamadı." };

  const weekDays = parseWeekDays(row.week_days);
  const recentDays = parseRecentDays(row.recent_days);
  if (!weekDays || !recentDays) {
    return { status: "incomplete", reason: "Analytics sonucu beklenen bounded contract ile eşleşmedi." };
  }

  return {
    status: "ready",
    data: buildAnalytics(row.total_xp, row.current_streak, row.best_streak, weekDays, recentDays, today),
  };
}
