import type { MealEntryInput, MealEntrySource, NutritionMeal } from "@lumimate/shared";
import type { GroundedMealItem, Per100Values, ReferenceOption } from "../../ai/nutrition/grounding.ts";
import { COUNT_UNITS, MAX_MEAL_ITEMS, MEAL_ITEM_LIMITS } from "../../ai/nutrition/limits.ts";
import type { LabelParseResult } from "../../ai/nutrition/label-parser.ts";
import type { LibraryHit, ReferenceHit } from "../../nutrition-reference/food-search.ts";
import type { BarcodeProduct } from "../../nutrition-reference/open-food-facts.ts";
import { totalsFor } from "../../nutrition-reference/search.ts";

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
};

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
} satisfies Partial<ComposeItem>;

const round1 = (value: number) => Math.round(value * 10) / 10;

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

/** AI ayrıştırmasından (referansa bağlanmış) taslak kalem. */
export function fromParsedItem(item: GroundedMealItem, key: string): ComposeItem {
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
  };
}

/** Aramadaki genel besinden taslak kalem: varsayılan 100 g, kullanıcı gramı yazar. */
export function fromReferenceHit(hit: ReferenceHit, key: string): ComposeItem {
  return { ...BASE_ITEM, key, name: hit.name, grams: 100, unit: "g", per100: hit.per100, referenceId: hit.id, source: "manual" };
}

/** Kütüphane kaleminden taslak: değerler bir porsiyon içindir; porsiyon gramı biliniyorsa gramla ölçeklenir. */
export function fromLibraryHit(hit: LibraryHit, key: string): ComposeItem {
  const totals = { kcal: hit.kcal, protein_g: hit.protein_g, carbs_g: hit.carbs_g, fat_g: hit.fat_g };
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

export function itemTotals(item: ComposeItem): Per100Values {
  if (item.per100 && item.grams !== null) return totalsFor(item.per100, item.grams);
  return item.fixed ?? { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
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
    if ((item.per100 && item.grams === null) || (item.grams !== null && item.grams <= 0)) {
      return { ok: false, key: item.key, error: `${item.name} için miktar yaz.` };
    }
    const totals = itemTotals(item);
    if (totals.kcal > MEAL_ITEM_LIMITS.maxKcal || Math.max(totals.protein_g, totals.carbs_g, totals.fat_g) > MEAL_ITEM_LIMITS.maxMacroGrams) {
      return { ok: false, key: item.key, error: `${item.name} için miktar çok yüksek.` };
    }
  }
  return { ok: true };
}

/** add_meal_entries kalemi: adetli kalem "3 adet" (quantity/unit), diğerleri gram ya da ml olarak yazılır. */
export function toComposeEntryInput(item: ComposeItem, meal: NutritionMeal): MealEntryInput {
  const totals = itemTotals(item);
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
