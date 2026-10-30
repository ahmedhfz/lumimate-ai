import type { MealEntryRow, NutritionMeal } from "@lumimate/shared";
import type { MealParseItem } from "../../ai/nutrition/meal-parser.ts";
import { MEAL_ITEM_LIMITS } from "../../ai/nutrition/limits.ts";
import { roundTo } from "./calculations.ts";

// Kayıtlı kalem düzenleme formunun (öğün detayı) saf dönüşümleri. Form alanları metin tutar (virgüllü ondalık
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

// ---------- Kalem düzenleme oturumu: gramla orantılı güncelleme ------------------------------------------

/** Birbirinden türetilebilen alanlar; kullanıcının elle yazdığı alan bir daha kendiliğinden değişmez. */
type LinkedField = "quantity" | "grams" | "kcal" | "protein_g" | "carbs_g" | "fat_g";

const LINKED_FIELDS: readonly LinkedField[] = ["quantity", "grams", "kcal", "protein_g", "carbs_g", "fat_g"];

/** Besin alanları ve DB hassasiyeti: kcal tam sayı, makrolar 0,1 g. */
const NUTRIENT_DECIMALS = { kcal: 0, protein_g: 1, carbs_g: 1, fat_g: 1 } as const;

/** Miktarı ağırlık/hacim olan birimler ("150 g", "330 ml"): gram değişince miktar da orantılı değişir. */
const MEASURE_UNITS: ReadonlySet<string> = new Set(["g", "gr", "gram", "kg", "ml", "l", "lt", "litre"]);

export type MealDraftEdit = {
  draft: MealDraft;
  /** Düzenleme açıldığındaki değerler; türetilen alanlar hep buna oranla hesaplanır (ara yazımda yuvarlama birikmez). */
  initial: MealDraft;
  /** Bu düzenlemede elle yazılan miktar, gram, kcal ve makro alanları. */
  touched: readonly LinkedField[];
};

export function startMealDraftEdit(draft: MealDraft): MealDraftEdit {
  return { draft, initial: draft, touched: [] };
}

function isLinkedField(key: keyof MealDraft): key is LinkedField {
  return (LINKED_FIELDS as readonly string[]).includes(key);
}

function normalizeUnit(unit: string) {
  return unit.trim().toLocaleLowerCase("tr-TR");
}

/** Taslak metnindeki değer DB hassasiyetine yuvarlanınca 0'dan büyük ve sınır içindeyse o değer, değilse null. */
function positiveDraftNumber(value: string, decimals: number, max: number) {
  const parsed = parseDraftNumber(value);
  if (parsed === null || Number.isNaN(parsed)) return null;
  const rounded = roundTo(parsed, decimals);
  return rounded > 0 && rounded <= max ? rounded : null;
}

/**
 * Kayıtlı kalem düzenlemesinde tek alan değişimi. Türetilen alanlar açılıştaki değerlere oranla güncellenir; kullanıcının
 * bu düzenlemede elle yazdığı alan (alan bazında) kendiliğinden değişmez:
 * - Gram değişince kcal (tam sayı) ve makrolar (0,1 g) açılıştaki gram oranıyla ölçeklenir.
 * - Miktar değişince, birim açılıştakiyle aynıysa gram miktar oranıyla değişir ("2 adet" → "3 adet"), besin değerleri de.
 * - Gram değişince miktar yalnız ağırlık/hacim biriminde ("150 g", "330 ml") değişir; "3 adet"in adedi aynı kalır.
 * Açılıştaki gram yoksa (ya da 0) veya yeni değer geçersizse türetme yapılmaz; doğrulama kayıtta validateMealDraft'tadır.
 */
export function editMealDraft<K extends keyof MealDraft>(edit: MealDraftEdit, key: K, value: MealDraft[K]): MealDraftEdit {
  const { initial } = edit;
  const touched = isLinkedField(key) && !edit.touched.includes(key) ? [...edit.touched, key] : edit.touched;
  const derivable = (field: LinkedField) => !touched.includes(field);
  const draft: MealDraft = { ...edit.draft, [key]: value };

  const baseQuantity = positiveDraftNumber(initial.quantity, 2, Number.POSITIVE_INFINITY);
  const baseGrams = positiveDraftNumber(initial.grams, 1, Number.POSITIVE_INFINITY);
  const sameUnit = normalizeUnit(draft.unit) === normalizeUnit(initial.unit);
  let gramsChanged = key === "grams";

  if (key === "quantity" && derivable("grams") && sameUnit && baseQuantity !== null && baseGrams !== null) {
    const quantity = positiveDraftNumber(draft.quantity, 2, MEAL_ITEM_LIMITS.maxQuantity);
    if (quantity !== null) {
      draft.grams = formatNumber(roundTo((baseGrams * quantity) / baseQuantity, 1));
      gramsChanged = true;
    }
  }

  if (!gramsChanged || baseGrams === null) return { ...edit, draft, touched };
  const grams = positiveDraftNumber(draft.grams, 1, MEAL_ITEM_LIMITS.maxGrams);
  if (grams === null) return { ...edit, draft, touched };

  if (key === "grams" && derivable("quantity") && sameUnit && baseQuantity !== null && MEASURE_UNITS.has(normalizeUnit(initial.unit))) {
    draft.quantity = formatNumber(roundTo((baseQuantity * grams) / baseGrams, 2));
  }

  for (const field of Object.keys(NUTRIENT_DECIMALS) as (keyof typeof NUTRIENT_DECIMALS)[]) {
    const base = parseDraftNumber(initial[field]);
    if (!derivable(field) || base === null || Number.isNaN(base)) continue;
    draft[field] = formatNumber(roundTo((base * grams) / baseGrams, NUTRIENT_DECIMALS[field]));
  }

  return { ...edit, draft, touched };
}
