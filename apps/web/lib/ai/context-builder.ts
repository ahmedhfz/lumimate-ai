import type { SupabaseClient } from "@supabase/supabase-js";
import { TASK_TIME_ZONE, isTaskDateKey, type TaskDateKey } from "@lumimate/shared";
import { pickBestDay } from "@/lib/features/analytics/best-day";
import { addDaysToDateKey, getDateKey, getTodayDateKey } from "@/lib/features/date/today-key";
import { buildPreferenceContext, mapPreferenceRow } from "@/lib/onboarding/preferences";
import { isGoogleCalendarEnabled } from "@/lib/integrations/google-calendar/config";
import {
  canUseGoogleAccount,
  listGoogleCalendarAccounts,
  type GoogleCalendarDb,
} from "@/lib/integrations/google-calendar/store";
import type { ActionStatus } from "@/lib/ai/tools/action-view";
import { parseToolCallRow, toActionView } from "@/lib/ai/tools/actions-store";
import { toModelAccounts, type GoogleAccountsSnapshot, type ModelGoogleAccount } from "@/lib/ai/tools/google-accounts";
import { aliasFor, createRefTable, type RefTable } from "@/lib/ai/tools/refs";
import { clockFromTimestamp } from "@/lib/ai/tools/task-format";

export type RiskLevel = "low" | "medium" | "high";
export type CompletionTrend =
  | "unknown"
  | "stable"
  | "low_activity"
  | "improving"
  | "declining"
  | "insufficient_data";

type WeeklyTrendDirection = "improving" | "stable" | "declining" | "insufficient_data";

export type BuildUserAIContextParams = {
  supabase: SupabaseClient;
  userId: string;
  date?: string;
  /**
   * Turun takma ad tablosu (`turn.refs`). Verilirse `today.tasks` görevleri takma kimlikle (`t1`) listeler; araçlar aynı
   * görevi aynı turda aynı adla görür. Gerçek kimlik modele gitmez.
   */
  refs?: RefTable;
  /** Turun başladığı an (`clock`); verilmezse şimdi. */
  now?: Date;
  /** Takvim durum satırı; verilmezse özellik bayrağından (`isGoogleCalendarEnabled`) okunur. */
  calendarEnabled?: boolean;
  /**
   * Turun Google hesapları (sohbet route'u araçların tur okumasını verir: `googleAccountsSnapshot(ctx)`). Verilirse
   * hesaplar burada ayrıca okunmaz ve `calendarEnabled` yok sayılır; turda hesap listesi bir kez okunur.
   */
  googleAccounts?: () => Promise<GoogleAccountsSnapshot>;
};

/** `today.tasks` satırı: takma kimlik, başlık, durum (todo | in_progress | done), saat ("10:00" ya da "10:00-11:00"). */
export type TodayTaskContext = {
  ref: string;
  title: string;
  status: string;
  time: string | null;
  priority: string | null;
};

export type UserAIContext = {
  date: string;
  /** İstanbul saatine göre şimdi: göreli tarihler ("yarın", "cuma") buradan çözülür. */
  clock: {
    today: string;
    weekday: string;
    time: string;
    timeZone: string;
  };
  today: {
    totalTasks: number;
    completedTasks: number;
    pendingTasks: number;
    completionRate: number;
    criticalPendingTasks: string[];
    nextRecommendedFocus: string | null;
    /** Yalnız `refs` verildiğinde. */
    tasks?: TodayTaskContext[];
  };
  weeklyTrend: {
    daysAnalyzed: number;
    daysWithTasks: number;
    averageCompletionRate: number;
    completedTasks: number;
    totalTasks: number;
    lowActivityDays: number;
    /**
     * En verimli gün: en çok görev tamamlanan gün, yalnız açık ara öndeyse (pickBestDay; İlerleme ve haftalık
     * değerlendirmeyle aynı kural). Eşitlikte, tek aktif günde ya da bir görevlik farkta null: bağlam bir gün iddia etmez.
     */
    bestDay: {
      date: string;
      completedTasks: number;
      completionRate: number;
    } | null;
    worstDay: {
      date: string;
      completionRate: number;
    } | null;
    trend: WeeklyTrendDirection;
  };
  habits: {
    activeHabits: string[];
    weakHabits: string[];
  };
  goals: {
    activeGoals: string[];
    nearestDeadlines: string[];
  };
  gamification: {
    xp: number | null;
    rankLevel: number | null;
    rankName: string | null;
    taskStreak: number | null;
  };
  preferences: ReturnType<typeof buildPreferenceContext>;
  /**
   * Google hesapları (takvim özelliği açıkken): bağlı değilse kısa not; bağlıysa hesaplar (takma ad, e-posta, varsayılan
   * mı, yenilenmeli mi, Google Görevler izni) ve not. Özellik kapalıysa ya da okunamadıysa alan yok. E-postalar modele
   * gider (kullanıcı kararı 2026-11-23: hesapları ayırt edebilsin); takvim/görev içeriği burada yoktur.
   */
  calendar?: {
    /** connected: en az bir hesap kullanılabilir; needs_reauth: hesapların hepsi yeniden bağlanmalı. */
    status: "not_connected" | "needs_reauth" | "connected";
    accounts?: ModelGoogleAccount[];
    note: string;
  };
  behavioralSignals: {
    riskLevel: RiskLevel;
    completionTrend: CompletionTrend;
    suggestionFocus: string;
  };
  unavailableSections: string[];
  contextMeta: {
    taskCount: number;
    habitCount: number;
    goalCount: number;
    criticalTaskCount: number;
    weakHabitCount: number;
    nearestDeadlineCount: number;
    unavailableSectionCount: number;
    hasEnoughSignal: boolean;
  };
};

type ContextFetchParams = {
  supabase: SupabaseClient;
  userId: string;
  date: string;
  unavailableSections: string[];
  refs?: RefTable;
};

type TaskContextRow = {
  id: string | null;
  title: string | null;
  status: string | null;
  priority: string | null;
  start_time: string | null;
  end_time: string | null;
};

type WeeklyTaskContextRow = {
  due_date: string | null;
  status: string | null;
};

type HabitContextRow = {
  id: string | null;
  title: string | null;
};

type HabitLogContextRow = {
  habit_id: string | null;
  status: string | null;
};

type GoalContextRow = {
  title: string | null;
  status: string | null;
  target_date: string | null;
};

type ProfileContextRow = {
  total_xp: number | null;
  current_rank_id: string | null;
};

type RankContextRow = {
  level: number | null;
  name: string | null;
};

type AnalyticsStreakRow = {
  current_streak: number | null;
};

type PreferenceContextRow = {
  ai_tone: string | null;
  support_style: string | null;
  planning_style: string | null;
  motivation_driver: string | null;
  proactivity_level: string | null;
  main_struggle: string | null;
};

type DailyTaskStats = {
  date: string;
  totalTasks: number;
  completedTasks: number;
  completionRate: number;
};

const TASK_TITLE_LIMIT = 120;
/** `today.tasks` üst sınırı: yoğun günde bile bağlam küçük kalsın. */
const TODAY_TASK_LIST_LIMIT = 25;
const HABIT_TITLE_LIMIT = 80;
const GOAL_TITLE_LIMIT = 120;
const WEEKLY_TREND_DAYS = 7;
const ACTIVE_TASK_STATUSES = new Set(["todo", "in_progress", "done"]);
const PENDING_TASK_STATUSES = new Set(["todo", "in_progress"]);
const PRIORITY_WEIGHT: Record<string, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export async function buildUserAIContext(params: BuildUserAIContextParams): Promise<UserAIContext> {
  const date = normalizeDateKey(params.date);
  const clock = buildClock(params.now ?? new Date());
  const unavailableSections: string[] = [];
  const baseParams = {
    supabase: params.supabase,
    userId: params.userId,
    date,
    unavailableSections,
    refs: params.refs,
  };

  try {
    // Bölümler paralel okunur; her alt builder hata durumunda kendi fallback'ini üretir.
    const [today, weeklyTrend, habits, goals, gamification, preferences, calendar] = await Promise.all([
      getTodayTaskContext(baseParams),
      getWeeklyTaskTrend(baseParams),
      getHabitContext(baseParams),
      getGoalContext(baseParams),
      getGamificationContext(baseParams),
      getPreferenceContext(baseParams),
      getCalendarContext(
        baseParams,
        params.googleAccounts ?? (() => readGoogleAccounts(params.supabase, params.calendarEnabled ?? isGoogleCalendarEnabled())),
      ),
    ]);
    const contextBase = {
      date,
      clock,
      today,
      weeklyTrend,
      habits,
      goals,
      gamification,
      preferences,
      ...(calendar ? { calendar } : {}),
      behavioralSignals: buildBehavioralSignals(today, weeklyTrend),
      unavailableSections,
    };

    return {
      ...contextBase,
      contextMeta: buildContextMeta(contextBase),
    };
  } catch {
    // Üst seviye fallback, route'un 500'e düşmesini değil sınırlı context ile cevap vermesini sağlar.
    addUnavailableSection(unavailableSections, "tasks_context_unavailable");
    addUnavailableSection(unavailableSections, "weekly_trend_unavailable");
    addUnavailableSection(unavailableSections, "habits_context_unavailable");
    addUnavailableSection(unavailableSections, "goals_context_unavailable");
    addUnavailableSection(unavailableSections, "gamification_context_unavailable");

    const today = createEmptyTodayContext();
    const weeklyTrend = createEmptyWeeklyTrendContext();
    const contextBase = {
      date,
      clock,
      today,
      weeklyTrend,
      habits: createEmptyHabitContext(),
      goals: createEmptyGoalContext(),
      gamification: createEmptyGamificationContext(),
      preferences: null,
      behavioralSignals: buildBehavioralSignals(today, weeklyTrend),
      unavailableSections,
    };

    return {
      ...contextBase,
      contextMeta: buildContextMeta(contextBase),
    };
  }
}

async function getTodayTaskContext(params: ContextFetchParams): Promise<UserAIContext["today"]> {
  // Today context yalnızca bugünkü task sinyalini taşır; geçmiş analiz weekly builder'a bırakılır.
  const { data, error } = await params.supabase
    .from("tasks")
    .select("id,title,status,priority,start_time,end_time")
    .eq("user_id", params.userId)
    .eq("due_date", params.date)
    .neq("status", "archived");

  if (error) {
    addUnavailableSection(params.unavailableSections, "tasks_context_unavailable");
    return createEmptyTodayContext(params.refs ? [] : undefined);
  }

  const tasks = ((data ?? []) as TaskContextRow[]).filter((task) => isActiveTaskStatus(task.status));
  const completedTasks = tasks.filter((task) => task.status === "done").length;
  const pendingTaskRows = tasks.filter((task) => PENDING_TASK_STATUSES.has(safeText(task.status, 30)));
  const completionRate = tasks.length > 0 ? Math.round((completedTasks / tasks.length) * 100) : 0;
  const criticalPendingTasks = limitList(
    pendingTaskRows
      .slice()
      .sort((left, right) => getPriorityWeight(right.priority) - getPriorityWeight(left.priority))
      .map((task) => safeText(task.title, TASK_TITLE_LIMIT))
      .filter(Boolean),
    5,
  );

  return {
    totalTasks: tasks.length,
    completedTasks,
    pendingTasks: pendingTaskRows.length,
    completionRate,
    criticalPendingTasks,
    nextRecommendedFocus: criticalPendingTasks[0] ?? null,
    ...(params.refs ? { tasks: buildTodayTaskList(tasks, params.refs) } : {}),
  };
}

/**
 * Bugünkü görevler takma kimlikle. Sıra deterministiktir (saat, öncelik, başlık): takma adlar her turda aynı sırayla
 * dağıtılır. Kimliği olmayan satır atlanır (takma ad gerçek bir kayda bağlanmalı).
 */
function buildTodayTaskList(tasks: TaskContextRow[], refs: RefTable): TodayTaskContext[] {
  return tasks
    .filter((task) => typeof task.id === "string" && task.id.length > 0)
    .slice()
    .sort(compareTasksForContext)
    .slice(0, TODAY_TASK_LIST_LIMIT)
    .map((task) => ({
      ref: aliasFor(refs, "task", task.id as string),
      title: safeText(task.title, TASK_TITLE_LIMIT),
      status: safeText(task.status, 30),
      time: formatTaskTime(task.start_time, task.end_time),
      priority: task.priority ? safeText(task.priority, 20) : null,
    }));
}

function compareTasksForContext(left: TaskContextRow, right: TaskContextRow) {
  const leftTime = left.start_time ?? "99:99";
  const rightTime = right.start_time ?? "99:99";
  if (leftTime !== rightTime) return leftTime < rightTime ? -1 : 1;
  const priority = getPriorityWeight(right.priority) - getPriorityWeight(left.priority);
  if (priority !== 0) return priority;
  return safeText(left.title, TASK_TITLE_LIMIT).localeCompare(safeText(right.title, TASK_TITLE_LIMIT), "tr");
}

/**
 * `tasks.start_time` / `end_time` `timestamptz`'dir; PostgREST ISO döndürür ("2026-10-29T09:30:00+00:00"). Görev saat
 * dilimindeki (Europe/Istanbul) "HH:MM"'ye çevrilir (görev araçlarıyla aynı yardımcı); bitiş varsa "12:30-13:00".
 */
function formatTaskTime(start: string | null, end: string | null) {
  const startText = clockFromTimestamp(start);
  if (!startText) return null;
  const endText = clockFromTimestamp(end);
  return endText ? `${startText}-${endText}` : startText;
}

const WEEKDAY_FORMAT = new Intl.DateTimeFormat("tr-TR", { weekday: "long", timeZone: TASK_TIME_ZONE });
const TIME_FORMAT = new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: TASK_TIME_ZONE,
});

function buildClock(now: Date): UserAIContext["clock"] {
  return {
    today: getDateKey(now),
    weekday: WEEKDAY_FORMAT.format(now),
    time: TIME_FORMAT.format(now),
    timeZone: TASK_TIME_ZONE,
  };
}

/** Google hesapları (route tur okumasını vermediyse): özellik kapalıysa veritabanına gidilmez. Hata fırlatmaz. */
async function readGoogleAccounts(supabase: SupabaseClient, enabled: boolean): Promise<GoogleAccountsSnapshot> {
  if (!enabled) return { status: "disabled" };
  try {
    return { status: "ready", accounts: await listGoogleCalendarAccounts(supabase as GoogleCalendarDb) };
  } catch {
    return { status: "unreadable" };
  }
}

const GOOGLE_NOTES = {
  notConnected: "Google Takvim bağlı değil; takvime bakmak ya da yazmak için kullanıcı Ayarlar > AI bölümünden bağlamalı.",
  allNeedReauth:
    "Google Takvim bağlantısının yenilenmesi gerekiyor (Ayarlar > AI); o zamana kadar takvim ve Google Görevler işlemleri yapılamaz.",
  defaultTarget:
    "Hesap ya da takvim söylenmezse takvim yazmaları ve Google Görevler varsayılan hesapta (default) yapılır; kullanıcı başka hesabı söylerse account alanına onun id'sini ver.",
  someNeedReauth: "needsReauth işaretli hesap Ayarlar > AI'dan yeniden bağlanana kadar kullanılamaz; diğer hesaplar çalışır.",
  noTasksPermission:
    "tasks: false olan hesapta Google Görevler izni yok; kullanıcı isterse Ayarlar > AI > Bağlantılar'da o hesabın \"Yeniden bağla\" düğmesiyle izin verebilir.",
} as const;

/**
 * Google hesapları bölümü: yalnız özellik açıkken. Hesap yoksa "bağlı değil" notu; hesaplar varsa takma adları (a1 =
 * varsayılan; araçlar aynı turda aynı adı kullanır), e-postaları, yenilenmeli olanlar ve Görevler izni. Okunamazsa
 * bölüm eksik işaretlenir.
 */
async function getCalendarContext(
  params: ContextFetchParams,
  readAccounts: () => Promise<GoogleAccountsSnapshot>,
): Promise<UserAIContext["calendar"] | null> {
  let snapshot: GoogleAccountsSnapshot;
  try {
    snapshot = await readAccounts();
  } catch {
    snapshot = { status: "unreadable" };
  }

  if (snapshot.status === "disabled") return null;
  if (snapshot.status === "unreadable") {
    addUnavailableSection(params.unavailableSections, "calendar_status_unavailable");
    return null;
  }
  if (snapshot.accounts.length === 0) return { status: "not_connected", note: GOOGLE_NOTES.notConnected };

  const accounts = toModelAccounts(params.refs ?? createRefTable(), snapshot.accounts);
  const usable = snapshot.accounts.filter((account) => canUseGoogleAccount(account, "calendar"));
  if (usable.length === 0) return { status: "needs_reauth", accounts, note: GOOGLE_NOTES.allNeedReauth };

  const notes: string[] = [GOOGLE_NOTES.defaultTarget];
  if (usable.length < snapshot.accounts.length) notes.push(GOOGLE_NOTES.someNeedReauth);
  if (usable.some((account) => !account.capabilities.tasks)) notes.push(GOOGLE_NOTES.noTasksPermission);
  return { status: "connected", accounts, note: notes.join(" ") };
}

/** ACTION_LEDGER satırı: aracın adı, kartın kısa başlığı ve eylemin GÜNCEL durumu. Gerçek kimlik ve ham args yok. */
export type ActionLedgerEntry = {
  tool: string;
  title: string;
  status: string;
};

const ACTION_LEDGER_LIMIT = 10;

const LEDGER_STATUS: Record<ActionStatus, string> = {
  pending: "onay bekliyor",
  running: "uygulanıyor",
  applied: "uygulandı",
  failed: "yapılamadı",
  rejected: "reddedildi (yapılmadı)",
  expired: "onay süresi doldu (yapılmadı)",
  undoing: "geri alınıyor",
  undone: "geri alındı",
  undo_failed: "geri alınamadı (uygulanmış durumda)",
};

/** Hazırlanmış taslak (bağlantı kartı): gönderilip gönderilmediğini bilemeyiz; gönderen kullanıcıdır. */
const CLIENT_LINK_LEDGER_STATUS = "taslak hazırlandı (Lumi göndermedi; kullanıcı WhatsApp'ta kendisi gönderir)";

/**
 * Bu sohbetin son 10 eylemi, eskiden yeniye, güncel durumlarıyla (onay, ret, geri alma sonradan uç noktadan gelir; model
 * önceki turda ne olduğunu buradan bilir). Okunamazsa null (bölüm atlanır). Ham DB hatası loglanmaz, yalnız kodu.
 */
export async function buildActionLedger(params: {
  supabase: SupabaseClient;
  userId: string;
  threadId: string;
  now?: Date;
}): Promise<ActionLedgerEntry[] | null> {
  try {
    const { data, error } = await params.supabase
      .from("ai_tool_calls")
      .select("*")
      .eq("user_id", params.userId)
      .eq("thread_id", params.threadId)
      .order("created_at", { ascending: false })
      .limit(ACTION_LEDGER_LIMIT);

    if (error) {
      console.error("[ai-context] action_ledger_read_failed", (error as { code?: string }).code ?? "");
      return null;
    }

    const now = params.now ?? new Date();
    return (Array.isArray(data) ? data : [])
      .flatMap((item) => {
        const row = parseToolCallRow(item);
        if (!row) return [];
        const view = toActionView(row, now);
        // Taslak kartı (WhatsApp) sunucuda bir şey yapmadı: "uygulandı" denirse model sonraki turda "gönderdim" diyebilir.
        const drafted = view.clientLink && view.status === "applied" ? CLIENT_LINK_LEDGER_STATUS : null;
        const applied = view.status === "applied" && view.risk === "approval" ? "onaylandı ve uygulandı" : null;
        return [{ tool: view.tool, title: view.title, status: drafted ?? applied ?? LEDGER_STATUS[view.status] }];
      })
      .reverse();
  } catch {
    console.error("[ai-context] action_ledger_read_failed", "unexpected");
    return null;
  }
}

async function getWeeklyTaskTrend(params: ContextFetchParams): Promise<UserAIContext["weeklyTrend"]> {
  const dates = getDateRange(params.date, WEEKLY_TREND_DAYS);
  const startDate = dates[0];
  const endDate = dates[dates.length - 1];

  if (!startDate || !endDate) {
    addUnavailableSection(params.unavailableSections, "weekly_trend_unavailable");
    return createEmptyWeeklyTrendContext();
  }

  const { data, error } = await params.supabase
    .from("tasks")
    .select("due_date,status")
    .eq("user_id", params.userId)
    .gte("due_date", startDate)
    .lte("due_date", endDate)
    .neq("status", "archived");

  if (error) {
    addUnavailableSection(params.unavailableSections, "weekly_trend_unavailable");
    return createEmptyWeeklyTrendContext();
  }

  const rows = ((data ?? []) as WeeklyTaskContextRow[]).filter((task) => {
    const dueDate = safeText(task.due_date, 10);
    return dates.includes(dueDate) && isActiveTaskStatus(task.status);
  });
  const dailyStats = dates.map((date) => {
    const dayTasks = rows.filter((task) => safeText(task.due_date, 10) === date);
    const completedTasks = dayTasks.filter((task) => task.status === "done").length;

    return {
      date,
      totalTasks: dayTasks.length,
      completedTasks,
      completionRate: dayTasks.length > 0 ? Math.round((completedTasks / dayTasks.length) * 100) : 0,
    };
  });
  const taskDays = dailyStats.filter((day) => day.totalTasks > 0);
  const completedTasks = dailyStats.reduce((total, day) => total + day.completedTasks, 0);
  const totalTasks = dailyStats.reduce((total, day) => total + day.totalTasks, 0);
  const averageCompletionRate =
    taskDays.length > 0
      ? Math.round(taskDays.reduce((total, day) => total + day.completionRate, 0) / taskDays.length)
      : 0;

  return {
    daysAnalyzed: dates.length,
    daysWithTasks: taskDays.length,
    averageCompletionRate,
    completedTasks,
    totalTasks,
    lowActivityDays: taskDays.filter((day) => day.completionRate < 35).length,
    bestDay: findBestDay(taskDays),
    worstDay: findWorstDay(taskDays),
    trend: calculateWeeklyTrend(taskDays),
  };
}

async function getHabitContext(params: ContextFetchParams): Promise<UserAIContext["habits"]> {
  const { data: habitsData, error: habitsError } = await params.supabase
    .from("habits")
    .select("id,title")
    .eq("user_id", params.userId)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(8);

  if (habitsError) {
    addUnavailableSection(params.unavailableSections, "habits_context_unavailable");
    return createEmptyHabitContext();
  }

  const habits = (habitsData ?? []) as HabitContextRow[];
  const activeHabits = limitList(
    habits.map((habit) => safeText(habit.title, HABIT_TITLE_LIMIT)).filter(Boolean),
    8,
  );

  if (habits.length === 0) {
    return {
      activeHabits,
      weakHabits: [],
    };
  }

  const habitIds = habits.map((habit) => safeText(habit.id, 80)).filter(Boolean);

  const { data: logsData, error: logsError } = await params.supabase
    .from("habit_logs")
    .select("habit_id,status")
    .eq("user_id", params.userId)
    .eq("log_date", params.date)
    .in("habit_id", habitIds);

  if (logsError) {
    addUnavailableSection(params.unavailableSections, "habits_context_unavailable");
    return {
      activeHabits,
      weakHabits: [],
    };
  }

  const completedHabitIds = new Set(
    ((logsData ?? []) as HabitLogContextRow[])
      .filter((log) => log.status === "done")
      .map((log) => safeText(log.habit_id, 80))
      .filter(Boolean),
  );
  const weakHabits = limitList(
    habits
      .filter((habit) => !completedHabitIds.has(safeText(habit.id, 80)))
      .map((habit) => safeText(habit.title, HABIT_TITLE_LIMIT))
      .filter(Boolean),
    5,
  );

  return {
    activeHabits,
    weakHabits,
  };
}

async function getGoalContext(params: ContextFetchParams): Promise<UserAIContext["goals"]> {
  const { data, error } = await params.supabase
    .from("goals")
    .select("title,status,target_date")
    .eq("user_id", params.userId)
    .eq("status", "active")
    .limit(20);

  if (error) {
    addUnavailableSection(params.unavailableSections, "goals_context_unavailable");
    return createEmptyGoalContext();
  }

  const goals = ((data ?? []) as GoalContextRow[])
    .filter((goal) => goal.status === "active")
    .sort(compareGoalsByDeadline);
  const activeGoals = limitList(
    goals.map((goal) => safeText(goal.title, GOAL_TITLE_LIMIT)).filter(Boolean),
    5,
  );
  const nearestDeadlines = limitList(
    goals
      .filter((goal) => Boolean(goal.target_date))
      .map((goal) => {
        const title = safeText(goal.title, GOAL_TITLE_LIMIT);
        const deadline = safeText(goal.target_date, 10);
        return title && deadline ? `${title} (${deadline})` : "";
      })
      .filter(Boolean),
    5,
  );

  return {
    activeGoals,
    nearestDeadlines,
  };
}

async function getGamificationContext(params: ContextFetchParams): Promise<UserAIContext["gamification"]> {
  const gamification = createEmptyGamificationContext();

  try {
    // Rank/streak ayrı okunur; biri bozulursa tüm gamification context kaybolmaz.
    const { data: profileData, error: profileError } = await params.supabase
      .from("profiles")
      .select("total_xp,current_rank_id")
      .eq("id", params.userId)
      .maybeSingle();

    if (profileError) {
      addUnavailableSection(params.unavailableSections, "profile_context_unavailable");
      addUnavailableSection(params.unavailableSections, "gamification_context_unavailable");
    } else {
      const profile = profileData as ProfileContextRow | null;
      gamification.xp = typeof profile?.total_xp === "number" ? profile.total_xp : null;

      if (profile?.current_rank_id) {
        const { data: rankData, error: rankError } = await params.supabase
          .from("ranks")
          .select("level,name")
          .eq("id", profile.current_rank_id)
          .maybeSingle();

        if (rankError) {
          addUnavailableSection(params.unavailableSections, "rank_context_unavailable");
        } else {
          const rank = rankData as RankContextRow | null;
          gamification.rankLevel = typeof rank?.level === "number" ? rank.level : null;
          gamification.rankName = rank?.name ? safeText(rank.name, 80) : null;
        }
      }
    }
  } catch {
    addUnavailableSection(params.unavailableSections, "profile_context_unavailable");
    addUnavailableSection(params.unavailableSections, "gamification_context_unavailable");
  }

  try {
    // Seri İlerleme ekranıyla aynı kaynaktan, bağlam gününden geriye canlı sayılır. streaks.current_count yalnız görev
    // değiştiği anda yazıldığı için görevsiz geçen günlerden sonra bayat kalır; burada okunmaz.
    const { data: analyticsData, error: analyticsError } = await params.supabase.rpc("get_task_dashboard_analytics", {
      p_today: params.date,
    });

    if (analyticsError) {
      addUnavailableSection(params.unavailableSections, "streak_context_unavailable");
    } else {
      const analytics = (Array.isArray(analyticsData) ? analyticsData[0] : null) as AnalyticsStreakRow | null | undefined;
      gamification.taskStreak = typeof analytics?.current_streak === "number" ? analytics.current_streak : null;
    }
  } catch {
    addUnavailableSection(params.unavailableSections, "streak_context_unavailable");
  }

  return gamification;
}

async function getPreferenceContext(params: ContextFetchParams): Promise<UserAIContext["preferences"]> {
  try {
    const { data, error } = await params.supabase
      .from("user_preferences")
      .select("ai_tone,support_style,planning_style,motivation_driver,proactivity_level,main_struggle")
      .eq("user_id", params.userId)
      .maybeSingle();

    if (error) {
      addUnavailableSection(params.unavailableSections, "preferences_context_unavailable");
      return null;
    }

    if (!data) {
      return null;
    }

    return buildPreferenceContext(mapPreferenceRow(data as PreferenceContextRow));
  } catch {
    addUnavailableSection(params.unavailableSections, "preferences_context_unavailable");
    return null;
  }
}

function buildBehavioralSignals(
  today: UserAIContext["today"],
  weeklyTrend: UserAIContext["weeklyTrend"],
): UserAIContext["behavioralSignals"] {
  const nextFocus = today.nextRecommendedFocus;

  if (today.totalTasks === 0) {
    return {
      riskLevel: "low",
      completionTrend: weeklyTrend.trend === "insufficient_data" ? "unknown" : weeklyTrend.trend,
      suggestionFocus: "Bugün kayıtlı görev yok. İstersen günü 1 küçük öncelikle başlatabilirsin.",
    };
  }

  if (today.completionRate >= 70) {
    if (weeklyTrend.trend === "declining") {
      return {
        riskLevel: "medium",
        completionTrend: "declining",
        suggestionFocus: nextFocus
          ? `Bugün iyi gidiyor ama son günlerde düşüş var. Ritmi korumak için "${nextFocus}" görevini küçük tut.`
          : "Bugün iyi gidiyor ama son günlerde düşüş var. Ritmi korumak için kapsamı küçük tut.",
      };
    }

    return {
      riskLevel: "low",
      completionTrend: weeklyTrend.trend === "insufficient_data" ? "stable" : weeklyTrend.trend,
      suggestionFocus: nextFocus
        ? `Momentum iyi. Sıradaki küçük adım olarak "${nextFocus}" görevine odaklanabilirsin.`
        : "Momentum iyi. Kalan işi küçük bir sonraki adımla sürdür.",
    };
  }

  if (today.completionRate >= 35) {
    return {
      riskLevel: "medium",
      completionTrend: weeklyTrend.trend === "insufficient_data" ? "stable" : weeklyTrend.trend,
      suggestionFocus:
        weeklyTrend.trend === "declining"
          ? buildFocusSuggestion(nextFocus, "Son günlerde düşüş var. Bugün tek kritik pending görevi seç.")
          : buildFocusSuggestion(nextFocus, "Bugün orta seviyede ilerliyor. Önemli bir pending göreve odaklan."),
    };
  }

  if (weeklyTrend.trend === "declining" || weeklyTrend.lowActivityDays >= 3) {
    return {
      riskLevel: "high",
      completionTrend: weeklyTrend.trend === "declining" ? "declining" : "low_activity",
      suggestionFocus: buildFocusSuggestion(nextFocus, "Bugün düşük ilerliyor. Kapsamı daraltıp tek kritik görev seç."),
    };
  }

  return {
    riskLevel: "high",
    completionTrend: "low_activity",
    suggestionFocus: buildFocusSuggestion(nextFocus, "Bugün düşük aktivite var. Tek kritik görev seçmek daha doğru olur."),
  };
}

function buildContextMeta(context: {
  today: UserAIContext["today"];
  habits: UserAIContext["habits"];
  goals: UserAIContext["goals"];
  weeklyTrend: UserAIContext["weeklyTrend"];
  unavailableSections: string[];
}): UserAIContext["contextMeta"] {
  return {
    taskCount: context.today.totalTasks,
    habitCount: context.habits.activeHabits.length,
    goalCount: context.goals.activeGoals.length,
    criticalTaskCount: context.today.criticalPendingTasks.length,
    weakHabitCount: context.habits.weakHabits.length,
    nearestDeadlineCount: context.goals.nearestDeadlines.length,
    unavailableSectionCount: context.unavailableSections.length,
    hasEnoughSignal:
      context.today.totalTasks > 0 ||
      context.habits.activeHabits.length > 0 ||
      context.goals.activeGoals.length > 0 ||
      context.weeklyTrend.daysWithTasks >= 2,
  };
}

// Takvim günü aritmetiği (UTC gün anahtarı): sonuç sunucunun saat dilimine bağlı değildir.
function getDateRange(endDate: string, days: number): string[] {
  const safeDays = Math.max(0, Math.floor(days));
  const end = normalizeDateKey(endDate);

  return Array.from({ length: safeDays }, (_, index) => addDaysToDateKey(end, index - (safeDays - 1)));
}

function safeText(value: unknown, maxLength: number) {
  if (value === null || value === undefined) return "";

  return String(value)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, Math.max(0, maxLength));
}

function limitList<T>(items: T[], limit: number) {
  return items.slice(0, Math.max(0, limit));
}

function normalizeDateKey(date?: string): TaskDateKey {
  const candidate = safeText(date, 10);
  return isTaskDateKey(candidate) ? candidate : getTodayDateKey();
}

function compareGoalsByDeadline(left: GoalContextRow, right: GoalContextRow) {
  if (!left.target_date && !right.target_date) return 0;
  if (!left.target_date) return 1;
  if (!right.target_date) return -1;
  return left.target_date.localeCompare(right.target_date);
}

function getPriorityWeight(priority: string | null) {
  return priority ? PRIORITY_WEIGHT[priority] ?? 0 : 0;
}

function isActiveTaskStatus(status: string | null) {
  return ACTIVE_TASK_STATUSES.has(safeText(status, 30));
}

function calculateWeeklyTrend(taskDays: DailyTaskStats[]): WeeklyTrendDirection {
  if (taskDays.length < 2) {
    return "insufficient_data";
  }

  if (taskDays.length <= 3) {
    return compareTrendAverages(taskDays[0]?.completionRate ?? 0, taskDays[taskDays.length - 1]?.completionRate ?? 0);
  }

  const splitIndex = Math.floor(taskDays.length / 2);
  const earlierDays = taskDays.slice(0, splitIndex);
  const recentDays = taskDays.slice(splitIndex);

  return compareTrendAverages(getAverageCompletionRate(earlierDays), getAverageCompletionRate(recentDays));
}

function compareTrendAverages(earlierAvg: number, recentAvg: number): WeeklyTrendDirection {
  if (recentAvg >= earlierAvg + 15) return "improving";
  if (recentAvg <= earlierAvg - 15) return "declining";
  return "stable";
}

function getAverageCompletionRate(days: DailyTaskStats[]) {
  if (days.length === 0) return 0;
  return Math.round(days.reduce((total, day) => total + day.completionRate, 0) / days.length);
}

/** Ortak "en verimli gün" kuralı (lib/features/analytics/best-day.ts): açık ara önde gün yoksa null. */
function findBestDay(taskDays: DailyTaskStats[]): UserAIContext["weeklyTrend"]["bestDay"] {
  const bestDay = pickBestDay(taskDays, (day) => day.completedTasks);
  if (!bestDay) return null;
  return {
    date: bestDay.date,
    completedTasks: bestDay.completedTasks,
    completionRate: bestDay.completionRate,
  };
}

function findWorstDay(taskDays: DailyTaskStats[]): UserAIContext["weeklyTrend"]["worstDay"] {
  if (taskDays.length === 0) return null;
  const worstDay = taskDays.reduce((worst, current) =>
    current.completionRate < worst.completionRate ? current : worst,
  );
  return {
    date: worstDay.date,
    completionRate: worstDay.completionRate,
  };
}

function buildFocusSuggestion(nextFocus: string | null, fallback: string) {
  return nextFocus ? `Önce "${nextFocus}" görevine odaklan.` : fallback;
}

function createEmptyTodayContext(tasks?: TodayTaskContext[]): UserAIContext["today"] {
  return {
    totalTasks: 0,
    completedTasks: 0,
    pendingTasks: 0,
    completionRate: 0,
    criticalPendingTasks: [],
    nextRecommendedFocus: null,
    ...(tasks ? { tasks } : {}),
  };
}

function createEmptyWeeklyTrendContext(): UserAIContext["weeklyTrend"] {
  return {
    daysAnalyzed: WEEKLY_TREND_DAYS,
    daysWithTasks: 0,
    averageCompletionRate: 0,
    completedTasks: 0,
    totalTasks: 0,
    lowActivityDays: 0,
    bestDay: null,
    worstDay: null,
    trend: "insufficient_data",
  };
}

function createEmptyHabitContext(): UserAIContext["habits"] {
  return {
    activeHabits: [],
    weakHabits: [],
  };
}

function createEmptyGoalContext(): UserAIContext["goals"] {
  return {
    activeGoals: [],
    nearestDeadlines: [],
  };
}

function createEmptyGamificationContext(): UserAIContext["gamification"] {
  return {
    xp: null,
    rankLevel: null,
    rankName: null,
    taskStreak: null,
  };
}

function addUnavailableSection(unavailableSections: string[], section: string) {
  if (!unavailableSections.includes(section)) {
    unavailableSections.push(section);
  }
}
