import type { Database } from "./database.types";
import type { TaskDateKey } from "./tasks";

// Değerler supabase/migrations/20261020120000_add_nutrition.sql içindeki check'lerle aynıdır.
export const NUTRITION_MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
export const NUTRITION_SEXES = ["female", "male"] as const;
export const NUTRITION_ACTIVITY_LEVELS = ["sedentary", "light", "moderate", "active", "very_active"] as const;
export const NUTRITION_GOALS = ["lose", "maintain", "gain"] as const;
export const MEAL_ENTRY_SOURCES = ["ai", "manual", "barcode", "library"] as const;
export const FOOD_SOURCES = ["manual", "ai_correction", "open_food_facts", "label_photo"] as const;

/** add_meal_entries tek çağrıda en fazla bu kadar kalem kabul eder. */
export const MAX_MEAL_ITEMS_PER_REQUEST = 30;
export const DEFAULT_WATER_ML_TARGET = 2000;

export type NutritionMeal = (typeof NUTRITION_MEALS)[number];
export type NutritionSex = (typeof NUTRITION_SEXES)[number];
export type NutritionActivityLevel = (typeof NUTRITION_ACTIVITY_LEVELS)[number];
export type NutritionGoal = (typeof NUTRITION_GOALS)[number];
export type MealEntrySource = (typeof MEAL_ENTRY_SOURCES)[number];
export type FoodSource = (typeof FOOD_SOURCES)[number];

type PublicTables = Database["public"]["Tables"];
export type NutritionProfileRow = PublicTables["nutrition_profiles"]["Row"];
export type FoodRow = PublicTables["foods"]["Row"];
export type MealEntryRow = PublicTables["meal_entries"]["Row"];
export type WeightLogRow = PublicTables["weight_logs"]["Row"];
export type WaterLogRow = PublicTables["water_logs"]["Row"];
export type NutritionWeekDay = Database["public"]["Functions"]["get_nutrition_week"]["Returns"][number];

/** add_meal_entries RPC'sine p_items dizisinin bir elemanı olarak gönderilir. */
export type MealEntryInput = {
  meal: NutritionMeal;
  name: string;
  kcal: number;
  quantity?: number | null;
  unit?: string | null;
  grams?: number | null;
  protein_g?: number | null;
  carbs_g?: number | null;
  fat_g?: number | null;
  food_id?: string | null;
  source: MealEntrySource;
};

export type NutritionMacroTotals = {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

/** get_nutrition_day RPC'sinin jsonb çıktısı. Kalemler user_id içermez. */
export type NutritionDaySummary = {
  date: TaskDateKey;
  profile: Omit<NutritionProfileRow, "user_id"> | null;
  entries: Omit<MealEntryRow, "user_id">[];
  meals: (NutritionMacroTotals & { meal: NutritionMeal; entry_count: number })[];
  totals: NutritionMacroTotals & { entry_count: number };
  water_ml: number;
  water_logs: { id: string; amount_ml: number; created_at: string }[];
  weight_kg: number | null;
  latest_weight: { logged_on: TaskDateKey; weight_kg: number } | null;
};

export const ACTIVITY_MULTIPLIERS: Record<NutritionActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

export const GOAL_KCAL_ADJUSTMENTS: Record<NutritionGoal, number> = {
  lose: -500,
  maintain: 0,
  gain: 300,
};

export const MIN_KCAL_TARGET = 1200;
const MAX_KCAL_TARGET = 6000;
const MAX_PROTEIN_G_TARGET = 500;
const MAX_CARBS_G_TARGET = 1000;
const PROTEIN_G_PER_KG = 1.8;
const FAT_KCAL_SHARE = 0.25;

export type NutritionTargetInput = {
  sex: NutritionSex;
  birthDate: TaskDateKey;
  heightCm: number;
  weightKg: number;
  activityLevel: NutritionActivityLevel;
  goal: NutritionGoal;
  /** Yaşın hesaplandığı İstanbul günü; varsayılanı çağıran verir (getIstanbulDateKey). */
  today: TaskDateKey;
};

export type NutritionTargets = {
  kcalTarget: number;
  proteinGTarget: number;
  carbsGTarget: number;
  fatGTarget: number;
};

export function calculateAgeYears(birthDate: TaskDateKey, today: TaskDateKey): number {
  const [birthYear, birthMonth, birthDay] = birthDate.split("-").map(Number);
  const [year, month, day] = today.split("-").map(Number);
  const hadBirthday = month > birthMonth || (month === birthMonth && day >= birthDay);

  return year - birthYear - (hadBirthday ? 0 : 1);
}

/** Mifflin-St Jeor bazal metabolizma hızı (kcal/gün). */
export function calculateBmr(sex: NutritionSex, weightKg: number, heightCm: number, ageYears: number): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * ageYears + (sex === "male" ? 5 : -161);
}

/**
 * Günlük kalori ve makro hedefleri: BMR × aktivite çarpanı + hedef ayarı (en az 1200 kcal).
 * Protein 1.8 g/kg, yağ kalorinin %25'i, kalan kalori karbonhidrat.
 */
export function calculateNutritionTargets(input: NutritionTargetInput): NutritionTargets {
  const age = calculateAgeYears(input.birthDate, input.today);
  const bmr = calculateBmr(input.sex, input.weightKg, input.heightCm, age);
  const maintenance = bmr * ACTIVITY_MULTIPLIERS[input.activityLevel];
  const kcalTarget = Math.min(
    MAX_KCAL_TARGET,
    Math.max(MIN_KCAL_TARGET, Math.round(maintenance + GOAL_KCAL_ADJUSTMENTS[input.goal])),
  );
  const proteinGTarget = Math.min(MAX_PROTEIN_G_TARGET, Math.round(PROTEIN_G_PER_KG * input.weightKg));
  const fatGTarget = Math.round((kcalTarget * FAT_KCAL_SHARE) / 9);
  const carbsGTarget = Math.min(
    MAX_CARBS_G_TARGET,
    Math.max(0, Math.round((kcalTarget - proteinGTarget * 4 - fatGTarget * 9) / 4)),
  );

  return { kcalTarget, proteinGTarget, carbsGTarget, fatGTarget };
}
