import type { SupabaseClient } from "@supabase/supabase-js";
import {
  TASK_COLORS,
  TASK_PRIORITIES,
  isIsoWeekday,
  isRecurrenceRuleValid,
  isTaskDateKey,
  isTaskRecurrenceKind,
  normalizeRecurrenceRule,
  normalizeTaskCategory,
  type DataResult,
  type Database,
  type MutationResult,
  type TaskColor,
  type TaskDateKey,
  type TaskPriority,
  type TaskRecurrenceRule,
} from "@lumimate/shared";
import { categoryDefaultColor } from "@/lib/features/tasks/constants";
import { mapTaskListRows, type TaskListRow } from "@/lib/features/tasks/mappers";
import type { AppTask, TaskFormValues, TaskRecurrenceTemplate } from "@/lib/features/tasks/types";
import { classifyRpcFailure, type SendResult } from "@/lib/offline/failure";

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

/** Kuralın RPC parametreleri (create_recurring_task / update_task_recurrence ortak). */
function recurrenceParams(rule: TaskRecurrenceRule) {
  const clean = normalizeRecurrenceRule(rule);
  return {
    p_kind: clean.kind,
    p_weekdays: clean.kind === "weekly" ? clean.weekdays : null,
    p_month_day: clean.kind === "monthly" ? clean.monthDay : null,
    p_ends_on: clean.endsOn,
  };
}

/**
 * Formda değiştirilen bildirim zamanını yazar (görevin ya da tekrarın kendi seçimi; null = üst düzeye dön). Görev
 * yazıldıktan sonra ayrı çağrıdır: başarısız olursa görev kaydı geri alınmaz, yalnız konsola yazılır ve görev genel
 * ayarın zamanıyla hatırlatılır.
 */
async function saveReminderLead(
  supabase: SupabaseAppClient,
  target: { taskId: string } | { recurrenceId: string },
  lead: number | null | undefined,
) {
  if (lead === undefined) return;
  const { error } =
    "taskId" in target
      ? await supabase.rpc("set_task_reminder_lead", { p_task_id: target.taskId, p_lead_minutes: lead })
      : await supabase.rpc("set_recurrence_reminder_lead", { p_recurrence_id: target.recurrenceId, p_lead_minutes: lead });
  if (error) console.error("[tasks] reminder_lead_failed", error.code ?? "", error.message);
}

/**
 * Yeni görev. `values.recurrence` varsa tekrarlı görev oluşturulur (create_recurring_task): sunucu bugünden itibaren
 * örnekleri üretir ve dönen kimlik ilk örneğin (`values.dueDate` günündeki) görev kimliğidir. Formda bildirim zamanı
 * seçildiyse tekrarlı görevde tekrara, tekrarsızda göreve yazılır.
 */
export async function createTask(
  supabase: SupabaseAppClient,
  values: TaskFormValues,
): Promise<MutationResult<string>> {
  if (!isTaskDateKey(values.dueDate)) return { ok: false, error: "Geçerli bir görev tarihi seçin." };

  if (values.recurrence) {
    if (!isRecurrenceRuleValid(values.recurrence)) return { ok: false, error: "Geçerli bir tekrar seçin." };
    const { data, error } = await supabase.rpc("create_recurring_task", {
      p_title: values.title,
      p_description: values.description || null,
      p_category: normalizeTaskCategory(values.category),
      p_color: values.color,
      p_priority: values.priority,
      p_start_date: values.dueDate,
      p_start_time: values.startTime || null,
      p_end_time: values.endTime || null,
      ...recurrenceParams(values.recurrence),
    });
    const first = Array.isArray(data) ? data[0] : null;
    if (error || !first?.task_id) return mutationFailure("create_recurring", error, "Görev kaydedilemedi.");
    if (first.recurrence_id) await saveReminderLead(supabase, { recurrenceId: first.recurrence_id }, values.reminderLead);
    return { ok: true, data: first.task_id };
  }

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
  await saveReminderLead(supabase, { taskId: data }, values.reminderLead);
  return { ok: true, data };
}

/** Kuyruk yazmasının hatası: kullanıcı metni ve kuyruğun karar verdiği hata türü (lib/offline/failure.ts). */
function sendFailure(scope: string, error: RpcError | null, status: number, message: string): SendResult<never> {
  if (error) console.error(`[tasks] ${scope}_failed`, error.code ?? "", error.message);
  return { ok: false, error: message, kind: error ? classifyRpcFailure(error, status) : "permanent" };
}

/**
 * Çevrimdışı kuyruğun görev eklemesi (tekrarsız): görev istemcinin ürettiği kimlikle yazılır (`create_task_with_id`).
 * Aynı kimlikle yeniden deneme yeni görev üretmez, aynı kimliği döner; kimlik başka kullanıcınınsa reddedilir.
 */
export async function createTaskWithId(
  supabase: SupabaseAppClient,
  taskId: string,
  values: TaskFormValues,
): Promise<SendResult<string>> {
  if (!isTaskDateKey(values.dueDate)) return { ok: false, error: "Geçerli bir görev tarihi seçin.", kind: "permanent" };

  const { data, error, status } = await supabase.rpc("create_task_with_id", {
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

  if (error || !data) return sendFailure("create_with_id", error, status, "Görev kaydedilemedi.");
  await saveReminderLead(supabase, { taskId: data }, values.reminderLead);
  return { ok: true, data };
}

/** Kuyruğun tamamlama yazması: hedef durumu taşır (`set_task_completion`), tekrar gönderilmesi güvenlidir. */
export async function setTaskCompletion(
  supabase: SupabaseAppClient,
  taskId: string,
  completed: boolean,
): Promise<SendResult<void>> {
  const { error, status } = await supabase.rpc("set_task_completion", { p_task_id: taskId, p_completed: completed });

  if (error) return sendFailure("completion", error, status, "Görev güncellenemedi.");
  return { ok: true, data: undefined };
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
  await saveReminderLead(supabase, { taskId }, values.reminderLead);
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

/**
 * Aralıktaki tekrar örneklerini sunucuda üretir (idempotent; geçmişe ve bugün + 92 günden ileriye üretmez). Eklenen
 * örnek sayısını döner. Hata kullanıcıya gösterilmez: liste var olan örneklerle çalışmaya devam eder.
 */
export async function ensureRecurringTasks(
  supabase: SupabaseAppClient,
  range: TaskQueryRange,
): Promise<MutationResult<number>> {
  const { data, error } = await supabase.rpc("ensure_recurring_tasks", { p_from: range.from, p_to: range.to });
  if (error || typeof data !== "number") return mutationFailure("ensure_recurring", error, "Tekrarlar hazırlanamadı.");
  return { ok: true, data };
}

/** Tekrarı durdurur; yarından itibaren dokunulmamış örnekleri kaldırır. Kaldırılan örnek sayısını döner. */
export async function stopTaskRecurrence(
  supabase: SupabaseAppClient,
  recurrenceId: string,
): Promise<MutationResult<number>> {
  const { data, error } = await supabase.rpc("stop_task_recurrence", { p_recurrence_id: recurrenceId });
  if (error || typeof data !== "number") return mutationFailure("stop_recurrence", error, "Tekrar durdurulamadı.");
  return { ok: true, data };
}

/** Kuralı (şablon, tekrar, bitiş) günceller; bugünden itibaren dokunulmamış örnekler yeni kurala geçer. */
export async function updateTaskRecurrence(
  supabase: SupabaseAppClient,
  recurrenceId: string,
  values: TaskFormValues,
): Promise<MutationResult<void>> {
  if (!values.recurrence || !isRecurrenceRuleValid(values.recurrence)) {
    return { ok: false, error: "Geçerli bir tekrar seçin." };
  }

  const { error } = await supabase.rpc("update_task_recurrence", {
    p_recurrence_id: recurrenceId,
    p_title: values.title,
    p_description: values.description || null,
    p_category: normalizeTaskCategory(values.category),
    p_color: values.color,
    p_priority: values.priority,
    p_start_time: values.startTime || null,
    p_end_time: values.endTime || null,
    ...recurrenceParams(values.recurrence),
  });

  if (error) return mutationFailure("update_recurrence", error, "Tekrar kaydedilemedi.");
  await saveReminderLead(supabase, { recurrenceId }, values.reminderLead);
  return { ok: true, data: undefined };
}

// Bildirim zamanı (reminder_lead_minutes) kural formunda ayrıca okunur (get_task_reminder_settings); burada seçilmez.
type RecurrenceRow = Omit<Database["public"]["Tables"]["task_recurrences"]["Row"], "reminder_lead_minutes">;

/** "07:00:00" → "07:00"; boşsa "". */
function dbTimeToForm(value: string | null) {
  return value ? value.slice(0, 5) : "";
}

export function mapRecurrenceTemplate(row: RecurrenceRow): TaskRecurrenceTemplate | null {
  if (!isTaskRecurrenceKind(row.kind) || !isTaskDateKey(row.starts_on)) return null;
  const endsOn = row.ends_on ?? "";
  const rule = normalizeRecurrenceRule({
    kind: row.kind,
    weekdays: (row.weekdays ?? []).filter(isIsoWeekday),
    monthDay: row.month_day,
    endsOn: isTaskDateKey(endsOn) ? endsOn : null,
  });
  const category = normalizeTaskCategory(row.category);
  const color = TASK_COLORS.includes(row.color as TaskColor)
    ? (row.color as TaskColor)
    : (categoryDefaultColor[category] ?? "purple");
  const priority = TASK_PRIORITIES.includes(row.priority as TaskPriority) ? (row.priority as TaskPriority) : "medium";

  return {
    id: row.id,
    startsOn: row.starts_on,
    active: row.stopped_at === null,
    rule,
    values: {
      title: row.title,
      description: row.description ?? "",
      category,
      color,
      priority,
      dueDate: row.starts_on,
      startTime: dbTimeToForm(row.start_time) || "09:00",
      endTime: dbTimeToForm(row.end_time),
      hasEndTime: Boolean(row.end_time),
      recurrence: rule,
    },
  };
}

/** Kuralın şablonu (kural düzenleme formu için). RLS yalnız sahibin satırını döndürür. */
export async function fetchTaskRecurrence(
  supabase: SupabaseAppClient,
  recurrenceId: string,
): Promise<DataResult<TaskRecurrenceTemplate>> {
  const { data, error } = await supabase
    .from("task_recurrences")
    .select(
      "id, user_id, kind, weekdays, month_day, starts_on, ends_on, timezone, title, description, category, color, priority, start_time, end_time, stopped_at, created_at, updated_at",
    )
    .eq("id", recurrenceId)
    .maybeSingle();

  if (error) return { status: "error", error: getErrorMessage(error, "Tekrar bilgisi alınamadı.") };
  const template = data ? mapRecurrenceTemplate(data) : null;
  if (!template) return { status: "incomplete", reason: "Tekrar bulunamadı." };
  return { status: "ready", data: template };
}
