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
 * (components/dashboard/plan/plan-dates.ts) bu aralığın içinde kalır. Görev listesinin okunan aralığı bundan türer
 * (getTaskListRange).
 */
export function getMonthGridRange(dateKey: string = getIstanbulDateKey()): { from: TaskDateKey; to: TaskDateKey } {
  const key = asDateKey(dateKey);
  const from = getWeekStartDateKey(`${key.slice(0, 7)}-01`);
  return { from, to: addDaysToDateKey(from, 41) };
}

/**
 * Bugün ekranının geriye baktığı gün sayısı ("Dünden kalanlar"): bugünden önceki 7 günün açık görevleri. Daha eski açık
 * görev Bugün'e gelmez, Plan'da kendi gününde kalır (biriken bir yığın olmasın).
 */
export const CARRYOVER_DAYS = 7;

/**
 * Görev listesinin okunan aralığı: `dateKey`'in ayının ızgarası. Izgara bugünü içeriyorsa başı en az CARRYOVER_DAYS gün
 * geriye uzatılır; Bugün'ün "Dünden kalanlar"ı ayın ilk günlerinde de aynı listeden okunur, ayrı istek gerekmez.
 * Bugün (varsayılan aralık), Plan ve Gün Akışı aynı hesabı kullanır: aynı ayda üçü aynı istektir. En çok 48 gün
 * (list_tasks_in_date_range sınırı 63).
 */
export function getTaskListRange(
  dateKey: string = getIstanbulDateKey(),
  todayKey: string = getIstanbulDateKey(),
): { from: TaskDateKey; to: TaskDateKey } {
  const grid = getMonthGridRange(dateKey);
  if (!isTaskDateKey(todayKey) || todayKey < grid.from || todayKey > grid.to) return grid;
  const carryFrom = addDaysToDateKey(todayKey, -CARRYOVER_DAYS);
  return carryFrom < grid.from ? { from: carryFrom, to: grid.to } : grid;
}
