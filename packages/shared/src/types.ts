export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type TaskStatus = "todo" | "in_progress" | "done";
export type TaskScope = "task" | "routine" | "personal" | "health";
export type TaskColor = "purple" | "blue" | "green" | "orange" | "pink" | "slate";

export type LumimateTask = {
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

export type LumimateProfile = {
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

export type AiMessageRole = "user" | "assistant" | "system" | "tool";

export type AiChatMessage = {
  id: string;
  role: AiMessageRole;
  content: string;
  createdAt?: string;
};
