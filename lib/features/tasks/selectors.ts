import type { AppTask } from "@/lib/features/tasks/types";

export function sortTasksByTime(tasks: AppTask[]) {
  return [...tasks].sort((a, b) => {
    const dateCompare = a.dueDate.localeCompare(b.dueDate);

    if (dateCompare !== 0) {
      return dateCompare;
    }

    return a.startTime.localeCompare(b.startTime);
  });
}

export function selectTasksForDate(tasks: AppTask[], dateKey: string) {
  return sortTasksByTime(tasks.filter((task) => task.dueDate === dateKey));
}

export function selectTasksForDateKeys(tasks: AppTask[], dateKeys: Iterable<string>) {
  const dateKeySet = dateKeys instanceof Set ? dateKeys : new Set(dateKeys);
  return sortTasksByTime(tasks.filter((task) => dateKeySet.has(task.dueDate)));
}

export function selectTaskById(tasks: AppTask[], taskId: string | null | undefined) {
  if (!taskId) return null;
  return tasks.find((task) => task.id === taskId) ?? null;
}
