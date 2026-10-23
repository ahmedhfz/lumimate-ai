import { TASK_TIME_ZONE, isTaskDateKey, parseTaskDateKey } from "@lumimate/shared";
import { priorityLabel } from "@/lib/features/tasks/constants";
import type { AppTask } from "@/lib/features/tasks/types";
import { taskDurationMinutes, toMinutes } from "@/components/tasks/task-visuals";

// Bugün ve Gün Akışı ekranlarının saf hesapları (prototip P2/P3 renderVals karşılıkları).

const numberFormat = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

/** "1.240" (tr-TR binlik ayracı). */
export function formatCount(value: number): string {
  return numberFormat.format(Math.round(value));
}

/** "1,5 L" */
export function formatLiters(ml: number): string {
  return `${(ml / 1000).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })} L`;
}

/** Tamamlanmamış görev: durum "done" değil. */
export function isOpenTask(task: AppTask): boolean {
  return task.status !== "done";
}

/** "Salı, 20 Ekim" (P2/P3 tarih hapı). */
export function datePillLabel(dateKey: string): string {
  if (!isTaskDateKey(dateKey)) return dateKey;
  const date = parseTaskDateKey(dateKey);
  const weekday = new Intl.DateTimeFormat("tr-TR", { weekday: "long", timeZone: "UTC" }).format(date);
  const dayMonth = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" }).format(date);
  return `${weekday}, ${dayMonth}`;
}

/**
 * Görevin gerçek bitiş saati; kayıtta bitiş yoksa (end_time null → mapper varsayılanı) ya da boşsa null.
 * Aralık, süre ve kalan süre yalnız buna göre yazılır ("13:30–10:00" gibi yanlış aralık çıkmaz).
 */
export function taskEndTime(task: Pick<AppTask, "endTime" | "hasEndTime">): string | null {
  return task.hasEndTime === false || !task.endTime ? null : task.endTime;
}

/** "İş · 60 dk · Acil" (öncelik yalnız Yüksek/Acil iken; P2 metaOf). Bitiş saati yoksa süre yazılmaz. */
export function focusMetaLabel(task: AppTask): string {
  const parts: string[] = [task.category];
  const duration = taskEndTime(task) ? taskDurationMinutes(task) : 0;
  if (duration > 0) parts.push(`${duration} dk`);
  if (task.priority === "urgent" || task.priority === "high") parts.push(priorityLabel[task.priority]);
  return parts.join(" · ");
}

/** "11:30 – 12:30"; bitiş saati yoksa yalnız "11:30". */
export function timeRangeLabel(task: AppTask, separator = " – "): string {
  const end = taskEndTime(task);
  return end ? `${task.startTime}${separator}${end}` : task.startTime;
}

// getSnapshot (useSyncExternalStore) her render'da çağrılır: biçimleyici bir kez kurulur.
const istanbulClock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: TASK_TIME_ZONE,
});

/** Europe/Istanbul'da şu an (gün içi dakika). */
export function istanbulNowMinutes(date: Date = new Date()): number {
  const parts = istanbulClock.formatToParts(date);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return value("hour") * 60 + value("minute");
}

function durationLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} dk`;
  return rest === 0 ? `${hours} sa` : `${hours} sa ${rest} dk`;
}

/**
 * Görev şu an sürüyor mu: başlangıç ≤ şimdi < bitiş (Europe/Istanbul dakikası). Bitiş saati yoksa ya da başlangıçtan
 * sonra değilse yalnız başlangıç dakikası. Bugün'deki "şimdi" ve Gün Akışı'ndaki "Şu an" aynı kurala bağlıdır.
 */
export function isTaskInProgress(task: AppTask, nowMinutes: number): boolean {
  const start = toMinutes(task.startTime);
  const endTime = taskEndTime(task);
  const end = Math.max(endTime ? toMinutes(endTime) : start, start + 1);
  return start <= nowMinutes && nowMinutes < end;
}

/**
 * Göreve kalan süre (P2 eta): "48 dk sonra", "3 sa 18 dk sonra"; sürüyorsa "şimdi";
 * bitiş saati geçtiyse "süresi geçti" (prototipte saat sabit olduğu için bu durum yoktu).
 */
export function etaLabel(task: AppTask, nowMinutes: number): string {
  const start = toMinutes(task.startTime);
  if (start > nowMinutes) return `${durationLabel(start - nowMinutes)} sonra`;
  return isTaskInProgress(task, nowMinutes) ? "şimdi" : "süresi geçti";
}

/** Orb çevresindeki işaretler (P2 ticks): en fazla 36; fazlası orantılı doldurulur. */
export function orbTicks(taskCount: number, doneCount: number) {
  const count = Math.min(taskCount, 36);
  const filled = taskCount > 36 ? Math.round((doneCount / taskCount) * count) : doneCount;
  return Array.from({ length: count }, (_, index) => {
    const angle = (-90 + (index * 360) / Math.max(1, count)) * (Math.PI / 180);
    return {
      x: Math.round(112 + 104 * Math.cos(angle) - 4.5),
      y: Math.round(112 + 104 * Math.sin(angle) - 4.5),
      done: index < filled,
    };
  });
}

/** "Sıradaki" kartının tamamlama evresi (P2 phase): success → out → in → idle. */
export type FocusPhase = "idle" | "success" | "out" | "in";

// --- Gün Akışı ---------------------------------------------------------------

export type FlowState = "done" | "current" | "upcoming" | "target";

/**
 * P2/P3 stateOf: tamamlanan → done; son görev (en az 2 görev varken) → target (Hedef);
 * ilk açık görev → current (mavi vurgu; Bugün'deki "Sıradaki" kartıyla aynı görev); diğerleri → upcoming (Sonra).
 * "current" saate bakmaz: kartın etiketi "Şu an" yalnız görev sürerken (isTaskInProgress), değilse "Sıradaki".
 */
export function flowStates(tasks: AppTask[]): FlowState[] {
  const count = tasks.length;
  const firstOpen = tasks.findIndex(isOpenTask);
  return tasks.map((task, index) => {
    if (!isOpenTask(task)) return "done";
    if (index === count - 1 && count > 1) return "target";
    if (index === firstOpen) return "current";
    return "upcoming";
  });
}

/** Yolun tamamlanan ve "şu an"a kadarki kısmının sıra numaraları (yoksa -1). */
export function flowProgressIndexes(tasks: AppTask[]) {
  let lastDone = -1;
  tasks.forEach((task, index) => {
    if (!isOpenTask(task)) lastDone = index;
  });
  const firstOpen = tasks.findIndex(isOpenTask);
  return { lastDone, firstOpen };
}
