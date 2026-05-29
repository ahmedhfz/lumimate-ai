import { getDateKey, getTodayDateKey, parseDateKey } from "@/lib/features/date/today-key";

export function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

export function getWeekStart(dateKey = getTodayDateKey()) {
  const date = parseDateKey(dateKey);
  const day = date.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + mondayOffset);

  return date;
}

export function getWeekDays(dateKey = getTodayDateKey()) {
  const todayKey = getTodayDateKey();
  const start = getWeekStart(dateKey);

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = getDateKey(date);

    return {
      key,
      day: new Intl.DateTimeFormat("tr-TR", { weekday: "long" }).format(date),
      date: new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short" }).format(date),
      today: key === todayKey,
    };
  });
}

export function getMonthDays(dateKey = getTodayDateKey()) {
  const todayKey = getTodayDateKey();
  const selected = parseDateKey(dateKey);
  const month = selected.getMonth();
  const firstOfMonth = new Date(selected.getFullYear(), month, 1);
  const firstDay = firstOfMonth.getDay();
  const mondayOffset = firstDay === 0 ? -6 : 1 - firstDay;
  const start = new Date(firstOfMonth);
  start.setDate(firstOfMonth.getDate() + mondayOffset);

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = getDateKey(date);

    return {
      key,
      dayNumber: date.getDate(),
      weekday: new Intl.DateTimeFormat("tr-TR", { weekday: "short" }).format(date),
      currentMonth: date.getMonth() === month,
      today: key === todayKey,
    };
  });
}
