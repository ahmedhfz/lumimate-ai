import type { MealFatLevel } from "@lumimate/shared";
import { foldText } from "../../nutrition-reference/search.ts";

// Yağ sorusu ("Yağ: az · normal · bol"). Fotoğraf ve yazı ayrıştırmasında kalori hatasının büyük kısmı tencereye ya da
// tavaya giren, görünmeyen yağdan gelir; takip soruları genelde doğruluğu artırmaz, yağda artırır. Bu yüzden soru seçici:
// yalnız AI'ın kalemin değerine kattığı pişirme/sos yağını (added_fat_g) yeterince büyük bulduğu kalemde çıkar, ek AI
// çağrısı yapılmaz. Seçim o yağı oranla değiştirir: az yarısı, bol iki katı. Atlanırsa "normal" kalır.
//
// Saf fonksiyonlar: taslak (meal-compose) yağ farkını buradan hesaplar.

export const FAT_LEVELS: readonly MealFatLevel[] = ["less", "normal", "more"];

export const FAT_LEVEL_LABELS: Record<MealFatLevel, string> = { less: "Az", normal: "Normal", more: "Bol" };

/** Bu kadar (g) pişirme yağının altında soru sorulmaz: "bol" ≈ +45 kcal'den azını değiştirecek soru yorar. */
export const FAT_QUESTION_MIN_G = 5;

/** Seçimin kalemdeki pişirme yağına etkisi (normal kullanımın katı olarak fark): az −%50, bol +%100. */
export const FAT_LEVEL_SHIFT: Record<MealFatLevel, number> = { less: -0.5, normal: 0, more: 1 };

const KCAL_PER_FAT_G = 9;

/**
 * Taslak kaleminin yağ sorusu. Pişirme yağı gramlı kalemde 100 g başına (`per100`: kalemin gramı değişince oranla
 * değişir), gramsız kalemde toplam (`fixed`) tutulur. `remembered`: seviye kullanıcının bu yemekteki son seçiminden geldi.
 */
export type ComposeFat = {
  per100: number | null;
  fixed: number | null;
  level: MealFatLevel;
  remembered: boolean;
};

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * AI kaleminin added_fat_g'sinden yağ sorusu; soru gerekmiyorsa null. Kütüphane kalemi (kullanıcının kendi değeri,
 * tarifte yağ ayrı malzeme) ve eşiğin altındaki yağ sorulmaz. Yağ kalemin toplam yağından büyük olamaz.
 */
export function fatQuestionFrom(item: {
  added_fat_g?: number | null;
  fat_g: number;
  grams: number | null;
  library_food_id: string | null;
}): ComposeFat | null {
  if (item.library_food_id) return null;
  const raw = item.added_fat_g;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const added = Math.min(raw, item.fat_g);
  if (added < FAT_QUESTION_MIN_G) return null;
  return item.grams !== null && item.grams > 0
    ? { per100: round1((added * 100) / item.grams), fixed: null, level: "normal", remembered: false }
    : { per100: null, fixed: round1(added), level: "normal", remembered: false };
}

/** Kalemin şu anki miktarındaki pişirme yağı (g). */
export function addedFatGrams(fat: ComposeFat, grams: number | null) {
  if (fat.per100 !== null) return grams !== null && grams > 0 ? (fat.per100 * grams) / 100 : 0;
  return fat.fixed ?? 0;
}

/**
 * Seçimin kalem değerlerine farkı: yağ (g, 0,1) ve kalori (tam sayı). Az, kalemin toplam yağını eksiye düşürmez.
 * `baseFat` seçimden önceki toplam yağdır.
 */
export function fatShift(fat: ComposeFat, grams: number | null, baseFat: number) {
  const added = addedFatGrams(fat, grams);
  const raw = added * FAT_LEVEL_SHIFT[fat.level];
  const fatG = round1(Math.max(raw, -baseFat));
  return { fat_g: fatG, kcal: Math.round(fatG * KCAL_PER_FAT_G) };
}

/** "+12 g yağ · +108 kcal" / "−6 g yağ · −54 kcal"; normalde boş. */
export function fatShiftLabel(shift: { fat_g: number; kcal: number }) {
  if (shift.fat_g === 0) return "";
  const sign = shift.fat_g > 0 ? "+" : "−";
  const grams = Math.abs(shift.fat_g).toLocaleString("tr-TR", { maximumFractionDigits: 0 });
  const kcal = Math.abs(shift.kcal).toLocaleString("tr-TR");
  return `${sign}${grams} g yağ · ${sign}${kcal} kcal`;
}

export function isFatLevel(value: unknown): value is MealFatLevel {
  return value === "less" || value === "normal" || value === "more";
}

/**
 * Kullanıcının yemek başına son yağ seçimi: en yeniden eskiye kayıtlar (ad + fat_level), Türkçe katlanmış ada göre ilk
 * görülen kazanır. Bir sonraki ayrıştırmada aynı yemek bu seviyeyle açılır.
 */
export function fatPreferencesFrom(rows: readonly { name: string; fat_level: string | null }[]) {
  const preferences = new Map<string, MealFatLevel>();
  for (const row of rows) {
    const key = foldText(row.name);
    if (!key || preferences.has(key) || !isFatLevel(row.fat_level)) continue;
    preferences.set(key, row.fat_level);
  }
  return preferences;
}

/** Hatırlanan seçim (normal dışında) yeni sorunun başlangıç seviyesi olur; işaretlenir ki kullanıcı nedenini görsün. */
export function withRememberedLevel(fat: ComposeFat | null, name: string, preferences: ReadonlyMap<string, MealFatLevel>): ComposeFat | null {
  if (!fat) return null;
  const level = preferences.get(foldText(name));
  return level && level !== "normal" ? { ...fat, level, remembered: true } : fat;
}

/** sessionStorage'daki taslaktan okunan yağ sorusu; bozuksa soru düşer (değerler normal kalır). */
export function parseStoredFat(value: unknown): ComposeFat | null {
  if (!value || typeof value !== "object") return null;
  const fat = value as Record<string, unknown>;
  const per100 = typeof fat.per100 === "number" && Number.isFinite(fat.per100) && fat.per100 > 0 ? fat.per100 : null;
  const fixed = typeof fat.fixed === "number" && Number.isFinite(fat.fixed) && fat.fixed > 0 ? fat.fixed : null;
  if ((per100 === null) === (fixed === null) || !isFatLevel(fat.level)) return null;
  return { per100, fixed, level: fat.level, remembered: fat.remembered === true };
}
