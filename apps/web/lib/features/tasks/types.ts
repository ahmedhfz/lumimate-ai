import type {
  TaskCategory,
  TaskColor,
  TaskDateKey,
  TaskPriority,
  TaskStatus,
} from "@lumimate/shared";

export type { TaskCategory, TaskColor, TaskDateKey, TaskPriority, TaskStatus } from "@lumimate/shared";
export type TaskScope = "task" | "routine" | "personal" | "health";

export type AppTask = {
  id: string;
  title: string;
  description: string;
  category: TaskCategory;
  color: TaskColor;
  scope: TaskScope;
  priority: TaskPriority;
  dueDate: TaskDateKey;
  startTime: string;
  endTime: string;
  /**
   * Kayıtta bitiş saati var mı (tasks.end_time null değil). false iken `endTime` yalnız varsayılan değerdir
   * (mapper "10:00" yazar); saat aralığı ve süre gösteren ekranlar bitişi yazmamalı. Eski/iyimser nesnelerde
   * tanımsız olabilir: tanımsız = bitiş var kabul edilir.
   */
  hasEndTime?: boolean;
  status: TaskStatus;
  createdAt: string;
  completedAt?: string;
  xpReward: number;
};

export type TaskFormValues = Omit<AppTask, "id" | "createdAt" | "completedAt" | "status" | "scope" | "xpReward" | "dueDate"> & {
  dueDate: string;
  status?: TaskStatus;
  scope?: TaskScope;
};
