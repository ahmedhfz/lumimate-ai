export type TaskCompletionSummary = {
  totalCount: number;
  completedCount: number;
  remainingCount: number;
  completionRate: number;
};

export function calculateTaskTempo(summary: Pick<TaskCompletionSummary, "completedCount" | "remainingCount">) {
  if (summary.remainingCount > summary.completedCount + 2) return "Yoğun";
  if (summary.remainingCount === 0) return "Sakin";
  return "Orta";
}
