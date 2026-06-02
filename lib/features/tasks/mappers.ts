import { categoryDefaultColor } from "@/lib/task-data";
import { getTodayDateKey } from "@/lib/features/date/today-key";
import { sortTasksByTime } from "@/lib/features/tasks/selectors";
import type { AppTask, TaskColor, TaskPriority, TaskScope, TaskStatus } from "@/lib/features/tasks/types";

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

export const defaultTaskLabels = [
  { name: "İş", color: "blue" },
  { name: "Kişisel", color: "purple" },
  { name: "Sağlık", color: "green" },
  { name: "Öğrenme", color: "purple" },
  { name: "Ev", color: "pink" },
  { name: "Sosyal", color: "orange" },
] satisfies { name: string; color: TaskColor }[];

export function getTaskScope(category: string): TaskScope {
  if (category === "Sağlık") return "health";
  if (category === "Kişisel") return "personal";
  if (category === "Ev" || category === "Sosyal") return "routine";
  return "task";
}

function cleanStatus(status: string): TaskStatus {
  return status === "done" || status === "in_progress" ? status : "todo";
}

function cleanPriority(priority: string): TaskPriority {
  return ["low", "medium", "high", "urgent"].includes(priority) ? (priority as TaskPriority) : "medium";
}

function cleanColor(color: string | null | undefined, category: string): TaskColor {
  const fallback = categoryDefaultColor[category] ?? "purple";
  return ["purple", "blue", "green", "orange", "pink", "slate"].includes(color ?? "")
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
      const category = label?.name ?? "İş";

      return {
        id: task.id,
        title: task.title,
        description: task.description ?? "",
        category,
        color: cleanColor(label?.color, category),
        scope: getTaskScope(category),
        priority: cleanPriority(task.priority),
        dueDate: task.due_date ?? getTodayDateKey(),
        startTime: formatDbTime(task.start_time, "09:00"),
        endTime: formatDbTime(task.end_time, "10:00"),
        status: cleanStatus(task.status),
        createdAt: task.created_at,
        completedAt: task.completed_at ?? undefined,
        xpReward: task.xp_reward,
      };
    }),
  );
}
