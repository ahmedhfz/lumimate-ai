import { TASK_TIME_ZONE } from "@lumimate/shared";
import { priorityLabel } from "@/lib/features/tasks/constants";
import type { AppTask } from "@/lib/features/tasks/types";
import { DAY_LAST_MINUTE, taskEndTime, timeRangeLabel, toMinutes } from "@/components/tasks/task-visuals";

// Bitiş saati yardımcıları görev detay paneliyle ortaktır (task-visuals); Bugün/Gün Akışı buradan da alır.
export { taskEndTime, timeRangeLabel };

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

/**
 * "11:30 – 12:30 · İş · Acil" (Sıradaki kartının başlık altı satırı; öncelik yalnız Yüksek/Acil iken). Süre yazılmaz:
 * saat aralığı aynı bilgiyi taşır.
 */
export function focusMetaLabel(task: AppTask): string {
  const parts: string[] = [timeRangeLabel(task), task.category];
  if (task.priority === "urgent" || task.priority === "high") parts.push(priorityLabel[task.priority]);
  return parts.join(" · ");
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

const DAY_END_MINUTES = 24 * 60;

/**
 * Görevin bitiş dakikası; bitiş saati yoksa ya da başlangıçtan sonra değilse başlangıç + 1. Bitiş 23:59 gün sonudur
 * (24:00): saat kutusu ve gün sınırı 23:59'da durduğu için "gece yarısına kadar" böyle yazılır; görev 23:59'da da sürer.
 */
function taskEndMinutes(task: AppTask): number {
  const start = toMinutes(task.startTime);
  const endTime = taskEndTime(task);
  const end = endTime ? toMinutes(endTime) : start;
  return Math.max(end >= DAY_LAST_MINUTE ? DAY_END_MINUTES : end, start + 1);
}

/**
 * Görev şu an sürüyor mu: başlangıç ≤ şimdi < bitiş (Europe/Istanbul dakikası). Bitiş saati yoksa ya da başlangıçtan
 * sonra değilse yalnız başlangıç dakikası. Bugün'deki ve Gün Akışı'ndaki "Şimdi" bu kurala bağlıdır.
 */
export function isTaskInProgress(task: AppTask, nowMinutes: number): boolean {
  const start = toMinutes(task.startTime);
  return start <= nowMinutes && nowMinutes < taskEndMinutes(task);
}

/** Kaçırılan görev: tamamlanmamış ve bitişi (bitişsizse başlangıcı) geçmiş. 23:59'da biten görev gün içinde kaçmaz. */
export function isTaskMissed(task: AppTask, nowMinutes: number): boolean {
  return isOpenTask(task) && taskEndMinutes(task) <= nowMinutes;
}

/**
 * Odak sırası (Bugün'deki "Sıradaki" kartı ve Gün Akışı'ndaki mavi vurgu): önce şu an süren açık görev (birden fazlaysa
 * en erken biten), yoksa en yakın gelecek açık görev. Süresi geçmiş görev odak olmaz; "Kaçırılanlar"da toplanır.
 * nowMinutes null iken (sunucu / hidrasyon karesi) saat bilinmez: ilk açık görev.
 */
export function pickFocusTask(tasks: AppTask[], nowMinutes: number | null): AppTask | null {
  const open = tasks.filter(isOpenTask);
  if (nowMinutes === null) return open[0] ?? null;
  let running: AppTask | null = null;
  let next: AppTask | null = null;
  for (const task of open) {
    if (isTaskInProgress(task, nowMinutes)) {
      if (!running || taskEndMinutes(task) < taskEndMinutes(running)) running = task;
    } else if (toMinutes(task.startTime) > nowMinutes) {
      if (!next || toMinutes(task.startTime) < toMinutes(next.startTime)) next = task;
    }
  }
  return running ?? next;
}

/** Kaçırılanlar: süresi geçmiş açık görevler, listedeki (saat) sırasıyla. Saat bilinmiyorsa boş. */
export function missedTasks(tasks: AppTask[], nowMinutes: number | null): AppTask[] {
  if (nowMinutes === null) return [];
  return tasks.filter((task) => isTaskMissed(task, nowMinutes));
}

/**
 * Başka bir günün saat kuralı: geçmiş günde bütün açık görevler kaçırılmış, gelecek günde hepsi ileride sayılır
 * (odak ilk açık görev). Bugün için gerçek dakika (null: henüz bilinmiyor).
 */
export function dayNowMinutes(dateKey: string, todayKey: string, nowMinutes: number | null): number | null {
  if (dateKey < todayKey) return 24 * 60 + 1;
  if (dateKey > todayKey) return -1;
  return nowMinutes;
}

const priorityWeight: Record<AppTask["priority"], number> = { low: 0, medium: 1, high: 2, urgent: 3 };

/**
 * "Bugünü sadeleştir" önerisinin taşıyacağı görev: şu an sürmeyen açık görevlerden en düşük öncelikli olanı; eşitlikte
 * en geç başlayan. Tekrarlayan görev taşınmaz (kaçan tekrar birikmez, sıradaki gününde yenisi gelir). Uygun görev yoksa
 * null.
 */
export function pickPostponeCandidate(tasks: AppTask[], nowMinutes: number | null): AppTask | null {
  let pick: AppTask | null = null;
  for (const task of tasks) {
    if (!isOpenTask(task) || task.recurrence || (nowMinutes !== null && isTaskInProgress(task, nowMinutes))) continue;
    if (
      !pick ||
      priorityWeight[task.priority] < priorityWeight[pick.priority] ||
      (priorityWeight[task.priority] === priorityWeight[pick.priority] && task.startTime >= pick.startTime)
    ) {
      pick = task;
    }
  }
  return pick;
}

/**
 * Kısa mola görevinin saati: şimdiden sonraki ilk 5 dakikalık dilim, süre `minutes`. Gün içine sığmıyorsa ya da saat
 * bilinmiyorsa null.
 */
export function breakSlot(nowMinutes: number | null, minutes = 10): { startTime: string; endTime: string } | null {
  if (nowMinutes === null) return null;
  const start = Math.ceil(nowMinutes / 5) * 5;
  if (start + minutes > 23 * 60 + 59) return null;
  const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
  return { startTime: clock(start), endTime: clock(start + minutes) };
}

/**
 * Göreve kalan süre (P2 eta): "48 dk sonra", "3 sa 18 dk sonra"; sürüyorsa "Şimdi" (takvim satırındaki "Şimdi" hapıyla
 * aynı yazım); bitiş saati geçtiyse "Süresi geçti" (prototipte saat sabit olduğu için bu durum yoktu). Tek başına
 * hap/etiket olarak durduğu için cümle başı büyük harfle; cümle içinde "şimdi" (DESIGN_SYSTEM.md > Token'lar,
 * Tipografi ve İkonlar).
 */
export function etaLabel(task: AppTask, nowMinutes: number): string {
  const start = toMinutes(task.startTime);
  if (start > nowMinutes) return `${durationLabel(start - nowMinutes)} sonra`;
  return isTaskInProgress(task, nowMinutes) ? "Şimdi" : "Süresi geçti";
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

export type FlowState = "done" | "missed" | "current" | "upcoming" | "target";

/**
 * P2/P3 stateOf: tamamlanan → done; süresi geçmiş açık görev → missed (Bugün'deki "Kaçırılanlar"la aynı kural,
 * isTaskMissed; hedef de geçtiyse kaçırılmıştır); son görev (en az 2 görev varken) → target (Hedef); odak görevi
 * (pickFocusTask; Bugün'deki "Sıradaki" kartıyla aynı görev) → current (mavi vurgu); diğerleri → upcoming.
 * nowMinutes seçili günün saatidir (dayNowMinutes): geçmiş günde açık görevlerin hepsi kaçırılmış, gelecek günde hiçbiri;
 * null (saat henüz bilinmiyor) iken kaçırılan yok. Kartın etiketi "Şimdi" yalnız görev sürerken (isTaskInProgress),
 * değilse "Sıradaki".
 */
export function flowStates(tasks: AppTask[], focusId: string | null, nowMinutes: number | null): FlowState[] {
  const count = tasks.length;
  return tasks.map((task, index) => {
    if (!isOpenTask(task)) return "done";
    if (nowMinutes !== null && isTaskMissed(task, nowMinutes)) return "missed";
    if (index === count - 1 && count > 1) return "target";
    if (task.id === focusId) return "current";
    return "upcoming";
  });
}

/** Yoldaki sıvının bir parçası: düğüm sıra numaralarıyla (-1: ilk düğümden önceki giriş), `to` > `from`. */
export type FlowRun = { from: number; to: number; tone: "done" | "current" };

/**
 * Yoldaki sıvı. Mor (tamamlanan) yalnız art arda iki tamamlanan düğümün arasından akar (İlerleme'deki seri
 * boncuklarıyla aynı kural); tamamlanmamış bir düğümün (kaçırılan, odak, sonraki) üstünden geçmez. Mavi, odak görevine
 * bir önceki düğümden girer. leadIn: yol ilk düğümden önce başlıyor (≥768 dalga): giriş ilk düğüm ve haritanın
 * öncesindeki görevler (earlierDone) tamamlandıysa mor, odak ilk düğümse mavidir.
 */
export function flowLiquidRuns(
  states: FlowState[],
  focusIndex: number,
  { leadIn = false, earlierDone = true }: { leadIn?: boolean; earlierDone?: boolean } = {},
): FlowRun[] {
  const doneAt = (index: number) => (index < 0 ? earlierDone : states[index] === "done");
  const runs: FlowRun[] = [];
  let last: FlowRun | null = null;
  for (let index = leadIn ? 0 : 1; index < states.length; index += 1) {
    if (!doneAt(index - 1) || !doneAt(index)) continue;
    if (last && last.to === index - 1) {
      last.to = index;
    } else {
      last = { from: index - 1, to: index, tone: "done" };
      runs.push(last);
    }
  }
  if (focusIndex > 0 || (focusIndex === 0 && leadIn)) runs.push({ from: focusIndex - 1, to: focusIndex, tone: "current" });
  return runs;
}

/**
 * Vurgulu (mavi) görevin adı: görev sürüyorsa "Şimdi", henüz başlamadıysa "Sıradaki" (Bugün ile aynı görev:
 * pickFocusTask). "Şimdi" Bugün'deki kalan süre etiketi ve takvim hapıyla aynı kelimedir; lejantta "Sonra" ile çifttir.
 */
export function flowCurrentWord(live: boolean): string {
  return live ? "Şimdi" : "Sıradaki";
}

/** Kaçırılan görevin adı: Bugün'deki "Kaçırılanlar" hapıyla aynı kelime (lejantta "Tamamlandı" ile çift). */
export const FLOW_MISSED_WORD = "Kaçırıldı";

/**
 * Etiket: "Kaçırıldı · Ev", "Hedef · Sosyal", "Şimdi · İş" / "Sıradaki · İş" ya da kategori. Kaçırılan son görev
 * "Hedef" değil "Kaçırıldı" yazar. live: görev şu an sürüyor (isTaskInProgress). compact (dar alan): durum kelimesi
 * yalnız, kategori düşer ki etiket kırpılmasın (tam etiket düğmenin aria-label'ında).
 */
export function flowCardLabel(task: AppTask, state: FlowState, isGoal: boolean, live: boolean, compact = false): string {
  const word = state === "missed" ? FLOW_MISSED_WORD : isGoal ? "Hedef" : state === "current" ? flowCurrentWord(live) : null;
  if (!word) return task.category;
  return compact ? word : `${word} · ${task.category}`;
}

/**
 * Lejant öğeleri, akışın zaman sırasıyla: Tamamlandı, (haritada varsa) Kaçırıldı, Şimdi/Sıradaki, Sonra, Hedef.
 * "Kaçırıldı" yalnız haritada kaçırılan düğüm varken yer alır (telefonda dört öğe tek satıra sığar).
 */
export function flowLegendItems(currentLive: boolean, hasMissed: boolean): { label: string; state: FlowState }[] {
  return [
    { label: "Tamamlandı", state: "done" },
    ...(hasMissed ? [{ label: FLOW_MISSED_WORD, state: "missed" as const }] : []),
    { label: flowCurrentWord(currentLive), state: "current" },
    { label: "Sonra", state: "upcoming" },
    { label: "Hedef", state: "target" },
  ];
}
