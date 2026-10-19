import {
  addDaysToDateKey,
  getIstanbulDateKey,
  isTaskDateKey,
  parseTaskDateKey,
  type TaskDateKey,
} from "@lumimate/shared";

export function getDateKey(date: Date): TaskDateKey {
  return getIstanbulDateKey(date);
}

export function getTodayDateKey(): TaskDateKey {
  return getIstanbulDateKey();
}

export function parseDateKey(dateKey: string): Date {
  if (!isTaskDateKey(dateKey)) throw new Error("Geçersiz tarih.");
  return parseTaskDateKey(dateKey);
}

export { addDaysToDateKey };
