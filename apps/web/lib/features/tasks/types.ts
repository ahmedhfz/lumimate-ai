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
  xpReward: number;
};

export type TaskFormValues = Omit<AppTask, "id" | "createdAt" | "completedAt" | "status" | "scope" | "xpReward"> & {
  status?: TaskStatus;
  scope?: TaskScope;
};
