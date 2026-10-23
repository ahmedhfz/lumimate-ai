import {
  addDaysToDateKey,
  getIstanbulDateKey,
  isTaskDateKey,
  parseTaskDateKey,
  type TaskDateKey,
} from "@lumimate/shared";

function asDateKey(value: string): TaskDateKey {
  if (!isTaskDateKey(value)) throw new Error("Geçersiz tarih.");
  return value;
}

function formatCalendarDate(dateKey: TaskDateKey, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("tr-TR", { ...options, timeZone: "UTC" }).format(parseTaskDateKey(dateKey));
}

export function addDays(date: Date, amount: number) {
  return parseTaskDateKey(addDaysToDateKey(getIstanbulDateKey(date), amount));
}

export function getWeekStartDateKey(dateKey: string = getIstanbulDateKey()): TaskDateKey {
  const key = asDateKey(dateKey);
  const day = parseTaskDateKey(key).getUTCDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  return addDaysToDateKey(key, mondayOffset);
}

export function getWeekStart(date = new Date()) {
  return parseTaskDateKey(getWeekStartDateKey(getIstanbulDateKey(date)));
}

export function getWeekDays(dateKey: string = getIstanbulDateKey()) {
  const todayKey = getIstanbulDateKey();
  const startKey = getWeekStartDateKey(dateKey);

  return Array.from({ length: 7 }, (_, index) => {
    const key = addDaysToDateKey(startKey, index);

    return {
      key,
      day: formatCalendarDate(key, { weekday: "long" }),
      date: formatCalendarDate(key, { day: "numeric", month: "short" }),
      today: key === todayKey,
    };
  });
}

/**
 * Ayın 42 günlük (6 hafta, Pazartesi başlangıçlı) takvim ızgarasının aralığı; `getMonthDays` ile aynı günleri
 * kapsar. Varsayılan görev aralığı ve Plan aynı hesabı buradan kullanır (aynı ayda ikisi aynı istek olur).
 */
export function getMonthGridRange(dateKey: string = getIstanbulDateKey()): { from: TaskDateKey; to: TaskDateKey } {
  const key = asDateKey(dateKey);
  const from = getWeekStartDateKey(`${key.slice(0, 7)}-01`);
  return { from, to: addDaysToDateKey(from, 41) };
}

export function getMonthDays(dateKey: string = getIstanbulDateKey()) {
  const todayKey = getIstanbulDateKey();
  const selectedKey = asDateKey(dateKey);
  const selected = parseTaskDateKey(selectedKey);
  const month = selected.getUTCMonth();
  const firstOfMonth = `${selected.getUTCFullYear()}-${String(month + 1).padStart(2, "0")}-01` as TaskDateKey;
  const firstDay = parseTaskDateKey(firstOfMonth).getUTCDay();
  const mondayOffset = firstDay === 0 ? -6 : 1 - firstDay;
  const startKey = addDaysToDateKey(firstOfMonth, mondayOffset);

  return Array.from({ length: 42 }, (_, index) => {
    const key = addDaysToDateKey(startKey, index);
    const date = parseTaskDateKey(key);

    return {
      key,
      dayNumber: date.getUTCDate(),
      weekday: formatCalendarDate(key, { weekday: "short" }),
      currentMonth: date.getUTCMonth() === month,
      today: key === todayKey,
    };
  });
}
