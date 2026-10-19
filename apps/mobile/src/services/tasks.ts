import {
  DEFAULT_TASK_CATEGORY,
  TASK_COLORS,
  TASK_PRIORITIES,
  isTaskDateKey,
  normalizeTaskCategory,
  type DataResult,
  type Database,
  type MutationResult,
  type TaskCategory,
  type TaskColor,
  type TaskDateKey,
  type TaskPriority,
  type TaskStatus,
} from "@lumimate/shared";
import { supabase } from "../lib/supabase";
import { formatDbTime, getIstanbulDateKey } from "../lib/date";

export type { TaskColor, TaskPriority } from "@lumimate/shared";

export type MobileTask = {
  id: string;
  title: string;
  description: string;
  category: TaskCategory;
  color: TaskColor;
  priority: TaskPriority;
  dueDate: TaskDateKey;
  startTime: string;
  endTime: string;
  status: TaskStatus;
  completedAt?: string;
  xpReward: number;
};

export type TaskFormInput = {
  title: string;
  description: string;
  category: string;
  color: TaskColor;
  priority: TaskPriority;
  dueDate: string;
  startTime: string;
  endTime: string;
};

type TaskListRow = Database["public"]["Functions"]["list_tasks_in_date_range"]["Returns"][number];

const PAGE_SIZE = 500;
const MAX_PAGES = 20;

function cleanPriority(value: string): TaskPriority {
  return TASK_PRIORITIES.includes(value as TaskPriority) ? (value as TaskPriority) : "medium";
}

function cleanColor(value: string | null | undefined): TaskColor {
  return TASK_COLORS.includes(value as TaskColor) ? (value as TaskColor) : "purple";
}

function cleanStatus(value: string): TaskStatus {
  return value === "done" || value === "in_progress" ? value : "todo";
}

function mapListRow(row: TaskListRow): MobileTask {
  if (!isTaskDateKey(row.due_date)) throw new Error("Görev tarihi eksik veya geçersiz.");

  return {
    id: row.id,
    title: row.title,
    description: row.description ?? "",
    category: normalizeTaskCategory(row.category),
    color: cleanColor(row.color),
    priority: cleanPriority(row.priority),
    dueDate: row.due_date,
    startTime: formatDbTime(row.start_time, "09:00"),
    endTime: formatDbTime(row.end_time, "10:00"),
    status: cleanStatus(row.status),
    completedAt: row.completed_at ?? undefined,
    xpReward: row.xp_reward,
  };
}

export function createDefaultTaskInput(dateKey = getIstanbulDateKey()): TaskFormInput {
  return {
    title: "",
    description: "",
    category: DEFAULT_TASK_CATEGORY,
    color: "blue",
    priority: "medium",
    dueDate: dateKey,
    startTime: "09:00",
    endTime: "10:00",
  };
}

export async function fetchTodayTasks(dateKey = getIstanbulDateKey()): Promise<DataResult<MobileTask[]>> {
  if (!isTaskDateKey(dateKey)) return { status: "error", error: "Geçersiz görev tarihi." };

  const rows: TaskListRow[] = [];
  let cursorDueDate: string | null = null;
  let cursorId: string | null = null;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const response = await supabase.rpc("list_tasks_in_date_range", {
      p_from: dateKey,
      p_to: dateKey,
      p_cursor_due_date: cursorDueDate,
      p_cursor_id: cursorId,
      p_limit: PAGE_SIZE,
    });
    const data = response.data as TaskListRow[] | null;
    const error = response.error;

    if (error) return { status: "error", error: error.message };

    const pageRows: TaskListRow[] = data ?? [];
    rows.push(...pageRows);
    if (pageRows.length < PAGE_SIZE) {
      try {
        return {
          status: "ready",
          data: rows.map(mapListRow).sort((left, right) => left.startTime.localeCompare(right.startTime)),
        };
      } catch (mapError) {
        return { status: "incomplete", reason: mapError instanceof Error ? mapError.message : "Görev verisi eksik." };
      }
    }

    const last: TaskListRow | undefined = pageRows.at(-1);
    cursorDueDate = last?.due_date ?? null;
    cursorId = last?.id ?? null;
    if (!cursorDueDate || !cursorId) return { status: "incomplete", reason: "Görev cursor bilgisi eksik." };
  }

  return { status: "incomplete", reason: "Günlük görev listesi güvenli sayfalama sınırını aştı." };
}

export async function createTask(input: TaskFormInput): Promise<MutationResult<string>> {
  if (!isTaskDateKey(input.dueDate)) return { ok: false, error: "Geçerli bir görev tarihi seçin." };
  const { data, error } = await supabase.rpc("create_task_with_label", {
    p_title: input.title.trim(),
    p_description: input.description.trim() || null,
    p_category: normalizeTaskCategory(input.category),
    p_color: input.color,
    p_priority: input.priority,
    p_due_date: input.dueDate,
    p_start_time: input.startTime || null,
    p_end_time: input.endTime || null,
  });
  return error || !data ? { ok: false, error: error?.message ?? "Görev oluşturulamadı." } : { ok: true, data };
}

export async function updateTask(taskId: string, input: TaskFormInput): Promise<MutationResult<void>> {
  if (!isTaskDateKey(input.dueDate)) return { ok: false, error: "Geçerli bir görev tarihi seçin." };
  const { error } = await supabase.rpc("update_task_with_label", {
    p_task_id: taskId,
    p_title: input.title.trim(),
    p_description: input.description.trim() || null,
    p_category: normalizeTaskCategory(input.category),
    p_color: input.color,
    p_priority: input.priority,
    p_due_date: input.dueDate,
    p_start_time: input.startTime || null,
    p_end_time: input.endTime || null,
  });
  return error ? { ok: false, error: error.message } : { ok: true, data: undefined };
}

export async function setTaskCompletion(taskId: string, completed: boolean): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("set_task_completion", { p_task_id: taskId, p_completed: completed });
  return error ? { ok: false, error: error.message } : { ok: true, data: undefined };
}

export async function deleteTask(taskId: string): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("archive_task_with_progress", { p_task_id: taskId });
  return error ? { ok: false, error: error.message } : { ok: true, data: undefined };
}
