import { addDaysToDateKey, isTaskDateKey, parseTaskDateKey, type TaskDateKey } from "@lumimate/shared";

// Hızlı ekleme: görev adındaki Türkçe tarih/saat ifadesini yerelde (AI'sız) bulur. "yarın 9'da dişçi" → yarın, 09:00,
// "dişçi". Ayrıştırıcı yalnız bulur; ifadeyi metinden çıkarmak ve uygulamak formun işidir (çipten geri alınabilir).
//
// Kurallar (yanlış pozitifi azaltmak için bilinçli dar):
// - Tarih: bugün/yarın/öbür gün, haftanın günleri ("cuma", "haftaya cuma", "cumaya", "cuma günü"), hafta sonu,
//   gelecek hafta (pazartesi), haftaya (+7 gün), "3 gün/2 hafta sonra", "5 kasım (2027)", "5/11", "5.11.2026".
//   "pazar" ekli hâlde (pazara, pazarda) çarşı anlamına geldiği için ayrıştırılmaz; "cuma namazı" da ayrıştırılmaz.
//   Ay kısaltmaları (kas, eki, ara…) Türkçede sık kelimeler olduğu için yok. Yıl yoksa geçmiş tarih gelecek yıla gider.
// - Saat: "14:30", "14.30", "9'da", "3'te", "saat 9", "akşam 7'de", "sabah 8:30", "14:00-15:30".
//   Nokta ile yazılan ve geçerli bir gün.ay da olan ifade ("12.11") belirsizdir, ayrıştırılmaz; para/ölçü ("2.50 TL")
//   saat sayılmaz. Öğleden sonrası anlamı: başında sıfır olmayan tek haneli 1–6 saat 13–18 olur ("3'te" → 15:00).
// - Gün bölümü (sabah 09:00, öğle 13:00, öğleden sonra 15:00, akşam 19:00, gece 22:00) tek başına yalnız bir tarih
//   ifadesinin hemen ardından ("yarın akşam") ya da "bu" ile ("bu akşam") saat sayılır; "akşam yemeği",
//   "sabah yürüyüşü" görev adının parçası kalır.
// - Bağlantıların (http(s):// ya da www. ile başlayıp boşluğa kadar) içi aranmaz: paylaşılan başlıktaki
//   "…/2026/11/05/haber?t=14:30" tarih/saat sayılmaz ve ifade çıkarılırken bağlantı bozulmaz. Bağlantı dışındaki metin
//   eskisi gibi ayrıştırılır.

export type QuickToken = {
  /** Özgün metindeki aralık [start, end). */
  start: number;
  end: number;
  /** Özgün metindeki ifade ("Yarın", "9'da"). */
  text: string;
};

export type QuickDate = QuickToken & { dateKey: TaskDateKey };
export type QuickTime = QuickToken & { startTime: string; endTime?: string };
export type QuickParse = { date: QuickDate | null; time: QuickTime | null };

const FOLD: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  ö: "o",
  ş: "s",
  ü: "u",
  â: "a",
  î: "i",
  û: "u",
  "’": "'",
  "‘": "'",
  "`": "'",
  "´": "'",
  "ʼ": "'",
};

/**
 * Karşılaştırma metni: Türkçe küçük harf, aksansız, tek tip kesme işareti. Uzunluk özgün metinle aynıdır (her UTF-16
 * birimi tek birime eşlenir), böylece bulunan aralıklar özgün metne aynen uygulanır.
 */
export function normalizeQuickText(text: string): string {
  let out = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const lowered = char.toLocaleLowerCase("tr");
    const single = lowered.length === 1 ? lowered : char;
    out += FOLD[single] ?? single;
  }
  return out;
}

// Bağlantı (normalize metinde): şema ya da "www." ile başlar, boşluğa kadar sürer. Her karakteri, hiçbir kalıbın
// eşleşmediği ve kelime sınırı sayılan bir ayraçla değiştirilir; uzunluk korunduğu için aralıklar özgün metne aynen
// uygulanır. Ayraç boşluk değildir: bağlantı, tarih ile gün bölümü arasında kalırsa ("yarın <bağlantı> akşam") onları
// bitiştirmez.
const URL_PATTERN = /(?:https?:\/\/|www\.)[^\s<>"]+/g;
const URL_MASK = "\u0000";

function maskUrls(normalized: string): string {
  return normalized.replace(URL_PATTERN, (url: string, offset: number) =>
    // Kelimenin ortasındaki "www." ya da "http://" (ör. "awww.") bağlantı başı değildir.
    offset > 0 && /[a-z0-9]/.test(normalized[offset - 1]) ? url : URL_MASK.repeat(url.length),
  );
}

// Kelime sınırı: lookbehind yok (eski Safari'de sözdizimi hatası); önceki karakter ilk grupta yakalanır.
const B = "(^|[^a-z0-9'])";
const E = "(?=$|[^a-z0-9])";

const WEEKDAYS: Record<string, number> = {
  pazar: 0,
  pazartesi: 1,
  sali: 2,
  carsamba: 3,
  persembe: 4,
  cuma: 5,
  cumartesi: 6,
};
const WEEKDAY_ALT = "pazartesi|cumartesi|carsamba|persembe|sali|cuma|pazar";

const MONTHS = [
  "ocak",
  "subat",
  "mart",
  "nisan",
  "mayis",
  "haziran",
  "temmuz",
  "agustos",
  "eylul",
  "ekim",
  "kasim",
  "aralik",
];

const NUMBER_WORDS: Record<string, number> = {
  bir: 1,
  iki: 2,
  uc: 3,
  dort: 4,
  bes: 5,
  alti: 6,
  yedi: 7,
  sekiz: 8,
  dokuz: 9,
  on: 10,
};

// Gün bölümleri ve tek başına söylendiklerinde saatleri (öğle 13:00 formdaki hızlı çiple aynı).
const QUAL_ALT = "ogleden\\s+sonra|sabahleyin|sabahi|sabah|ogleyin|oglen|ogle|aksamustu|aksamleyin|aksami|aksam|geceleyin|gecesi|gece|ikindi";
type Qualifier = "sabah" | "ogle" | "ogleden" | "ikindi" | "aksamustu" | "aksam" | "gece";

function qualifierOf(word: string): Qualifier {
  if (word.startsWith("ogleden")) return "ogleden";
  if (word.startsWith("ogle")) return "ogle";
  if (word.startsWith("sabah")) return "sabah";
  if (word === "ikindi") return "ikindi";
  if (word === "aksamustu") return "aksamustu";
  if (word.startsWith("aksam")) return "aksam";
  return "gece";
}

const QUALIFIER_DEFAULT: Record<Qualifier, number> = {
  sabah: 9 * 60,
  ogle: 13 * 60,
  ogleden: 15 * 60,
  ikindi: 16 * 60,
  aksamustu: 17 * 60,
  aksam: 19 * 60,
  gece: 22 * 60,
};

/** Saati gün bölümüne göre 24 saate çevirir ("akşam 7" → 19, "gece 11" → 23, "gece 1" → 1). */
function applyQualifier(hour: number, qualifier: Qualifier): number {
  if (hour > 12) return hour;
  switch (qualifier) {
    case "sabah":
      return hour === 12 ? 0 : hour;
    case "gece":
      if (hour === 12) return 0;
      return hour >= 6 ? hour + 12 : hour;
    default:
      return hour === 12 ? 12 : hour + 12;
  }
}

// Gün bölümünden sonra gelince görev adının parçası olan kelimeler ("akşam yemeği", "sabah yürüyüşü", "gece yarısı").
const QUALIFIER_NOUN = /^\s+(yemeg|yemek|yuruyus|namaz|rutin|kahve|kahvalti|haber|ezan|yarisi|program|vardiya|nobet|sporu|kosusu)/;
// Gün adından sonra gelince ad olan kelimeler ("cuma namazı", "pazar alışverişi" gibi çarşı anlamı ayrıca elenir).
const WEEKDAY_NOUN = /^\s+(namaz|pazari|pazar\b)/;
// Noktalı sayıdan sonra para ya da ölçü birimi: saat değildir ("2.50 TL", "1.25 kg").
const UNIT_AFTER = /^\s*(tl|lira|₺|\$|€|kg|gr|g|lt|l|ml|km|m|cm|mm|%|adet|tane)(?![a-z0-9])/;

const LOCATIVE = "(?:'?(?:d[ae]|t[ae]))?";

const LAST_MINUTE = 23 * 60 + 59;

function minutesToTime(minutes: number): string {
  const clamped = Math.max(0, Math.min(LAST_MINUTE, minutes));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

function weekdayOf(dateKey: TaskDateKey): number {
  return parseTaskDateKey(dateKey).getUTCDay();
}

/** Bugünden itibaren o günün ilk günü (bugün o günse bugün). */
function upcomingWeekday(todayKey: TaskDateKey, weekday: number): TaskDateKey {
  return addDaysToDateKey(todayKey, (weekday - weekdayOf(todayKey) + 7) % 7);
}

/** Gelecek takvim haftasındaki (pazartesi başlangıçlı) gün. */
function nextWeekWeekday(todayKey: TaskDateKey, weekday: number): TaskDateKey {
  const mondayIndex = (weekdayOf(todayKey) + 6) % 7;
  return addDaysToDateKey(todayKey, 7 - mondayIndex + ((weekday + 6) % 7));
}

function explicitDate(todayKey: TaskDateKey, day: number, month: number, year: number | null): TaskDateKey | null {
  const pad = (value: number) => String(value).padStart(2, "0");
  const thisYear = Number(todayKey.slice(0, 4));
  const build = (y: number) => `${y}-${pad(month)}-${pad(day)}`;
  if (year !== null) {
    const full = year < 100 ? 2000 + year : year;
    if (full < 2000 || full > 2100) return null;
    const key = build(full);
    return isTaskDateKey(key) ? key : null;
  }
  const key = build(thisYear);
  if (!isTaskDateKey(key)) {
    // 29 Şubat bu yıl yoksa gelecek yıl denenir.
    const next = build(thisYear + 1);
    return isTaskDateKey(next) ? next : null;
  }
  if (key >= todayKey) return key;
  const next = build(thisYear + 1);
  return isTaskDateKey(next) ? next : null;
}

type Candidate =
  | { kind: "date"; start: number; end: number; dateKey: TaskDateKey }
  | { kind: "time"; start: number; end: number; startMin: number; endMin?: number; anchored: boolean | "date" };

function* matches(pattern: string, text: string) {
  const regex = new RegExp(pattern, "g");
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const lead = match[1] ?? "";
    const start = match.index + lead.length;
    yield { match, start, end: match.index + match[0].length };
    if (match[0].length === 0) regex.lastIndex += 1;
  }
}

function hourWithHeuristic(raw: string): number {
  const hour = Number(raw);
  // "3'te", "saat 5", "4:30" → öğleden sonra; "03:30" ya da "saat 15" olduğu gibi.
  return raw.length === 1 && hour >= 1 && hour <= 6 ? hour + 12 : hour;
}

function dateCandidates(text: string, todayKey: TaskDateKey): Candidate[] {
  const out: Candidate[] = [];
  const push = (start: number, end: number, dateKey: TaskDateKey | null) => {
    if (dateKey) out.push({ kind: "date", start, end, dateKey });
  };

  // Gün adı (önekli ya da ekli).
  for (const { match, start, end } of matches(
    `${B}(?:(bu|gelecek|onumuzdeki|haftaya)\\s+)?(${WEEKDAY_ALT})(\\s+gunu|'?y[ae](?:\\s+kadar)?)?${E}`,
    text,
  )) {
    const prefix = match[2];
    const name = match[3];
    const suffix = match[4];
    if (WEEKDAY_NOUN.test(text.slice(end))) continue;
    // Eksiz "pazar" yalnız gün olarak açıksa (önek, "günü") alınır; "pazar alışverişi" çarşı da olabilir ama eksiz
    // hâli hafta günü sayılır, ekli hâli (pazara, pazarda) zaten eşleşmez.
    if (name === "pazar" && suffix && !/gunu/.test(suffix)) continue;
    const weekday = WEEKDAYS[name];
    const nextWeek = prefix === "gelecek" || prefix === "onumuzdeki" || prefix === "haftaya";
    push(start, end, nextWeek ? nextWeekWeekday(todayKey, weekday) : upcomingWeekday(todayKey, weekday));
  }

  for (const { start, end } of matches(`${B}bu\\s?gun(?:ku|e)?${E}`, text)) push(start, end, todayKey);
  for (const { start, end } of matches(`${B}yarin(?:ki|a(?:\\s+kadar)?)?${E}`, text)) push(start, end, addDaysToDateKey(todayKey, 1));
  for (const { start, end } of matches(`${B}(?:obur\\s?gun(?:e)?|yarindan\\s+sonra)${E}`, text)) {
    push(start, end, addDaysToDateKey(todayKey, 2));
  }
  for (const { start, end } of matches(`${B}(?:gelecek|onumuzdeki)\\s+hafta(?:ya)?${E}`, text)) {
    push(start, end, nextWeekWeekday(todayKey, 1));
  }
  for (const { start, end } of matches(`${B}haftaya${E}`, text)) push(start, end, addDaysToDateKey(todayKey, 7));
  for (const { start, end } of matches(`${B}hafta\\s?sonu(?:na|nda)?${E}`, text)) {
    const weekday = weekdayOf(todayKey);
    push(start, end, weekday === 6 || weekday === 0 ? todayKey : upcomingWeekday(todayKey, 6));
  }
  for (const { match, start, end } of matches(
    `${B}(\\d{1,2}|${Object.keys(NUMBER_WORDS).join("|")})\\s+(gun|hafta)\\s+sonra(?:ya)?${E}`,
    text,
  )) {
    const count = /^\d+$/.test(match[2]) ? Number(match[2]) : NUMBER_WORDS[match[2]];
    if (count < 1 || count > 60) continue;
    push(start, end, addDaysToDateKey(todayKey, match[3] === "gun" ? count : count * 7));
  }

  // "5 kasım", "5 kasım 2027", "5 kasımda".
  for (const { match, start, end } of matches(
    `${B}(\\d{1,2})\\s+(${MONTHS.join("|")})(?:\\s+(\\d{4}))?(?:'?(?:[dt][ae]|y?[ae](?:\\s+kadar)?))?${E}`,
    text,
  )) {
    push(start, end, explicitDate(todayKey, Number(match[2]), MONTHS.indexOf(match[3]) + 1, match[4] ? Number(match[4]) : null));
  }
  // "5/11", "5/11/2026", "5.11.2026", "5.11.26" (noktalı ve yılsız hâl saatle karışır, alınmaz).
  for (const { match, start, end } of matches(`${B}(\\d{1,2})([./])(\\d{1,2})(?:\\3(\\d{4}|\\d{2}))?${E}`, text)) {
    const [, , day, separator, month, year] = match;
    if (separator === "." && !year) continue;
    push(start, end, explicitDate(todayKey, Number(day), Number(month), year ? Number(year) : null));
  }
  return out;
}

function timeCandidates(text: string): Candidate[] {
  const out: Candidate[] = [];
  const H = "([01]?\\d|2[0-3])";
  const M = "([0-5]\\d)";

  // Aralık: "14:00-15:30", "9.00–10.00". Gece yarısını geçen aralık ("22:00-01:00") de bütün olarak alınır (addan
  // çıkar); görev tek güne kayıtlıdır ve bitiş başlangıçtan önce olamaz (tasks check kısıtı), bitiş 23:59'da kalır.
  // Başlangıç ve bitiş aynıysa yalnız başlangıç uygulanır.
  for (const { match, start, end } of matches(`${B}(?:saat\\s+)?${H}[:.]${M}\\s*[-–—]\\s*${H}[:.]${M}${LOCATIVE}${E}`, text)) {
    const startMin = Number(match[2]) * 60 + Number(match[3]);
    const rawEnd = Number(match[4]) * 60 + Number(match[5]);
    const endMin = rawEnd > startMin ? rawEnd : rawEnd < startMin ? LAST_MINUTE : undefined;
    out.push({ kind: "time", start, end, startMin, endMin, anchored: true });
  }

  // Gün bölümü + saat: "akşam 7'de", "sabah 8:30", "bu akşam saat 9".
  for (const { match, start, end } of matches(
    `${B}(?:bu\\s+)?(${QUAL_ALT})(?:\\s+saat)?\\s+${H}(?:[:.]${M})?${LOCATIVE}${E}`,
    text,
  )) {
    const hour = applyQualifier(Number(match[3]), qualifierOf(match[2].replace(/\s+/g, "")));
    out.push({ kind: "time", start, end, startMin: hour * 60 + Number(match[4] ?? 0), anchored: true });
  }

  // "saat 9", "saat 14:30'da".
  for (const { match, start, end } of matches(`${B}saat\\s+${H}(?:[:.]${M})?${LOCATIVE}${E}`, text)) {
    out.push({ kind: "time", start, end, startMin: hourWithHeuristic(match[2]) * 60 + Number(match[3] ?? 0), anchored: true });
  }

  // "14:30", "14.30'da".
  for (const { match, start, end } of matches(`${B}${H}([:.])${M}('?(?:d[ae]|t[ae]))?${E}`, text)) {
    const [, , hour, separator, minute, suffix] = match;
    if (separator === ".") {
      if (UNIT_AFTER.test(text.slice(end))) continue;
      // "12.11" hem saat hem gün.ay olabilir: ek yoksa belirsiz, alınmaz.
      const asDate = Number(hour) >= 1 && Number(hour) <= 31 && Number(minute) >= 1 && Number(minute) <= 12;
      if (asDate && !suffix) continue;
    }
    out.push({ kind: "time", start, end, startMin: hourWithHeuristic(hour) * 60 + Number(minute), anchored: true });
  }

  // "9'da", "3'te", "10da".
  for (const { match, start, end } of matches(`${B}${H}'?(?:d[ae]|t[ae])${E}`, text)) {
    out.push({ kind: "time", start, end, startMin: hourWithHeuristic(match[2]) * 60, anchored: true });
  }

  // Tek başına gün bölümü: "bu akşam" ya da bir tarih ifadesinin hemen ardından ("yarın akşam").
  for (const { match, start, end } of matches(`${B}(bu\\s+)?(${QUAL_ALT})${E}`, text)) {
    if (QUALIFIER_NOUN.test(text.slice(end))) continue;
    out.push({
      kind: "time",
      start,
      end,
      startMin: QUALIFIER_DEFAULT[qualifierOf(match[3].replace(/\s+/g, ""))],
      anchored: match[2] ? true : "date",
    });
  }
  return out;
}

function overlaps(a: { start: number; end: number }, b: { start: number; end: number }) {
  return a.start < b.end && b.start < a.end;
}

/** Metindeki ilk tarih ve ilk saat ifadesi (yoksa null). `todayKey` Europe/Istanbul bugünüdür. */
export function parseQuickTask(text: string, todayKey: string): QuickParse {
  if (!isTaskDateKey(todayKey) || !text.trim()) return { date: null, time: null };
  // Bağlantıların içi aranmaz (dosya başındaki kurallar).
  const normalized = maskUrls(normalizeQuickText(text));

  // Öncelik sırasıyla kabul: tarihler önce (5.11.2026 içindeki "5.11" saat sayılmasın), sonra saat kalıpları
  // listedeki sırayla; çakışan aday elenir.
  const accepted: Candidate[] = [];
  for (const candidate of [...dateCandidates(normalized, todayKey), ...timeCandidates(normalized)]) {
    if (!accepted.some((other) => overlaps(other, candidate))) accepted.push(candidate);
  }

  const byPosition = (a: Candidate, b: Candidate) => a.start - b.start;
  const dateCandidate = accepted.filter((item) => item.kind === "date").sort(byPosition)[0] ?? null;
  const timeCandidate =
    accepted
      .filter((item): item is Extract<Candidate, { kind: "time" }> => item.kind === "time")
      .filter(
        (item) =>
          item.anchored === true ||
          (dateCandidate !== null && dateCandidate.end <= item.start && !normalized.slice(dateCandidate.end, item.start).trim()),
      )
      .sort(byPosition)[0] ?? null;

  const token = (candidate: Candidate): QuickToken => ({
    start: candidate.start,
    end: candidate.end,
    text: text.slice(candidate.start, candidate.end),
  });

  return {
    date: dateCandidate?.kind === "date" ? { ...token(dateCandidate), dateKey: dateCandidate.dateKey } : null,
    time: timeCandidate
      ? {
          ...token(timeCandidate),
          startTime: minutesToTime(timeCandidate.startMin),
          ...(timeCandidate.endMin !== undefined ? { endTime: minutesToTime(timeCandidate.endMin) } : {}),
        }
      : null,
  };
}

/**
 * İfadeleri metinden çıkarır: boşluklar toparlanır, uçta kalan bağlaç/noktalama atılır. Metin büyük harfle başlıyor ve
 * baştaki ifade çıktıysa yeni ilk harf büyütülür ("Yarın 9'da dişçi" → "Dişçi").
 */
export function stripQuickTokens(text: string, tokens: QuickToken[]): string {
  if (tokens.length === 0) return text;
  const sorted = [...tokens].sort((a, b) => b.start - a.start);
  let out = text;
  for (const token of sorted) out = `${out.slice(0, token.start)} ${out.slice(token.end)}`;
  out = out
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/^[\s,.;:\-–—]+|[\s,;:\-–—]+$/g, "");

  const first = text.trimStart();
  const startsWithToken = tokens.some((token) => !text.slice(0, token.start).trim());
  const capital = first.length > 0 && first[0] !== first[0].toLocaleLowerCase("tr");
  if (startsWithToken && capital && out) out = out[0].toLocaleUpperCase("tr") + out.slice(1);
  return out;
}
