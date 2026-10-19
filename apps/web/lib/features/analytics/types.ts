export type ReportsData = {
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
  days: { label: string; state: "done" | "missed"; today: boolean }[];
};

export type TaskAnalytics = {
  reports: ReportsData;
  streak: StreakAnalytics;
};
