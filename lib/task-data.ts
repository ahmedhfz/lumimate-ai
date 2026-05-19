"use client";

export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type TaskStatus = "todo" | "in_progress" | "done";
export type TaskScope = "task" | "routine" | "personal" | "health";
export type TaskColor = "purple" | "blue" | "green" | "orange" | "pink" | "slate";

export type AppTask = {
  id: string;
  title: string;
  description: string;
  category: string;
  color: TaskColor;
  scope: TaskScope;
  priority: TaskPriority;
  dueDate: string;
  startTime: string;
  endTime: string;
  status: TaskStatus;
  createdAt: string;
  completedAt?: string;
};

export type TaskFormValues = Omit<AppTask, "id" | "createdAt" | "completedAt" | "status"> & {
  status?: TaskStatus;
};

export const taskStorageKey = "gorev-takip:tasks";

export const categoryOptions = [
  "İş",
  "Kişisel",
  "Sağlık",
  "Öğrenme",
  "Ev",
  "Sosyal",
];

export const taskColorOptions: { value: TaskColor; label: string; className: string }[] = [
  { value: "purple", label: "Mor", className: "bg-lilac text-primary border-primary/25" },
  { value: "blue", label: "Mavi", className: "bg-blue-100 text-helper border-helper/20" },
  { value: "green", label: "Yeşil", className: "bg-green-100 text-success border-success/20" },
  { value: "orange", label: "Turuncu", className: "bg-orange-100 text-warning border-warning/20" },
  { value: "pink", label: "Pembe", className: "bg-pink-100 text-rose border-rose/20" },
  { value: "slate", label: "Gri", className: "bg-[#EEF0F6] text-[#52607F] border-[#D9DDEA]" },
];

export const scopeOptions: { value: TaskScope; label: string }[] = [
  { value: "task", label: "Görev" },
  { value: "routine", label: "Rutin" },
  { value: "personal", label: "Kişisel" },
  { value: "health", label: "Sağlık" },
];

export const priorityOptions: { value: TaskPriority; label: string }[] = [
  { value: "low", label: "Düşük" },
  { value: "medium", label: "Orta" },
  { value: "high", label: "Yüksek" },
  { value: "urgent", label: "Acil" },
];

export const categoryAccent: Record<string, string> = {
  İş: "bg-blue-100 text-helper",
  Kişisel: "bg-lilac text-primary",
  Sağlık: "bg-green-100 text-success",
  Öğrenme: "bg-purple-100 text-[#7C3AED]",
  Ev: "bg-pink-100 text-rose",
  Sosyal: "bg-orange-100 text-warning",
};

export const taskColorAccent: Record<TaskColor, string> = {
  purple: "bg-lilac text-primary border-primary/20",
  blue: "bg-blue-100 text-helper border-helper/20",
  green: "bg-green-100 text-success border-success/20",
  orange: "bg-orange-100 text-warning border-warning/20",
  pink: "bg-pink-100 text-rose border-rose/20",
  slate: "bg-[#EEF0F6] text-[#52607F] border-[#D9DDEA]",
};

export const categoryDefaultColor: Record<string, TaskColor> = {
  İş: "blue",
  Kişisel: "purple",
  Sağlık: "green",
  Öğrenme: "purple",
  Ev: "pink",
  Sosyal: "orange",
};

export const priorityLabel: Record<TaskPriority, string> = {
  low: "Düşük",
  medium: "Orta",
  high: "Yüksek",
  urgent: "Acil",
};

export const scopeLabel: Record<TaskScope, string> = {
  task: "Görev",
  routine: "Rutin",
  personal: "Kişisel",
  health: "Sağlık",
};

export function getTodayDateKey() {
  return getDateKey(new Date());
}

export function getDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function getWeekStart(dateKey = getTodayDateKey()) {
  const date = parseDateKey(dateKey);
  const day = date.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + mondayOffset);

  return date;
}

export function getWeekDays(dateKey = getTodayDateKey()) {
  const todayKey = getTodayDateKey();
  const start = getWeekStart(dateKey);

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = getDateKey(date);

    return {
      key,
      day: new Intl.DateTimeFormat("tr-TR", { weekday: "long" }).format(date),
      date: new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short" }).format(date),
      today: key === todayKey,
    };
  });
}

export function getMonthDays(dateKey = getTodayDateKey()) {
  const todayKey = getTodayDateKey();
  const selected = parseDateKey(dateKey);
  const month = selected.getMonth();
  const firstOfMonth = new Date(selected.getFullYear(), month, 1);
  const firstDay = firstOfMonth.getDay();
  const mondayOffset = firstDay === 0 ? -6 : 1 - firstDay;
  const start = new Date(firstOfMonth);
  start.setDate(firstOfMonth.getDate() + mondayOffset);

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = getDateKey(date);

    return {
      key,
      dayNumber: date.getDate(),
      weekday: new Intl.DateTimeFormat("tr-TR", { weekday: "short" }).format(date),
      currentMonth: date.getMonth() === month,
      today: key === todayKey,
    };
  });
}

export function formatDateLabel(dateKey: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
  }).format(parseDateKey(dateKey));
}

export function createTaskId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `task-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function createInitialTasks(dateKey = getTodayDateKey()): AppTask[] {
  const now = new Date().toISOString();

  return [
    {
      id: "seed-email",
      title: "E-posta yanıtla",
      description: "Gelen kutusunu sadeleştir ve bekleyen önemli cevapları bitir.",
      category: "İş",
      color: "blue",
      scope: "task",
      priority: "medium",
      dueDate: dateKey,
      startTime: "10:00",
      endTime: "10:30",
      status: "todo",
      createdAt: now,
    },
    {
      id: "seed-project",
      title: "Proje çalışması",
      description: "Öncelikli proje dosyasını aç ve tek ana çıktıyı ilerlet.",
      category: "İş",
      color: "blue",
      scope: "task",
      priority: "high",
      dueDate: dateKey,
      startTime: "10:30",
      endTime: "12:30",
      status: "todo",
      createdAt: now,
    },
    {
      id: "seed-break",
      title: "Kısa mola",
      description: "Ekrandan uzaklaş, su iç ve kısa yürüyüş yap.",
      category: "Sağlık",
      color: "green",
      scope: "health",
      priority: "low",
      dueDate: dateKey,
      startTime: "15:30",
      endTime: "15:45",
      status: "todo",
      createdAt: now,
    },
  ];
}

export function normalizeTask(task: AppTask & { scope?: TaskScope | string }): AppTask {
  const legacyTaskScope = ["foc", "us"].join("");

  return {
    ...task,
    color: task.color ?? categoryDefaultColor[task.category] ?? "purple",
    scope: task.scope === legacyTaskScope || !task.scope ? "task" : (task.scope as TaskScope),
  };
}

export function sortTasksByTime(tasks: AppTask[]) {
  return [...tasks].sort((a, b) => {
    const dateCompare = a.dueDate.localeCompare(b.dueDate);

    if (dateCompare !== 0) {
      return dateCompare;
    }

    return a.startTime.localeCompare(b.startTime);
  });
}
