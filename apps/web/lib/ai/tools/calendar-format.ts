// Takvim araçlarının kullanıcıya görünen Türkçe metinleri (onay kartı) ve okunur tarih biçimleri. Saf, yalnız sunucu.
//
// Tarih biçimi: "14 Kasım Cumartesi 15:00-16:00". Yıl, referans yıldan (bugünün İstanbul yılı) farklıysa eklenir:
// "5 Ocak 2027 Salı". Tüm gün: "14 Kasım Cumartesi, tüm gün"; birden çok gün: "14 Kasım Cumartesi - 16 Kasım
// Pazartesi, tüm gün". Gece yarısını geçen saatli: "14 Kasım Cumartesi 23:00 - 15 Kasım Pazar 01:00".

import { getIstanbulDateKey, type TaskDateKey } from "@lumimate/shared";
import { weekdayName } from "../../integrations/google-calendar/recurrence.ts";
import { formatTurkishDate, isoWeekday } from "../../integrations/google-calendar/time.ts";
import type { CalendarEvent } from "../../integrations/google-calendar/types.ts";

/** Biçimlenecek zaman: `ResolvedTiming` ile aynı alan adları (tüm günde `endDate` DAHİL son gün, saatler null). */
export type WhenInput = {
  allDay: boolean;
  startDate: string;
  startTime: string | null;
  endDate: string;
  endTime: string | null;
};

/** Bugünün İstanbul yılı: kart tarihlerinde yıl yalnız bundan farklıysa yazılır. */
export function referenceYear(now: Date): number {
  return Number(getIstanbulDateKey(now).slice(0, 4));
}

/** "14 Kasım Cumartesi" (yıl farklıysa "5 Ocak 2027 Salı"). */
export function formatDayLabel(dateKey: string, year?: number): string {
  const key = dateKey as TaskDateKey;
  const full = formatTurkishDate(key);
  const dayMonth = year !== undefined && Number(key.slice(0, 4)) === year ? full.replace(/\s\d+$/, "") : full;
  return `${dayMonth} ${weekdayName(isoWeekday(key))}`;
}

export function formatWhen(when: WhenInput, year?: number): string {
  const startDay = formatDayLabel(when.startDate, year);
  if (when.allDay) {
    return when.endDate === when.startDate
      ? `${startDay}, tüm gün`
      : `${startDay} - ${formatDayLabel(when.endDate, year)}, tüm gün`;
  }
  if (when.endDate === when.startDate) return `${startDay} ${when.startTime}-${when.endTime}`;
  return `${startDay} ${when.startTime} - ${formatDayLabel(when.endDate, year)} ${when.endTime}`;
}

export function eventWhen(event: Pick<CalendarEvent, "allDay" | "start" | "end">): WhenInput {
  return {
    allDay: event.allDay,
    startDate: event.start.date,
    startTime: event.allDay ? null : event.start.time,
    endDate: event.end.date,
    endTime: event.allDay ? null : event.end.time,
  };
}

/** Kart uyarıları ve sabit satırlar. Hepsi `normalizePreview`'un 140 karakter sınırına sığar. */
export const CALENDAR_CARD_TEXT = {
  irreversible: "Geri alınamaz.",
  onlyThisOccurrenceUpdate: "Yalnız bu tekrar değişir; serinin diğer tekrarları aynı kalır.",
  onlyThisOccurrenceDelete: "Yalnız bu tekrar silinir; serinin diğer tekrarları kalır.",
  defaultDuration: "Bitiş saati belirtilmedi; 1 saat varsayıldı.",
  recurringCreateNotUndoable: "Tekrarlı etkinlik buradan geri alınamaz; gerekirse Google Takvim'den silinebilir.",
  notesReplaced: "Mevcut not tamamen değişir; içindeki toplantı bağlantıları silinebilir.",
  notesNotUndoable: "Not değişikliği geri alınamaz.",
  notUndoable: "Bu değişiklik geri alınamaz.",
} as const;

/** Başka katılımcısı olan etkinlik: değişiklik onların takviminde de görünür, kimseye e-posta gitmez. */
export function attendeeWarning(count: number, action: "update" | "delete"): string {
  return action === "update"
    ? `${count} katılımcının takviminde de değişir; kimseye e-posta gitmez (Google Takvim kullanmayanlar değişikliği görmeyebilir).`
    : `${count} katılımcının takviminden de silinir; kimseye e-posta gitmez (Google Takvim kullanmayanlar bunu görmeyebilir).`;
}
