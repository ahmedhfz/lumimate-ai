import type { TaskDateKey } from "@lumimate/shared";

/** Bir günün görev özeti (arşivlenmemiş görevler; xp yalnız tamamlananlardan). */
export type DailyTaskStat = {
  date: TaskDateKey;
  totalCount: number;
  completedCount: number;
  xp: number;
};

export type ReportsData = {
  /** RPC'nin 14 günlük penceresi (önceki ve bu ISO haftası, Pzt–Paz), tarih sırasıyla. "Son 7 gün" buradan türetilir. */
  days: DailyTaskStat[];
  completionRate: number;
  averageDailyScore: number;
  totalXp: number;
  completedThisWeek: number;
  previousWeekCompleted: number;
  xpThisWeek: number;
  previousWeekXp: number;
  productiveDays: { day: string; count: number }[];
  taskChartData: { day: string; value: number }[];
  xpChartData: { day: string; value: number }[];
  insights: string[];
};

export type StreakAnalytics = {
  currentStreak: number;
  bestStreak: number;
  /** Son 10 gün (bugün dahil, sonda bugün). */
  days: { date: TaskDateKey; label: string; state: "done" | "missed"; today: boolean }[];
};

export type TaskAnalytics = {
  reports: ReportsData;
  streak: StreakAnalytics;
};
