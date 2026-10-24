import type { MealEntryInput, MealEntryRow, MealEntrySource, NutritionGoal, NutritionMeal, NutritionWeekDay } from "@lumimate/shared";
import type { LabelNutrients, LabelParseResult } from "../../ai/nutrition/label-parser.ts";
import type { MealParseItem } from "../../ai/nutrition/meal-parser.ts";
import { MEAL_ITEM_LIMITS } from "../../ai/nutrition/limits.ts";
import { roundTo } from "./calculations.ts";
import { formatNumber } from "./labels.ts";

// Beslenme ekranının (redesign) saf görünüm hesapları: öğün sırası ve varsayılan öğün, kilo eğilimi, haftalık
// kalori çubukları, etiket fotoğrafından öğün kalemi, hedef adımları. Tarayıcıya ve veritabanına dokunmaz;
// birim testleri tests/unit/nutrition-view.test.mjs içindedir.

const TIME_ZONE = "Europe/Istanbul";

/** Ekrandaki öğün sırası (prototip): Kahvaltı, Ara öğün, Öğle, Akşam. */
export const MEAL_DISPLAY_ORDER: readonly NutritionMeal[] = ["breakfast", "snack", "lunch", "dinner"];

/** "Öğle yemeğine ekle" gibi onay etiketleri ve toast metinleri için yönelme halleri. */
export const MEAL_TARGET_COPY: Record<NutritionMeal, { add: string; dative: string }> = {
  breakfast: { add: "Kahvaltıya ekle", dative: "kahvaltıya" },
  snack: { add: "Ara öğüne ekle", dative: "ara öğüne" },
  lunch: { add: "Öğle yemeğine ekle", dative: "öğle yemeğine" },
  dinner: { add: "Akşam yemeğine ekle", dative: "akşam yemeğine" },
};

function istanbulHour(date: Date) {
  const hour = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: TIME_ZONE }).format(date);
  return Number(hour) % 24;
}

/**
 * Öğün belirtilmediğinde kullanılan öğün; AI öğün ayrıştırıcısının saat kuralıyla aynıdır (meal-parser.ts):
 * 05:00–10:59 kahvaltı, 11:00–15:59 öğle, 16:00–17:59 ara öğün, 18:00–22:59 akşam, diğer saatler ara öğün.
 */
export function defaultMealForTime(date: Date = new Date()): NutritionMeal {
  const hour = istanbulHour(date);
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 18) return "snack";
  if (hour >= 18 && hour < 23) return "dinner";
  return "snack";
}

/** Bütün kalemler aynı öğündeyse o öğünün onay etiketi, değilse genel etiket. */
export function confirmLabelFor(meals: readonly NutritionMeal[]) {
  const unique = new Set(meals);
  if (unique.size === 1) return MEAL_TARGET_COPY[meals[0]].add;
  return unique.size === 0 ? "Ekle" : "Öğünlere ekle";
}

/** Bir öğüne eklenen kalemlerin başarı metni: "Muz öğle yemeğine eklendi", "3 kalem eklendi". */
export function addedMessage(names: readonly string[], meals: readonly NutritionMeal[]) {
  const subject = names.length === 1 ? names[0] : `${names.length} kalem`;
  const unique = new Set(meals);
  return unique.size === 1 ? `${subject} ${MEAL_TARGET_COPY[meals[0]].dative} eklendi` : `${subject} eklendi`;
}

const timeFormatter = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: TIME_ZONE });

/** Kaydın saatini (created_at) İstanbul saatiyle "08:15" biçiminde verir; okunamazsa null. */
export function formatMealTime(createdAt: string | null | undefined) {
  if (!createdAt) return null;
  const date = new Date(createdAt);
  return Number.isNaN(date.getTime()) ? null : timeFormatter.format(date);
}

/** Öğünün saati: öğündeki ilk kaydın saati (sıralamadan bağımsız, en erken created_at); kayıt yoksa null. */
export function mealStartTime(entries: readonly { created_at?: string | null }[]) {
  let earliest: number | null = null;
  for (const entry of entries) {
    const time = entry.created_at ? new Date(entry.created_at).getTime() : Number.NaN;
    if (!Number.isNaN(time) && (earliest === null || time < earliest)) earliest = time;
  }
  return earliest === null ? null : timeFormatter.format(new Date(earliest));
}

const kgFormatter = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const litreFormatter = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
const integerFormatter = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

/** Kilo her zaman tek ondalıkla: 78,4. */
export function formatKg(value: number) {
  return kgFormatter.format(value);
}

/** İşaretli kilo farkı (tipografik eksi): "−0,6", "+0,4", "0,0". */
export function formatSignedKg(diff: number) {
  const rounded = roundTo(diff, 1);
  if (rounded === 0) return kgFormatter.format(0);
  return `${rounded < 0 ? "−" : "+"}${kgFormatter.format(Math.abs(rounded))}`;
}

/** ml → litre metni: 1500 → "1,5 L", 2000 → "2 L". */
export function formatLitres(ml: number) {
  return `${litreFormatter.format(ml / 1000)} L`;
}

export function formatInteger(value: number) {
  return integerFormatter.format(Math.round(value));
}

const macroFormatter = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });

/** "P 23,2 g · K 64,2 g · Y 12 g": her makro bölünmez boşlukla yazılır, satır yalnız " · " ayraçlarında kırılır. */
export function formatMacroLine(protein: number, carbs: number, fat: number) {
  return [
    ["P", protein],
    ["K", carbs],
    ["Y", fat],
  ]
    .map(([label, value]) => `${label} ${macroFormatter.format(Number(value))} g`)
    .join(" · ");
}

/** Kalemin miktar satırı: "1 kase · 250 g", "100 g" (birim gram ve miktar gramla aynıysa gram tekrar edilmez). */
export function describeAmount(entry: { quantity: number | null; unit: string | null; grams: number | null }) {
  const amount =
    entry.quantity !== null ? [formatNumber(Number(entry.quantity)), entry.unit].filter(Boolean).join(" ") : entry.unit;
  const sameAsQuantity = entry.unit === "g" && entry.quantity !== null && Number(entry.quantity) === Number(entry.grams);
  const grams = entry.grams !== null && !sameAsQuantity ? `${formatNumber(Number(entry.grams))} g` : null;
  return [amount, grams].filter(Boolean).join(" · ");
}

// ---------- Geri alınabilir silme -----------------------------------------------------------------------

type MacroTotalsLike = { entry_count: number; kcal: number; protein_g: number; carbs_g: number; fat_g: number };
type HideableEntry = { id: string; meal: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number };
type HideableDay = { date: string; entries: HideableEntry[]; meals: (MacroTotalsLike & { meal: string })[]; totals: MacroTotalsLike };
type HideableWeekDay = { day: string; kcal: number; entry_count: number };

function subtractEntries<T extends MacroTotalsLike>(total: T, removed: readonly HideableEntry[]): T {
  if (removed.length === 0) return total;
  const sum = (key: "kcal" | "protein_g" | "carbs_g" | "fat_g") => removed.reduce((acc, entry) => acc + Number(entry[key]), 0);
  return {
    ...total,
    entry_count: Math.max(0, total.entry_count - removed.length),
    kcal: Math.max(0, Math.round(Number(total.kcal) - sum("kcal"))),
    protein_g: Math.max(0, roundTo(Number(total.protein_g) - sum("protein_g"), 1)),
    carbs_g: Math.max(0, roundTo(Number(total.carbs_g) - sum("carbs_g"), 1)),
    fat_g: Math.max(0, roundTo(Number(total.fat_g) - sum("fat_g"), 1)),
  };
}

/**
 * Silinmesi "Geri al" süresince ertelenen kalemler ekrandan çıkarılmış gün ve 7 gün özeti: kalemler, öğün özetleri,
 * günün toplamı ve haftadaki bugünün çubuğu yeniden hesaplanır. Gizlenecek kalem yoksa aynı nesneler döner.
 */
export function hideEntries<D extends HideableDay, W extends HideableWeekDay>(
  day: D,
  week: W[] | null,
  hiddenIds: ReadonlySet<string>,
): { day: D; week: W[] | null } {
  const removed = hiddenIds.size ? day.entries.filter((entry) => hiddenIds.has(entry.id)) : [];
  if (removed.length === 0) return { day, week };
  const removedKcal = removed.reduce((acc, entry) => acc + Number(entry.kcal), 0);
  return {
    day: {
      ...day,
      entries: day.entries.filter((entry) => !hiddenIds.has(entry.id)),
      meals: day.meals.map((meal) => subtractEntries(meal, removed.filter((entry) => entry.meal === meal.meal))),
      totals: subtractEntries(day.totals, removed),
    },
    week: week
      ? week.map((weekDay) =>
          weekDay.day === day.date
            ? {
                ...weekDay,
                kcal: Math.max(0, Math.round(Number(weekDay.kcal) - removedKcal)),
                entry_count: Math.max(0, weekDay.entry_count - removed.length),
              }
            : weekDay,
        )
      : null,
  };
}

// ---------- Kilo eğilimi --------------------------------------------------------------------------------

type WeekWeight = Pick<NutritionWeekDay, "day" | "weight_kg">;

export type WeightTrend = {
  /** Son 7 gün penceresindeki (bugün dahil) kilo kayıtları; index 0 = 6 gün önce, 6 = bugün. */
  points: { index: number; kg: number }[];
  /** Penceredeki son kayıt − ilk kayıt; en az iki kayıt yoksa null. */
  diffKg: number | null;
  /** Penceredeki ilk kayıt (kilo ekleme panelinde haftalık fark bunun üzerinden hesaplanır). */
  referenceKg: number | null;
};

export function buildWeightTrend(week: readonly WeekWeight[] | null): WeightTrend {
  const points = (week ?? [])
    .map((day, index) => ({ index, kg: day.weight_kg === null || day.weight_kg === undefined ? null : Number(day.weight_kg) }))
    .filter((point): point is { index: number; kg: number } => point.kg !== null && Number.isFinite(point.kg));
  const first = points[0] ?? null;
  const last = points.at(-1) ?? null;

  return {
    points,
    diffKg: first && last && points.length >= 2 ? roundTo(last.kg - first.kg, 1) : null,
    referenceKg: first ? first.kg : null,
  };
}

/** Farkın rengi hedefe göre: kilo verme hedefinde düşüş iyi, kilo almada artış iyi, korumada nötr. */
export function weightDiffTone(diff: number, goal: NutritionGoal | string | null | undefined): "good" | "warn" | "neutral" {
  if (Math.abs(diff) < 0.05) return "neutral";
  if (goal === "lose") return diff < 0 ? "good" : "warn";
  if (goal === "gain") return diff > 0 ? "good" : "warn";
  return "neutral";
}

/** Kilo grafiği (viewBox 130×48): gün sırasına göre x, en az 0,6 kg aralıkla ölçeklenmiş y. */
export function weightChartPoints(points: readonly { index: number; kg: number }[], slots = 7) {
  if (points.length === 0) return [];
  const values = points.map((point) => point.kg);
  const hi = Math.max(...values);
  const lo = Math.min(...values);
  const range = Math.max(0.6, hi - lo);
  const top = hi + (range - (hi - lo)) / 2;
  return points.map((point) => ({
    x: roundTo((point.index * 130) / Math.max(1, slots - 1), 1),
    y: roundTo(8 + ((top - point.kg) / range) * 32, 1),
  }));
}

// ---------- Haftalık kalori -----------------------------------------------------------------------------

type WeekKcal = Pick<NutritionWeekDay, "day" | "kcal" | "entry_count">;

export type WeeklyBar = { day: string; kcal: number; logged: boolean; heightPct: number; over: boolean; isToday: boolean };

/**
 * 7 günlük kalori çubukları; ölçek hedefin ve en yüksek günün %8 üstü. Ortalama yalnız kayıt girilen günlerden;
 * loggedDays kayıt girilen gün, overDays hedefi aşan gün sayısıdır.
 */
export function buildWeeklyBars(week: readonly WeekKcal[], kcalTarget: number, todayKey: string) {
  const maxKcal = Math.max(0, ...week.map((day) => day.kcal));
  const scale = Math.max(kcalTarget, maxKcal, 1) * 1.08;
  const bars: WeeklyBar[] = week.map((day) => ({
    day: day.day,
    kcal: day.kcal,
    logged: day.entry_count > 0,
    heightPct: day.entry_count > 0 ? Math.max(4, Math.min(100, (day.kcal / scale) * 100)) : 0,
    over: kcalTarget > 0 && day.kcal > kcalTarget,
    isToday: day.day === todayKey,
  }));
  const logged = week.filter((day) => day.entry_count > 0);
  const average = logged.length ? Math.round(logged.reduce((sum, day) => sum + day.kcal, 0) / logged.length) : null;

  return { bars, average, loggedDays: logged.length, overDays: bars.filter((bar) => bar.over).length };
}

// ---------- Kayıt ↔ RPC girdisi -------------------------------------------------------------------------

const ENTRY_SOURCES: readonly MealEntrySource[] = ["ai", "manual", "barcode", "library"];

type EntryValues = Pick<
  MealEntryRow,
  "meal" | "name" | "quantity" | "unit" | "grams" | "kcal" | "protein_g" | "carbs_g" | "fat_g" | "food_id" | "source"
>;

/** Silinen kaydı "Geri al" ile aynı değerlerle yeniden eklemek için add_meal_entries girdisi. */
export function entryToMealInput(entry: EntryValues): MealEntryInput {
  const source = (ENTRY_SOURCES as readonly string[]).includes(entry.source) ? (entry.source as MealEntrySource) : "manual";
  return {
    meal: entry.meal as NutritionMeal,
    name: entry.name,
    quantity: entry.quantity === null ? null : Number(entry.quantity),
    unit: entry.unit,
    grams: entry.grams === null ? null : Number(entry.grams),
    kcal: Number(entry.kcal),
    protein_g: Number(entry.protein_g),
    carbs_g: Number(entry.carbs_g),
    fat_g: Number(entry.fat_g),
    food_id: entry.food_id,
    source,
  };
}

export type LibraryFood = {
  id: string;
  name: string;
  serving_description: string | null;
  serving_grams: number | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

/** Kayıtlı öğün (kütüphane kalemi, porsiyon başına) → bir porsiyonluk öğün kaydı. */
export function libraryFoodToMealInput(food: LibraryFood, meal: NutritionMeal): MealEntryInput {
  return {
    meal,
    name: food.name,
    quantity: 1,
    unit: "porsiyon",
    grams: food.serving_grams === null ? null : Number(food.serving_grams),
    kcal: Math.round(Number(food.kcal)),
    protein_g: roundTo(Number(food.protein_g), 1),
    carbs_g: roundTo(Number(food.carbs_g), 1),
    fat_g: roundTo(Number(food.fat_g), 1),
    food_id: food.id,
    source: "library",
  };
}

// ---------- Etiket fotoğrafı → öğün kalemi --------------------------------------------------------------

export type LabelAmountPlan = {
  /** grams: 100 g/ml başına değerlerle miktar; servings: porsiyon başına değerlerle porsiyon sayısı. */
  mode: "grams" | "servings";
  unit: "g" | "ml" | "porsiyon";
  defaultAmount: number;
  step: number;
  min: number;
  max: number;
};

/** Etiketten kalori okunabildiyse miktar planı; okunamadıysa null (kalem çıkarılamaz). */
export function planLabelAmount(label: LabelParseResult): LabelAmountPlan | null {
  if (label.per_100.kcal !== null && label.per_100_unit) {
    const serving = label.serving_grams && label.serving_grams > 0 ? Math.min(label.serving_grams, MEAL_ITEM_LIMITS.maxGrams) : null;
    return { mode: "grams", unit: label.per_100_unit, defaultAmount: serving ?? 100, step: 10, min: 1, max: MEAL_ITEM_LIMITS.maxGrams };
  }
  if (label.per_serving.kcal !== null) {
    return { mode: "servings", unit: "porsiyon", defaultAmount: 1, step: 0.5, min: 0.5, max: 50 };
  }
  return null;
}

export function clampLabelAmount(plan: LabelAmountPlan, amount: number) {
  if (!Number.isFinite(amount)) return plan.defaultAmount;
  const decimals = plan.mode === "grams" ? 1 : 2;
  return roundTo(Math.min(plan.max, Math.max(plan.min, amount)), decimals);
}

type DraftSource = Pick<MealParseItem, "meal" | "name" | "quantity" | "unit" | "grams" | "kcal" | "protein_g" | "carbs_g" | "fat_g">;

function scaleNutrients(nutrients: LabelNutrients, factor: number) {
  const macro = (value: number | null) => roundTo(Math.min(MEAL_ITEM_LIMITS.maxMacroGrams, (value ?? 0) * factor), 1);
  return {
    kcal: Math.min(MEAL_ITEM_LIMITS.maxKcal, Math.round((nutrients.kcal ?? 0) * factor)),
    protein_g: macro(nutrients.protein_g),
    carbs_g: macro(nutrients.carbs_g),
    fat_g: macro(nutrients.fat_g),
  };
}

/** Etiket değerleri ve yenen miktar → onay kartına giden kalem (AI önerisi gibi düzeltilebilir). */
export function labelToDraftSource(label: LabelParseResult, plan: LabelAmountPlan, amount: number, meal: NutritionMeal): DraftSource {
  const value = clampLabelAmount(plan, amount);
  const name = (label.product_name?.trim() || "Paketli ürün").slice(0, MEAL_ITEM_LIMITS.nameLength);

  if (plan.mode === "grams") {
    return {
      meal,
      name,
      quantity: value,
      unit: plan.unit,
      grams: plan.unit === "g" ? value : null,
      ...scaleNutrients(label.per_100, value / 100),
    };
  }

  const servingGrams = label.serving_grams && label.serving_grams > 0 ? roundTo(label.serving_grams * value, 1) : null;
  return {
    meal,
    name,
    quantity: value,
    unit: "porsiyon",
    grams: servingGrams !== null && servingGrams <= MEAL_ITEM_LIMITS.maxGrams ? servingGrams : null,
    ...scaleNutrients(label.per_serving, value),
  };
}

// ---------- Hedefler ------------------------------------------------------------------------------------

export type GoalKey = "kcal" | "protein" | "carbs" | "fat" | "water";
export type GoalValues = Record<GoalKey, number>;

/** Sınırlar nutrition_profiles check'leriyle aynı; adımlar prototipteki gibi (kalori 50, makro 5, su 250). */
export const GOAL_STEPS: Record<GoalKey, { min: number; max: number; step: number }> = {
  kcal: { min: 800, max: 6000, step: 50 },
  protein: { min: 0, max: 500, step: 5 },
  carbs: { min: 0, max: 1000, step: 5 },
  fat: { min: 0, max: 400, step: 5 },
  water: { min: 500, max: 6000, step: 250 },
};

/** Değeri bir adım ilerletir; adımın katı değilse önce en yakın kata oturur (2.676 → 2.700 ya da 2.650). */
export function stepGoalValue(key: GoalKey, value: number, direction: 1 | -1) {
  const { min, max, step } = GOAL_STEPS[key];
  const next = direction > 0 ? Math.floor(value / step) * step + step : Math.ceil(value / step) * step - step;
  return Math.min(max, Math.max(min, next));
}

export function sameMacroTargets(a: GoalValues, b: GoalValues) {
  return a.kcal === b.kcal && a.protein === b.protein && a.carbs === b.carbs && a.fat === b.fat;
}
