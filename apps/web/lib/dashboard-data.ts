import type { AppTask } from "@/lib/features/tasks/types";
import { getTodayDateKey } from "@/lib/features/date/today-key";
import { sortTasksByTime } from "@/lib/features/tasks/selectors";
import { breakSlot, pickFocusTask, pickPostponeCandidate } from "@/components/dashboard/today/today-model";

export type { DashboardProfile } from "@/lib/features/profile/types";
export { fetchDashboardProfile } from "@/lib/features/profile/services/client";
export type { ReportsData, StreakAnalytics, TaskAnalytics } from "@/lib/features/analytics/types";
export { fetchTaskAnalytics } from "@/lib/features/analytics/services/client";
export type { TaskQueryRange } from "@/lib/features/tasks/services/client";
export {
  createTask,
  deleteTask,
  ensureRecurringTasks,
  fetchTaskBundle,
  fetchTaskRecurrence,
  restoreTask,
  stopTaskRecurrence,
  toggleTaskStatus,
  updateTask,
  updateTaskRecurrence,
} from "@/lib/features/tasks/services/client";

/**
 * Önerinin tek dokunuşluk eylemi. Kural tabanlı öneri veriyi kendisi değiştirmez: eylemi kullanıcı başlatır (Lumi
 * adasındaki düğme); değiştiren eylem "Geri al"lı toast gösterir.
 * - postpone: görevi bir gün sonraya taşır ("Yarına taşı").
 * - open-next: sıradaki görevin detayını açar ("Sıradakine git"; veri değişmez).
 * - add-break: bugüne 10 dakikalık "Kısa yürüyüş" (Sağlık) ekler ("10 dk yürüyüş ekle").
 */
export type SuggestionAction =
  | { kind: "postpone"; label: string; task: AppTask }
  | { kind: "open-next"; label: string; task: AppTask }
  | { kind: "add-break"; label: string; title: string; dueDate: string; startTime: string; endTime: string };

export type Suggestion = {
  /** Kararlı kimlik (ör. bir ekran durumu zaten anlatıyorsa öneriyi süzmek için); metin değişse de aynı kalır. */
  id: "simplify-today" | "start-streak" | "energy-break" | "keep-rhythm";
  title: string;
  description: string;
  checks: string[];
  accent: "purple" | "green" | "orange";
  /** Uygun hedef varsa (taşınacak görev, sıradaki görev, gün içinde boş dilim) tek dokunuşluk eylem. */
  action?: SuggestionAction;
};

type SuggestionOptions = {
  /** Europe/Istanbul dakikası (useIstanbulNowMinutes). Verilmezse ya da null ise saate bağlı eylemler hesaplanmaz. */
  nowMinutes?: number | null;
};

export function buildSuggestions(tasks: AppTask[], options: SuggestionOptions = {}): Suggestion[] {
  const todayKey = getTodayDateKey();
  const nowMinutes = options.nowMinutes ?? null;
  const todayTasks = sortTasksByTime(tasks.filter((task) => task.dueDate === todayKey));
  const openTasks = todayTasks.filter((task) => task.status !== "done");
  const completedToday = todayTasks.length - openTasks.length;
  const suggestions: Suggestion[] = [];
  // Saat bilinmiyorsa (sunucu / hidrasyon karesi) sıradaki görev de bilinmez: eylem yok.
  const next = nowMinutes === null ? null : pickFocusTask(todayTasks, nowMinutes);
  const nextAction = next ? ({ kind: "open-next", label: "Sıradakine git", task: next } as const) : undefined;

  if (openTasks.length >= 4) {
    suggestions.push({
      id: "simplify-today",
      title: "Bugünü sadeleştir",
      description: "Bugünkü açık görev sayısı yüksek. En düşük öncelikli işi başka bir güne taşı.",
      checks: ["Önceliği düşük görevleri ayır", "Bugün için 1 ana hedef bırak"],
      accent: "purple",
      action: postponeAction(pickPostponeCandidate(todayTasks, nowMinutes)),
    });
  }

  if (completedToday === 0) {
    suggestions.push({
      id: "start-streak",
      title: "Seriyi başlat",
      description: "Bugün henüz tamamlanan görev yok. Küçük bir görevi bitirmek ritmi başlatır.",
      checks: ["10 dakikalık bir görev seç", "Tamamlayınca raporların güncellenecek"],
      accent: "green",
      action: nextAction,
    });
  }

  if (!tasks.some((task) => task.category === "Sağlık")) {
    suggestions.push({
      id: "energy-break",
      title: "Enerji molası ekle",
      description: "Planında sağlık veya mola etiketi görünmüyor. Kısa bir yenilenme bloğu eklemek iyi olur.",
      checks: ["2 dakikalık nefes veya kısa yürüyüş ekle", "Yoğun günleri daha sürdürülebilir yap"],
      accent: "orange",
      action: breakAction(todayKey, nowMinutes),
    });
  }

  if (suggestions.length === 0) {
    suggestions.push({
      id: "keep-rhythm",
      title: "Ritmini koru",
      description: "Bugünün akışı dengeli görünüyor. Sıradaki açık görevi tamamlayarak ilerlemeyi sürdür.",
      checks: ["Açık görevlerden birini seç", "Günü tek küçük adımla kapat"],
      accent: "purple",
      action: nextAction,
    });
  }

  return suggestions.slice(0, 3);
}

function postponeAction(task: AppTask | null): SuggestionAction | undefined {
  return task ? { kind: "postpone", label: "Yarına taşı", task } : undefined;
}

/** Kısa yürüyüş: şimdiden sonraki ilk 5 dakikalık dilimde 10 dakika; gün içine sığmıyorsa eylem yok. */
function breakAction(todayKey: string, nowMinutes: number | null): SuggestionAction | undefined {
  const slot = breakSlot(nowMinutes, 10);
  return slot ? { kind: "add-break", label: "10 dk yürüyüş ekle", title: "Kısa yürüyüş", dueDate: todayKey, ...slot } : undefined;
}
