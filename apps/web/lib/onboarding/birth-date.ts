import type { TaskDateKey } from "@lumimate/shared";

// Doğum günü çarkının yardımcıları. Tarih anahtarı YYYY-MM-DD (İstanbul günü); saat dilimi kayması olmasın diye UTC ile hesaplanır.

export type BirthParts = { d: number; m: number; y: number };

export const DEFAULT_BIRTH_PARTS: BirthParts = { d: 1, m: 1, y: 2000 };

export const MONTH_NAMES = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
] as const;

export function daysInMonth(month: number, year: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Yıl aralığı: upsert_nutrition_profile doğum tarihini (bugün − 100 yıl, bugün − 13 yıl] aralığında kabul eder.
 * Yıl sütunu bu aralığa her gün/ay için sığacak şekilde daraltılır: en büyük yıl bugün − 14, en küçük bugün − 99.
 */
export function birthYearBounds(todayKey: string) {
  const year = Number(todayKey.slice(0, 4));
  return { min: year - 99, max: year - 14 };
}

function clampInt(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function clampBirthParts(parts: BirthParts, todayKey: string): BirthParts {
  const bounds = birthYearBounds(todayKey);
  const y = clampInt(parts.y, bounds.min, bounds.max);
  const m = clampInt(parts.m, 1, 12);
  const d = clampInt(parts.d, 1, daysInMonth(m, y));
  return { d, m, y };
}

export function birthPartsFromKey(key: string | null | undefined): BirthParts | null {
  const match = key ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(key) : null;
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

/**
 * Çarkın açılış durumu. Kayıtlı doğum günü varsa o tarih seçilmiş sayılır. Yoksa çark varsayılan tarihte ama "seçilmedi"
 * açılır: kullanıcı çarkı oynatana kadar adım ilerlemez (varsayılan yaş beslenme hedeflerine sessizce gitmesin).
 */
export function initialBirthSelection(
  knownKey: string | null | undefined,
  todayKey: string,
): { parts: BirthParts; chosen: boolean } {
  const known = birthPartsFromKey(knownKey);
  return { parts: clampBirthParts(known ?? DEFAULT_BIRTH_PARTS, todayKey), chosen: known !== null };
}

export function birthKeyFromParts(parts: BirthParts): TaskDateKey {
  return `${String(parts.y).padStart(4, "0")}-${String(parts.m).padStart(2, "0")}-${String(parts.d).padStart(2, "0")}` as TaskDateKey;
}

/** Bugün doğum günü mü (ay ve gün). 29 Şubat doğumlular artık olmayan yılda 28 Şubat'ta kutlanır. */
export function isBirthdayOn(parts: BirthParts, todayKey: string) {
  const today = birthPartsFromKey(todayKey);
  if (!today) return false;
  if (parts.m === today.m && parts.d === today.d) return true;
  return parts.m === 2 && parts.d === 29 && today.m === 2 && today.d === 28 && daysInMonth(2, today.y) === 28;
}

export function formatBirthDate(parts: BirthParts) {
  return `${parts.d} ${MONTH_NAMES[parts.m - 1]} ${parts.y}`;
}
