"use client";

import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { DataResult, MutationResult } from "@lumimate/shared";
import { getMonthDays, getTodayDateKey } from "@/lib/task-data";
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
};

type DashboardTasksApi = TaskDataState & {
  reload: (options?: { showLoading?: boolean; range?: TaskQueryRange }) => Promise<void>;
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
const dashboardAnalyticsContext = createContext<DashboardAnalyticsApi | null>(null);

function getDefaultTaskRange(): TaskQueryRange {
  const days = getMonthDays(getTodayDateKey());
  return { from: days[0].key, to: days.at(-1)?.key ?? days[0].key };
}

function getResultError<T>(result: DataResult<T>) {
  return result.status === "error" ? result.error : result.status === "incomplete" ? result.reason : "";
}

function useDashboardTasksController(): DashboardTasksApi {
  const eventSource = useRef(Symbol("dashboard-tasks"));
  const activeRange = useRef<TaskQueryRange>(getDefaultTaskRange());
  const tasksRef = useRef<AppTask[]>([]);
  const [state, setState] = useState<TaskDataState>({
    tasks: [],
    loading: true,
    dataStatus: "incomplete",
    error: "",
    deletedTask: null,
  });

  const loadTasks = useCallback(async (options?: { showLoading?: boolean; range?: TaskQueryRange }) => {
    const range = options?.range ?? activeRange.current;
    activeRange.current = range;
    setState((current) => ({
      ...current,
      loading: options?.showLoading ? true : current.loading,
      error: "",
    }));

    const result = await fetchTaskBundle(createClient(), range);
    if (result.status === "ready") {
      tasksRef.current = result.data.tasks;
      setState((current) => ({
        ...current,
        tasks: result.data.tasks,
        loading: false,
        dataStatus: "ready",
        error: "",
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
    }));
  }, []);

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

  return {
    ...state,
    reload: loadTasks,
    saveTask,
    toggleTask,
    deleteTask: removeTask,
    undoDeleteTask,
    dismissDeletedTask,
  };
}

function useDashboardProfileController() {
  const [profile, setProfile] = useState<DashboardProfile | null>(null);

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      const data = await fetchDashboardProfile(createClient());
      if (active) setProfile(data);
    }

    void loadProfile();
    window.addEventListener(PROFILE_CHANGED_EVENT, loadProfile);
    return () => {
      active = false;
      window.removeEventListener(PROFILE_CHANGED_EVENT, loadProfile);
    };
  }, []);

  return profile;
}

function useDashboardAnalyticsController(): DashboardAnalyticsApi {
  const [state, setState] = useState<Omit<DashboardAnalyticsApi, "reload">>({
    analytics: null,
    loading: true,
    dataStatus: "incomplete",
    error: "",
  });

  const loadAnalytics = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: "" }));
    const result = await fetchTaskAnalytics(createClient());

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
  const profile = useDashboardProfileController();
  const analytics = useDashboardAnalyticsController();

  return createElement(
    dashboardTasksContext.Provider,
    { value: tasks },
    createElement(
      dashboardProfileContext.Provider,
      { value: profile },
      createElement(dashboardAnalyticsContext.Provider, { value: analytics }, children),
    ),
  );
}

export function useDashboardTasks() {
  const tasks = useContext(dashboardTasksContext);
  if (!tasks) throw new Error("useDashboardTasks must be used inside DashboardDataProvider.");
  return tasks;
}

export function useDashboardProfile() {
  const profile = useContext(dashboardProfileContext);
  if (profile === undefined) throw new Error("useDashboardProfile must be used inside DashboardDataProvider.");
  return profile;
}

export function useDashboardAnalytics() {
  const analytics = useContext(dashboardAnalyticsContext);
  if (!analytics) throw new Error("useDashboardAnalytics must be used inside DashboardDataProvider.");
  return analytics;
}
