import type { Per100Values } from "../../ai/nutrition/grounding.ts";
import { MAX_MEAL_ITEMS, MEAL_ITEM_LIMITS } from "../../ai/nutrition/limits.ts";
import { foldText } from "../../nutrition-reference/search.ts";
import {
  BASE_COMPOSE_ITEM,
  composeTotals,
  fromRecentFood,
  fromRecipeFood,
  itemTotals,
  toComposeEntryInput,
  validateCompose,
  type ComposeItem,
} from "./meal-compose.ts";

// Ev yemeği (tencere) tarifi: malzemeler bir kez girilir (arama ya da Lumi ile metin ayrıştırma), yağ ayrı ve görünür
// bir malzemedir; verim porsiyon sayısı (kullanıcının birimiyle: "kepçe", "kase") ya da pişmiş toplam ağırlıktır.
// Tarif kişisel kütüphanede (foods, source 'recipe') saklanır; porsiyon değerini veritabanı malzemelerden hesaplar
// (save_recipe), burada yalnız aynı hesabın önizlemesi yapılır. Saf fonksiyonlar.

/** Tarifin porsiyon birimleri (öğün eklerken "1 kepçe"). */
export const RECIPE_UNITS = ["porsiyon", "kepçe", "kase", "tabak", "dilim", "adet"] as const;

export const RECIPE_NAME_LENGTH = 120;
export const RECIPE_MAX_SERVINGS = 100;
export const RECIPE_MAX_TOTAL_GRAMS = 50000;
/** Ön ayarlı yağın varsayılan miktarı (yemek kaşığı): kullanıcı gramı düzeltir. */
export const QUICK_FAT_SPOONS = 2;

export type RecipeRecord = {
  id: string;
  name: string;
  /** Porsiyon sayısı ve birimi; yalnız pişmiş ağırlık verildiyse ikisi de null. */
  servings: number | null;
  unit: string | null;
  totalGrams: number | null;
  /** Bir porsiyonun değerleri; birimsiz (yalnız ağırlık) tarifte 100 g'ın değerleri. */
  values: Per100Values;
  /** Bir porsiyonun gramı (pişmiş ağırlık ve porsiyon sayısı birlikte verildiyse); değilse null. */
  servingGrams: number | null;
};

/** foods satırından (source 'recipe') tarif. */
export function toRecipeRecord(row: {
  id: string;
  name: string;
  kcal: number | string;
  protein_g: number | string;
  carbs_g: number | string;
  fat_g: number | string;
  serving_grams: number | string | null;
  recipe_servings: number | string | null;
  recipe_unit: string | null;
  recipe_total_grams: number | string | null;
}): RecipeRecord {
  const num = (value: number | string | null) => (value === null ? null : Number(value));
  const servings = num(row.recipe_servings);
  return {
    id: row.id,
    name: row.name,
    servings,
    unit: servings !== null ? row.recipe_unit : null,
    totalGrams: num(row.recipe_total_grams),
    values: { kcal: Number(row.kcal), protein_g: Number(row.protein_g), carbs_g: Number(row.carbs_g), fat_g: Number(row.fat_g) },
    servingGrams: servings !== null ? num(row.serving_grams) : null,
  };
}

/** Tariften öğün taslağına: birimli tarif "1 kepçe", yalnız ağırlıklı tarif 250 g. */
export function fromRecipe(recipe: RecipeRecord, key: string): ComposeItem {
  return fromRecipeFood({ id: recipe.id, name: recipe.name, unit: recipe.unit, values: recipe.values, servingGrams: recipe.servingGrams }, key);
}

/** Tarif satırının alt yazısı: "1 kepçe · 312 kcal" ya da "100 g · 128 kcal". */
export function recipeServingLabel(recipe: RecipeRecord) {
  return recipe.unit ? `1 ${recipe.unit}` : "100 g";
}

// ---------- Yağ: ayrı ve görünür malzeme ----------

/**
 * Tencereye giren yağ malzemesi mi: 100 g'ının yağı 75 g ve üstü (sıvı yağ 100, tereyağı ve margarin ~81) ya da adı
 * "yağ / -yağı / margarin" (gramı bilinmeyen kalemde). "Yağlı", "yağsız" sayılmaz.
 */
export function isAddedFatIngredient(item: Pick<ComposeItem, "name" | "per100" | "portion">) {
  if (item.portion) return false;
  if (item.per100 && item.per100.fat_g >= 75) return true;
  return foldText(item.name)
    .split(" ")
    .some((word) => word === "yag" || word.endsWith("yagi") || word === "margarin");
}

export type QuickFat = { referenceId: string; name: string; per100: Per100Values; spoonGrams: number };

/**
 * Tarifte yağ eksikken tek dokunuşla eklenen yağlar (besin referansındaki karşılıkları; `foods.json` ile aynı olduğu
 * testte denetlenir). Kaşık gramı referansın "1 tbsp" porsiyonudur.
 */
export const QUICK_FATS: readonly QuickFat[] = [
  { referenceId: "sr171413", name: "Zeytinyağı", per100: { kcal: 884, protein_g: 0, carbs_g: 0, fat_g: 100 }, spoonGrams: 13.5 },
  { referenceId: "sr171025", name: "Ayçiçek yağı", per100: { kcal: 884, protein_g: 0, carbs_g: 0, fat_g: 100 }, spoonGrams: 13.6 },
  { referenceId: "sr173430", name: "Tereyağı", per100: { kcal: 717, protein_g: 0.9, carbs_g: 0.1, fat_g: 81.1 }, spoonGrams: 14.2 },
];

/** Ön ayarlı yağ malzemesi: 2 yemek kaşığı (gram satırda düzeltilir, "3 yemek kaşığı" diye okunur). */
export function fromQuickFat(fat: QuickFat, key: string, spoons = QUICK_FAT_SPOONS): ComposeItem {
  return {
    ...BASE_COMPOSE_ITEM,
    key,
    name: fat.name,
    grams: Math.round(fat.spoonGrams * spoons * 10) / 10,
    unit: "g",
    per100: fat.per100,
    each: { grams: fat.spoonGrams, label: "yemek kaşığı" },
    referenceId: fat.referenceId,
    source: "manual",
  };
}

/** Yağ malzemelerinin tencerenin kalorisindeki payı (0-1); kalori yoksa 0. */
export function fatShareOfKcal(items: readonly ComposeItem[]) {
  const total = composeTotals(items).kcal;
  if (total <= 0) return 0;
  const fat = items.filter(isAddedFatIngredient).reduce((sum, item) => sum + itemTotals(item).kcal, 0);
  return Math.min(1, fat / total);
}

// ---------- Verim ve doğrulama ----------

export type RecipeYieldInput = { servingsText: string; unit: string; totalGramsText: string };
export type RecipeYield = { servings: number | null; unit: string | null; totalGrams: number | null };

/** "6", "4,5" porsiyon (0,5-100, bir ondalık); boşsa null; geçersizse NaN. */
export function parseServings(text: string) {
  const clean = text.trim().replace(",", ".");
  if (!clean) return null;
  if (!/^\d+(\.\d+)?$/.test(clean)) return Number.NaN;
  const value = Math.round(Number(clean) * 10) / 10;
  return value > 0 && value <= RECIPE_MAX_SERVINGS ? value : Number.NaN;
}

/** Pişmiş ağırlık (g, tam sayı, 1-50000); boşsa null; geçersizse NaN. */
export function parseTotalGrams(text: string) {
  const clean = text.trim().replace(/\s/g, "");
  if (!clean) return null;
  if (!/^\d+$/.test(clean)) return Number.NaN;
  const value = Number(clean);
  return value > 0 && value <= RECIPE_MAX_TOTAL_GRAMS ? value : Number.NaN;
}

export type RecipeValidation =
  | { ok: true; value: { name: string } & RecipeYield }
  | { ok: false; field: "name" | "ingredients" | "servings" | "total"; key?: string; error: string };

/** Kaydetmeden önceki denetim (veritabanının save_recipe sınırlarıyla aynı); ilk hatayı alanıyla döner. */
export function validateRecipe(name: string, items: readonly ComposeItem[], input: RecipeYieldInput): RecipeValidation {
  const cleanName = name.trim();
  if (!cleanName) return { ok: false, field: "name", error: "Yemeğin adını yaz." };
  if (cleanName.length > RECIPE_NAME_LENGTH) return { ok: false, field: "name", error: "Ad en fazla 120 karakter olabilir." };
  if (items.length === 0) return { ok: false, field: "ingredients", error: "En az bir malzeme ekle." };
  if (items.length > MAX_MEAL_ITEMS) {
    return { ok: false, field: "ingredients", key: items[MAX_MEAL_ITEMS].key, error: `Bir tarifte en fazla ${MAX_MEAL_ITEMS} malzeme olur.` };
  }
  const compose = validateCompose(items);
  if (!compose.ok) return { ok: false, field: "ingredients", key: compose.key, error: compose.error };

  const servings = parseServings(input.servingsText);
  const totalGrams = parseTotalGrams(input.totalGramsText);
  if (Number.isNaN(servings)) return { ok: false, field: "servings", error: "Porsiyon sayısı 0,5 ile 100 arasında olmalı." };
  if (Number.isNaN(totalGrams)) return { ok: false, field: "total", error: "Pişmiş ağırlığı gram olarak yaz (en çok 50.000)." };
  if (servings === null && totalGrams === null) {
    return { ok: false, field: "servings", error: "Kaç porsiyon çıktığını ya da tencerenin pişmiş ağırlığını yaz." };
  }

  const preview = recipePortion(items, { servings, unit: servings !== null ? input.unit : null, totalGrams });
  if (preview.values.kcal > MEAL_ITEM_LIMITS.maxKcal || Math.max(preview.values.protein_g, preview.values.carbs_g, preview.values.fat_g) > MEAL_ITEM_LIMITS.maxMacroGrams) {
    return { ok: false, field: servings !== null ? "servings" : "total", error: "Bir porsiyonun değeri çok yüksek; porsiyon sayısını ya da ağırlığı kontrol et." };
  }
  if (preview.grams !== null && preview.grams > MEAL_ITEM_LIMITS.maxGrams) {
    return { ok: false, field: "servings", error: "Bir porsiyon 5 kg'dan ağır olamaz; porsiyon sayısını kontrol et." };
  }
  return { ok: true, value: { name: cleanName, servings, unit: servings !== null ? input.unit : null, totalGrams } };
}

/**
 * Bir porsiyonun (birimsiz tarifte 100 g'ın) değerleri ve gramı: save_recipe'deki hesabın aynısı (toplam / porsiyon
 * sayısı ya da toplam / (ağırlık / 100)). Önizleme ve kayıt sonrası liste için.
 */
export function recipePortion(items: readonly ComposeItem[], recipeYield: RecipeYield): { values: Per100Values; grams: number | null } {
  const totals = composeTotals(items);
  const divisor = recipeYield.servings ?? (recipeYield.totalGrams ? recipeYield.totalGrams / 100 : 0);
  if (!divisor) return { values: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }, grams: null };
  const round1 = (value: number) => Math.round(value * 10) / 10;
  return {
    values: {
      kcal: Math.round(totals.kcal / divisor),
      protein_g: round1(totals.protein_g / divisor),
      carbs_g: round1(totals.carbs_g / divisor),
      fat_g: round1(totals.fat_g / divisor),
    },
    grams: recipeYield.servings !== null ? (recipeYield.totalGrams ? round1(recipeYield.totalGrams / recipeYield.servings) : null) : 100,
  };
}

// ---------- Kayıt biçimi ----------

export type RecipeIngredientInput = {
  name: string;
  quantity: number | null;
  unit: string | null;
  grams: number | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  food_id: string | null;
  estimated: boolean;
};

/** save_recipe malzemesi: öğün kalemiyle aynı biçim (adet "3 yemek kaşığı", diğerleri gram), öğün ve kaynak yok. */
export function toRecipeIngredients(items: readonly ComposeItem[]): RecipeIngredientInput[] {
  return items.map((item) => {
    const entry = toComposeEntryInput(item, "lunch");
    return {
      name: entry.name,
      quantity: entry.quantity ?? null,
      unit: entry.unit ?? null,
      grams: entry.grams ?? null,
      kcal: entry.kcal,
      protein_g: entry.protein_g ?? 0,
      carbs_g: entry.carbs_g ?? 0,
      fat_g: entry.fat_g ?? 0,
      food_id: entry.food_id ?? null,
      estimated: item.estimated,
    };
  });
}

export type RecipeIngredientRow = {
  name: string;
  quantity: number | string | null;
  unit: string | null;
  grams: number | string | null;
  kcal: number | string;
  protein_g: number | string;
  carbs_g: number | string;
  fat_g: number | string;
  food_id: string | null;
  estimated: boolean;
};

/** Kayıtlı malzemeden düzenleme taslağına (aynı miktar ve değerler; "tahmini" işareti korunur). */
export function fromRecipeIngredient(row: RecipeIngredientRow, key: string): ComposeItem {
  const num = (value: number | string | null) => (value === null ? null : Number(value));
  const item = fromRecentFood(
    {
      name: row.name,
      quantity: num(row.quantity),
      unit: row.unit,
      grams: num(row.grams),
      kcal: Number(row.kcal),
      protein_g: Number(row.protein_g),
      carbs_g: Number(row.carbs_g),
      fat_g: Number(row.fat_g),
      food_id: row.food_id,
    },
    key,
  );
  return { ...item, estimated: row.estimated };
}

/** Silinen tarifin "Geri al"ı için anlık görüntü (save_recipe'ye aynen gider; kimlik yenidir). */
export type RecipeSnapshot = { name: string } & RecipeYield & { ingredients: RecipeIngredientInput[] };
