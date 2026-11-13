import { addDaysToDateKey, isTaskDateKey, parseTaskDateKey, type TaskDateKey } from "@lumimate/shared";

// Kişisel API cevaplarındaki kısa Türkçe "message": HTTP Shortcuts / Tasker bunu bildirim ya da kısa uyarı olarak
// gösterebilir. Tek satır, birkaç kelime; görev başlığı 60 karakterde kısaltılır.

const TITLE_MAX = 60;

const numberFormat = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
const dayFormat = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", weekday: "long", timeZone: "UTC" });
const dayWithYearFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const ml = (value: number) => `${numberFormat.format(value)} ml`;

/** "Bugün", "Yarın", "Dün", "14 Kasım Cumartesi"; başka yılda "14 Kasım 2027". */
export function dayLabel(dateKey: string, todayKey: TaskDateKey) {
  if (dateKey === todayKey) return "Bugün";
  if (dateKey === addDaysToDateKey(todayKey, 1)) return "Yarın";
  if (dateKey === addDaysToDateKey(todayKey, -1)) return "Dün";
  if (!isTaskDateKey(dateKey)) return dateKey;
  const date = parseTaskDateKey(dateKey);
  return dateKey.slice(0, 4) === todayKey.slice(0, 4) ? dayFormat.format(date) : dayWithYearFormat.format(date);
}

export type TaskResult = {
  title: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  replayed: boolean;
};

/** "Görev eklendi: Dişçi · Yarın 15:00–16:00"; tekrar gelen istekte "Görev zaten eklenmişti: …". */
export function taskMessage(task: TaskResult, todayKey: TaskDateKey) {
  const time = task.startTime ? ` ${task.startTime}${task.endTime ? `–${task.endTime}` : ""}` : "";
  const lead = task.replayed ? "Görev zaten eklenmişti" : "Görev eklendi";
  return `${lead}: ${clip(task.title, TITLE_MAX)} · ${dayLabel(task.date, todayKey)}${time}`;
}

export type WaterResult = {
  addedMl: number;
  date: string;
  dayTotalMl: number;
  targetMl: number | null;
  replayed: boolean;
};

/** "250 ml su eklendi · Bugün 1.250 / 2.000 ml"; hedef yoksa yalnız toplam. */
export function waterMessage(water: WaterResult, todayKey: TaskDateKey) {
  const lead = water.replayed ? `Bu su kaydı zaten eklenmişti (${ml(water.addedMl)})` : `${ml(water.addedMl)} su eklendi`;
  const total = water.targetMl
    ? `${numberFormat.format(water.dayTotalMl)} / ${ml(water.targetMl)}`
    : ml(water.dayTotalMl);
  return `${lead} · ${dayLabel(water.date, todayKey)} ${total}`;
}
