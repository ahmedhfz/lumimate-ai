import { addDaysToDateKey, getIstanbulDateKey, isTaskDateKey, parseTaskDateKey, type TaskDateKey } from "@lumimate/shared";

function asDateKey(value: string): TaskDateKey {
  if (!isTaskDateKey(value)) throw new Error("Geçersiz tarih.");
  return value;
}

export function getWeekStartDateKey(dateKey: string = getIstanbulDateKey()): TaskDateKey {
  const key = asDateKey(dateKey);
  const day = parseTaskDateKey(key).getUTCDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  return addDaysToDateKey(key, mondayOffset);
}

/**
 * Ayın 42 günlük (6 hafta, Pazartesi başlangıçlı) takvim ızgarasının aralığı; Plan'ın ay ve hafta görünümleri
 * (components/dashboard/plan/plan-dates.ts) bu aralığın içinde kalır. Varsayılan görev aralığı ve Plan aynı hesabı
 * buradan kullanır (aynı ayda ikisi aynı istek olur).
 */
export function getMonthGridRange(dateKey: string = getIstanbulDateKey()): { from: TaskDateKey; to: TaskDateKey } {
  const key = asDateKey(dateKey);
  const from = getWeekStartDateKey(`${key.slice(0, 7)}-01`);
  return { from, to: addDaysToDateKey(from, 41) };
}
