import { NUTRITION_MEALS, type NutritionMeal } from "./common.ts";
import { MEAL_ITEM_LIMITS } from "./limits.ts";
import type { NutritionLibraryFood, NutritionTodayEntry } from "./meal-parser.ts";

// Öğün ayrıştırma bağlamı sunucuda oturum sahibinin verisinden kurulur (get_nutrition_day + foods);
// istemciden bağlam alınmaz. DB satırları prompt'a girmeden önce sınırlanır.

export const MAX_TODAY_ENTRIES = 50;
export const MAX_LIBRARY_FOODS = 50;

type TodayEntryRow = { meal: string; name: string; kcal: number };

export type LibraryFoodRow = {
  id: string;
  name: string;
  aliases: string[] | null;
  serving_description: string | null;
  serving_grams: number | null;
  kcal: number;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
};

function isMeal(value: string): value is NutritionMeal {
  return (NUTRITION_MEALS as readonly string[]).includes(value);
}

function toFiniteNumber(value: unknown, fallback = 0) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function toTodaySummary(entries: readonly TodayEntryRow[]): NutritionTodayEntry[] {
  return entries
    .filter((entry) => isMeal(entry.meal))
    .slice(0, MAX_TODAY_ENTRIES)
    .map((entry) => ({
      meal: entry.meal as NutritionMeal,
      name: entry.name.slice(0, MEAL_ITEM_LIMITS.nameLength),
      kcal: toFiniteNumber(entry.kcal),
    }));
}

export function toLibraryFoods(rows: readonly LibraryFoodRow[]): NutritionLibraryFood[] {
  return rows.slice(0, MAX_LIBRARY_FOODS).map((row) => ({
    id: row.id.toLowerCase(),
    name: row.name,
    aliases: row.aliases ?? [],
    serving_description: row.serving_description,
    serving_grams: row.serving_grams === null ? null : toFiniteNumber(row.serving_grams),
    kcal: toFiniteNumber(row.kcal),
    protein_g: toFiniteNumber(row.protein_g),
    carbs_g: toFiniteNumber(row.carbs_g),
    fat_g: toFiniteNumber(row.fat_g),
  }));
}
