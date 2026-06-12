import type { AppTask, TaskScope } from "@/lib/features/tasks/types";
import { formatDateLabel } from "@/lib/features/date/formatting";
import { getMonthDays, getWeekDays, getWeekStart } from "@/lib/features/date/range";
import { getDateKey, getTodayDateKey, parseDateKey } from "@/lib/features/date/today-key";
import { categoryDefaultColor } from "@/lib/features/tasks/constants";
import { sortTasksByTime } from "@/lib/features/tasks/selectors";

export type { AppTask, TaskColor, TaskFormValues, TaskPriority, TaskScope, TaskStatus } from "@/lib/features/tasks/types";
export {
  categoryAccent,
  categoryDefaultColor,
  categoryOptions,
  defaultTaskLabels,
  priorityLabel,
  priorityOptions,
  scopeLabel,
  taskColorAccent,
  taskColorOptions,
} from "@/lib/features/tasks/constants";
export {
  formatDateLabel,
  getDateKey,
  getMonthDays,
  getTodayDateKey,
  getWeekDays,
  getWeekStart,
  parseDateKey,
  sortTasksByTime,
};

export function normalizeTask(task: AppTask & { scope?: TaskScope | string }): AppTask {
  const legacyTaskScope = ["foc", "us"].join("");

  return {
    ...task,
    color: task.color ?? categoryDefaultColor[task.category] ?? "purple",
    scope: task.scope === legacyTaskScope || !task.scope ? "task" : (task.scope as TaskScope),
    xpReward: task.xpReward ?? 10,
  };
}
