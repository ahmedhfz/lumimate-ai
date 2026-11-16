import { addDaysToDateKey, isTaskDateKey, type TaskDateKey } from "@lumimate/shared";

// Küçük iCalendar (RFC 5545) üreticisi: yalnız takvim adresinin ihtiyacı olan VCALENDAR + VEVENT alt kümesi. Saf ve
// bağımlılıksızdır (kütüphane eklenmedi); kurallar:
// - Satırlar CRLF ile biter; 75 sekizliyi (UTF-8 bayt) aşan satır CRLF + tek boşlukla katlanır (RFC 5545 §3.1). Çok
//   baytlı karakter ve vekil çift (emoji) iki satıra bölünmez.
// - TEXT değerlerinde ters bölü, noktalı virgül, virgül ve satır sonu kaçışlanır (§3.3.11); izin verilmeyen kontrol
//   karakterleri (sekme dışında) atılır, eşleşmemiş vekil karakter U+FFFD olur.
// - Saatli zamanlar UTC'dir ("…Z", §3.3.5 biçim 2): VTIMEZONE gerekmez, her istemci aynı anı gösterir. Tüm gün
//   etkinlikleri VALUE=DATE ve hariç bitiş günüdür (§3.6.1).

export type IcsTime = { allDay: true; date: TaskDateKey } | { allDay: false; ms: number };

export type IcsEvent = {
  uid: string;
  summary: string;
  start: IcsTime;
  /** Saatli: bitiş anı (başlangıçtan sonra). Tüm gün: hariç bitiş günü. Verilmezse tüm günde ertesi gün. */
  end?: IcsTime;
  description?: string;
  url?: string;
  createdMs?: number;
  lastModifiedMs?: number;
  sequence?: number;
  /** true: meşgul göstermez (TRANSP:TRANSPARENT). */
  transparent?: boolean;
};

export type IcsCalendar = {
  prodId: string;
  name: string;
  description?: string;
  /** Takvimin varsayılan saat dilimi ipucu (X-WR-TIMEZONE); zamanlar yine UTC yazılır. */
  timeZone?: string;
  /** İstemcinin yeniden okuma aralığı ipucu (RFC 7986 REFRESH-INTERVAL ve X-PUBLISHED-TTL), ör. "PT1H". */
  refreshInterval?: string;
  /** DTSTAMP: beslemenin üretildiği an (METHOD:PUBLISH ile; RFC 5545 §3.8.7.2). */
  stampMs: number;
  events: readonly IcsEvent[];
};

const CRLF = "\r\n";
const MAX_LINE_OCTETS = 75;
/** Tek birimli süre: "PT1H", "PT30M", "P1D", "P1W". */
const DURATION_PATTERN = /^P(?:\d+[WD]|T\d+[HMS])$/;

/** TEXT değeri kaçışı (RFC 5545 §3.3.11). */
export function escapeIcsText(value: string): string {
  return value
    .toWellFormed()
    .replace(/\r\n?|\n/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function utf8Length(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  if (code < 0x10000) return 3;
  return 4;
}

/** Satırı 75 sekizlilik parçalara katlar (devam satırı boşlukla başlar ve boşluk sayılır). Karakterler bölünmez. */
export function foldIcsLine(line: string): string {
  const parts: string[] = [];
  let current = "";
  let octets = 0;
  let limit = MAX_LINE_OCTETS;
  for (const char of line) {
    const size = utf8Length(char);
    if (octets + size > limit) {
      parts.push(current);
      current = "";
      octets = 0;
      limit = MAX_LINE_OCTETS - 1;
    }
    current += char;
    octets += size;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

/** UTC anı → "20261116T120000Z" (saniye korunur, milisaniye atılır). */
export function formatIcsUtc(ms: number): string {
  if (!Number.isFinite(ms)) throw new Error("Geçersiz zaman.");
  const date = new Date(Math.floor(ms / 1000) * 1000);
  return (
    `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/** "2026-11-16" → "20261116". */
export function formatIcsDate(dateKey: TaskDateKey): string {
  if (!isTaskDateKey(dateKey)) throw new Error("Geçersiz tarih.");
  return dateKey.replaceAll("-", "");
}

function timeProperty(name: "DTSTART" | "DTEND", time: IcsTime): string {
  return time.allDay ? `${name};VALUE=DATE:${formatIcsDate(time.date)}` : `${name}:${formatIcsUtc(time.ms)}`;
}

function eventEnd(event: IcsEvent): IcsTime {
  if (event.end) return event.end;
  if (event.start.allDay) return { allDay: true, date: addDaysToDateKey(event.start.date, 1) };
  return event.start;
}

/** URI değeri (URL): kaçışlanmaz; satır sonu ve kontrol karakteri içeren adres yazılmaz. */
function safeUri(value: string | undefined): string | null {
  if (!value || /[\u0000-\u001f\u007f\s]/.test(value)) return null;
  return value;
}

function eventLines(event: IcsEvent, stamp: string): string[] {
  const end = eventEnd(event);
  if (end.allDay !== event.start.allDay) throw new Error("Başlangıç ve bitiş aynı türde olmalı.");
  const lines = [
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(event.uid)}`,
    `DTSTAMP:${stamp}`,
    timeProperty("DTSTART", event.start),
  ];
  // Saatli etkinlikte bitiş başlangıçla aynıysa DTEND yazılmaz (süresiz an; §3.6.1).
  const instant = !end.allDay && !event.start.allDay && end.ms === event.start.ms;
  if (!instant) lines.push(timeProperty("DTEND", end));
  lines.push(`SUMMARY:${escapeIcsText(event.summary)}`);
  if (event.description) lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
  const url = safeUri(event.url);
  if (url) lines.push(`URL:${url}`);
  if (event.createdMs !== undefined && Number.isFinite(event.createdMs)) lines.push(`CREATED:${formatIcsUtc(event.createdMs)}`);
  if (event.lastModifiedMs !== undefined && Number.isFinite(event.lastModifiedMs)) {
    lines.push(`LAST-MODIFIED:${formatIcsUtc(event.lastModifiedMs)}`);
  }
  if (event.sequence !== undefined && Number.isInteger(event.sequence) && event.sequence >= 0) {
    lines.push(`SEQUENCE:${event.sequence}`);
  }
  lines.push(`TRANSP:${event.transparent ? "TRANSPARENT" : "OPAQUE"}`);
  lines.push("END:VEVENT");
  return lines;
}

/** Bütün takvimi üretir: CRLF satır sonlu, katlanmış ve CRLF ile biten metin. */
export function buildIcsCalendar(calendar: IcsCalendar): string {
  const stamp = formatIcsUtc(calendar.stampMs);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${escapeIcsText(calendar.prodId)}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `NAME:${escapeIcsText(calendar.name)}`,
    `X-WR-CALNAME:${escapeIcsText(calendar.name)}`,
  ];
  if (calendar.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(calendar.description)}`);
    lines.push(`X-WR-CALDESC:${escapeIcsText(calendar.description)}`);
  }
  if (calendar.timeZone) lines.push(`X-WR-TIMEZONE:${escapeIcsText(calendar.timeZone)}`);
  if (calendar.refreshInterval && DURATION_PATTERN.test(calendar.refreshInterval)) {
    lines.push(`REFRESH-INTERVAL;VALUE=DURATION:${calendar.refreshInterval}`);
    lines.push(`X-PUBLISHED-TTL:${calendar.refreshInterval}`);
  }
  for (const event of calendar.events) lines.push(...eventLines(event, stamp));
  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}
