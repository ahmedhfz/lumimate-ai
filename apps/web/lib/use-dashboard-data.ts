"use client";

import { createContext, createElement, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AppTask, TaskFormValues, TaskStatus } from "@/lib/task-data";
import {
  DashboardProfile,
  createTask,
  deleteTask,
  fetchDashboardProfile,
  fetchTaskBundle,
  toggleTaskStatus,
  updateTask,
} from "@/lib/dashboard-data";
import { createClient } from "@/lib/supabase/client";
import { PROFILE_CHANGED_EVENT } from "@/lib/events";

type TaskDataState = {
  tasks: AppTask[];
  loading: boolean;
  error: string;
  deletedTask: AppTask | null;
};

type DashboardTasksApi = TaskDataState & {
  reload: (options?: { showLoading?: boolean }) => Promise<void>;
  saveTask: (values: TaskFormValues, taskId?: string) => Promise<void>;
  toggleTask: (task: AppTask) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  undoDeleteTask: () => Promise<void>;
  dismissDeletedTask: () => void;
};

type ProfileChangedEventDetail = {
  source?: symbol;
};

const dashboardTasksContext = createContext<DashboardTasksApi | null>(null);
const dashboardProfileContext = createContext<DashboardProfile | null | undefined>(undefined);

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function useDashboardTasksController(): DashboardTasksApi {
  // Aynı hook'un yaydığı event tekrar task reload tetiklemesin diye source sembolü kullanılır.
  const eventSource = useRef(Symbol("dashboard-tasks"));
  const [state, setState] = useState<TaskDataState>({
    tasks: [],
    loading: true,
    error: "",
    deletedTask: null,
  });

  const loadTasks = useCallback(async (options?: { showLoading?: boolean }) => {
    try {
      const showLoading = options?.showLoading ?? false;
      setState((current) => ({ ...current, loading: showLoading ? true : current.loading, error: "" }));

      const supabase = createClient();
      const bundle = await fetchTaskBundle(supabase);
      setState((current) => ({ ...current, tasks: bundle.tasks, loading: false, error: "" }));
    } catch (error) {
      setState((current) => ({
        ...current,
        loading: false,
        error: getErrorMessage(error, "Görev verileri alınamadı."),
      }));
    }
  }, []);

  const notifyProfileDataChanged = useCallback(() => {
    // Task mutation sonrası profile/rank/streak yüzeyleri de taze veri okumalı.
    window.dispatchEvent(new CustomEvent<ProfileChangedEventDetail>(PROFILE_CHANGED_EVENT, { detail: { source: eventSource.current } }));
  }, []);

  useEffect(() => {
    void loadTasks({ showLoading: true });
  }, [loadTasks]);

  useEffect(() => {
    const handleTasksChanged = (event: Event) => {
      const detail = event instanceof CustomEvent ? (event.detail as ProfileChangedEventDetail | undefined) : undefined;

      if (detail?.source === eventSource.current) {
        // Kendi mutation'ımızdan gelen event ikinci kez loadTasks çağırmasın.
        return;
      }

      void loadTasks();
    };

    window.addEventListener(PROFILE_CHANGED_EVENT, handleTasksChanged);

    return () => {
      window.removeEventListener(PROFILE_CHANGED_EVENT, handleTasksChanged);
    };
  }, [loadTasks]);

  const saveTask = useCallback(
    async (values: TaskFormValues, taskId?: string) => {
      const supabase = createClient();

      if (taskId) {
        await updateTask(supabase, taskId, values);
      } else {
        await createTask(supabase, values);
      }

      await loadTasks();
      notifyProfileDataChanged();
    },
    [loadTasks, notifyProfileDataChanged],
  );

  const toggleTask = useCallback(
    async (task: AppTask) => {
      const previousTasks = state.tasks;
      const completed = task.status !== "done";
      const nextStatus: TaskStatus = completed ? "done" : "todo";
      const optimisticTasks = previousTasks.map((item) =>
        item.id === task.id
          ? {
              ...item,
              status: nextStatus,
              completedAt: completed ? new Date().toISOString() : undefined,
            }
          : item,
      );

      // Checkbox anında değişsin; DB onayı arka planda gelir, hata olursa eski hale döner.
      setState((current) => ({ ...current, tasks: optimisticTasks, loading: false, error: "" }));

      const supabase = createClient();

      try {
        await toggleTaskStatus(supabase, task);
        await loadTasks();
        notifyProfileDataChanged();
      } catch (error) {
        setState({
          tasks: previousTasks,
          loading: false,
          error: getErrorMessage(error, "Görev durumu güncellenemedi."),
          deletedTask: null,
        });
      }
    },
    [loadTasks, notifyProfileDataChanged, state.tasks],
  );

  const removeTask = useCallback(
    async (taskId: string) => {
      const previousTasks = state.tasks;
      const deletedTask = previousTasks.find((task) => task.id === taskId) ?? null;
      // Silme UI'da hızlı görünür; DB hata verirse önceki liste geri yüklenir.
      setState({
        tasks: previousTasks.filter((task) => task.id !== taskId),
        loading: false,
        error: "",
        deletedTask,
      });

      const supabase = createClient();

      try {
        await deleteTask(supabase, taskId);
        await loadTasks();
        notifyProfileDataChanged();
      } catch (error) {
        setState({
          tasks: previousTasks,
          loading: false,
          error: getErrorMessage(error, "Görev silinemedi."),
          deletedTask: null,
        });
      }
    },
    [loadTasks, notifyProfileDataChanged, state.tasks],
  );

  const dismissDeletedTask = useCallback(() => {
    setState((current) => ({ ...current, deletedTask: null }));
  }, []);

  const undoDeleteTask = useCallback(async () => {
    const task = state.deletedTask;
    if (!task) return;

    const supabase = createClient();
    setState((current) => ({ ...current, loading: false, error: "", deletedTask: null }));

    try {
      const restoredTaskId = await createTask(supabase, {
        title: task.title,
        description: task.description,
        category: task.category,
        color: task.color,
        priority: task.priority,
        dueDate: task.dueDate,
        startTime: task.startTime,
        endTime: task.endTime,
      });

      if (task.status === "done" && restoredTaskId) {
        // Undo, tamamlanmış görevi de eski ilerleme etkisiyle geri kurar.
        await toggleTaskStatus(supabase, { ...task, id: restoredTaskId, status: "todo" });
      }

      await loadTasks();
      notifyProfileDataChanged();
    } catch (error) {
      setState((current) => ({
        ...current,
        loading: false,
        error: getErrorMessage(error, "Görev geri alınamadı."),
      }));
    }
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
      const supabase = createClient();
      const data = await fetchDashboardProfile(supabase);

      if (active) {
        setProfile(data);
      }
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

export function DashboardDataProvider({ children }: { children: ReactNode }) {
  const tasks = useDashboardTasksController();
  const profile = useDashboardProfileController();

  return createElement(
    dashboardTasksContext.Provider,
    { value: tasks },
    createElement(dashboardProfileContext.Provider, { value: profile }, children),
  );
}

export function useDashboardTasks() {
  const tasks = useContext(dashboardTasksContext);

  if (!tasks) {
    throw new Error("useDashboardTasks must be used inside DashboardDataProvider.");
  }

  return tasks;
}

export function useDashboardProfile() {
  const profile = useContext(dashboardProfileContext);

  if (profile === undefined) {
    throw new Error("useDashboardProfile must be used inside DashboardDataProvider.");
  }

  return profile;
}
