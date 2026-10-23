"use client";

import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { DataResult, MutationResult } from "@lumimate/shared";
import { getMonthGridRange } from "@/lib/features/date/range";
import { getTodayDateKey } from "@/lib/task-data";
import type { AppTask, TaskFormValues, TaskStatus } from "@/lib/task-data";
import {
  type DashboardProfile,
  type TaskAnalytics,
  type TaskQueryRange,
  createTask,
  deleteTask,
  fetchDashboardProfile,
  fetchTaskAnalytics,
  fetchTaskBundle,
  restoreTask,
  toggleTaskStatus,
  updateTask,
} from "@/lib/dashboard-data";
import { createClient } from "@/lib/supabase/client";
import { PROFILE_CHANGED_EVENT } from "@/lib/events";

type DataStatus = DataResult<unknown>["status"];

type TaskDataState = {
  tasks: AppTask[];
  loading: boolean;
  dataStatus: DataStatus;
  error: string;
  deletedTask: AppTask | null;
  /** `tasks` listesinin yüklendiği aralık (ilk yükleme bitene kadar null). */
  loadedRange: TaskQueryRange | null;
};

/** Yüklü aralık bugünü içermiyorsa bugünün ayı için ayrı tutulan anlık görüntü (bkz. todayRangeTasks). */
type TodaySnapshot = {
  range: TaskQueryRange;
  tasks: AppTask[];
  status: DataStatus;
};

type DashboardTasksApi = TaskDataState & {
  /**
   * Bugünü içeren bir aralığın görevleri: yüklü aralık bugünü kapsıyorsa `tasks` (iyimser güncellemeler dahil),
   * kapsamıyorsa (ör. Plan başka bir haftada/ayda) bugünün ayı için ayrıca yüklenen liste. Kabuk (Lumi önerileri,
   * komut paletinin "bugün" listesi) bunu kullanır; aktif aralık hangi sayfada olursa olsun bugünü doğru anlatır.
   */
  todayRangeTasks: AppTask[];
  /** todayRangeTasks durumu; yalnız "ready" iken bugüne dair sonuç çıkarılır. */
  todayRangeStatus: DataStatus;
  reload: (options?: { showLoading?: boolean; range?: TaskQueryRange }) => Promise<void>;
  ensureRange: (range: TaskQueryRange) => void;
  saveTask: (values: TaskFormValues, taskId?: string) => Promise<MutationResult<void>>;
  toggleTask: (task: AppTask) => Promise<MutationResult<void>>;
  deleteTask: (taskId: string) => Promise<MutationResult<void>>;
  undoDeleteTask: () => Promise<MutationResult<void>>;
  dismissDeletedTask: () => void;
};

type DashboardAnalyticsApi = {
  analytics: TaskAnalytics | null;
  loading: boolean;
  dataStatus: DataStatus;
  error: string;
  reload: () => Promise<void>;
};

type ProfileChangedEventDetail = {
  source?: symbol;
};

const dashboardTasksContext = createContext<DashboardTasksApi | null>(null);
const dashboardProfileContext = createContext<DashboardProfile | null | undefined>(undefined);
const dashboardProfileReloadContext = createContext<(() => Promise<void>) | null>(null);
const dashboardAnalyticsContext = createContext<DashboardAnalyticsApi | null>(null);

function getDefaultTaskRange(todayKey: string = getTodayDateKey()): TaskQueryRange {
  // Plan da aynı yardımcıyı kullanır: bugünün ayında Plan'ın aralığı bununla aynıdır (Plan'a geçişte istek atılmaz).
  return getMonthGridRange(todayKey);
}

function isSameRange(left: TaskQueryRange, right: TaskQueryRange) {
  return left.from === right.from && left.to === right.to;
}

function rangeIncludes(range: TaskQueryRange, dateKey: string) {
  return range.from <= dateKey && dateKey <= range.to;
}

const noTasks: AppTask[] = [];

function getResultError<T>(result: DataResult<T>) {
  return result.status === "error" ? result.error : result.status === "incomplete" ? result.reason : "";
}

function useDashboardTasksController(): DashboardTasksApi {
  const eventSource = useRef(Symbol("dashboard-tasks"));
  const activeRange = useRef<TaskQueryRange>(getDefaultTaskRange());
  const latestRequest = useRef(0);
  const tasksRef = useRef<AppTask[]>([]);
  const [state, setState] = useState<TaskDataState>({
    tasks: [],
    loading: true,
    dataStatus: "incomplete",
    error: "",
    deletedTask: null,
    loadedRange: null,
  });
  const snapshotRef = useRef<TodaySnapshot | null>(null);
  const [todaySnapshot, setTodaySnapshotState] = useState<TodaySnapshot | null>(null);

  const setTodaySnapshot = useCallback((snapshot: TodaySnapshot | null) => {
    snapshotRef.current = snapshot;
    setTodaySnapshotState(snapshot);
  }, []);

  const loadTasks = useCallback(async (options?: { showLoading?: boolean; range?: TaskQueryRange }) => {
    const range = options?.range ?? activeRange.current;
    activeRange.current = range;
    // Yalnız en son istek state'e yazar; geç dönen eski aralık yeni aralığı ezmez.
    const requestId = ++latestRequest.current;
    setState((current) => ({
      ...current,
      loading: options?.showLoading ? true : current.loading,
      error: "",
    }));

    // Aralık bugünü kapsamıyorsa bugünün ayı ayrıca yüklenir (todayRangeTasks). Yalnız aralık değişiminde
    // (ensureRange) hazır ve güncel bir görüntü yeniden kullanılır; yenilemeler (yazma sonrası, olay) onu da tazeler.
    const todayKey = getTodayDateKey();
    const todayRange = getDefaultTaskRange(todayKey);
    const needsSnapshot = !rangeIncludes(range, todayKey);
    const cached = snapshotRef.current;
    const reuseSnapshot =
      needsSnapshot &&
      options?.range !== undefined &&
      cached !== null &&
      cached.status === "ready" &&
      isSameRange(cached.range, todayRange);
    const [result, snapshotResult] = await Promise.all([
      fetchTaskBundle(createClient(), range),
      needsSnapshot && !reuseSnapshot ? fetchTaskBundle(createClient(), todayRange) : null,
    ]);
    if (requestId !== latestRequest.current) return;

    if (!needsSnapshot) {
      if (snapshotRef.current) setTodaySnapshot(null);
    } else if (snapshotResult) {
      setTodaySnapshot({
        range: todayRange,
        tasks: snapshotResult.status === "ready" ? snapshotResult.data.tasks : [],
        status: snapshotResult.status,
      });
    }

    if (result.status === "ready") {
      tasksRef.current = result.data.tasks;
      setState((current) => ({
        ...current,
        tasks: result.data.tasks,
        loading: false,
        dataStatus: "ready",
        error: "",
        loadedRange: range,
      }));
      return;
    }

    tasksRef.current = [];
    setState((current) => ({
      ...current,
      tasks: [],
      loading: false,
      dataStatus: result.status,
      error: getResultError(result),
      loadedRange: range,
    }));
  }, [setTodaySnapshot]);

  const ensureRange = useCallback(
    (range: TaskQueryRange) => {
      if (isSameRange(activeRange.current, range)) return;
      void loadTasks({ range, showLoading: true });
    },
    [loadTasks],
  );

  const notifyProfileDataChanged = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent<ProfileChangedEventDetail>(PROFILE_CHANGED_EVENT, {
        detail: { source: eventSource.current },
      }),
    );
  }, []);

  useEffect(() => {
    void loadTasks({ showLoading: true });
  }, [loadTasks]);

  useEffect(() => {
    const handleTasksChanged = (event: Event) => {
      const detail = event instanceof CustomEvent
        ? (event.detail as ProfileChangedEventDetail | undefined)
        : undefined;
      if (detail?.source !== eventSource.current) void loadTasks();
    };

    window.addEventListener(PROFILE_CHANGED_EVENT, handleTasksChanged);
    return () => window.removeEventListener(PROFILE_CHANGED_EVENT, handleTasksChanged);
  }, [loadTasks]);

  const saveTask = useCallback(
    async (values: TaskFormValues, taskId?: string): Promise<MutationResult<void>> => {
      const supabase = createClient();
      const result = taskId
        ? await updateTask(supabase, taskId, values)
        : await createTask(supabase, values);

      if (!result.ok) {
        setState((current) => ({ ...current, error: result.error }));
        return result;
      }

      await loadTasks();
      notifyProfileDataChanged();
      return { ok: true, data: undefined };
    },
    [loadTasks, notifyProfileDataChanged],
  );

  const toggleTask = useCallback(
    async (task: AppTask): Promise<MutationResult<void>> => {
      const completed = task.status !== "done";
      const nextStatus: TaskStatus = completed ? "done" : "todo";
      const optimisticTasks = tasksRef.current.map((item) =>
        item.id === task.id
          ? {
              ...item,
              status: nextStatus,
              completedAt: completed ? new Date().toISOString() : undefined,
            }
          : item,
      );

      latestRequest.current += 1; // Havadaki eski yükleme optimistic state'i geri almaz.
      tasksRef.current = optimisticTasks;
      setState((current) => ({
        ...current,
        tasks: optimisticTasks,
        loading: false,
        error: "",
      }));

      const result = await toggleTaskStatus(createClient(), task);
      if (!result.ok) {
        await loadTasks();
        setState((current) => ({ ...current, error: result.error }));
        return result;
      }

      await loadTasks();
      notifyProfileDataChanged();
      return result;
    },
    [loadTasks, notifyProfileDataChanged],
  );

  const removeTask = useCallback(
    async (taskId: string): Promise<MutationResult<void>> => {
      const previousTasks = tasksRef.current;
      const task = previousTasks.find((item) => item.id === taskId) ?? null;
      if (!task) return { ok: false, error: "Silinecek görev bulunamadı." };

      const optimisticTasks = previousTasks.filter((item) => item.id !== taskId);
      latestRequest.current += 1; // Havadaki eski yükleme optimistic state'i geri almaz.
      tasksRef.current = optimisticTasks;
      setState((current) => ({
        ...current,
        tasks: optimisticTasks,
        loading: false,
        error: "",
        deletedTask: null,
      }));

      const result = await deleteTask(createClient(), taskId);
      if (!result.ok) {
        await loadTasks();
        setState((current) => ({ ...current, error: result.error, deletedTask: null }));
        return result;
      }

      await loadTasks();
      setState((current) => ({ ...current, deletedTask: task }));
      notifyProfileDataChanged();
      return { ok: true, data: undefined };
    },
    [loadTasks, notifyProfileDataChanged],
  );

  const dismissDeletedTask = useCallback(() => {
    setState((current) => ({ ...current, deletedTask: null }));
  }, []);

  const undoDeleteTask = useCallback(async (): Promise<MutationResult<void>> => {
    const task = state.deletedTask;
    if (!task) return { ok: false, error: "Geri alınacak görev bulunamadı." };

    const result = await restoreTask(createClient(), task);
    if (!result.ok) {
      setState((current) => ({ ...current, error: result.error }));
      return result;
    }

    setState((current) => ({ ...current, deletedTask: null, error: "" }));
    await loadTasks();
    notifyProfileDataChanged();
    return { ok: true, data: undefined };
  }, [loadTasks, notifyProfileDataChanged, state.deletedTask]);

  const todayKey = getTodayDateKey();
  const coversToday = state.loadedRange !== null && rangeIncludes(state.loadedRange, todayKey);
  const snapshotCurrent = todaySnapshot !== null && rangeIncludes(todaySnapshot.range, todayKey);

  return {
    ...state,
    todayRangeTasks: coversToday ? state.tasks : snapshotCurrent ? todaySnapshot.tasks : noTasks,
    todayRangeStatus: coversToday ? state.dataStatus : snapshotCurrent ? todaySnapshot.status : "incomplete",
    reload: loadTasks,
    ensureRange,
    saveTask,
    toggleTask,
    deleteTask: removeTask,
    undoDeleteTask,
    dismissDeletedTask,
  };
}

function useDashboardProfileController() {
  const [profile, setProfile] = useState<DashboardProfile | null>(null);
  const latestRequest = useRef(0);

  // Yalnız en son isteğin sonucu yazılır (olay ve elle yeniden deneme üst üste binebilir).
  const loadProfile = useCallback(async () => {
    const requestId = ++latestRequest.current;
    const data = await fetchDashboardProfile(createClient());
    if (requestId === latestRequest.current) setProfile(data);
  }, []);

  useEffect(() => {
    void loadProfile();
    window.addEventListener(PROFILE_CHANGED_EVENT, loadProfile);
    return () => {
      // Söküldükten sonra gelen cevap yazılmaz.
      latestRequest.current += 1;
      window.removeEventListener(PROFILE_CHANGED_EVENT, loadProfile);
    };
  }, [loadProfile]);

  return { profile, reload: loadProfile };
}

function useDashboardAnalyticsController(): DashboardAnalyticsApi {
  const [state, setState] = useState<Omit<DashboardAnalyticsApi, "reload">>({
    analytics: null,
    loading: true,
    dataStatus: "incomplete",
    error: "",
  });

  const latestRequest = useRef(0);

  const loadAnalytics = useCallback(async () => {
    const requestId = ++latestRequest.current;
    // Mevcut veri varken arka plan yenilemesi sayfayı loading kartına düşürmez.
    setState((current) => ({ ...current, loading: current.analytics === null, error: "" }));
    const result = await fetchTaskAnalytics(createClient());
    if (requestId !== latestRequest.current) return;

    if (result.status === "ready") {
      setState({ analytics: result.data, loading: false, dataStatus: "ready", error: "" });
      return;
    }

    setState({
      analytics: null,
      loading: false,
      dataStatus: result.status,
      error: getResultError(result),
    });
  }, []);

  useEffect(() => {
    void loadAnalytics();
    window.addEventListener(PROFILE_CHANGED_EVENT, loadAnalytics);
    return () => window.removeEventListener(PROFILE_CHANGED_EVENT, loadAnalytics);
  }, [loadAnalytics]);

  return { ...state, reload: loadAnalytics };
}

export function DashboardDataProvider({ children }: { children: ReactNode }) {
  const tasks = useDashboardTasksController();
  const { profile, reload: reloadProfile } = useDashboardProfileController();
  const analytics = useDashboardAnalyticsController();

  return createElement(
    dashboardTasksContext.Provider,
    { value: tasks },
    createElement(
      dashboardProfileContext.Provider,
      { value: profile },
      createElement(
        dashboardProfileReloadContext.Provider,
        { value: reloadProfile },
        createElement(dashboardAnalyticsContext.Provider, { value: analytics }, children),
      ),
    ),
  );
}

export function useDashboardTasks() {
  const tasks = useContext(dashboardTasksContext);
  if (!tasks) throw new Error("useDashboardTasks must be used inside DashboardDataProvider.");
  return tasks;
}

// Her sayfa ihtiyaç duyduğu aralığı bildirir; Plan'ın seçtiği aralık diğer sayfalarda kalmaz.
export function useDashboardTaskRange(range: TaskQueryRange) {
  const { ensureRange } = useDashboardTasks();
  const { from, to } = range;

  useEffect(() => {
    ensureRange({ from, to });
  }, [ensureRange, from, to]);
}

// Bugünü içeren varsayılan ay aralığı; Today, Gün Akışı ve Öneriler bunu kullanır.
export function useDashboardDefaultTaskRange() {
  const todayKey = getTodayDateKey();
  const range = useMemo(() => getDefaultTaskRange(todayKey), [todayKey]);
  useDashboardTaskRange(range);
}

export function useDashboardProfile() {
  const profile = useContext(dashboardProfileContext);
  if (profile === undefined) throw new Error("useDashboardProfile must be used inside DashboardDataProvider.");
  return profile;
}

/** Profili (XP/rank) yeniden okur; ör. `profile.incomplete` iken "Tekrar dene". Promise okuma bitince çözülür. */
export function useDashboardProfileReload() {
  const reload = useContext(dashboardProfileReloadContext);
  if (!reload) throw new Error("useDashboardProfileReload must be used inside DashboardDataProvider.");
  return reload;
}

export function useDashboardAnalytics() {
  const analytics = useContext(dashboardAnalyticsContext);
  if (!analytics) throw new Error("useDashboardAnalytics must be used inside DashboardDataProvider.");
  return analytics;
}
