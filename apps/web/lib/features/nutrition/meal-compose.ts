import type { MealEntryInput, MealEntrySource, MealFatLevel, NutritionMeal } from "@lumimate/shared";
import type { GroundedMealItem, Per100Values, ReferenceOption } from "../../ai/nutrition/grounding.ts";
import { COUNT_UNITS, MAX_MEAL_ITEMS, MEAL_ITEM_LIMITS } from "../../ai/nutrition/limits.ts";
import type { LabelParseResult } from "../../ai/nutrition/label-parser.ts";
import type { LibraryHit, ReferenceHit } from "../../nutrition-reference/food-search.ts";
import type { BarcodeProduct } from "../../nutrition-reference/open-food-facts.ts";
import { foldText, totalsFor } from "../../nutrition-reference/search.ts";
import { fatQuestionFrom, fatShift, parseStoredFat, withRememberedLevel, type ComposeFat } from "./fat-level.ts";
import { MEAL_TARGET_COPY } from "./view-model.ts";

// Yeni "Öğün ekle" akışının taslak kalemleri (saf dönüşümler). Her kalem gram (içecekte ml) tutar; kalori ve makrolar
// 100 g değerinden hesaplanır. Ayrıştırma, arama ve kütüphane aynı taslağa eklenir; kullanıcı gramı yazar, eşleşmeyi
// değiştirir, kalemi çıkarır ve hepsini tek "…e ekle" ile kaydeder.

export type ComposeItem = {
  key: string;
  name: string;
  /** AI'ın kalem için seçtiği öğün ("sabah yumurta, öğlen lahmacun"); diğer kaynaklarda null (seçili öğüne yazılır). */
  meal: NutritionMeal | null;
  /** Yenen miktar (g ya da ml); bilinmiyorsa null ve kalem tek porsiyon (`fixed`) sayılır. */
  grams: number | null;
  unit: "g" | "ml";
  per100: Per100Values | null;
  /** 100 g değeri olmayan kalemin (gramı bilinmeyen kütüphane porsiyonu) toplamı. */
  fixed: Per100Values | null;
  /** Gramsız (`fixed`) kalemin söylenen miktarı ("2 adet"); kayda ve etikete yazılır. */
  fixedAmount: { quantity: number; unit: string } | null;
  /** Değer AI tahmini (referansa bağlanamadı): arayüz "tahmini" diye işaretler. */
  estimated: boolean;
  /** Gram fotoğraftan tahmin: kullanıcı gramı yazınca kalkar, eşleşme değişse de kalır. */
  gramsEstimated: boolean;
  /** "3 adet" gibi alt etiket için birim gramı. */
  each: { grams: number; label: string } | null;
  /** Seçili referans (alternatif listesinde işaretli olan). */
  referenceId: string | null;
  alternatives: ReferenceOption[];
  libraryFoodId: string | null;
  source: MealEntrySource;
  /** Okutulan paketin barkodu: kayıttan sonra ürün kütüphaneye barkoduyla eklenir. */
  barcode: string | null;
  /** Aramadan eklenen kalemin hızlı porsiyonları (Türkçe etiketli USDA porsiyonu ya da kütüphane porsiyonu). */
  portions: QuickPortion[];
  /**
   * Yağ sorusu (az / normal / bol): yalnız AI'ın değere belirgin pişirme yağı kattığı kalemde dolu (fat-level.ts).
   * Seçim kalemin kcal ve yağına uygulanır, kayda fat_level olarak yazılır.
   */
  fat: ComposeFat | null;
  /**
   * Kendi birimiyle eklenen ev yemeği tarifi ("1,5 kepçe"): miktar porsiyon sayısıdır, değerler bir porsiyonun
   * değerleriyle çarpılır. Porsiyonun gramı biliniyorsa (pişmiş ağırlık verildiyse) kayda gram da yazılır. Diğer
   * kalemlerde null.
   */
  portion: ComposePortion | null;
};

export type ComposePortion = { unit: string; count: number; perUnit: Per100Values; gramsPerUnit: number | null };

export type QuickPortion = { label: string; grams: number };

const BASE_ITEM = {
  meal: null,
  fixed: null,
  fixedAmount: null,
  estimated: false,
  gramsEstimated: false,
  each: null,
  referenceId: null,
  alternatives: [],
  libraryFoodId: null,
  barcode: null,
  portions: [],
  fat: null,
  portion: null,
} satisfies Partial<ComposeItem>;

/** Kaynağa özel olmayan varsayılan alanlar (tarif modülünün ön ayarlı yağ kalemi gibi yeni kalem türleri için). */
export const BASE_COMPOSE_ITEM = BASE_ITEM;

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Bir birimin değerleri × miktar (kalori tam sayı, makrolar 0,1). */
function scaleValues(values: Per100Values, factor: number): Per100Values {
  return {
    kcal: Math.round(values.kcal * factor),
    protein_g: round1(values.protein_g * factor),
    carbs_g: round1(values.carbs_g * factor),
    fat_g: round1(values.fat_g * factor),
  };
}

function per100From(totals: Per100Values, grams: number): Per100Values {
  const factor = 100 / grams;
  return {
    kcal: round1(totals.kcal * factor),
    protein_g: round1(totals.protein_g * factor),
    carbs_g: round1(totals.carbs_g * factor),
    fat_g: round1(totals.fat_g * factor),
  };
}

function unitOf(item: { unit: string | null }) {
  return item.unit && /^(ml|mililitre|litre|lt|l)$/i.test(item.unit.trim()) ? "ml" : "g";
}

/** Kütüphane porsiyonunun birimi: "330 ml", "100 ml" içecekte ml, diğerlerinde g. */
function servingUnit(description: string | null): "g" | "ml" {
  return /\bml\b/i.test(description ?? "") ? "ml" : "g";
}

function fixedAmountOf(quantity: number | null, unit: string | null) {
  const clean = unit?.trim();
  return quantity !== null && quantity > 0 && clean ? { quantity, unit: clean } : null;
}

/**
 * AI ayrıştırmasından (referansa bağlanmış) taslak kalem. Belirgin pişirme yağı olan kalemde yağ sorusu açılır;
 * kullanıcı bu yemekte daha önce az ya da bol seçtiyse soru o seviyeyle başlar (`fatPreferences`).
 */
export function fromParsedItem(
  item: GroundedMealItem,
  key: string,
  fatPreferences: ReadonlyMap<string, MealFatLevel> = new Map(),
): ComposeItem {
  const totals = { kcal: item.kcal, protein_g: item.protein_g, carbs_g: item.carbs_g, fat_g: item.fat_g };
  const grams = item.grams;
  const unit = item.unit?.trim().toLocaleLowerCase("tr-TR") ?? "";
  const each =
    grams !== null && item.quantity !== null && item.quantity > 0 && COUNT_UNITS.has(unit)
      ? { grams: grams / item.quantity, label: unit === "tane" ? "adet" : unit }
      : null;

  return {
    ...BASE_ITEM,
    key,
    name: item.name,
    meal: item.meal,
    grams,
    unit: unitOf(item),
    per100: item.reference?.per100 ?? (grams ? per100From(totals, grams) : null),
    fixed: grams ? null : totals,
    fixedAmount: grams ? null : fixedAmountOf(item.quantity, item.unit),
    estimated: item.value_source === "estimate",
    each,
    referenceId: item.reference?.id ?? null,
    alternatives: item.alternatives,
    libraryFoodId: item.library_food_id,
    source: item.library_food_id ? "library" : "ai",
    fat: withRememberedLevel(fatQuestionFrom(item), item.name, fatPreferences),
  };
}

/** Yağ sorusunun cevabı: seviye değişir, "son seçimin" işareti kalkar (artık kullanıcının bu seferki seçimi). */
export function withFatLevel(item: ComposeItem, level: MealFatLevel): ComposeItem {
  return item.fat ? { ...item, fat: { ...item.fat, level, remembered: false } } : item;
}

// USDA porsiyon etiketlerinden Türkçe karşılığı açık olanlar (tam eşleşme), tercih sırasıyla. Diğerleri ("1 cup,
// chopped", "1 stalk, large (11"-12" long)") çevrilmez, gösterilmez.
const PORTION_LABELS: readonly (readonly [string, string])[] = [
  ["1 serving", "1 porsiyon"],
  ["1 piece", "1 adet"],
  ["1 medium", "1 orta boy"],
  ["1 large", "1 büyük boy"],
  ["1 small", "1 küçük boy"],
  ["1 slice", "1 dilim"],
  ["1 fillet", "1 fileto"],
  ["1 cup", "1 bardak"],
  ["0.5 cup", "½ bardak"],
  ["1 tbsp", "1 yemek kaşığı"],
  ["1 tablespoon", "1 yemek kaşığı"],
];
const SPOON_LABEL = "1 yemek kaşığı";
/** Genel besinde porsiyonların yanında sunulan sabit miktarlar (varsayılan 100 g). */
const GRAM_STEPS = [100, 150, 200];
const MAX_QUICK_PORTIONS = 4;

/**
 * Genel besinin Türkçe etiketli en çok iki porsiyonu ("1 bardak", "1 orta boy"). Kaşık yalnız başka porsiyon yoksa
 * sunulur (yağda anlamlı, yumurtada değil).
 */
export function referencePortions(portions: readonly { label: string; grams: number }[]): QuickPortion[] {
  const mapped: QuickPortion[] = [];
  for (const [en, tr] of PORTION_LABELS) {
    const hit = portions.find((portion) => portion.label.trim().toLowerCase() === en && portion.grams > 0);
    if (hit && !mapped.some((item) => item.label === tr)) mapped.push({ label: tr, grams: Math.max(1, Math.round(hit.grams)) });
  }
  const withoutSpoon = mapped.filter((item) => item.label !== SPOON_LABEL);
  return (withoutSpoon.length > 0 ? withoutSpoon : mapped).slice(0, 2);
}

/**
 * Aramadan eklenen kalemin hızlı miktar çipleri. Kütüphane kalemi: ½, 1 ve 2 porsiyon. Genel besin: Türkçe porsiyonlar ve
 * 100/150/200 g; porsiyona %15'ten yakın sabit miktar atılır, gram sırasıyla en çok dört çip.
 */
export function quickPortions(item: ComposeItem): QuickPortion[] {
  if (!item.per100) return [];
  if (item.libraryFoodId) return item.portions;
  const steps = GRAM_STEPS.filter((grams) => !item.portions.some((portion) => Math.abs(portion.grams - grams) <= grams * 0.15)).map((grams) => ({
    label: `${grams} ${item.unit}`,
    grams,
  }));
  return [...item.portions, ...steps].sort((a, b) => a.grams - b.grams).slice(0, MAX_QUICK_PORTIONS);
}

/** Aramadaki genel besinden taslak kalem: varsayılan 100 g; hızlı porsiyonlar USDA porsiyonlarından gelir. */
export function fromReferenceHit(hit: ReferenceHit, key: string): ComposeItem {
  return {
    ...BASE_ITEM,
    key,
    name: hit.name,
    grams: 100,
    unit: "g",
    per100: hit.per100,
    referenceId: hit.id,
    source: "manual",
    portions: referencePortions(hit.portions),
  };
}

/** Ev yemeği tarifinin gramla eklenen varsayılan miktarı (yalnız pişmiş ağırlığı verilen tarif): tipik bir tabak. */
export const RECIPE_DEFAULT_GRAMS = 250;
const RECIPE_GRAM_STEPS = [150, 200, 250, 300];

/**
 * Ev yemeği tarifinden taslak kalem. Porsiyon sayısı verilen tarif kendi birimiyle 1 porsiyon eklenir ("1 kepçe");
 * değerler bir porsiyonundur. Yalnız pişmiş ağırlığı verilen tarifin değerleri 100 g içindir: 250 g eklenir, hızlı
 * miktarlar gramdır.
 */
export function fromRecipeFood(
  recipe: { id: string; name: string; unit: string | null; values: Per100Values; servingGrams: number | null },
  key: string,
): ComposeItem {
  if (recipe.unit) {
    return {
      ...BASE_ITEM,
      key,
      name: recipe.name,
      grams: null,
      unit: "g",
      per100: null,
      libraryFoodId: recipe.id,
      source: "library",
      portion: { unit: recipe.unit, count: 1, perUnit: recipe.values, gramsPerUnit: recipe.servingGrams },
    };
  }
  return {
    ...BASE_ITEM,
    key,
    name: recipe.name,
    grams: RECIPE_DEFAULT_GRAMS,
    unit: "g",
    per100: recipe.values,
    libraryFoodId: recipe.id,
    source: "library",
    portions: RECIPE_GRAM_STEPS.map((grams) => ({ label: `${grams} g`, grams })),
  };
}

/** Porsiyonlu kalemin hızlı miktarları (½, 1, 1½, 2). */
export const PORTION_COUNT_STEPS = [0.5, 1, 1.5, 2];

/** "0,5" → "½", "1,5" → "1½"; diğerleri en çok iki ondalıkla. */
export function formatPortionCount(count: number) {
  const whole = Math.floor(count);
  const rest = Math.round((count - whole) * 100) / 100;
  if (rest === 0.5) return whole === 0 ? "½" : `${whole}½`;
  return count.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
}

/** Porsiyon kutusunun metni: "1", "1,5", "½"; boş ya da geçersizse null. 0,25 ile 50 porsiyon arası. */
export function parsePortionCount(text: string): number | null {
  const clean = text.trim().replace(",", ".").replace(/^(\d*)½$/, (_, whole: string) => String(Number(whole || 0) + 0.5));
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const value = Math.round(Number(clean) * 100) / 100;
  return value >= 0.25 && value <= 50 ? value : null;
}

/** Porsiyon sayısı değişir (geçersiz yazı 0 olur: kalem kaydedilemez, "miktar yaz" uyarısı çıkar). */
export function withPortionCount(item: ComposeItem, count: number | null): ComposeItem {
  return item.portion ? { ...item, portion: { ...item.portion, count: count ?? 0 } } : item;
}

/** Kütüphane kaleminden taslak: değerler bir porsiyon içindir; porsiyon gramı biliniyorsa gramla ölçeklenir. */
export function fromLibraryHit(hit: LibraryHit, key: string): ComposeItem {
  const totals = { kcal: hit.kcal, protein_g: hit.protein_g, carbs_g: hit.carbs_g, fat_g: hit.fat_g };
  if (hit.recipe) {
    return fromRecipeFood(
      { id: hit.id, name: hit.name, unit: hit.recipe_unit ?? null, values: totals, servingGrams: hit.recipe_unit ? hit.serving_grams : null },
      key,
    );
  }
  const grams = hit.serving_grams && hit.serving_grams > 0 ? hit.serving_grams : null;

  return {
    ...BASE_ITEM,
    key,
    name: hit.name,
    grams,
    unit: servingUnit(hit.serving_description),
    per100: grams ? per100From(totals, grams) : null,
    fixed: grams ? null : totals,
    libraryFoodId: hit.id,
    source: "library",
    portions: grams
      ? [
          { label: "½ porsiyon", grams: Math.max(1, Math.round(grams / 2)) },
          { label: "1 porsiyon", grams: Math.max(1, Math.round(grams)) },
          { label: "2 porsiyon", grams: Math.round(grams * 2) },
        ]
      : [],
  };
}

export type RecentFood = {
  name: string;
  grams: number | null;
  unit: string | null;
  quantity: number | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  food_id: string | null;
};

/** Son kalemlerden aynı adlıları (Türkçe katlamalı, büyük/küçük harf duyarsız) atıp en yeni `limit` tanesini seçer. */
export function pickRecentFoods<T extends { name: string }>(rows: readonly T[], limit = 8): T[] {
  const seen = new Set<string>();
  const picked: T[] = [];
  for (const row of rows) {
    const key = row.name.trim().toLocaleLowerCase("tr-TR");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    picked.push(row);
    if (picked.length === limit) break;
  }
  return picked;
}

/** "Son yediklerin" kalemini aynı miktar ve değerlerle taslağa koyar (100 g değeri gramdan türetilir). */
export function fromRecentFood(recent: RecentFood, key: string): ComposeItem {
  const totals = { kcal: recent.kcal, protein_g: recent.protein_g, carbs_g: recent.carbs_g, fat_g: recent.fat_g };
  const grams = recent.grams && recent.grams > 0 ? recent.grams : null;
  const unit = recent.unit?.trim().toLocaleLowerCase("tr-TR") ?? "";
  const each =
    grams !== null && recent.quantity !== null && recent.quantity > 0 && COUNT_UNITS.has(unit)
      ? { grams: grams / recent.quantity, label: unit === "tane" ? "adet" : unit }
      : null;

  return {
    ...BASE_ITEM,
    key,
    name: recent.name,
    grams,
    unit: unitOf(recent),
    per100: grams ? per100From(totals, grams) : null,
    fixed: grams ? null : totals,
    fixedAmount: grams ? null : fixedAmountOf(recent.quantity, recent.unit),
    each,
    libraryFoodId: recent.food_id,
    source: recent.food_id ? "library" : "manual",
  };
}

/**
 * Kutu boşken (ana görünüm) hangi öneriler görünür: taslak boşsa (ayrıştırma sürmüyorsa) örnek, son yenenler ve kayıtlı
 * öğünler ("all"); panel "Kayıtlı" kartıyla açıldıysa taslak doluyken de yalnız kayıtlı öğünler, taslağın altında
 * ("saved": birden çok seçilir, korunmuş taslak listeyi gizlemez). Diğer durumda öneri yok (taslak ekranı kaplar).
 */
export function homeSuggestionsView(draftCount: number, parsing: boolean, savedRequested: boolean): "all" | "saved" | null {
  if (draftCount === 0) return parsing ? null : "all";
  return savedRequested ? "saved" : null;
}

/** Kutudaki metin bir cümle mi (Lumi ayrıştırır), yoksa tek bir arama mı: rakam, virgül, "ve" ya da 4+ sözcük cümledir. */
export function looksLikeMealSentence(text: string) {
  const clean = text.trim().toLocaleLowerCase("tr-TR");
  if (!clean) return false;
  return /\d|,|\n/.test(clean) || /\sve\s|\sile\s/.test(` ${clean} `) || clean.split(/\s+/).length >= 4;
}

/** Tek seferde tüketilen paketin üst sınırı (330 ml kutu, 80 g bar); 400 g kavanoz gibi büyük pakette 100 kullanılır. */
const SINGLE_PACKAGE_MAX = { g: 200, ml: 500 } as const;

/**
 * Barkodla bulunan ürün. Varsayılan miktar: etiketteki porsiyon; yoksa küçük paketin tamamı; o da yoksa 100 g/ml.
 * (400 g'lık kavanozun tamamı varsayılan olmasın.)
 */
export function fromBarcodeProduct(product: BarcodeProduct, key: string): ComposeItem {
  const smallPackage =
    product.packageAmount !== null && product.packageAmount <= SINGLE_PACKAGE_MAX[product.unit] ? product.packageAmount : null;
  const grams = product.servingAmount ?? smallPackage ?? 100;
  const each = product.servingAmount
    ? { grams: product.servingAmount, label: "porsiyon" }
    : smallPackage
      ? { grams: smallPackage, label: "paket" }
      : null;
  return {
    ...BASE_ITEM,
    key,
    name: product.name,
    grams,
    unit: product.unit,
    per100: product.per100,
    each,
    libraryFoodId: product.libraryFoodId,
    source: "barcode",
    barcode: product.libraryFoodId ? null : product.barcode,
  };
}

/**
 * Etiketten okunan ürün: 100 g/ml değeri varsa o kullanılır, yoksa porsiyon değeri porsiyon gramıyla 100'e çevrilir;
 * porsiyon gramı da yoksa kalem tek porsiyon (sabit) sayılır. Değerler etiketten okunduğu için tahmin değildir.
 * Barkodu bulunamayan (ya da yanlış eşleşen) ürünün etiketinde barkod taşınır; kayıttan sonra kütüphaneye yazılır.
 */
export function fromLabel(label: LabelParseResult, key: string, name: string, barcode: string | null = null): ComposeItem | null {
  const per = label.per_100;
  const serving = label.per_serving;
  const unit = label.per_100_unit === "ml" ? "ml" : "g";
  const values = (source: typeof per) =>
    source.kcal === null ? null : { kcal: source.kcal, protein_g: source.protein_g ?? 0, carbs_g: source.carbs_g ?? 0, fat_g: source.fat_g ?? 0 };
  const per100Direct = values(per);
  const servingValues = values(serving);
  const servingGrams = label.serving_grams && label.serving_grams > 0 ? label.serving_grams : null;
  const per100 = per100Direct ?? (servingValues && servingGrams ? per100From(servingValues, servingGrams) : null);
  if (!per100 && !servingValues) return null;

  return {
    ...BASE_ITEM,
    key,
    name: name.trim() || label.product_name || "Paketli ürün",
    grams: per100 ? (servingGrams ?? 100) : null,
    unit,
    per100,
    fixed: per100 ? null : servingValues,
    fixedAmount: per100 ? null : { quantity: 1, unit: "porsiyon" },
    // Etiketteki porsiyon "1 porsiyon" alt etiketi olur ve ürün kütüphaneye bu porsiyonla yazılır.
    each: per100 && servingGrams ? { grams: servingGrams, label: "porsiyon" } : null,
    source: "ai",
    barcode,
  };
}

/** Kalemin yağ sorusundan önceki değerleri (100 g değeri × gram, ya da sabit porsiyon). */
function baseTotals(item: ComposeItem): Per100Values {
  if (item.portion) return scaleValues(item.portion.perUnit, item.portion.count);
  if (item.per100 && item.grams !== null) return totalsFor(item.per100, item.grams);
  return item.fixed ?? { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
}

/** Kalemin kaydedilecek değerleri: taban değerler ve varsa yağ seçiminin farkı (az/bol). */
export function itemTotals(item: ComposeItem): Per100Values {
  const base = baseTotals(item);
  if (!item.fat || item.fat.level === "normal") return base;
  const shift = fatShift(item.fat, item.grams, base.fat_g);
  return { ...base, kcal: Math.max(0, base.kcal + shift.kcal), fat_g: round1(Math.max(0, base.fat_g + shift.fat_g)) };
}

/** Yağ seçiminin bu kalemdeki farkı (arayüzdeki "+12 g yağ · +108 kcal"); soru yoksa ya da normalse sıfır. */
export function itemFatShift(item: ComposeItem) {
  if (!item.fat || item.fat.level === "normal") return { fat_g: 0, kcal: 0 };
  return fatShift(item.fat, item.grams, baseTotals(item).fat_g);
}

export function composeTotals(items: readonly ComposeItem[]): Per100Values {
  return items.reduce(
    (sum, item) => {
      const totals = itemTotals(item);
      return {
        kcal: sum.kcal + totals.kcal,
        protein_g: round1(sum.protein_g + totals.protein_g),
        carbs_g: round1(sum.carbs_g + totals.carbs_g),
        fat_g: round1(sum.fat_g + totals.fat_g),
      };
    },
    { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );
}

/** Gram kutusunun metni: boş ya da geçersizse null (kalem kaydedilemez), değilse sınırlar içinde tam sayı. */
export function parseGrams(text: string): number | null {
  const clean = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const value = Math.round(Number(clean));
  return value > 0 && value <= MEAL_ITEM_LIMITS.maxGrams ? value : null;
}

/** "3 adet", "1 bardak": gram birim gramının tam katıysa alt etiket; gramsız kalemde söylenen miktar; değilse boş. */
export function countLabel(item: ComposeItem) {
  if (item.portion) return `${formatPortionCount(item.portion.count)} ${item.portion.unit}`;
  const count = countOf(item);
  if (count !== null && item.each) return `${count} ${item.each.label}`;
  return item.grams === null && item.fixedAmount ? `${item.fixedAmount.quantity} ${item.fixedAmount.unit}` : "";
}

// Birim gramı yuvarlanmaz (100 g / 3 adet); bölümdeki kayan nokta artığı tam sayı sayılır.
function countOf(item: ComposeItem) {
  if (!item.each || item.grams === null || item.each.grams <= 0) return null;
  const count = item.grams / item.each.grams;
  const whole = Math.round(count);
  return whole >= 1 && Math.abs(count - whole) < 1e-6 ? whole : null;
}

/**
 * "Bunu mu demek istedin?" seçimi: değerler ve ad seçilen referanstan gelir, değer artık tahmin değildir. Fotoğraftan
 * tahmin edilen gram yine tahminidir.
 */
export function withAlternative(item: ComposeItem, option: ReferenceOption): ComposeItem {
  return { ...item, name: option.name, per100: option.per100, fixed: null, fixedAmount: null, estimated: false, referenceId: option.id };
}

export type ComposeValidation = { ok: true } | { ok: false; key: string; error: string };

export function validateCompose(items: readonly ComposeItem[]): ComposeValidation {
  if (items.length > MAX_MEAL_ITEMS) {
    return { ok: false, key: items[MAX_MEAL_ITEMS].key, error: `Bir seferde en fazla ${MAX_MEAL_ITEMS} kalem eklenir; fazlasını çıkar.` };
  }
  for (const item of items) {
    if ((item.portion && item.portion.count <= 0) || (item.per100 && item.grams === null) || (item.grams !== null && item.grams <= 0)) {
      return { ok: false, key: item.key, error: `${item.name} için miktar yaz.` };
    }
    const totals = itemTotals(item);
    const portionGrams = item.portion?.gramsPerUnit ? item.portion.gramsPerUnit * item.portion.count : 0;
    if (
      totals.kcal > MEAL_ITEM_LIMITS.maxKcal ||
      Math.max(totals.protein_g, totals.carbs_g, totals.fat_g) > MEAL_ITEM_LIMITS.maxMacroGrams ||
      portionGrams > MEAL_ITEM_LIMITS.maxGrams
    ) {
      return { ok: false, key: item.key, error: `${item.name} için miktar çok yüksek.` };
    }
  }
  return { ok: true };
}

/** add_meal_entries kalemi: adetli kalem "3 adet" (quantity/unit), diğerleri gram ya da ml olarak yazılır. */
export function toComposeEntryInput(item: ComposeItem, meal: NutritionMeal): MealEntryInput {
  const totals = itemTotals(item);
  if (item.portion) {
    // Tarif kendi birimiyle yazılır ("1,5 kepçe"); porsiyon gramı biliniyorsa kişisel porsiyon öğrenimi için gram da.
    const { count, unit, gramsPerUnit } = item.portion;
    return {
      meal,
      name: item.name.trim().slice(0, MEAL_ITEM_LIMITS.nameLength),
      quantity: count,
      unit,
      grams: gramsPerUnit ? round1(gramsPerUnit * count) : null,
      ...totals,
      food_id: item.libraryFoodId,
      source: item.source,
    };
  }
  const count = countOf(item);
  const quantity = count ?? item.grams ?? item.fixedAmount?.quantity ?? null;
  const unit = count !== null ? (item.each?.label ?? null) : item.grams !== null ? item.unit : (item.fixedAmount?.unit ?? null);

  return {
    meal,
    name: item.name.trim().slice(0, MEAL_ITEM_LIMITS.nameLength),
    quantity,
    unit,
    grams: item.grams,
    ...totals,
    food_id: item.libraryFoodId,
    source: item.source,
    // Yalnız yağ sorulan kalemde yazılır; diğer kalemlerde alan gönderilmez (sütun null kalır).
    ...(item.fat ? { fat_level: item.fat.level } : {}),
  };
}

/**
 * Kalemin yazılacağı öğün: öğün elle seçildiyse hepsi o öğüne; seçilmediyse AI'ın kalem öğünü ("sabah yumurta, öğlen
 * lahmacun"), yoksa seçili öğün.
 */
export function itemMeal(item: ComposeItem, slot: NutritionMeal, slotExplicit: boolean): NutritionMeal {
  return slotExplicit ? slot : (item.meal ?? slot);
}

/** Taslağın yazılacağı öğünler (sırasıyla, tekrarsız): birden fazlaysa onay "Öğünlerine ekle" olur. */
export function composeMeals(items: readonly ComposeItem[], slot: NutritionMeal, slotExplicit: boolean): NutritionMeal[] {
  return [...new Set(items.map((item) => itemMeal(item, slot, slotExplicit)))];
}

export function toComposeEntries(items: readonly ComposeItem[], slot: NutritionMeal, slotExplicit: boolean): MealEntryInput[] {
  return items.map((item) => toComposeEntryInput(item, itemMeal(item, slot, slotExplicit)));
}

// ---------- Öğün: tek doğruluk kaynağı ----------
// Kalemin öğünü `itemMeal`dir; çip, panel düğmesi ve kamera düğmesi aynı hesaptan okur (kayıt da `toComposeEntries`).

/**
 * Taslağa AI kalemleri eklenince seçili öğün: öğün elle seçilmediyse ve gelenler tek öğündeyse Lumi'nin seçtiği öğün
 * (aramadan eklenen, öğünü olmayan kalemler de oraya yazılır); diğer durumda değişmez.
 */
export function slotAfterAdding(slot: NutritionMeal, slotExplicit: boolean, added: readonly ComposeItem[]): NutritionMeal {
  if (slotExplicit) return slot;
  const meals = new Set(added.flatMap((item) => (item.meal ? [item.meal] : [])));
  return meals.size === 1 ? [...meals][0] : slot;
}

/** Kaydet düğmesinin etiketi: kalemlerin gerçekten yazılacağı öğün ("Öğle yemeğine ekle"), birden çoksa "Öğünlerine ekle". */
export function composeAddLabel(items: readonly ComposeItem[], slot: NutritionMeal, slotExplicit: boolean) {
  const meals = composeMeals(items, slot, slotExplicit);
  return meals.length > 1 ? "Öğünlerine ekle" : MEAL_TARGET_COPY[meals[0] ?? slot].add;
}

/**
 * Öğün çiplerinin durumu. selected: kalemlerin yazılacağı tek öğün (elle seçildiyse o; karışıksa null, hiçbiri seçili
 * görünmez). lumi: öğün elle seçilmediyse Lumi'nin kalemler için seçtiği öğünler (çipte işaretlenir).
 */
export function composeSlotView(items: readonly ComposeItem[], slot: NutritionMeal, slotExplicit: boolean) {
  if (slotExplicit) return { selected: slot, lumi: [] as NutritionMeal[] };
  const meals = composeMeals(items, slot, slotExplicit);
  const lumi = [...new Set(items.flatMap((item) => (item.meal ? [item.meal] : [])))];
  return { selected: meals.length > 1 ? null : (meals[0] ?? slot), lumi };
}

// ---------- Çiğ ----------

/** "Pirinç, beyaz, çiğ" → { base: "Pirinç, beyaz", raw: true }: virgülle ayrılan "çiğ" bölümü addan çıkar, rozet olur. */
export function splitRawName(name: string) {
  const parts = name.split(",").map((part) => part.trim());
  const rawIndex = parts.findIndex((part, index) => index > 0 && part.toLocaleLowerCase("tr-TR") === "çiğ");
  if (rawIndex < 0) return { base: name, raw: false };
  return { base: parts.filter((_, index) => index !== rawIndex).join(", "), raw: true };
}

// ---------- Mükerrer kalem ----------

export type ComposeDuplicate = { key: string; of: string; mergeable: boolean };

function sameFood(a: ComposeItem, b: ComposeItem) {
  if (a.referenceId && a.referenceId === b.referenceId) return true;
  if (a.libraryFoodId && a.libraryFoodId === b.libraryFoodId) return true;
  const name = foldText(a.name);
  return name !== "" && name === foldText(b.name);
}

const samePer100 = (a: Per100Values, b: Per100Values) =>
  (["kcal", "protein_g", "carbs_g", "fat_g"] as const).every((field) => Math.abs(a[field] - b[field]) < 0.05);

/** Birleştirilebilir mi: aynı 100 g değerli gramlı iki kalem ya da aynı birimli iki porsiyon kalemi. */
function canMerge(a: ComposeItem, b: ComposeItem) {
  if (a.portion || b.portion) {
    return Boolean(a.portion && b.portion && a.portion.unit === b.portion.unit && samePer100(a.portion.perUnit, b.portion.perUnit));
  }
  if (a.unit !== b.unit) return false;
  if (a.per100 && b.per100) return a.grams !== null && b.grams !== null && samePer100(a.per100, b.per100);
  if (a.per100 || b.per100 || a.grams !== null || b.grams !== null || !a.fixed || !b.fixed) return false;
  return (a.fixedAmount?.unit ?? "porsiyon") === (b.fixedAmount?.unit ?? "porsiyon");
}

/**
 * Taslakta aynı öğüne ikinci kez eklenen kalemler (aynı referans, aynı kütüphane kalemi ya da aynı ad): `of` ilk eklenen.
 * Kullanıcının "Ayrı kalsın" dediği kalemler (keptApart) sayılmaz. Farklı öğünlere yazılan aynı yiyecek mükerrer değildir.
 */
export function composeDuplicates(
  items: readonly ComposeItem[],
  slot: NutritionMeal,
  slotExplicit: boolean,
  keptApart: ReadonlySet<string> = new Set(),
): ComposeDuplicate[] {
  const duplicates: ComposeDuplicate[] = [];
  items.forEach((item, index) => {
    if (keptApart.has(item.key)) return;
    const meal = itemMeal(item, slot, slotExplicit);
    const original = items.slice(0, index).find((other) => itemMeal(other, slot, slotExplicit) === meal && sameFood(other, item));
    if (original) duplicates.push({ key: item.key, of: original.key, mergeable: canMerge(original, item) });
  });
  return duplicates;
}

/** İki kalemi birleştirir (gramlar ya da porsiyonlar toplanır); ilk kalemin kimliği, adı ve eşleşmesi kalır. */
export function mergeComposeItems(first: ComposeItem, second: ComposeItem): ComposeItem {
  const flags = {
    estimated: first.estimated || second.estimated,
    gramsEstimated: first.gramsEstimated || second.gramsEstimated,
  };
  if (first.portion && second.portion) {
    return { ...first, ...flags, portion: { ...first.portion, count: Math.round((first.portion.count + second.portion.count) * 100) / 100 } };
  }
  if (first.per100 && first.grams !== null && second.grams !== null) {
    return { ...first, ...flags, grams: Math.round((first.grams + second.grams) * 10) / 10 };
  }
  const fixed = first.fixed && second.fixed ? sumValues(first.fixed, second.fixed) : first.fixed;
  return {
    ...first,
    ...flags,
    fixed,
    fixedAmount: {
      quantity: (first.fixedAmount?.quantity ?? 1) + (second.fixedAmount?.quantity ?? 1),
      unit: first.fixedAmount?.unit ?? second.fixedAmount?.unit ?? "porsiyon",
    },
  };
}

function sumValues(a: Per100Values, b: Per100Values): Per100Values {
  return {
    kcal: a.kcal + b.kcal,
    protein_g: round1(a.protein_g + b.protein_g),
    carbs_g: round1(a.carbs_g + b.carbs_g),
    fat_g: round1(a.fat_g + b.fat_g),
  };
}

// ---------- Son öğünler ----------

export type RecentMealRow = RecentFood & { eaten_on: string; meal: NutritionMeal };

export type RecentMealCombo = { id: string; day: string; meal: NutritionMeal; foods: RecentFood[]; kcal: number };

/**
 * "Son öğünler": son kalemlerden (en yeniden eskiye) gün + öğün grupları; en az iki kalemli, en yeni `limit` tanesi.
 * Seçili günün öğünleri (zaten kayıtlı) ve aynı yiyeceklerden oluşan tekrar eden öğünler atlanır. `truncated`: satırlar
 * okuma sınırında kesildiyse en eski grup eksik olabilir, atılır.
 */
export function pickRecentMeals(
  rows: readonly RecentMealRow[],
  { excludeDay, truncated = false, limit = 3, minItems = 2 }: { excludeDay: string; truncated?: boolean; limit?: number; minItems?: number },
): RecentMealCombo[] {
  const groups = new Map<string, RecentMealRow[]>();
  for (const row of rows) {
    const id = `${row.eaten_on}:${row.meal}`;
    groups.set(id, [...(groups.get(id) ?? []), row]);
  }
  const last = rows.at(-1);
  const cut = truncated && last ? `${last.eaten_on}:${last.meal}` : null;
  const seen = new Set<string>();
  const combos: RecentMealCombo[] = [];

  for (const [id, group] of groups) {
    if (id === cut || group[0].eaten_on === excludeDay || group.length < minItems) continue;
    // Satırlar en yeniden eskiye gelir; öğün kendi sırasıyla (ilk eklenen önce) gösterilir.
    const foods: RecentFood[] = group
      .map((row) => ({
        name: row.name,
        grams: row.grams,
        unit: row.unit,
        quantity: row.quantity,
        kcal: row.kcal,
        protein_g: row.protein_g,
        carbs_g: row.carbs_g,
        fat_g: row.fat_g,
        food_id: row.food_id,
      }))
      .reverse();
    const signature = foods
      .map((food) => foldText(food.name))
      .sort()
      .join("|");
    if (seen.has(signature)) continue;
    seen.add(signature);
    combos.push({ id, day: group[0].eaten_on, meal: group[0].meal, foods, kcal: foods.reduce((sum, food) => sum + food.kcal, 0) });
    if (combos.length === limit) break;
  }
  return combos;
}

// ---------- Taslak saklama (sessionStorage) ----------

/** Yenileme ya da sekme değişiminde taslak kaybolmasın: kullanıcı ve gün başına bir kayıt. */
export const DRAFT_STORAGE_PREFIX = "lumimate:meal-draft:";

export type StoredDraft = {
  v: 1;
  items: ComposeItem[];
  gramsText: Record<string, string>;
  sources: Record<string, string>;
  combos: Record<string, string[]>;
  notes: string | null;
  rawTexts: string[];
  slot: NutritionMeal;
  slotExplicit: boolean;
  keptApart: string[];
  /** Kalem anahtarı sayacı: geri yüklenen taslağa eklenen kalemin anahtarı çakışmasın. */
  seq: number;
};

export function draftStorageKey(userId: string, dayKey: string) {
  return `${DRAFT_STORAGE_PREFIX}${userId}:${dayKey}`;
}

const MEALS = new Set<string>(["breakfast", "lunch", "dinner", "snack"]);
const SOURCES = new Set<string>(["ai", "manual", "library", "barcode"]);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isValues = (value: unknown) =>
  isRecord(value) && ["kcal", "protein_g", "carbs_g", "fat_g"].every((field) => typeof value[field] === "number" && Number.isFinite(value[field]));
const isNullableNumber = (value: unknown) => value === null || (typeof value === "number" && Number.isFinite(value));
const isStringRecord = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every((entry) => typeof entry === "string");

function isStoredItem(value: unknown): value is ComposeItem {
  if (!isRecord(value)) return false;
  return (
    typeof value.key === "string" &&
    typeof value.name === "string" &&
    (value.meal === null || MEALS.has(value.meal as string)) &&
    isNullableNumber(value.grams) &&
    (value.unit === "g" || value.unit === "ml") &&
    (value.per100 === null || isValues(value.per100)) &&
    (value.fixed === null || isValues(value.fixed)) &&
    SOURCES.has(value.source as string) &&
    Array.isArray(value.alternatives)
  );
}

function parseStoredPortion(value: unknown): ComposePortion | null {
  if (!isRecord(value) || typeof value.unit !== "string" || !value.unit.trim() || !isValues(value.perUnit)) return null;
  if (typeof value.count !== "number" || !Number.isFinite(value.count) || value.count < 0) return null;
  const gramsPerUnit = typeof value.gramsPerUnit === "number" && Number.isFinite(value.gramsPerUnit) && value.gramsPerUnit > 0 ? value.gramsPerUnit : null;
  return { unit: value.unit, count: value.count, perUnit: value.perUnit as Per100Values, gramsPerUnit };
}

/** sessionStorage'daki taslağı okur; bozuk, eski sürüm ya da boş kayıtta null (sayfa taslaksız açılır). */
export function parseStoredDraft(raw: string | null): StoredDraft | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.v !== 1 || !Array.isArray(data.items) || data.items.length === 0 || data.items.length > MAX_MEAL_ITEMS * 2) return null;
  const items = data.items.filter(isStoredItem);
  if (items.length !== data.items.length || !MEALS.has(data.slot as string)) return null;
  const combos = isRecord(data.combos)
    ? Object.fromEntries(
        Object.entries(data.combos).filter(
          (entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].every((key) => typeof key === "string"),
        ),
      )
    : {};
  return {
    v: 1,
    items: items.map((item) => ({
      ...item,
      portions: Array.isArray(item.portions) ? item.portions : [],
      fat: parseStoredFat((item as { fat?: unknown }).fat),
      portion: parseStoredPortion((item as { portion?: unknown }).portion),
    })),
    gramsText: isStringRecord(data.gramsText) ? data.gramsText : {},
    sources: isStringRecord(data.sources) ? data.sources : {},
    combos,
    notes: typeof data.notes === "string" ? data.notes : null,
    rawTexts: Array.isArray(data.rawTexts) ? data.rawTexts.filter((text): text is string => typeof text === "string") : [],
    slot: data.slot as NutritionMeal,
    slotExplicit: data.slotExplicit === true,
    keptApart: Array.isArray(data.keptApart) ? data.keptApart.filter((key): key is string => typeof key === "string") : [],
    seq: typeof data.seq === "number" && Number.isFinite(data.seq) ? data.seq : 0,
  };
}

/**
 * Okutulan ürünün kütüphane kaydı: porsiyon (ya da küçük paket) biliniyorsa o porsiyonun değerleriyle, değilse 100 g/ml.
 * Böylece ikinci okutma ilk okutmadaki miktarla gelir (330 ml kola 100 ml'ye düşmez).
 */
export function barcodeLibraryFood(item: ComposeItem) {
  if (!item.barcode || !item.per100) return null;
  const servingGrams = item.each?.grams ?? 100;
  return {
    barcode: item.barcode,
    name: item.name,
    servingDescription: `${Math.round(servingGrams * 10) / 10} ${item.unit}`,
    servingGrams,
    perServing: totalsFor(item.per100, servingGrams),
    source: item.source === "barcode" ? ("open_food_facts" as const) : ("label_photo" as const),
  };
}
