import type { MealEntryInput, MealEntryRow, NutritionMeal } from "@lumimate/shared";
import type { MealParseItem } from "../../ai/nutrition/meal-parser.ts";
import { MEAL_ITEM_LIMITS } from "../../ai/nutrition/limits.ts";
import { roundTo, sumMacros, type MacroValues } from "./calculations.ts";

// Onay kartı ve kalem düzenleme formunun saf dönüşümleri. Form alanları metin tutar (virgüllü ondalık
// kabul edilir); doğrulama sınırları ve yuvarlama meal_entries check'leriyle aynıdır.

export type MealDraft = {
  key: string;
  meal: NutritionMeal;
  name: string;
  quantity: string;
  unit: string;
  grams: string;
  kcal: string;
  protein_g: string;
  carbs_g: string;
  fat_g: string;
};

export type MealDraftValues = {
  meal: NutritionMeal;
  name: string;
  quantity: number | null;
  unit: string | null;
  grams: number | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

export type MealDraftValidation = { ok: true; value: MealDraftValues } | { ok: false; error: string };

type DraftSource = Pick<MealParseItem, "meal" | "name" | "quantity" | "unit" | "grams" | "kcal" | "protein_g" | "carbs_g" | "fat_g">;

/** Form alanındaki sayı Türkçe ondalıkla gösterilir ("12,6"); parseDraftNumber virgül ve noktayı aynı okur. */
function formatNumber(value: number | null) {
  return value === null ? "" : String(value).replace(".", ",");
}

export function toMealDraft(item: DraftSource, key: string): MealDraft {
  return {
    key,
    meal: item.meal,
    name: item.name,
    quantity: formatNumber(item.quantity),
    unit: item.unit ?? "",
    grams: formatNumber(item.grams),
    kcal: formatNumber(item.kcal),
    protein_g: formatNumber(item.protein_g),
    carbs_g: formatNumber(item.carbs_g),
    fat_g: formatNumber(item.fat_g),
  };
}

export function entryToMealDraft(entry: Omit<MealEntryRow, "user_id">): MealDraft {
  return toMealDraft({ ...entry, meal: entry.meal as NutritionMeal }, entry.id);
}

/** Boş metin null, negatif olmayan ondalık sayı dışındaki metin NaN döner; "1,5" ve "1.5" aynıdır. */
export function parseDraftNumber(value: string): number | null {
  const clean = value.trim().replace(",", ".");
  if (!clean) return null;
  if (!/^\d+(\.\d+)?$/.test(clean)) return Number.NaN;
  return Number(clean);
}

type NumberRule = { label: string; max: number; decimals: number; positive?: boolean; required?: boolean };

function readDraftNumber(value: string, rule: NumberRule): { ok: true; value: number | null } | { ok: false; error: string } {
  // Tam sayı alanında ayırıcı ("1.200") binlik mi ondalık mı belli değildir; sessizce 1'e yuvarlanmasın.
  if (rule.decimals === 0 && /[.,]/.test(value)) {
    return { ok: false, error: `${rule.label} tam sayı olmalı (nokta veya virgül kullanma).` };
  }

  const parsed = parseDraftNumber(value);

  if (parsed === null) {
    return rule.required ? { ok: false, error: `${rule.label} gerekli.` } : { ok: true, value: null };
  }

  // Sınır, DB'nin saklayacağı yuvarlanmış değere uygulanır.
  const rounded = roundTo(parsed, rule.decimals);

  if (Number.isNaN(rounded) || rounded > rule.max || (rule.positive && rounded <= 0)) {
    const range = rule.positive ? `0'dan büyük ve en fazla ${rule.max}` : `0 ile ${rule.max} arasında`;
    return { ok: false, error: `${rule.label} ${range} bir sayı olmalı.` };
  }

  return { ok: true, value: rounded };
}

export function validateMealDraft(draft: MealDraft): MealDraftValidation {
  const name = draft.name.trim();
  const unit = draft.unit.trim();

  if (!name) return { ok: false, error: "Yiyecek adı gerekli." };
  if (name.length > MEAL_ITEM_LIMITS.nameLength) {
    return { ok: false, error: `Yiyecek adı en fazla ${MEAL_ITEM_LIMITS.nameLength} karakter olabilir.` };
  }
  if (unit.length > MEAL_ITEM_LIMITS.unitLength) {
    return { ok: false, error: `Birim en fazla ${MEAL_ITEM_LIMITS.unitLength} karakter olabilir.` };
  }

  const quantity = readDraftNumber(draft.quantity, { label: "Miktar", max: MEAL_ITEM_LIMITS.maxQuantity, decimals: 2, positive: true });
  if (!quantity.ok) return quantity;
  const grams = readDraftNumber(draft.grams, { label: "Gram", max: MEAL_ITEM_LIMITS.maxGrams, decimals: 1, positive: true });
  if (!grams.ok) return grams;
  const kcal = readDraftNumber(draft.kcal, { label: "Kalori", max: MEAL_ITEM_LIMITS.maxKcal, decimals: 0, required: true });
  if (!kcal.ok) return kcal;
  const macroRule = { max: MEAL_ITEM_LIMITS.maxMacroGrams, decimals: 1 };
  const protein = readDraftNumber(draft.protein_g, { ...macroRule, label: "Protein" });
  if (!protein.ok) return protein;
  const carbs = readDraftNumber(draft.carbs_g, { ...macroRule, label: "Karbonhidrat" });
  if (!carbs.ok) return carbs;
  const fat = readDraftNumber(draft.fat_g, { ...macroRule, label: "Yağ" });
  if (!fat.ok) return fat;

  return {
    ok: true,
    value: {
      meal: draft.meal,
      name,
      quantity: quantity.value,
      unit: unit || null,
      grams: grams.value,
      kcal: kcal.value ?? 0,
      protein_g: protein.value ?? 0,
      carbs_g: carbs.value ?? 0,
      fat_g: fat.value ?? 0,
    },
  };
}

/** Kullanıcı AI önerisindeki besin değerlerinden birini değiştirdiyse true (öğün değişikliği düzeltme sayılmaz). */
export function isCorrectedItem(values: MealDraftValues, original: DraftSource) {
  return (
    values.name !== original.name.trim() ||
    values.quantity !== original.quantity ||
    (values.unit ?? null) !== (original.unit?.trim() || null) ||
    values.grams !== original.grams ||
    values.kcal !== original.kcal ||
    values.protein_g !== original.protein_g ||
    values.carbs_g !== original.carbs_g ||
    values.fat_g !== original.fat_g
  );
}

function normalizeName(name: string) {
  return name.trim().toLocaleLowerCase("tr-TR");
}

/**
 * AI'ın eşlediği kütüphane kalemi yalnız kullanıcı adı değiştirmediyse korunur. Ad değiştiyse eşleşme yanlıştır:
 * öğün kaydı o kaleme bağlanmaz, kütüphane düzeltmesi de o kalemin üstüne yazılmaz (ad eşleşmesi/yeni kalem yolu).
 */
export function resolveLibraryFoodId(values: MealDraftValues, original: Pick<MealParseItem, "name" | "library_food_id">) {
  return original.library_food_id && normalizeName(values.name) === normalizeName(original.name) ? original.library_food_id : null;
}

export function toMealEntryInput(values: MealDraftValues, foodId: string | null): MealEntryInput {
  return {
    meal: values.meal,
    name: values.name,
    quantity: values.quantity,
    unit: values.unit,
    grams: values.grams,
    kcal: values.kcal,
    protein_g: values.protein_g,
    carbs_g: values.carbs_g,
    fat_g: values.fat_g,
    food_id: foodId,
    source: "ai",
  };
}

/** Kütüphane kalemi porsiyon başınadır; düzeltilen kalem yenen miktar bir porsiyon sayılarak saklanır. */
export function toLibraryFoodValues(values: MealDraftValues) {
  const serving = [values.quantity === null ? null : String(values.quantity), values.unit].filter(Boolean).join(" ");

  return {
    name: values.name,
    servingDescription: serving ? serving.slice(0, 80) : null,
    servingGrams: values.grams,
    kcal: values.kcal,
    protein_g: values.protein_g,
    carbs_g: values.carbs_g,
    fat_g: values.fat_g,
  };
}

/** Geçerli taslakların toplamı; geçersiz taslaklar toplama girmez. */
export function sumValidDrafts(drafts: readonly MealDraft[]): MacroValues & { invalidCount: number } {
  const validValues: MacroValues[] = [];

  for (const draft of drafts) {
    const validated = validateMealDraft(draft);
    if (validated.ok) validValues.push(validated.value);
  }

  return { ...sumMacros(validValues), invalidCount: drafts.length - validValues.length };
}
