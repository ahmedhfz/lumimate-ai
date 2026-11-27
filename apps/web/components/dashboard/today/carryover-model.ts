import { addDaysToDateKey, isTaskDateKey, parseTaskDateKey, type TaskDateKey } from "@lumimate/shared";
import { CARRYOVER_DAYS } from "@/lib/features/date/range";
import type { AppTask } from "@/lib/features/tasks/types";
import {
  DAY_LAST_MINUTE,
  LATEST_SLOT_START,
  dativeDayLabel,
  fromMinutes,
  nextSlotStart,
  shortDateLabel,
  taskEndTime,
  toMinutes,
} from "@/components/tasks/task-visuals";
import { isOpenTask, isTaskMissed } from "./today-model";

// "Dünden kalanlar" ve "Günü kapat" (Bugün ekranı): saf hesaplar. Ton yargısızdır: kalanlar kırmızı bir yığın ya da
// sayaç olarak değil, tek dokunuşla karar verilecek kısa bir liste olarak gösterilir.

type DayRange = { from: string; to: string };

/** "Dünden kalanlar" penceresi: bugünden önceki CARRYOVER_DAYS gün (dün dahil, bugün hariç). */
export function carryoverWindow(todayKey: TaskDateKey): { from: TaskDateKey; to: TaskDateKey } {
  return { from: addDaysToDateKey(todayKey, -CARRYOVER_DAYS), to: addDaysToDateKey(todayKey, -1) };
}

/**
 * Liste pencerenin tamamını kapsıyor mu. Kapsamıyorsa (aralık henüz okunmadı ya da başka bir aralık yüklü) kalanlar
 * eksik olur; o zaman hiç gösterilmez, yanlış bir "bitti" izlenimi verilmez.
 */
export function coversCarryover(range: DayRange | null, todayKey: string): boolean {
  if (!range || !isTaskDateKey(todayKey)) return false;
  const window = carryoverWindow(todayKey);
  return range.from <= window.from && window.to <= range.to;
}

/**
 * Dünden kalanlar: penceredeki açık, tekrarsız görevler; en yakın gün önce, gün içinde saat sırasıyla.
 * Tekrarlayan görevin geçmiş örneği alınmaz (ertelenmiş örnek dahil): kaçan tekrar birikmez, o gün kaçmış sayılır ve
 * sıradaki gününde yenisi gelir (DECISIONS.md, 2026-11-11).
 */
export function selectCarryoverTasks(tasks: AppTask[], todayKey: string): AppTask[] {
  if (!isTaskDateKey(todayKey)) return [];
  const window = carryoverWindow(todayKey);
  return tasks
    .filter(
      (task) => isOpenTask(task) && !task.recurrence && window.from <= task.dueDate && task.dueDate <= window.to,
    )
    .sort((a, b) => b.dueDate.localeCompare(a.dueDate) || a.startTime.localeCompare(b.startTime));
}

/** Panelin ve girişin başlığı: hepsi dündense "Dünden kalanlar", değilse "Önceki günlerden kalanlar". */
export function carryoverTitle(tasks: AppTask[], todayKey: string): string {
  if (!isTaskDateKey(todayKey)) return "Önceki günlerden kalanlar";
  const yesterday = addDaysToDateKey(todayKey, -1);
  return tasks.every((task) => task.dueDate === yesterday) ? "Dünden kalanlar" : "Önceki günlerden kalanlar";
}

const weekdayFormat = new Intl.DateTimeFormat("tr-TR", { weekday: "long", timeZone: "UTC" });

/** Satırın gün etiketi: "Dün", 2–6 gün önce gün adı ("Cuma"), daha eskisi tarih ("9 Kasım"). */
export function carryoverDayLabel(dateKey: string, todayKey: string): string {
  if (!isTaskDateKey(dateKey) || !isTaskDateKey(todayKey)) return dateKey;
  if (dateKey === addDaysToDateKey(todayKey, -1)) return "Dün";
  if (dateKey >= addDaysToDateKey(todayKey, -6)) {
    const name = weekdayFormat.format(parseTaskDateKey(dateKey));
    return name.charAt(0).toLocaleUpperCase("tr-TR") + name.slice(1);
  }
  return shortDateLabel(dateKey, todayKey);
}

/**
 * Giriş satırının alt metni: iki göreve kadar adları, daha çoğunda ilkinin adı ve "ve N görev daha" (telefonda tek
 * satıra sığsın). Sayaç rozeti değil, ne kaldığını söyler.
 */
export function previewTitles(tasks: AppTask[]): string {
  const names = tasks.slice(0, tasks.length > 2 ? 1 : 2).map((task) => task.title.trim() || "Adsız görev");
  const rest = tasks.length - names.length;
  return rest > 0 ? `${names[0]} ve ${rest} görev daha` : names.join(", ");
}

/** Bitişsiz görevin dizilirken kapladığı yer. */
const OPEN_SLOT = 30;

/**
 * "Bugüne al"ın saatleri (görev kimliği → başlangıç/bitiş; yalnız değişenler). Saati bugün henüz geçmemiş görev (henüz
 * başlamamış ya da şu an sürüyor) saatini korur. Saati geçmiş görevler şimdiden sonraki ilk yarım saatten başlayarak eski
 * saat sırasıyla art arda dizilir (yeni görevin varsayılan saatiyle aynı kural: task-visuals > nextSlotStart): süre
 * korunur, bitişsiz görev bitişsiz kalır ve yarım saatlik yer kaplar; en geç 23:30'da başlar, bitiş en geç 23:59 (gün
 * sonu). Günde yer kalmadıysa (gece geç saatte bitiş şimdiden önceye düşüyorsa) saatli görev gün sonuna kadar sürer.
 * Böylece bugüne alınan saatli görev hemen "Kaçırılanlar"a düşmez, sıradaki ya da süren iş olur. Bitişsiz görev bir
 * andır: 23:30'dan sonra alınırsa saati geçmiş kalır. Saat bilinmiyorsa (null) hiçbir saat değişmez.
 */
export function todaySlots(
  tasks: AppTask[],
  nowMinutes: number | null,
): Map<string, { startTime: string; endTime: string }> {
  const slots = new Map<string, { startTime: string; endTime: string }>();
  if (nowMinutes === null) return slots;
  let cursor = nextSlotStart(nowMinutes);
  const late = tasks
    .filter((task) => isTaskMissed(task, nowMinutes))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  for (const task of late) {
    const start = Math.min(cursor, LATEST_SLOT_START);
    const end = taskEndTime(task);
    const duration = end ? Math.max(0, toMinutes(end) - toMinutes(task.startTime)) : 0;
    const endMinutes = Math.max(start, Math.min(DAY_LAST_MINUTE, start + duration));
    slots.set(task.id, {
      startTime: fromMinutes(start),
      endTime: end ? fromMinutes(endMinutes <= nowMinutes ? DAY_LAST_MINUTE : endMinutes) : "",
    });
    cursor = start + (duration || OPEN_SLOT);
  }
  return slots;
}

/** "Günü kapat" girişinin göründüğü saat (Europe/Istanbul): 20:00. Bildirimden gelen adres (?close=day) her saatte açar. */
export const CLOSE_DAY_FROM_MINUTES = 20 * 60;

export type CloseDayModel = {
  /** Yarına taşınabilecekler: bugünün açık, tekrarsız görevleri (saat sırasıyla). */
  movable: AppTask[];
  /** Açık tekrarlı görevler: taşınmaz, sıradaki gününde yenisi gelir. */
  recurringCount: number;
  doneCount: number;
  totalCount: number;
};

/** Günü kapat paneli: bugünün görevlerinden (selectTasksForDate) taşınabilecekler ve günün kısa özeti. */
export function closeDayModel(todayTasks: AppTask[]): CloseDayModel {
  const open = todayTasks.filter(isOpenTask);
  const movable = open.filter((task) => !task.recurrence);
  return {
    movable,
    recurringCount: open.length - movable.length,
    doneCount: todayTasks.length - open.length,
    totalCount: todayTasks.length,
  };
}

/**
 * Panel açılınca seçili gelen görevler: saati gelmiş olanlar (kaçırılan ya da şu an süren). Akşamın henüz başlamamış
 * planı (ör. 22:30 "Kitap oku") seçili gelmez, bugünde kalır; dokunarak seçilebilir. Saat bilinmiyorsa hepsi seçilir.
 */
export function closeDayPreselected(movable: AppTask[], nowMinutes: number | null): AppTask[] {
  if (nowMinutes === null) return movable;
  return movable.filter((task) => toMinutes(task.startTime) <= nowMinutes);
}

/**
 * Giriş görünür mü: akşam (CLOSE_DAY_FROM_MINUTES'tan sonra), saati gelmiş taşınabilir görev var ve gün bu cihazda
 * kapatılmadı. Kalanların hepsi akşamın ilerisine planlıysa (ör. yalnız 22:30 "Kitap oku") giriş çıkmaz.
 */
export function shouldOfferCloseDay(model: CloseDayModel, nowMinutes: number | null, closedToday: boolean): boolean {
  if (closedToday || nowMinutes === null || nowMinutes < CLOSE_DAY_FROM_MINUTES) return false;
  return closeDayPreselected(model.movable, nowMinutes).length > 0;
}

/**
 * Taşıma toast'ı. Bugüne: "Görev bugüne alındı", "3 görev bugüne alındı". Başka güne (görev detayındaki ertelemeyle
 * aynı dil): "Görev yarına ertelendi", "3 görev yarına taşındı". Kısmi: "2 görev yarına taşındı, 1 görev taşınamadı".
 */
export function moveToastText(dateKey: string, todayKey: string, moved: number, total: number): string {
  if (dateKey === todayKey) {
    if (moved < total) return `${moved} görev bugüne alındı, ${total - moved} görev alınamadı`;
    return total === 1 ? "Görev bugüne alındı" : `${moved} görev bugüne alındı`;
  }
  const day = dativeDayLabel(dateKey, todayKey);
  if (moved < total) return `${moved} görev ${day} taşındı, ${total - moved} görev taşınamadı`;
  return total === 1 ? `Görev ${day} ertelendi` : `${moved} görev ${day} taşındı`;
}
