import type { AppTask } from "@/lib/features/tasks/types";
import { isTaskInProgress, missedTasks, pickFocusTask } from "@/components/dashboard/today/today-model";
import type { GreetingTasks } from "./chat-format";

/**
 * Asistan karşılamasının görev özeti (bugünün görevleri). Bugün ekranıyla aynı tanım (today-model):
 * - "Sırada" Bugün'deki "Sıradaki" kartının görevidir (`pickFocusTask`: şu an süren, yoksa saati gelmemiş en yakın açık
 *   görev). Şu an sürüyorsa `live` (karşılama "şimdi" der).
 * - Saati geçmiş açık görev (`isTaskMissed`) sırada söylenmez; Bugün'deki "Kaçırılanlar" gibi sayılır.
 * - Saat henüz bilinmiyorsa (sunucu / hidrasyon karesi; `nowMinutes` null) sıradaki ve kaçırılan söylenmez.
 */
export function greetingTasksFor(tasks: AppTask[], nowMinutes: number | null): GreetingTasks {
  const done = tasks.filter((task) => task.status === "done").length;
  if (nowMinutes === null) return { total: tasks.length, done, missed: 0, next: null };
  const focus = pickFocusTask(tasks, nowMinutes);
  return {
    total: tasks.length,
    done,
    missed: missedTasks(tasks, nowMinutes).length,
    next: focus
      ? {
          title: focus.title,
          time: focus.startTime ? focus.startTime.slice(0, 5) : null,
          live: isTaskInProgress(focus, nowMinutes),
        }
      : null,
  };
}
