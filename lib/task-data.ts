import type { AppTask, TaskColor, TaskPriority, TaskScope } from "@/lib/features/tasks/types";
import { formatDateLabel } from "@/lib/features/date/formatting";
import { getMonthDays, getWeekDays, getWeekStart } from "@/lib/features/date/range";
import { getDateKey, getTodayDateKey, parseDateKey } from "@/lib/features/date/today-key";
import { sortTasksByTime } from "@/lib/features/tasks/selectors";

export type { AppTask, TaskColor, TaskFormValues, TaskPriority, TaskScope, TaskStatus } from "@/lib/features/tasks/types";
export {
  formatDateLabel,
  getDateKey,
  getMonthDays,
  getTodayDateKey,
  getWeekDays,
  getWeekStart,
  parseDateKey,
  sortTasksByTime,
};

export const categoryOptions = [
  "İş",
  "Kişisel",
  "Sağlık",
  "Öğrenme",
  "Ev",
  "Sosyal",
];

export const taskColorOptions: { value: TaskColor; label: string; className: string }[] = [
  { value: "purple", label: "Mor", className: "bg-lilac text-primary border-primary/25" },
  { value: "blue", label: "Mavi", className: "bg-blue-100 text-helper border-helper/20" },
  { value: "green", label: "Yeşil", className: "bg-green-100 text-success border-success/20" },
  { value: "orange", label: "Turuncu", className: "bg-orange-100 text-warning border-warning/20" },
  { value: "pink", label: "Pembe", className: "bg-pink-100 text-rose border-rose/20" },
  { value: "slate", label: "Gri", className: "bg-[#EEF0F6] text-[#52607F] border-[#D9DDEA]" },
];

export const scopeLabel: Record<TaskScope, string> = {
  task: "Görev",
  routine: "Rutin",
  personal: "Kişisel",
  health: "Sağlık",
};

export const priorityOptions: { value: TaskPriority; label: string }[] = [
  { value: "low", label: "Düşük" },
  { value: "medium", label: "Orta" },
  { value: "high", label: "Yüksek" },
  { value: "urgent", label: "Acil" },
];

export const categoryAccent: Record<string, string> = {
  İş: "bg-blue-100 text-helper",
  Kişisel: "bg-lilac text-primary",
  Sağlık: "bg-green-100 text-success",
  Öğrenme: "bg-purple-100 text-[#7C3AED]",
  Ev: "bg-pink-100 text-rose",
  Sosyal: "bg-orange-100 text-warning",
};

export const taskColorAccent: Record<TaskColor, string> = {
  purple: "bg-lilac text-primary border-primary/20",
  blue: "bg-blue-100 text-helper border-helper/20",
  green: "bg-green-100 text-success border-success/20",
  orange: "bg-orange-100 text-warning border-warning/20",
  pink: "bg-pink-100 text-rose border-rose/20",
  slate: "bg-[#EEF0F6] text-[#52607F] border-[#D9DDEA]",
};

export const categoryDefaultColor: Record<string, TaskColor> = {
  İş: "blue",
  Kişisel: "purple",
  Sağlık: "green",
  Öğrenme: "purple",
  Ev: "pink",
  Sosyal: "orange",
};

export const priorityLabel: Record<TaskPriority, string> = {
  low: "Düşük",
  medium: "Orta",
  high: "Yüksek",
  urgent: "Acil",
};

export function normalizeTask(task: AppTask & { scope?: TaskScope | string }): AppTask {
  const legacyTaskScope = ["foc", "us"].join("");

  return {
    ...task,
    color: task.color ?? categoryDefaultColor[task.category] ?? "purple",
    scope: task.scope === legacyTaskScope || !task.scope ? "task" : (task.scope as TaskScope),
    xpReward: task.xpReward ?? 10,
  };
}
