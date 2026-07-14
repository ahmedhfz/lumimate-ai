import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isTaskDateKey,
  normalizeTaskCategory,
  type DataResult,
  type Database,
  type MutationResult,
  type TaskDateKey,
} from "@lumimate/shared";
import {
  mapTaskListRows,
  mapTasks,
  type TaskLabelLinkRow,
  type TaskLabelRow,
  type TaskListRow,
  type TaskRow,
} from "@/lib/features/tasks/mappers";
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

function isMissingRpcError(error: RpcError | null, functionName: string) {
  return Boolean(
    error &&
      (error.code === "PGRST202" ||
        (error.message.includes("Could not find the function") && error.message.includes(functionName))),
  );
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

    if (error) {
      if (page === 0 && isMissingRpcError(error, "list_tasks_in_date_range")) {
        // Migration deploy edilene kadar eski production şemasıyla kesintisiz çalışır.
        return fetchTaskBundleCompatibility(supabase, range);
      }

      return { status: "error", error: getErrorMessage(error, "Görev verileri alınamadı.") };
    }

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

async function fetchTaskBundleCompatibility(
  supabase: SupabaseAppClient,
  range: TaskQueryRange,
): Promise<DataResult<TaskBundle>> {
  const taskRows: TaskRow[] = [];

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE_SIZE;
    const { data, error } = await supabase
      .from("tasks")
      .select("id,title,description,status,priority,due_date,start_time,end_time,completed_at,created_at,xp_reward")
      .gte("due_date", range.from)
      .lte("due_date", range.to)
      .neq("status", "archived")
      .order("due_date", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) return { status: "error", error: error.message };

    const pageRows = (data ?? []) as TaskRow[];
    taskRows.push(...pageRows);
    if (pageRows.length < PAGE_SIZE) break;

    if (page === MAX_PAGES - 1) {
      return { status: "incomplete", reason: "Uyumluluk sorgusu güvenli sayfalama sınırını aştı." };
    }
  }

  const links: TaskLabelLinkRow[] = [];
  for (let offset = 0; offset < taskRows.length; offset += 100) {
    const taskIds = taskRows.slice(offset, offset + 100).map((task) => task.id);
    if (taskIds.length === 0) continue;

    const { data, error } = await supabase
      .from("task_label_links")
      .select("task_id,label_id")
      .in("task_id", taskIds);

    if (error) return { status: "error", error: error.message };
    links.push(...((data ?? []) as TaskLabelLinkRow[]));
  }

  const labels: TaskLabelRow[] = [];
  const labelIds = [...new Set(links.map((link) => link.label_id))];
  for (let offset = 0; offset < labelIds.length; offset += 100) {
    const ids = labelIds.slice(offset, offset + 100);
    const { data, error } = await supabase.from("task_labels").select("id,name,color").in("id", ids);
    if (error) return { status: "error", error: error.message };
    labels.push(...((data ?? []) as TaskLabelRow[]));
  }

  try {
    return { status: "ready", data: { tasks: mapTasks(taskRows, labels, links) } };
  } catch (error) {
    return { status: "incomplete", reason: error instanceof Error ? error.message : "Görev verisi eksik." };
  }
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

  if (error || !data) return { ok: false, error: getErrorMessage(error, "Görev oluşturulamadı.") };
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

  if (error) return { ok: false, error: error.message };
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

  if (error) return { ok: false, error: error.message };
  return { ok: true, data: undefined };
}

export async function deleteTask(
  supabase: SupabaseAppClient,
  taskId: string,
): Promise<MutationResult<string>> {
  const { data, error } = await supabase.rpc("archive_task_with_progress", { p_task_id: taskId });

  if (error && isMissingRpcError(error, "archive_task_with_progress")) {
    const legacyResult = await supabase.rpc("delete_task_with_progress", { p_task_id: taskId });
    return legacyResult.error
      ? { ok: false, error: legacyResult.error.message }
      : { ok: true, data: taskId };
  }

  if (error || !data) return { ok: false, error: getErrorMessage(error, "Görev silinemedi.") };
  return { ok: true, data };
}

export async function restoreTask(
  supabase: SupabaseAppClient,
  task: AppTask,
): Promise<MutationResult<string>> {
  const { data, error } = await supabase.rpc("restore_task_with_progress", { p_task_id: task.id });

  if (error && isMissingRpcError(error, "restore_task_with_progress")) {
    const createResult = await createTask(supabase, {
      title: task.title,
      description: task.description,
      category: task.category,
      color: task.color,
      priority: task.priority,
      dueDate: task.dueDate,
      startTime: task.startTime,
      endTime: task.endTime,
    });

    if (!createResult.ok) return createResult;

    if (task.status === "done") {
      const completionResult = await toggleTaskStatus(supabase, {
        ...task,
        id: createResult.data,
        status: "todo",
      });
      if (!completionResult.ok) return completionResult;
    }

    return createResult;
  }

  if (error || !data) return { ok: false, error: getErrorMessage(error, "Görev geri alınamadı.") };
  return { ok: true, data };
}
