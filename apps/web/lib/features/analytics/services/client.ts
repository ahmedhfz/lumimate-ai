import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addDaysToDateKey,
  getIstanbulDateKey,
  isTaskDateKey,
  parseTaskDateKey,
  type DataResult,
  type Database,
  type Json,
  type TaskDateKey,
} from "@lumimate/shared";
import { fetchTaskBundle } from "@/lib/features/tasks/services/client";
import type { AppTask } from "@/lib/features/tasks/types";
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

function isMissingAnalyticsRpc(error: { code?: string; message: string } | null) {
  return Boolean(
    error &&
      (error.code === "PGRST202" ||
        (error.message.includes("Could not find the function") &&
          error.message.includes("get_task_dashboard_analytics"))),
  );
}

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

  if (error) {
    if (isMissingAnalyticsRpc(error)) return fetchCompatibilityAnalytics(supabase, today);
    return { status: "error", error: error.message };
  }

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

async function fetchCompatibilityAnalytics(
  supabase: SupabaseAppClient,
  today: TaskDateKey,
): Promise<DataResult<TaskAnalytics>> {
  const todayDay = parseTaskDateKey(today).getUTCDay();
  const currentWeekStart = addDaysToDateKey(today, todayDay === 0 ? -6 : 1 - todayDay);
  const previousWeekStart = addDaysToDateKey(currentWeekStart, -7);
  const currentWeekEnd = addDaysToDateKey(currentWeekStart, 6);
  const recentFrom = addDaysToDateKey(today, -9);
  const queryFrom = previousWeekStart < recentFrom ? previousWeekStart : recentFrom;
  const queryTo = currentWeekEnd > today ? currentWeekEnd : today;
  const [taskResult, profileResult, streakResult] = await Promise.all([
    fetchTaskBundle(supabase, { from: queryFrom, to: queryTo }),
    supabase.from("profiles").select("total_xp").maybeSingle(),
    supabase.from("streaks").select("current_count,best_count").eq("streak_type", "task").maybeSingle(),
  ]);

  if (taskResult.status !== "ready") return taskResult;
  if (profileResult.error) return { status: "error", error: profileResult.error.message };
  if (streakResult.error) return { status: "error", error: streakResult.error.message };
  if (!profileResult.data) return { status: "incomplete", reason: "Analytics profile verisi eksik." };

  const byDate = new Map<TaskDateKey, AppTask[]>();
  for (const task of taskResult.data.tasks) {
    const tasks = byDate.get(task.dueDate) ?? [];
    tasks.push(task);
    byDate.set(task.dueDate, tasks);
  }

  const weekDays = Array.from({ length: 14 }, (_, index): DayAggregate => {
    const date = addDaysToDateKey(previousWeekStart, index);
    const tasks = byDate.get(date) ?? [];
    const completed = tasks.filter((task) => task.status === "done");
    return {
      date,
      totalCount: tasks.length,
      completedCount: completed.length,
      xp: completed.reduce((total, task) => total + task.xpReward, 0),
    };
  });
  const recentDays = Array.from({ length: 10 }, (_, index): RecentAggregate => {
    const date = addDaysToDateKey(today, index - 9);
    return {
      date,
      completedCount: (byDate.get(date) ?? []).filter((task) => task.status === "done").length,
    };
  });

  return {
    status: "ready",
    data: buildAnalytics(
      profileResult.data.total_xp,
      streakResult.data?.current_count ?? 0,
      streakResult.data?.best_count ?? 0,
      weekDays,
      recentDays,
      today,
    ),
  };
}
