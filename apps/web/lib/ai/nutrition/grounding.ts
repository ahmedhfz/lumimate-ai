import {
  isAcceptedMatch,
  matchReference,
  per100,
  totalsFor,
  type ReferenceFood,
  type ReferenceIndex,
} from "../../nutrition-reference/search.ts";
import { MEAL_ITEM_LIMITS } from "./limits.ts";
import type { MealParseItem, MealParseResult } from "./meal-parser.ts";

// AI ayrıştırmasının değerlerini besin referansına (USDA FoodData Central) bağlar: kalem eşleşirse kcal ve makrolar
// referansın 100 g değerinden gramla hesaplanır, eşleşmezse AI tahmini kalır ve öyle işaretlenir. Kullanıcı onay
// kartında eşleşmeyi alternatiflerden değiştirebilir. Kütüphane eşleşmesi her zaman önceliklidir.

export type Per100Values = { kcal: number; protein_g: number; carbs_g: number; fat_g: number };

export type ReferenceOption = { id: string; name: string; per100: Per100Values };

export type MealValueSource = "library" | "reference" | "estimate";

export type GroundedMealItem = MealParseItem & {
  value_source: MealValueSource;
  /** Değerlerin hesaplandığı referans; tahminde null. */
  reference: ReferenceOption | null;
  /** "Bunu mu demek istedin?" seçenekleri (seçili olan dahil, en fazla 3). */
  alternatives: ReferenceOption[];
};

export type GroundedMealParseResult = { items: GroundedMealItem[]; notes: string | null };

const MAX_ALTERNATIVES = 3;
/** Bu puanın altındaki aday "Bunu mu demek istedin?" listesinde de gösterilmez (alakasız öneri olmasın). */
const ALTERNATIVE_MIN_SCORE = 0.5;

/** Referansın kalorisi AI tahmininden bu kattan fazla saparsa (ve fark bu kcal'den büyükse) otomatik uygulanmaz. */
export const SANITY_MAX_RATIO = 2;
export const SANITY_MIN_KCAL_GAP = 50;

export function toReferenceOption(food: ReferenceFood): ReferenceOption {
  return { id: food.id, name: food.tr ?? food.en, per100: per100(food) };
}

export function groundMealItem(item: MealParseItem, index: ReferenceIndex): GroundedMealItem {
  // Kütüphane kalemi kullanıcının kendi değeridir (tarifte yağ ayrı malzemedir): yağ sorulmaz.
  if (item.library_food_id) {
    return { ...item, added_fat_g: null, value_source: "library", reference: null, alternatives: [] };
  }

  if (!item.usda_query) {
    return { ...item, value_source: "estimate", reference: null, alternatives: [] };
  }

  const found = matchReference(index, { queryEn: item.usda_query, nameTr: item.name }, MAX_ALTERNATIVES + 3).filter(
    (match) => match.score >= ALTERNATIVE_MIN_SCORE,
  );
  // Kullanıcıya İngilizce ad gösterilmez: "Bunu mu demek istedin?" seçenekleri yalnız Türkçe adlı adaylardır (aramadaki
  // kural). En iyiye yakın (≤0,06) Türkçe adlı aday varsa seçilen o olur; yoksa İngilizce adlı en iyi aday değer verir.
  const translated = found.filter((match) => match.food.tr);
  const top = found[0];
  const best = top && (top.food.tr || !translated[0] || top.score - translated[0].score > 0.06 ? top : translated[0]);
  const seen = new Set<string>();
  const alternatives = [best, ...translated]
    .filter((match): match is NonNullable<typeof match> => Boolean(match?.food.tr))
    .map((match) => toReferenceOption(match.food))
    .filter((option) => !seen.has(option.name) && seen.add(option.name))
    .slice(0, MAX_ALTERNATIVES);

  // Gram bilinmeden referans değerine geçilemez; kalem tahmin kalır, kullanıcı gramı girince istemci referansla hesaplar.
  if (!isAcceptedMatch(best) || item.grams === null) {
    return { ...item, value_source: "estimate", reference: null, alternatives };
  }

  const totals = totalsFor(per100(best.food), item.grams);

  // Referans, AI'ın kendi tahmininin iki katından fazla ya da yarısından az ise (ve fark belirginse) yanlış gıdaya
  // bağlanmış olma ihtimali yüksektir ("şekersiz kola" ↔ kola, "yağsız süt" ↔ koyun sütü): kalem tahmin kalır, referans
  // "Bunu mu demek istedin?" seçeneği olarak durur. Yanlış referans, "tahmini" işaretli tahminden daha zararlıdır.
  if (item.kcal > 0 && Math.abs(totals.kcal - item.kcal) > SANITY_MIN_KCAL_GAP) {
    const ratio = totals.kcal / item.kcal;
    if (ratio > SANITY_MAX_RATIO || ratio < 1 / SANITY_MAX_RATIO) {
      return { ...item, value_source: "estimate", reference: null, alternatives };
    }
  }

  // Gerçek dışı gram (ör. 5 kg yağ) DB sınırını aşan değer üretmesin; AI'ın doğrulanmış tahmini kalır.
  if (
    totals.kcal > MEAL_ITEM_LIMITS.maxKcal ||
    Math.max(totals.protein_g, totals.carbs_g, totals.fat_g) > MEAL_ITEM_LIMITS.maxMacroGrams
  ) {
    return { ...item, value_source: "estimate", reference: null, alternatives };
  }

  // Referansın yağı AI tahmininden azsa, kalemin içindeki pişirme yağı da en çok referansın yağı kadardır.
  const addedFat = typeof item.added_fat_g === "number" ? Math.min(item.added_fat_g, totals.fat_g) : null;
  return {
    ...item,
    ...totals,
    added_fat_g: addedFat !== null && addedFat > 0 ? addedFat : null,
    value_source: "reference",
    reference: toReferenceOption(best.food),
    alternatives,
  };
}

export function groundMealParseResult(result: MealParseResult, index: ReferenceIndex): GroundedMealParseResult {
  return { items: result.items.map((item) => groundMealItem(item, index)), notes: result.notes };
}
