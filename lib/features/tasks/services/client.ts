import type { SupabaseClient } from "@supabase/supabase-js";
import { defaultTaskLabels, mapTasks, type TaskLabelLinkRow, type TaskLabelRow, type TaskRow } from "@/lib/features/tasks/mappers";
import type { AppTask, TaskFormValues } from "@/lib/features/tasks/types";

type SupabaseAnyClient = SupabaseClient;

async function getUserId(supabase: SupabaseAnyClient) {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    throw new Error("Oturum bulunamadı.");
  }

  return user.id;
}

export async function ensureDefaultTaskLabels(supabase: SupabaseAnyClient) {
  const userId = await getUserId(supabase);
  const { data: labels, error } = await supabase.from("task_labels").select("id,name,color").order("name");

  if (error) throw error;

  const existingNames = new Set((labels ?? []).map((label: TaskLabelRow) => label.name));
  const missing = defaultTaskLabels.filter((label) => !existingNames.has(label.name));

  if (missing.length > 0) {
    const { error: insertError } = await supabase
      .from("task_labels")
      .insert(missing.map((label) => ({ user_id: userId, name: label.name, color: label.color })));

    if (insertError) throw insertError;
  }
}

export async function fetchTaskBundle(supabase: SupabaseAnyClient) {
  await ensureDefaultTaskLabels(supabase);

  const [tasksResult, labelsResult, linksResult] = await Promise.all([
    supabase
      .from("tasks")
      .select("id,title,description,status,priority,due_date,start_time,end_time,completed_at,created_at,xp_reward")
      .order("due_date", { ascending: true })
      .order("start_time", { ascending: true }),
    supabase.from("task_labels").select("id,name,color").order("name", { ascending: true }),
    supabase.from("task_label_links").select("task_id,label_id"),
  ]);

  if (tasksResult.error) throw tasksResult.error;
  if (labelsResult.error) throw labelsResult.error;
  if (linksResult.error) throw linksResult.error;

  return {
    tasks: mapTasks(
      (tasksResult.data ?? []) as TaskRow[],
      (labelsResult.data ?? []) as TaskLabelRow[],
      (linksResult.data ?? []) as TaskLabelLinkRow[],
    ),
    labels: (labelsResult.data ?? []) as TaskLabelRow[],
  };
}

export async function createTask(supabase: SupabaseAnyClient, values: TaskFormValues) {
  // Görev + etiket aynı DB transaction'ında yazılıyor; tarayıcıda yarım kayıt bırakmıyoruz.
  const { data, error } = await supabase.rpc("create_task_with_label", {
    p_title: values.title,
    p_description: values.description || null,
    p_category: values.category,
    p_color: values.color,
    p_priority: values.priority,
    p_due_date: values.dueDate,
    p_start_time: values.startTime || null,
    p_end_time: values.endTime || null,
  });

  if (error) throw error;
  return data as string;
}

export async function updateTask(supabase: SupabaseAnyClient, taskId: string, values: TaskFormValues) {
  const { error } = await supabase.rpc("update_task_with_label", {
    p_task_id: taskId,
    p_title: values.title,
    p_description: values.description || null,
    p_category: values.category,
    p_color: values.color,
    p_priority: values.priority,
    p_due_date: values.dueDate,
    p_start_time: values.startTime || null,
    p_end_time: values.endTime || null,
  });

  if (error) throw error;
}

export async function toggleTaskStatus(supabase: SupabaseAnyClient, task: AppTask) {
  // Tamamlama işlemi XP, rank ve streak güncellemesini de DB tarafında tek seferde yapıyor.
  const { error } = await supabase.rpc("set_task_completion", {
    p_task_id: task.id,
    p_completed: task.status !== "done",
  });

  if (error) throw error;
}

export async function deleteTask(supabase: SupabaseAnyClient, taskId: string) {
  const { error } = await supabase.rpc("delete_task_with_progress", {
    p_task_id: taskId,
  });

  if (error) throw error;
}
