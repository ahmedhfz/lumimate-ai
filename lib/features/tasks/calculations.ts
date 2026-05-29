import type { AppTask } from "@/lib/features/tasks/types";

export type TaskCompletionSummary = {
  totalCount: number;
  completedCount: number;
  remainingCount: number;
  completionRate: number;
};

export function calculateTaskCompletionSummary(tasks: AppTask[]): TaskCompletionSummary {
  const completedCount = tasks.filter((task) => task.status === "done").length;
  const totalCount = tasks.length;
  const remainingCount = Math.max(totalCount - completedCount, 0);
  const completionRate = totalCount ? Math.round((completedCount / totalCount) * 100) : 0;

  return {
    totalCount,
    completedCount,
    remainingCount,
    completionRate,
  };
}

export function calculateTaskTempo(summary: Pick<TaskCompletionSummary, "completedCount" | "remainingCount">) {
  if (summary.remainingCount > summary.completedCount + 2) return "Yoğun";
  if (summary.remainingCount === 0) return "Sakin";
  return "Orta";
}
