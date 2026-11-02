import { addDaysToDateKey, isTaskDateKey, parseTaskDateKey, type TaskDateKey } from "@lumimate/shared";

// Görev detayındaki "Ertele" menüsünün seçenekleri. Erteleme görevi ileri taşır: yalnız mevcut tarihten sonraki
// seçenekler gösterilir. Tarihler Europe/Istanbul bugününe göredir; aynı güne düşen seçenekten ilki kalır.

export type PostponeOptionId = "next-day" | "tomorrow" | "weekend" | "next-week";

export type PostponeOption = {
  id: PostponeOptionId;
  label: string;
  dateKey: TaskDateKey;
};

function weekdayOf(dateKey: TaskDateKey) {
  return parseTaskDateKey(dateKey).getUTCDay();
}

/** Bugünden sonraki ilk cumartesi (bugün cumartesiyse bir sonraki). */
export function nextWeekendKey(todayKey: TaskDateKey): TaskDateKey {
  const days = (6 - weekdayOf(todayKey) + 7) % 7 || 7;
  return addDaysToDateKey(todayKey, days);
}

/** Bugünden sonraki ilk pazartesi (bugün pazartesiyse bir sonraki). */
export function nextWeekKey(todayKey: TaskDateKey): TaskDateKey {
  const days = (1 - weekdayOf(todayKey) + 7) % 7 || 7;
  return addDaysToDateKey(todayKey, days);
}

export function postponeOptions(dueDate: string, todayKey: string): PostponeOption[] {
  if (!isTaskDateKey(todayKey) || !isTaskDateKey(dueDate)) return [];
  const tomorrow = addDaysToDateKey(todayKey, 1);
  const candidates: PostponeOption[] = [
    { id: "tomorrow", label: "Yarın", dateKey: tomorrow },
    { id: "weekend", label: "Hafta sonu", dateKey: nextWeekendKey(todayKey) },
    { id: "next-week", label: "Gelecek hafta", dateKey: nextWeekKey(todayKey) },
  ];
  // Yarın ya da sonrasına planlı görev için bir gün sonrası da sunulur (eski "Ertesi güne").
  if (dueDate >= tomorrow) candidates.unshift({ id: "next-day", label: "Ertesi gün", dateKey: addDaysToDateKey(dueDate, 1) });

  const seen = new Set<string>();
  return candidates
    .filter((option) => option.dateKey > dueDate)
    .filter((option) => {
      if (seen.has(option.dateKey)) return false;
      seen.add(option.dateKey);
      return true;
    })
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}
