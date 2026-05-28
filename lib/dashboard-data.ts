import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AppTask,
  TaskColor,
  TaskFormValues,
  TaskPriority,
  TaskScope,
  TaskStatus,
  categoryDefaultColor,
  getTodayDateKey,
  sortTasksByTime,
} from "@/lib/task-data";

type SupabaseAnyClient = SupabaseClient;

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
  created_at: string;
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

export type DashboardProfile = {
  displayName: string;
  email: string;
  avatarUrl: string | null;
  initials: string;
  totalXp: number;
  currentRank: number;
  rankName: string;
  currentRankMinXp: number;
  nextRankMinXp: number | null;
};

export type ReportsData = {
  completionRate: number;
  averageDailyScore: number;
  totalXp: number;
  completedThisWeek: number;
  previousWeekCompleted: number;
  xpThisWeek: number;
  previousWeekXp: number;
  productiveDays: { day: string; count: number }[];
  taskChartData: { day: string; value: number }[];
  xpChartData: { day: string; value: number }[];
  insights: string[];
};

export type StreakData = {
  currentStreak: number;
  bestStreak: number;
  days: { label: string; state: "done" | "partial" | "missed"; today: boolean }[];
  totalXp: number;
  currentRank: number;
  nextRank: number;
  rankProgress: number;
  xpRemaining: number;
};

export type Suggestion = {
  title: string;
  description: string;
  checks: string[];
  accent: "purple" | "green" | "orange";
};

export const defaultTaskLabels = [
  { name: "İş", color: "blue" },
  { name: "Kişisel", color: "purple" },
  { name: "Sağlık", color: "green" },
  { name: "Öğrenme", color: "purple" },
  { name: "Ev", color: "pink" },
  { name: "Sosyal", color: "orange" },
] satisfies { name: string; color: TaskColor }[];

const days = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const dayNames = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const fallbackProfile: DashboardProfile = {
  displayName: "Kullanıcı",
  email: "",
  avatarUrl: null,
  initials: "K",
  totalXp: 0,
  currentRank: 1,
  rankName: "Rank 1",
  currentRankMinXp: 0,
  nextRankMinXp: 100,
};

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

function getInitials(name: string, email: string) {
  const source = name && name !== "Kullanıcı" ? name : email.split("@")[0] || "K";
  return source
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase("tr-TR"))
    .join("") || "K";
}

function getAuthDisplayName(metadata: Record<string, unknown> | undefined) {
  const candidates = [
    metadata?.display_name,
    metadata?.full_name,
    metadata?.name,
  ];

  return candidates.find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim();
}

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function dateKeyFromDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function weekStart(date = new Date()) {
  const start = new Date(date);
  const day = start.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() + mondayOffset);
  return start;
}

function mapTasks(tasks: TaskRow[], labels: TaskLabelRow[], links: TaskLabelLinkRow[]): AppTask[] {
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

export async function fetchDashboardProfile(supabase: SupabaseAnyClient): Promise<DashboardProfile> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) return fallbackProfile;

  const [{ data: profile }, { data: ranks }] = await Promise.all([
    supabase.from("profiles").select("display_name,avatar_url,total_xp,current_rank_id").eq("id", user.id).maybeSingle(),
    supabase.from("ranks").select("id,name,level,min_xp").order("min_xp", { ascending: true }),
  ]);

  const totalXp = Number(profile?.total_xp ?? 0);
  const sortedRanks = (ranks ?? []) as { id: string; name: string; level: number; min_xp: number }[];
  const currentRank =
    sortedRanks.filter((rank) => rank.min_xp <= totalXp).sort((a, b) => b.min_xp - a.min_xp)[0] ?? sortedRanks[0];
  const nextRank = sortedRanks.find((rank) => rank.min_xp > totalXp) ?? null;
  const authDisplayName = getAuthDisplayName(user.user_metadata);
  const displayName = profile?.display_name || authDisplayName || user.email?.split("@")[0] || "Kullanıcı";
  const email = user.email ?? "";

  if (!profile?.display_name && authDisplayName) {
    // Eski kullanıcılarda profil adı boş kalmış olabilir; auth metadata ile sessizce tamamlıyoruz.
    await supabase.from("profiles").update({ display_name: authDisplayName }).eq("id", user.id);
  }

  return {
    displayName,
    email,
    avatarUrl: profile?.avatar_url ?? null,
    initials: getInitials(displayName, email),
    totalXp,
    currentRank: currentRank?.level ?? 1,
    rankName: currentRank?.name ?? "Rank 1",
    currentRankMinXp: currentRank?.min_xp ?? 0,
    nextRankMinXp: nextRank?.min_xp ?? null,
  };
}

export function buildReportsData(tasks: AppTask[]): ReportsData {
  const start = weekStart();
  const previousStart = addDays(start, -7);
  const today = new Date();
  const currentWeekKeys = Array.from({ length: 7 }, (_, index) => dateKeyFromDate(addDays(start, index)));
  const previousWeekKeys = Array.from({ length: 7 }, (_, index) => dateKeyFromDate(addDays(previousStart, index)));
  const completedTasks = tasks.filter((task) => task.status === "done");
  const currentWeekTasks = tasks.filter((task) => currentWeekKeys.includes(task.dueDate));
  const currentWeekCompleted = completedTasks.filter((task) => currentWeekKeys.includes(task.dueDate));
  const previousWeekCompleted = completedTasks.filter((task) => previousWeekKeys.includes(task.dueDate));
  const xpThisWeek = currentWeekCompleted.reduce((total, task) => total + (task.priority === "urgent" ? 30 : task.priority === "high" ? 20 : 10), 0);
  const previousWeekXp = previousWeekCompleted.reduce((total, task) => total + (task.priority === "urgent" ? 30 : task.priority === "high" ? 20 : 10), 0);

  const taskChartData = currentWeekKeys.map((key, index) => ({
    day: days[index],
    value: currentWeekCompleted.filter((task) => task.dueDate === key).length,
  }));
  const xpChartData = currentWeekKeys.map((key, index) => ({
    day: days[index],
    value: currentWeekCompleted
      .filter((task) => task.dueDate === key)
      .reduce((total, task) => total + (task.priority === "urgent" ? 30 : task.priority === "high" ? 20 : 10), 0),
  }));
  const productiveDays = currentWeekKeys
    .map((key) => {
      const date = new Date(`${key}T12:00:00+03:00`);
      return {
        day: dayNames[date.getDay()],
        count: currentWeekCompleted.filter((task) => task.dueDate === key).length,
      };
    })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const completionRate = currentWeekTasks.length ? Math.round((currentWeekCompleted.length / currentWeekTasks.length) * 100) : 0;
  const averageDailyScore = Math.round((completionRate * 0.7) + (Math.min(currentWeekCompleted.length, 7) / 7) * 30);
  const bestDay = productiveDays[0]?.day;

  return {
    completionRate,
    averageDailyScore,
    totalXp: completedTasks.reduce((total, task) => total + (task.priority === "urgent" ? 30 : task.priority === "high" ? 20 : 10), 0),
    completedThisWeek: currentWeekCompleted.length,
    previousWeekCompleted: previousWeekCompleted.length,
    xpThisWeek,
    previousWeekXp,
    productiveDays,
    taskChartData,
    xpChartData,
    insights: [
      bestDay ? `${bestDay} bu haftanın en üretken günü.` : "Henüz üretken gün verisi oluşmadı.",
      completionRate >= 70 ? "Haftalık tamamlama ritmin güçlü." : "Haftalık ritmi güçlendirmek için bugüne küçük bir görev ekle.",
      currentWeekCompleted.length > 0 ? `${currentWeekCompleted.length} görev bu hafta tamamlandı.` : "İlk tamamlanan görev raporları başlatacak.",
      today.getDay() === 0 || today.getDay() === 6 ? "Hafta sonu hafif görevler daha sürdürülebilir olabilir." : "Yoğun günleri tek büyük hedefle sadeleştirmek iyi çalışır.",
    ],
  };
}

export function buildStreakData(tasks: AppTask[], profile: DashboardProfile): StreakData {
  const completedDateKeys = new Set(tasks.filter((task) => task.status === "done").map((task) => task.dueDate));
  let currentStreak = 0;
  let cursor = new Date();

  while (completedDateKeys.has(dateKeyFromDate(cursor))) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  let bestStreak = 0;
  let running = 0;
  Array.from(completedDateKeys)
    .sort()
    .forEach((dateKey, index, sorted) => {
      const previous = sorted[index - 1];
      const consecutive = previous ? dateKeyFromDate(addDays(new Date(`${previous}T12:00:00+03:00`), 1)) === dateKey : false;
      running = consecutive ? running + 1 : 1;
      bestStreak = Math.max(bestStreak, running);
    });

  const nextRank = profile.nextRankMinXp ? profile.currentRank + 1 : profile.currentRank;
  const span = profile.nextRankMinXp ? profile.nextRankMinXp - profile.currentRankMinXp : 1;
  const rankProgress = profile.nextRankMinXp
    ? Math.min(100, Math.round(((profile.totalXp - profile.currentRankMinXp) / span) * 100))
    : 100;

  return {
    currentStreak,
    bestStreak,
    days: Array.from({ length: 10 }, (_, index) => {
      const date = addDays(new Date(), index - 9);
      const key = dateKeyFromDate(date);
      const done = completedDateKeys.has(key);

      return {
        label: new Intl.DateTimeFormat("tr-TR", {
          weekday: "short",
          day: "numeric",
          month: "short",
        }).format(date),
        state: done ? "done" : "missed",
        today: key === getTodayDateKey(),
      };
    }),
    totalXp: profile.totalXp,
    currentRank: profile.currentRank,
    nextRank,
    rankProgress,
    xpRemaining: profile.nextRankMinXp ? Math.max(profile.nextRankMinXp - profile.totalXp, 0) : 0,
  };
}

export function buildSuggestions(tasks: AppTask[]): Suggestion[] {
  const todayKey = getTodayDateKey();
  const todayTasks = tasks.filter((task) => task.dueDate === todayKey);
  const openTasks = todayTasks.filter((task) => task.status !== "done");
  const completedToday = todayTasks.length - openTasks.length;
  const suggestions: Suggestion[] = [];

  if (openTasks.length >= 4) {
    suggestions.push({
      title: "Bugünü sadeleştir",
      description: "Bugünkü açık görev sayısı yüksek. En düşük öncelikli işi başka bir güne taşı.",
      checks: ["Önceliği düşük görevleri ayır", "Bugün için 1 ana hedef bırak"],
      accent: "purple",
    });
  }

  if (completedToday === 0) {
    suggestions.push({
      title: "Seriyi başlat",
      description: "Bugün henüz tamamlanan görev yok. Küçük bir görevi bitirmek ritmi başlatır.",
      checks: ["10 dakikalık bir görev seç", "Tamamlayınca raporların güncellenecek"],
      accent: "green",
    });
  }

  if (tasks.some((task) => task.category === "Sağlık") === false) {
    suggestions.push({
      title: "Enerji molası ekle",
      description: "Planında sağlık veya mola etiketi görünmüyor. Kısa bir yenilenme bloğu eklemek iyi olur.",
      checks: ["2 dakikalık nefes veya kısa yürüyüş ekle", "Yoğun günleri daha sürdürülebilir yap"],
      accent: "orange",
    });
  }

  if (suggestions.length === 0) {
    suggestions.push({
      title: "Ritmini koru",
      description: "Bugünün akışı dengeli görünüyor. Sıradaki açık görevi tamamlayarak ilerlemeyi sürdür.",
      checks: ["Açık görevlerden birini seç", "Günü tek küçük adımla kapat"],
      accent: "purple",
    });
  }

  return suggestions.slice(0, 3);
}
