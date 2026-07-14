import {
  DEFAULT_TASK_CATEGORY,
  TASK_COLORS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  isTaskDateKey,
  normalizeTaskCategory,
} from "@lumimate/shared";
import { categoryDefaultColor } from "@/lib/features/tasks/constants";
import { sortTasksByTime } from "@/lib/features/tasks/selectors";
import type { AppTask, TaskColor, TaskPriority, TaskScope, TaskStatus } from "@/lib/features/tasks/types";

export { defaultTaskLabels } from "@/lib/features/tasks/constants";

export type TaskRow = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  start_time: string | null;
  end_time: string | null;
  completed_at: string | null;
  created_at: string;
  xp_reward: number;
};

export type TaskLabelRow = {
  id: string;
  name: string;
  color: string | null;
};

export type TaskLabelLinkRow = {
  task_id: string;
  label_id: string;
};

export type TaskListRow = TaskRow & {
  category: string;
  color: string | null;
};

export function getTaskScope(category: string): TaskScope {
  if (category === "Sağlık") return "health";
  if (category === "Kişisel") return "personal";
  if (category === "Ev" || category === "Sosyal") return "routine";
  return "task";
}

function cleanStatus(status: string): TaskStatus {
  return TASK_STATUSES.includes(status as TaskStatus) ? (status as TaskStatus) : "todo";
}

function cleanPriority(priority: string): TaskPriority {
  return TASK_PRIORITIES.includes(priority as TaskPriority) ? (priority as TaskPriority) : "medium";
}

function cleanColor(color: string | null | undefined, category: string): TaskColor {
  const fallback = categoryDefaultColor[category] ?? "purple";
  return TASK_COLORS.includes((color ?? "") as TaskColor)
    ? (color as TaskColor)
    : fallback;
}

function formatDbTime(value: string | null, fallback: string) {
  if (!value) return fallback;

  return new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Europe/Istanbul",
  }).format(new Date(value));
}

export function mapTasks(tasks: TaskRow[], labels: TaskLabelRow[], links: TaskLabelLinkRow[]): AppTask[] {
  const labelById = new Map(labels.map((label) => [label.id, label]));
  const labelByTaskId = new Map<string, TaskLabelRow>();

  links.forEach((link) => {
    const label = labelById.get(link.label_id);
    if (label && !labelByTaskId.has(link.task_id)) {
      labelByTaskId.set(link.task_id, label);
    }
  });

  return sortTasksByTime(
    tasks.map((task) => {
      const label = labelByTaskId.get(task.id);
      return mapTaskRow(task, label?.name, label?.color);
    }),
  );
}

export function mapTaskListRows(rows: TaskListRow[]): AppTask[] {
  return sortTasksByTime(rows.map((row) => mapTaskRow(row, row.category, row.color)));
}

function mapTaskRow(task: TaskRow, categoryValue?: string | null, colorValue?: string | null): AppTask {
  const category = normalizeTaskCategory(categoryValue ?? DEFAULT_TASK_CATEGORY);
  if (!task.due_date || !isTaskDateKey(task.due_date)) throw new Error("Görev tarihi eksik veya geçersiz.");

  return {
    id: task.id,
    title: task.title,
    description: task.description ?? "",
    category,
    color: cleanColor(colorValue, category),
    scope: getTaskScope(category),
    priority: cleanPriority(task.priority),
    dueDate: task.due_date,
    startTime: formatDbTime(task.start_time, "09:00"),
    endTime: formatDbTime(task.end_time, "10:00"),
    status: cleanStatus(task.status),
    createdAt: task.created_at,
    completedAt: task.completed_at ?? undefined,
    xpReward: task.xp_reward,
  };
}
