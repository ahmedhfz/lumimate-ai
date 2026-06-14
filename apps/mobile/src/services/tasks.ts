import { supabase } from "../lib/supabase";
import { formatDbTime, getIstanbulDateKey } from "../lib/date";

export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type TaskStatus = "todo" | "in_progress" | "done";
export type TaskColor = "purple" | "blue" | "green" | "orange" | "pink" | "slate";

export type MobileTask = {
  id: string;
  title: string;
  description: string;
  category: string;
  color: TaskColor;
  priority: TaskPriority;
  dueDate: string;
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

type TaskRow = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  start_time: string | null;
  end_time: string | null;
  completed_at: string | null;
  xp_reward: number;
};

type TaskLabelRow = {
  id: string;
  name: string;
  color: string | null;
};

type TaskLabelLinkRow = {
  task_id: string;
  label_id: string;
};

const allowedPriorities: readonly TaskPriority[] = ["low", "medium", "high", "urgent"];
const allowedColors: readonly TaskColor[] = ["purple", "blue", "green", "orange", "pink", "slate"];

function cleanPriority(value: string): TaskPriority {
  return allowedPriorities.includes(value as TaskPriority) ? (value as TaskPriority) : "medium";
}

function cleanColor(value: string | null | undefined): TaskColor {
  return allowedColors.includes(value as TaskColor) ? (value as TaskColor) : "purple";
}

function cleanStatus(value: string): TaskStatus {
  return value === "done" || value === "in_progress" ? value : "todo";
}

function mapTasks(tasks: TaskRow[], labels: TaskLabelRow[], links: TaskLabelLinkRow[]) {
  const labelById = new Map(labels.map((label) => [label.id, label]));
  const labelByTaskId = new Map<string, TaskLabelRow>();

  links.forEach((link) => {
    const label = labelById.get(link.label_id);
    if (label && !labelByTaskId.has(link.task_id)) {
      labelByTaskId.set(link.task_id, label);
    }
  });

  return tasks
    .map((task): MobileTask => {
      const label = labelByTaskId.get(task.id);

      return {
        id: task.id,
        title: task.title,
        description: task.description ?? "",
        category: label?.name ?? "Is",
        color: cleanColor(label?.color),
        priority: cleanPriority(task.priority),
        dueDate: task.due_date ?? getIstanbulDateKey(),
        startTime: formatDbTime(task.start_time, "09:00"),
        endTime: formatDbTime(task.end_time, "10:00"),
        status: cleanStatus(task.status),
        completedAt: task.completed_at ?? undefined,
        xpReward: task.xp_reward,
      };
    })
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

export function createDefaultTaskInput(dateKey = getIstanbulDateKey()): TaskFormInput {
  return {
    title: "",
    description: "",
    category: "Is",
    color: "purple",
    priority: "medium",
    dueDate: dateKey,
    startTime: "09:00",
    endTime: "10:00",
  };
}

export async function fetchTodayTasks(dateKey = getIstanbulDateKey()) {
  const { data: tasks, error: tasksError } = await supabase
    .from("tasks")
    .select("id,title,description,status,priority,due_date,start_time,end_time,completed_at,xp_reward")
    .eq("due_date", dateKey)
    .order("start_time", { ascending: true });

  if (tasksError) throw tasksError;

  const taskRows = (tasks ?? []) as TaskRow[];
  const taskIds = taskRows.map((task) => task.id);

  if (taskIds.length === 0) {
    return [];
  }

  const { data: links, error: linksError } = await supabase
    .from("task_label_links")
    .select("task_id,label_id")
    .in("task_id", taskIds);

  if (linksError) throw linksError;

  const labelIds = [...new Set(((links ?? []) as TaskLabelLinkRow[]).map((link) => link.label_id))];
  const labels =
    labelIds.length > 0
      ? await supabase.from("task_labels").select("id,name,color").in("id", labelIds)
      : { data: [], error: null };

  if (labels.error) throw labels.error;

  return mapTasks(taskRows, (labels.data ?? []) as TaskLabelRow[], (links ?? []) as TaskLabelLinkRow[]);
}

export async function createTask(input: TaskFormInput) {
  const { data, error } = await supabase.rpc("create_task_with_label", {
    p_title: input.title.trim(),
    p_description: input.description.trim() || null,
    p_category: input.category.trim() || "Is",
    p_color: input.color,
    p_priority: input.priority,
    p_due_date: input.dueDate,
    p_start_time: input.startTime || null,
    p_end_time: input.endTime || null,
  });

  if (error) throw error;
  return data as string;
}

export async function updateTask(taskId: string, input: TaskFormInput) {
  const { error } = await supabase.rpc("update_task_with_label", {
    p_task_id: taskId,
    p_title: input.title.trim(),
    p_description: input.description.trim() || null,
    p_category: input.category.trim() || "Is",
    p_color: input.color,
    p_priority: input.priority,
    p_due_date: input.dueDate,
    p_start_time: input.startTime || null,
    p_end_time: input.endTime || null,
  });

  if (error) throw error;
}

export async function setTaskCompletion(taskId: string, completed: boolean) {
  const { error } = await supabase.rpc("set_task_completion", {
    p_task_id: taskId,
    p_completed: completed,
  });

  if (error) throw error;
}

export async function deleteTask(taskId: string) {
  const { error } = await supabase.rpc("delete_task_with_progress", {
    p_task_id: taskId,
  });

  if (error) throw error;
}
