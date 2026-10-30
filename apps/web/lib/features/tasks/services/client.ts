import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isTaskDateKey,
  normalizeTaskCategory,
  type DataResult,
  type Database,
  type MutationResult,
  type TaskDateKey,
} from "@lumimate/shared";
import { mapTaskListRows, type TaskListRow } from "@/lib/features/tasks/mappers";
import type { AppTask, TaskFormValues } from "@/lib/features/tasks/types";

type SupabaseAppClient = SupabaseClient<Database>;

export type TaskQueryRange = {
  from: TaskDateKey;
  to: TaskDateKey;
};

type TaskBundle = {
  tasks: AppTask[];
};

type RpcError = {
  code?: string;
  message: string;
};

const PAGE_SIZE = 500;
const MAX_PAGES = 20;

function getErrorMessage(error: RpcError | null, fallback: string) {
  return error?.message || fallback;
}

/**
 * Yazma hatası: veri katmanının ham mesajı (İngilizce RPC hatası, check kısıtı, "Failed to fetch") kullanıcıya
 * gösterilmez; teşhis için konsola yazılır (yalnız kod ve mesaj) ve sabit Türkçe metin döner.
 */
function mutationFailure(scope: string, error: RpcError | null, message: string): { ok: false; error: string } {
  if (error) console.error(`[tasks] ${scope}_failed`, error.code ?? "", error.message);
  return { ok: false, error: message };
}

export async function fetchTaskBundle(
  supabase: SupabaseAppClient,
  range: TaskQueryRange,
): Promise<DataResult<TaskBundle>> {
  const rows: TaskListRow[] = [];
  let cursorDueDate: string | null = null;
  let cursorId: string | null = null;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await supabase.rpc("list_tasks_in_date_range", {
      p_from: range.from,
      p_to: range.to,
      p_cursor_due_date: cursorDueDate,
      p_cursor_id: cursorId,
      p_limit: PAGE_SIZE,
    });

    if (error) return { status: "error", error: getErrorMessage(error, "Görev verileri alınamadı.") };

    const pageRows = (data ?? []) as TaskListRow[];
    rows.push(...pageRows);

    if (pageRows.length < PAGE_SIZE) {
      try {
        return { status: "ready", data: { tasks: mapTaskListRows(rows) } };
      } catch (error) {
        return { status: "incomplete", reason: error instanceof Error ? error.message : "Görev verisi eksik." };
      }
    }

    const lastRow = pageRows.at(-1);
    cursorDueDate = lastRow?.due_date ?? null;
    cursorId = lastRow?.id ?? null;

    if (!cursorDueDate || !cursorId) {
      return { status: "incomplete", reason: "Görev cursor bilgisi eksik döndü." };
    }
  }

  return { status: "incomplete", reason: "Görev aralığı güvenli sayfalama sınırını aştı." };
}

export async function createTask(
  supabase: SupabaseAppClient,
  values: TaskFormValues,
): Promise<MutationResult<string>> {
  if (!isTaskDateKey(values.dueDate)) return { ok: false, error: "Geçerli bir görev tarihi seçin." };

  const { data, error } = await supabase.rpc("create_task_with_label", {
    p_title: values.title,
    p_description: values.description || null,
    p_category: normalizeTaskCategory(values.category),
    p_color: values.color,
    p_priority: values.priority,
    p_due_date: values.dueDate,
    p_start_time: values.startTime || null,
    p_end_time: values.endTime || null,
  });

  if (error || !data) return mutationFailure("create", error, "Görev kaydedilemedi.");
  return { ok: true, data };
}

export async function updateTask(
  supabase: SupabaseAppClient,
  taskId: string,
  values: TaskFormValues,
): Promise<MutationResult<void>> {
  if (!isTaskDateKey(values.dueDate)) return { ok: false, error: "Geçerli bir görev tarihi seçin." };

  const { error } = await supabase.rpc("update_task_with_label", {
    p_task_id: taskId,
    p_title: values.title,
    p_description: values.description || null,
    p_category: normalizeTaskCategory(values.category),
    p_color: values.color,
    p_priority: values.priority,
    p_due_date: values.dueDate,
    p_start_time: values.startTime || null,
    p_end_time: values.endTime || null,
  });

  if (error) return mutationFailure("update", error, "Görev kaydedilemedi.");
  return { ok: true, data: undefined };
}

export async function toggleTaskStatus(
  supabase: SupabaseAppClient,
  task: AppTask,
): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("set_task_completion", {
    p_task_id: task.id,
    p_completed: task.status !== "done",
  });

  if (error) return mutationFailure("completion", error, "Görev güncellenemedi.");
  return { ok: true, data: undefined };
}

export async function deleteTask(
  supabase: SupabaseAppClient,
  taskId: string,
): Promise<MutationResult<string>> {
  const { data, error } = await supabase.rpc("archive_task_with_progress", { p_task_id: taskId });

  if (error || !data) return mutationFailure("delete", error, "Görev silinemedi.");
  return { ok: true, data };
}

export async function restoreTask(
  supabase: SupabaseAppClient,
  task: AppTask,
): Promise<MutationResult<string>> {
  const { data, error } = await supabase.rpc("restore_task_with_progress", { p_task_id: task.id });

  if (error || !data) return mutationFailure("restore", error, "Görev geri alınamadı.");
  return { ok: true, data };
}
