"use client";

import { useCallback, useEffect, useState } from "react";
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

type TaskDataState = {
  tasks: AppTask[];
  loading: boolean;
  error: string;
};

const profileChangedEvent = "gorev-takip:profile-changed";

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function useDashboardTasks() {
  const [state, setState] = useState<TaskDataState>({
    tasks: [],
    loading: true,
    error: "",
  });

  const loadTasks = useCallback(async (options?: { showLoading?: boolean }) => {
    try {
      const showLoading = options?.showLoading ?? false;
      setState((current) => ({ ...current, loading: showLoading ? true : current.loading, error: "" }));

      const supabase = createClient();
      const bundle = await fetchTaskBundle(supabase);
      setState({ tasks: bundle.tasks, loading: false, error: "" });
    } catch (error) {
      setState((current) => ({
        ...current,
        loading: false,
        error: getErrorMessage(error, "Görev verileri alınamadı."),
      }));
    }
  }, []);

  useEffect(() => {
    void loadTasks({ showLoading: true });
  }, [loadTasks]);

  const saveTask = useCallback(
    async (values: TaskFormValues, taskId?: string) => {
      const supabase = createClient();

      if (taskId) {
        await updateTask(supabase, taskId, values);
      } else {
        await createTask(supabase, values);
      }

      window.dispatchEvent(new Event(profileChangedEvent));
      await loadTasks();
    },
    [loadTasks],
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
      setState({ tasks: optimisticTasks, loading: false, error: "" });

      const supabase = createClient();

      try {
        await toggleTaskStatus(supabase, task);
        window.dispatchEvent(new Event(profileChangedEvent));
        await loadTasks();
      } catch (error) {
        setState({
          tasks: previousTasks,
          loading: false,
          error: getErrorMessage(error, "Görev durumu güncellenemedi."),
        });
      }
    },
    [loadTasks, state.tasks],
  );

  const removeTask = useCallback(
    async (taskId: string) => {
      const previousTasks = state.tasks;
      setState({ tasks: previousTasks.filter((task) => task.id !== taskId), loading: false, error: "" });

      const supabase = createClient();

      try {
        await deleteTask(supabase, taskId);
        await loadTasks();
      } catch (error) {
        setState({
          tasks: previousTasks,
          loading: false,
          error: getErrorMessage(error, "Görev silinemedi."),
        });
      }
    },
    [loadTasks, state.tasks],
  );

  return {
    ...state,
    reload: loadTasks,
    saveTask,
    toggleTask,
    deleteTask: removeTask,
  };
}

export function useDashboardProfile() {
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
    window.addEventListener(profileChangedEvent, loadProfile);

    return () => {
      active = false;
      window.removeEventListener(profileChangedEvent, loadProfile);
    };
  }, []);

  return profile;
}
