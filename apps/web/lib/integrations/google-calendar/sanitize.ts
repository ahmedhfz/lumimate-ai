import { invalidInput } from "./errors.ts";
import type { CalendarAccess, CalendarEvent, CalendarSummary, ListEventsResult } from "./types.ts";

/**
 * Takvim metni (başlık, açıklama, konum, takvim adı) güvenilmeyen içeriktir: başkaları yazabilir, HTML ya da
 * yönerge taklidi içerebilir. Bu dosya iki katman sunar:
 * - `toPlainText`: istemcinin normalize ettiği etkinlikte kullanılan düz metin (HTML ayıklanır, bağlantılar kalır).
 * - `toModelEvent` / `toModelListResult` / `toModelCalendar`: asistana (modele) verilecek dar ve temiz görünüm:
 *   bağlantılar `[bağlantı]`, e-postalar `[e-posta]` olur; e-posta adresi, htmlLink, konferans, ek ve
 *   extendedProperties taşınmaz; katılımcılar yalnız sayıdır; toplam boyut tavanlıdır.
 * Temizleme yönerge enjeksiyonunu tek başına önlemez; araç katmanı bu metni "veri" olarak çerçevelemelidir.
 */

export const MODEL_TEXT_LIMITS = { title: 200, location: 200, notes: 500, calendarName: 100 } as const;
export const MODEL_PAYLOAD_MAX_CHARS = 6000;
const COMPACT_NOTES_LENGTH = 100;

export const LINK_PLACEHOLDER = "[bağlantı]";
export const EMAIL_PLACEHOLDER = "[e-posta]";

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  deg: "°",
  times: "×",
  shy: "",
  zwj: "",
  zwnj: "",
  lrm: "",
  rlm: "",
};

/**
 * Kod noktası aralıklarından karakter sınıfı. Görünmez karakterler kaynakta düz yazılmaz (okunamaz, düzenleyicide
 * kaybolur; U+2028/2029 düzenli ifade sabitini bozar); sayısal aralıktan kurulur.
 */
function charClass(ranges: ReadonlyArray<readonly [number, number]>): RegExp {
  const body = ranges
    .map(([from, to]) => (from === to ? String.fromCharCode(from) : `${String.fromCharCode(from)}-${String.fromCharCode(to)}`))
    .join("");
  return new RegExp(`[${body}]`, "g");
}

// C0/C1 kontrol karakterleri (\t, \n, \r ve satır benzeri ayırıcılar `LINE_LIKE` ile ayrı ele alınır).
const CONTROL_CHARS = charClass([
  [0x00, 0x08],
  [0x0e, 0x1f],
  [0x7f, 0x84],
  [0x86, 0x9f],
]);
// Dikey sekme, form feed, NEL, satır/paragraf ayırıcı: çok satırlıda satır sonu, tek satırlıda boşluk olur.
const LINE_LIKE = charClass([
  [0x0b, 0x0c],
  [0x85, 0x85],
  [0x2028, 0x2029],
]);
// Sıfır genişlikli, yön (bidi) denetim ve görünmez biçim karakterleri. Emoji dizilerini bozmamak için ZWJ (U+200D)
// ve emoji/metin varyasyon seçicileri (U+FE0E, U+FE0F) bırakılır.
const INVISIBLE_CHARS = charClass([
  [0x00ad, 0x00ad], // yumuşak tire
  [0x034f, 0x034f],
  [0x061c, 0x061c], // Arapça harf işareti (bidi)
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200c], // sıfır genişlikli boşluk, ZWNJ
  [0x200e, 0x200f], // LRM, RLM
  [0x202a, 0x202e], // bidi gömme/geçersiz kılma
  [0x2060, 0x206f], // word joiner, bidi yalıtım (U+2066-2069) vb.
  [0x3164, 0x3164],
  [0xfe00, 0xfe0d],
  [0xfeff, 0xfeff], // BOM / ZWNBSP
  [0xffa0, 0xffa0],
  [0xfff9, 0xfffb],
]);

const SCHEME_URL = /\b(?:https?|ftp|file|javascript|data|vbscript|mailto|tel|sms|callto|zoommtg|msteams|ms-teams|webcal):[^\s<>"']+/gi;
const WWW_URL = /\bwww\.[^\s<>"']+/gi;
// Şemasız ama yol içeren alan adı (ör. meet.google.com/abc-defg-hij, zoom.us/j/123). Yolsuz "ornek.com" bırakılır.
const BARE_URL = /\b(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"']*/gi;
const EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;

/** HTML varlıklarını tek geçişte çözer (`&amp;lt;` → `&lt;`; çift çözme yapılmaz). */
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,31});/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const codePoint = entity[1] === "x" || entity[1] === "X" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      if (!Number.isFinite(codePoint) || codePoint <= 0 || codePoint > 0x10ffff) return "";
      if (codePoint >= 0xd800 && codePoint <= 0xdfff) return "";
      return String.fromCodePoint(codePoint);
    }
    const named = NAMED_ENTITIES[entity.toLowerCase()];
    return named === undefined ? match : named;
  });
}

/** HTML etiketlerini ayıklar; blok etiketleri satır sonuna çevirir; script/style vb. içeriğiyle birlikte atılır. */
export function stripHtml(text: string): string {
  return text
    .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
    .replace(/<(script|style|iframe|object|embed|noscript|template|svg|math|head|title)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\/\s*(?:p|div|li|ul|ol|tr|table|h[1-6]|blockquote|pre|section|article|header|footer)\s*>/gi, "\n")
    .replace(/<\s*(?:li|tr|p|div|h[1-6])\b[^<>]*>/gi, "\n")
    .replace(/<\/\s*(?:td|th)\s*>/gi, " ")
    .replace(/<\/?[a-z][^<>]*>/gi, "")
    .replace(/<[a-z!/?][^<>]*$/i, "");
}

function removeInvisible(text: string, multiline: boolean): string {
  let out = text.replace(/\r\n?/g, "\n");
  out = out.replace(/\t/g, " ").replace(LINE_LIKE, multiline ? "\n" : " ");
  out = out.replace(CONTROL_CHARS, "").replace(INVISIBLE_CHARS, "");
  return out.normalize("NFC");
}

function collapseWhitespace(text: string, multiline: boolean): string {
  if (!multiline) return text.replace(/\s+/g, " ").trim();
  return text
    .split("\n")
    .map((line) => line.replace(/[^\S\n]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

/** Kod noktası güvenli kırpma; kırpıldıysa sonuna "…" eklenir. */
export function truncateText(text: string, maxLength: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  return `${chars.slice(0, Math.max(0, maxLength - 1)).join("").trimEnd()}…`;
}

/** Bağlantının sonuna yapışan noktalama ve eşi olmayan kapanış parantezi bağlantıdan sayılmaz. */
function linkWithTrailing(match: string): string {
  let end = match.length;
  for (;;) {
    const last = match[end - 1];
    if (last && ".,;:!?".includes(last)) {
      end -= 1;
      continue;
    }
    if (last === ")") {
      const body = match.slice(0, end);
      if ((body.match(/\)/g) ?? []).length > (body.match(/\(/g) ?? []).length) {
        end -= 1;
        continue;
      }
    }
    break;
  }
  return `${LINK_PLACEHOLDER}${match.slice(end)}`;
}

export function replaceLinksAndEmails(text: string): string {
  return text
    .replace(SCHEME_URL, linkWithTrailing)
    .replace(WWW_URL, linkWithTrailing)
    .replace(BARE_URL, linkWithTrailing)
    .replace(EMAIL, EMAIL_PLACEHOLDER);
}

export type PlainTextOptions = {
  /** Kaynak HTML olabilir (Google açıklama alanı): etiketler ayıklanır, varlıklar çözülür. */
  html?: boolean;
  multiline?: boolean;
  /** Bağlantılar ve e-postalar yer tutucuyla değiştirilsin mi (model görünümü). */
  redactLinks?: boolean;
  maxLength?: number;
};

/** Güvenilmeyen metni düz, tek biçimli metne çevirir. Dize olmayan girdi → "". */
export function toPlainText(value: unknown, options: PlainTextOptions = {}): string {
  if (typeof value !== "string" || value.length === 0) return "";
  const multiline = options.multiline ?? false;
  // Düzenli ifadelerin süresini sınırlamak için ön kesim: çıktı tavanının birkaç katı (HTML etiket payı dahil).
  const preCut = options.maxLength === undefined ? 20000 : options.maxLength * 4 + 500;
  let text = value.length > preCut ? value.slice(0, preCut) : value;
  if (options.html) {
    text = stripHtml(text);
    text = decodeHtmlEntities(text);
    // Çözülen `&lt;script&gt;` gibi kaçışlı etiketler de metin olarak taşınmaz.
    text = stripHtml(text);
  }
  text = removeInvisible(text, multiline);
  if (options.redactLinks) text = replaceLinksAndEmails(text);
  text = collapseWhitespace(text, multiline);
  return options.maxLength === undefined ? text : truncateText(text, options.maxLength);
}

/**
 * Modelin/kullanıcının yazdığı metni Google'a göndermeden önce temizler: kontrol ve görünmez karakterler atılır,
 * boşluk daraltılır. Kırpmaz: sınırı aşan metin doğrulama hatasıdır (onay kartında görünen metin aynen yazılsın).
 */
export function normalizeWriteText(
  value: unknown,
  options: { label: string; maxLength: number; multiline?: boolean; required?: boolean },
): string | undefined {
  if (value === undefined || value === null) {
    if (options.required) throw invalidInput(`${options.label} gerekli.`);
    return undefined;
  }
  if (typeof value !== "string") throw invalidInput(`${options.label} metin olmalı.`);
  const text = collapseWhitespace(removeInvisible(value, options.multiline ?? false), options.multiline ?? false);
  if (options.required && text.length === 0) throw invalidInput(`${options.label} boş olamaz.`);
  if (Array.from(text).length > options.maxLength) {
    throw invalidInput(`${options.label} en fazla ${options.maxLength} karakter olabilir.`);
  }
  return text;
}

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/**
 * Takvim kimliğinin (çoğu zaman e-posta) modele verilebilecek kısa, kararlı ve geri çevrilemez anahtarı
 * (FNV-1a 32 bit, base36; ör. "c1k9x0q"). Geri eşleme `resolveCalendarKey` ile takvim listesi üzerinden yapılır.
 */
export function calendarKey(calendarId: string): string {
  let hash = FNV_OFFSET;
  for (const char of calendarId) {
    const code = char.codePointAt(0) ?? 0;
    hash ^= code;
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return `c${hash.toString(36)}`;
}

export function resolveCalendarKey<T extends Pick<CalendarSummary, "id">>(key: string, calendars: T[]): T | undefined {
  return calendars.find((calendar) => calendarKey(calendar.id) === key);
}

/** Modelin tek tutamakla etkinliğe başvurması için: `<takvimAnahtarı>:<etkinlikId>`. */
export function eventRef(event: Pick<CalendarEvent, "calendarId" | "id">): string {
  return `${calendarKey(event.calendarId)}:${event.id}`;
}

export function parseEventRef(ref: unknown): { calendarKey: string; eventId: string } | null {
  if (typeof ref !== "string") return null;
  const match = /^(c[0-9a-z]{1,8}):([^\s:]{1,1024})$/.exec(ref.trim());
  return match ? { calendarKey: match[1], eventId: match[2] } : null;
}

export type ModelCalendar = {
  key: string;
  name: string;
  primary: boolean;
  access: CalendarAccess;
  selected: boolean;
};

function modelCalendarName(calendar: Pick<CalendarSummary, "name" | "primary">): string {
  const name = toPlainText(calendar.name, { redactLinks: true, maxLength: MODEL_TEXT_LIMITS.calendarName });
  const meaningful = name.replace(/\[(?:e-posta|bağlantı)\]/g, "").replace(/[\s.,;:()-]/g, "");
  if (meaningful.length > 0) return name;
  return calendar.primary ? "Ana takvim" : "Paylaşılan takvim";
}

export function toModelCalendar(calendar: CalendarSummary): ModelCalendar {
  return {
    key: calendarKey(calendar.id),
    name: modelCalendarName(calendar),
    primary: calendar.primary,
    access: calendar.access,
    selected: calendar.selected,
  };
}

export type ModelEvent = {
  ref: string;
  title: string;
  calendar?: string;
  allDay: boolean;
  /** Saatli: "YYYY-MM-DD HH:MM"; tüm gün: "YYYY-MM-DD". */
  start: string;
  /** Saatli: "YYYY-MM-DD HH:MM"; tüm gün: dahil son gün "YYYY-MM-DD". */
  end: string;
  location?: string;
  notes?: string;
  recurring?: true;
  busy: boolean;
  myResponse?: CalendarEvent["myResponse"];
  otherAttendees?: number;
  isOrganizer: boolean;
  canEdit: boolean;
  createdByLumiMate?: true;
};

function momentLabel(moment: CalendarEvent["start"]): string {
  return moment.time ? `${moment.date} ${moment.time}` : moment.date;
}

/** Tek etkinliğin modele verilecek güvenli görünümü. */
export function toModelEvent(event: CalendarEvent, context: { calendarName?: string } = {}): ModelEvent {
  // Başlık ve konum Google'da düz metindir (etiket ayıklanmaz); açıklama HTML olabilir, savunma için yeniden ayıklanır.
  const title = toPlainText(event.title, { redactLinks: true, maxLength: MODEL_TEXT_LIMITS.title });
  const location = toPlainText(event.location, { redactLinks: true, maxLength: MODEL_TEXT_LIMITS.location });
  const notes = toPlainText(event.notes, {
    html: true,
    multiline: true,
    redactLinks: true,
    maxLength: MODEL_TEXT_LIMITS.notes,
  });
  const model: ModelEvent = {
    ref: eventRef(event),
    title: title || "(başlıksız)",
    allDay: event.allDay,
    start: momentLabel(event.start),
    end: momentLabel(event.end),
    busy: event.busy,
    isOrganizer: event.isOrganizer,
    canEdit: event.canEdit,
  };
  if (context.calendarName) model.calendar = context.calendarName;
  if (location) model.location = location;
  if (notes) model.notes = notes;
  if (event.recurring) model.recurring = true;
  if (event.myResponse) model.myResponse = event.myResponse;
  if (event.otherAttendeeCount > 0) model.otherAttendees = event.otherAttendeeCount;
  if (event.createdByLumiMate) model.createdByLumiMate = true;
  return model;
}

export type ModelEventList = {
  events: ModelEvent[];
  /** Boyut tavanı yüzünden sondan atılan etkinlik var. */
  truncated: boolean;
  /** Boyut tavanı yüzünden notlar kısaltıldı. */
  notesShortened: boolean;
};

function fitEvents(models: ModelEvent[], budget: number): ModelEventList {
  if (JSON.stringify(models).length <= budget) return { events: models, truncated: false, notesShortened: false };

  let notesShortened = false;
  const compact = models.map((model) => {
    if (!model.notes || Array.from(model.notes).length <= COMPACT_NOTES_LENGTH) return model;
    notesShortened = true;
    return { ...model, notes: truncateText(model.notes, COMPACT_NOTES_LENGTH) };
  });

  const kept: ModelEvent[] = [];
  let size = 2; // "[]"
  for (const model of compact) {
    const length = JSON.stringify(model).length + (kept.length > 0 ? 1 : 0);
    if (size + length > budget) break;
    kept.push(model);
    size += length;
  }
  return { events: kept, truncated: kept.length < compact.length, notesShortened };
}

function calendarNameMap(calendars: CalendarSummary[] | undefined): Map<string, string> {
  const names = new Map<string, string>();
  for (const calendar of calendars ?? []) names.set(calendar.id, modelCalendarName(calendar));
  return names;
}

/** Etkinlik listesinin model görünümü; JSON boyutu `maxChars`'ı aşarsa önce notlar kısalır, sonra sondan kırpılır. */
export function toModelEventList(
  events: CalendarEvent[],
  options: { calendars?: CalendarSummary[]; maxChars?: number } = {},
): ModelEventList {
  const names = calendarNameMap(options.calendars);
  const showCalendar = names.size > 1;
  const models = events.map((event) =>
    toModelEvent(event, { calendarName: showCalendar ? names.get(event.calendarId) : undefined }),
  );
  return fitEvents(models, options.maxChars ?? MODEL_PAYLOAD_MAX_CHARS);
}

export type ModelListResult = {
  events: ModelEvent[];
  /** 50 tavanı, okunmamış sayfa ya da boyut tavanı yüzünden eksik. */
  truncated: boolean;
  totalFound: number;
  notesShortened?: true;
  failedCalendars?: Array<{ calendar: string; reason: string }>;
  skippedCalendarCount?: number;
};

/** `listEvents` sonucunun modele verilecek tam görünümü (toplam ≈ `maxChars` karakter). */
export function toModelListResult(result: ListEventsResult, options: { maxChars?: number } = {}): ModelListResult {
  const maxChars = options.maxChars ?? MODEL_PAYLOAD_MAX_CHARS;
  const names = calendarNameMap(result.calendars);
  const envelope: ModelListResult = { events: [], truncated: result.truncated, totalFound: result.totalFound };
  if (result.failedCalendars.length > 0) {
    envelope.failedCalendars = result.failedCalendars.map((failed) => ({
      calendar: names.get(failed.calendarId) ?? calendarKey(failed.calendarId),
      reason: failed.code,
    }));
  }
  if (result.skippedCalendarCount > 0) envelope.skippedCalendarCount = result.skippedCalendarCount;

  // Zarfın kendi boyutu + bayraklar için pay bırak.
  const reserve = JSON.stringify({ ...envelope, truncated: true, notesShortened: true }).length;
  const fitted = toModelEventList(result.events, { calendars: result.calendars, maxChars: Math.max(200, maxChars - reserve) });
  envelope.events = fitted.events;
  envelope.truncated = result.truncated || fitted.truncated;
  if (fitted.notesShortened) envelope.notesShortened = true;
  return envelope;
}
