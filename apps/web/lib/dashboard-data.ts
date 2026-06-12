import type { AppTask } from "@/lib/features/tasks/types";
import type { DashboardProfile } from "@/lib/features/profile/types";
import { addDays } from "@/lib/features/date/range";
import { getDateKey as dateKeyFromDate, getTodayDateKey } from "@/lib/features/date/today-key";

export type { DashboardProfile } from "@/lib/features/profile/types";
export { fetchDashboardProfile } from "@/lib/features/profile/services/client";
export {
  createTask,
  deleteTask,
  ensureDefaultTaskLabels,
  fetchTaskBundle,
  toggleTaskStatus,
  updateTask,
} from "@/lib/features/tasks/services/client";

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

export type StreakData = {
  currentStreak: number;
  bestStreak: number;
  days: { label: string; state: "done" | "partial" | "missed"; today: boolean }[];
  totalXp: number;
  currentRank: number;
  nextRank: number;
  rankProgress: number;
  xpRemaining: number;
};

export type Suggestion = {
  title: string;
  description: string;
  checks: string[];
  accent: "purple" | "green" | "orange";
};

const days = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const dayNames = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

function weekStart(date = new Date()) {
  const start = new Date(date);
  const day = start.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() + mondayOffset);
  return start;
}

function getTaskPriorityXp(task: AppTask) {
  if (task.priority === "urgent") return 30;
  if (task.priority === "high") return 20;
  return 10;
}

export function buildReportsData(tasks: AppTask[]): ReportsData {
  const start = weekStart();
  const previousStart = addDays(start, -7);
  const today = new Date();
  const currentWeekKeys = Array.from({ length: 7 }, (_, index) => dateKeyFromDate(addDays(start, index)));
  const previousWeekKeys = Array.from({ length: 7 }, (_, index) => dateKeyFromDate(addDays(previousStart, index)));
  const completedTasks = tasks.filter((task) => task.status === "done");
  const currentWeekTasks = tasks.filter((task) => currentWeekKeys.includes(task.dueDate));
  const currentWeekCompleted = completedTasks.filter((task) => currentWeekKeys.includes(task.dueDate));
  const previousWeekCompleted = completedTasks.filter((task) => previousWeekKeys.includes(task.dueDate));
  const xpThisWeek = currentWeekCompleted.reduce((total, task) => total + getTaskPriorityXp(task), 0);
  const previousWeekXp = previousWeekCompleted.reduce((total, task) => total + getTaskPriorityXp(task), 0);

  const taskChartData = currentWeekKeys.map((key, index) => ({
    day: days[index],
    value: currentWeekCompleted.filter((task) => task.dueDate === key).length,
  }));
  const xpChartData = currentWeekKeys.map((key, index) => ({
    day: days[index],
    value: currentWeekCompleted
      .filter((task) => task.dueDate === key)
      .reduce((total, task) => total + getTaskPriorityXp(task), 0),
  }));
  const productiveDays = currentWeekKeys
    .map((key) => {
      const date = new Date(`${key}T12:00:00+03:00`);
      return {
        day: dayNames[date.getDay()],
        count: currentWeekCompleted.filter((task) => task.dueDate === key).length,
      };
    })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const completionRate = currentWeekTasks.length ? Math.round((currentWeekCompleted.length / currentWeekTasks.length) * 100) : 0;
  const averageDailyScore = Math.round((completionRate * 0.7) + (Math.min(currentWeekCompleted.length, 7) / 7) * 30);
  const bestDay = productiveDays[0]?.day;

  return {
    completionRate,
    averageDailyScore,
    totalXp: completedTasks.reduce((total, task) => total + getTaskPriorityXp(task), 0),
    completedThisWeek: currentWeekCompleted.length,
    previousWeekCompleted: previousWeekCompleted.length,
    xpThisWeek,
    previousWeekXp,
    productiveDays,
    taskChartData,
    xpChartData,
    insights: [
      bestDay ? `${bestDay} bu haftanın en üretken günü.` : "Henüz üretken gün verisi oluşmadı.",
      completionRate >= 70 ? "Haftalık tamamlama ritmin güçlü." : "Haftalık ritmi güçlendirmek için bugüne küçük bir görev ekle.",
      currentWeekCompleted.length > 0 ? `${currentWeekCompleted.length} görev bu hafta tamamlandı.` : "İlk tamamlanan görev raporları başlatacak.",
      today.getDay() === 0 || today.getDay() === 6 ? "Hafta sonu hafif görevler daha sürdürülebilir olabilir." : "Yoğun günleri tek büyük hedefle sadeleştirmek iyi çalışır.",
    ],
  };
}

export function buildStreakData(tasks: AppTask[], profile: DashboardProfile): StreakData {
  const completedDateKeys = new Set(tasks.filter((task) => task.status === "done").map((task) => task.dueDate));
  let currentStreak = 0;
  let cursor = new Date();

  while (completedDateKeys.has(dateKeyFromDate(cursor))) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  let bestStreak = 0;
  let running = 0;
  Array.from(completedDateKeys)
    .sort()
    .forEach((dateKey, index, sorted) => {
      const previous = sorted[index - 1];
      const consecutive = previous ? dateKeyFromDate(addDays(new Date(`${previous}T12:00:00+03:00`), 1)) === dateKey : false;
      running = consecutive ? running + 1 : 1;
      bestStreak = Math.max(bestStreak, running);
    });

  const nextRank = profile.nextRankMinXp ? profile.currentRank + 1 : profile.currentRank;
  const span = profile.nextRankMinXp ? profile.nextRankMinXp - profile.currentRankMinXp : 1;
  const rankProgress = profile.nextRankMinXp
    ? Math.min(100, Math.round(((profile.totalXp - profile.currentRankMinXp) / span) * 100))
    : 100;

  return {
    currentStreak,
    bestStreak,
    days: Array.from({ length: 10 }, (_, index) => {
      const date = addDays(new Date(), index - 9);
      const key = dateKeyFromDate(date);
      const done = completedDateKeys.has(key);

      return {
        label: new Intl.DateTimeFormat("tr-TR", {
          weekday: "short",
          day: "numeric",
          month: "short",
        }).format(date),
        state: done ? "done" : "missed",
        today: key === getTodayDateKey(),
      };
    }),
    totalXp: profile.totalXp,
    currentRank: profile.currentRank,
    nextRank,
    rankProgress,
    xpRemaining: profile.nextRankMinXp ? Math.max(profile.nextRankMinXp - profile.totalXp, 0) : 0,
  };
}

export function buildSuggestions(tasks: AppTask[]): Suggestion[] {
  const todayKey = getTodayDateKey();
  const todayTasks = tasks.filter((task) => task.dueDate === todayKey);
  const openTasks = todayTasks.filter((task) => task.status !== "done");
  const completedToday = todayTasks.length - openTasks.length;
  const suggestions: Suggestion[] = [];

  if (openTasks.length >= 4) {
    suggestions.push({
      title: "Bugünü sadeleştir",
      description: "Bugünkü açık görev sayısı yüksek. En düşük öncelikli işi başka bir güne taşı.",
      checks: ["Önceliği düşük görevleri ayır", "Bugün için 1 ana hedef bırak"],
      accent: "purple",
    });
  }

  if (completedToday === 0) {
    suggestions.push({
      title: "Seriyi başlat",
      description: "Bugün henüz tamamlanan görev yok. Küçük bir görevi bitirmek ritmi başlatır.",
      checks: ["10 dakikalık bir görev seç", "Tamamlayınca raporların güncellenecek"],
      accent: "green",
    });
  }

  if (tasks.some((task) => task.category === "Sağlık") === false) {
    suggestions.push({
      title: "Enerji molası ekle",
      description: "Planında sağlık veya mola etiketi görünmüyor. Kısa bir yenilenme bloğu eklemek iyi olur.",
      checks: ["2 dakikalık nefes veya kısa yürüyüş ekle", "Yoğun günleri daha sürdürülebilir yap"],
      accent: "orange",
    });
  }

  if (suggestions.length === 0) {
    suggestions.push({
      title: "Ritmini koru",
      description: "Bugünün akışı dengeli görünüyor. Sıradaki açık görevi tamamlayarak ilerlemeyi sürdür.",
      checks: ["Açık görevlerden birini seç", "Günü tek küçük adımla kapat"],
      accent: "purple",
    });
  }

  return suggestions.slice(0, 3);
}
