import type { AppTask } from "@/lib/features/tasks/types";
import { getTodayDateKey } from "@/lib/features/date/today-key";

export type { DashboardProfile } from "@/lib/features/profile/types";
export { fetchDashboardProfile } from "@/lib/features/profile/services/client";
export type { ReportsData, StreakAnalytics, TaskAnalytics } from "@/lib/features/analytics/types";
export { fetchTaskAnalytics } from "@/lib/features/analytics/services/client";
export type { TaskQueryRange } from "@/lib/features/tasks/services/client";
export {
  createTask,
  deleteTask,
  fetchTaskBundle,
  restoreTask,
  toggleTaskStatus,
  updateTask,
} from "@/lib/features/tasks/services/client";

export type Suggestion = {
  /** Kararlı kimlik (ör. bir ekran durumu zaten anlatıyorsa öneriyi süzmek için); metin değişse de aynı kalır. */
  id: "simplify-today" | "start-streak" | "energy-break" | "keep-rhythm";
  title: string;
  description: string;
  checks: string[];
  accent: "purple" | "green" | "orange";
};

export function buildSuggestions(tasks: AppTask[]): Suggestion[] {
  const todayKey = getTodayDateKey();
  const todayTasks = tasks.filter((task) => task.dueDate === todayKey);
  const openTasks = todayTasks.filter((task) => task.status !== "done");
  const completedToday = todayTasks.length - openTasks.length;
  const suggestions: Suggestion[] = [];

  if (openTasks.length >= 4) {
    suggestions.push({
      id: "simplify-today",
      title: "Bugünü sadeleştir",
      description: "Bugünkü açık görev sayısı yüksek. En düşük öncelikli işi başka bir güne taşı.",
      checks: ["Önceliği düşük görevleri ayır", "Bugün için 1 ana hedef bırak"],
      accent: "purple",
    });
  }

  if (completedToday === 0) {
    suggestions.push({
      id: "start-streak",
      title: "Seriyi başlat",
      description: "Bugün henüz tamamlanan görev yok. Küçük bir görevi bitirmek ritmi başlatır.",
      checks: ["10 dakikalık bir görev seç", "Tamamlayınca raporların güncellenecek"],
      accent: "green",
    });
  }

  if (!tasks.some((task) => task.category === "Sağlık")) {
    suggestions.push({
      id: "energy-break",
      title: "Enerji molası ekle",
      description: "Planında sağlık veya mola etiketi görünmüyor. Kısa bir yenilenme bloğu eklemek iyi olur.",
      checks: ["2 dakikalık nefes veya kısa yürüyüş ekle", "Yoğun günleri daha sürdürülebilir yap"],
      accent: "orange",
    });
  }

  if (suggestions.length === 0) {
    suggestions.push({
      id: "keep-rhythm",
      title: "Ritmini koru",
      description: "Bugünün akışı dengeli görünüyor. Sıradaki açık görevi tamamlayarak ilerlemeyi sürdür.",
      checks: ["Açık görevlerden birini seç", "Günü tek küçük adımla kapat"],
      accent: "purple",
    });
  }

  return suggestions.slice(0, 3);
}
