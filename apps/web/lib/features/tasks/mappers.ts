import {
  DEFAULT_TASK_CATEGORY,
  TASK_COLORS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  isIsoWeekday,
  isTaskDateKey,
  isTaskRecurrenceKind,
  normalizeRecurrenceRule,
  normalizeTaskCategory,
} from "@lumimate/shared";
import { categoryDefaultColor } from "@/lib/features/tasks/constants";
import { sortTasksByTime } from "@/lib/features/tasks/selectors";
import type {
  AppTask,
  TaskColor,
  TaskPriority,
  TaskRecurrenceInfo,
  TaskScope,
  TaskStatus,
} from "@/lib/features/tasks/types";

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

export type TaskListRow = TaskRow & {
  category: string;
  color: string | null;
  // Tekrar bilgisi (list_tasks_in_date_range). Eski RPC sürümü bunları döndürmez: yoksa görev normaldir.
  recurrence_id?: string | null;
  occurrence_date?: string | null;
  recurrence_kind?: string | null;
  recurrence_weekdays?: number[] | null;
  recurrence_month_day?: number | null;
  recurrence_ends_on?: string | null;
  recurrence_active?: boolean | null;
};

/** Satırın tekrar özeti; tekrarlı olmayan (ya da tanınmayan türde) satırda null. */
export function mapTaskRecurrence(row: TaskListRow): TaskRecurrenceInfo | null {
  if (!row.recurrence_id || !isTaskRecurrenceKind(row.recurrence_kind)) return null;
  const endsOn = row.recurrence_ends_on ?? "";
  const occurrenceDate = row.occurrence_date ?? "";
  const rule = normalizeRecurrenceRule({
    kind: row.recurrence_kind,
    weekdays: (row.recurrence_weekdays ?? []).filter(isIsoWeekday),
    monthDay: row.recurrence_month_day ?? null,
    endsOn: isTaskDateKey(endsOn) ? endsOn : null,
  });
  return {
    ...rule,
    id: row.recurrence_id,
    active: row.recurrence_active !== false,
    occurrenceDate: isTaskDateKey(occurrenceDate) ? occurrenceDate : null,
  };
}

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

export function mapTaskListRows(rows: TaskListRow[]): AppTask[] {
  return sortTasksByTime(
    rows.map((row) => {
      const task = mapTaskRow(row, row.category, row.color);
      const recurrence = mapTaskRecurrence(row);
      // Normal görevin nesne biçimi değişmez (alan yalnız tekrarlı örnekte vardır).
      return recurrence ? { ...task, recurrence } : task;
    }),
  );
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
    hasEndTime: Boolean(task.end_time),
    status: cleanStatus(task.status),
    createdAt: task.created_at,
    completedAt: task.completed_at ?? undefined,
    xpReward: task.xp_reward,
  };
}
