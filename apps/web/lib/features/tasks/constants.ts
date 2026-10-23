import { TASK_CATEGORIES, TASK_PRIORITIES, type TaskColor } from "@lumimate/shared";
import type { TaskPriority, TaskScope } from "@/lib/features/tasks/types";

export const categoryOptions = [...TASK_CATEGORIES];

export const taskColorOptions: { value: TaskColor; label: string }[] = [
  { value: "purple", label: "Mor" },
  { value: "blue", label: "Mavi" },
  { value: "green", label: "Yeşil" },
  { value: "orange", label: "Turuncu" },
  { value: "pink", label: "Pembe" },
  { value: "slate", label: "Gri" },
];

export const scopeLabel: Record<TaskScope, string> = {
  task: "Görev",
  routine: "Rutin",
  personal: "Kişisel",
  health: "Sağlık",
};

const priorityLabels: Record<TaskPriority, string> = {
  low: "Düşük",
  medium: "Orta",
  high: "Yüksek",
  urgent: "Acil",
};

export const priorityOptions = TASK_PRIORITIES.map((value) => ({
  value,
  label: priorityLabels[value],
}));

export const categoryDefaultColor: Record<string, TaskColor> = {
  İş: "blue",
  Kişisel: "purple",
  Sağlık: "green",
  Öğrenme: "purple",
  Ev: "pink",
  Sosyal: "orange",
};

export const priorityLabel = priorityLabels;

export const defaultTaskLabels = categoryOptions.map((name) => ({
  name,
  color: categoryDefaultColor[name] ?? "purple",
})) satisfies { name: string; color: TaskColor }[];
