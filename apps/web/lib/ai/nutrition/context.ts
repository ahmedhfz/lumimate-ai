import { foldText } from "../../nutrition-reference/search.ts";
import { NUTRITION_MEALS, type NutritionMeal } from "./common.ts";
import { COUNT_UNITS, MEAL_ITEM_LIMITS } from "./limits.ts";
import type { NutritionLibraryFood, NutritionPortion, NutritionTodayEntry } from "./meal-parser.ts";

// Öğün ayrıştırma bağlamı sunucuda oturum sahibinin verisinden kurulur (get_nutrition_day + foods);
// istemciden bağlam alınmaz. DB satırları prompt'a girmeden önce sınırlanır.

export const MAX_TODAY_ENTRIES = 50;
export const MAX_LIBRARY_FOODS = 50;
/** Porsiyon geçmişi: son kaç günün kaydı okunur, en çok kaç satır, prompt'a en çok kaç yiyecek girer. */
export const PORTION_HISTORY_DAYS = 90;
export const MAX_PORTION_ROWS = 400;
export const MAX_PORTION_FOODS = 30;
/** Tek seferlik kayıt alışkanlık sayılmaz (bir tahmin kendi kendini beslemesin). */
export const MIN_PORTION_COUNT = 2;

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

export type PortionEntryRow = { name: string; grams: number | string | null; quantity: number | string | null; unit: string | null };

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Kullanıcının kendi kayıtlarından (yeniden eskiye sıralı) yiyecek başına tipik porsiyon. Ad Türkçe katlanarak gruplanır,
 * en az iki kez yenen yiyecekler sıklığa göre seçilir. Kayıtların çoğu adetliyse (ör. "3 adet yumurta") 1 adetin gramı,
 * değilse toplam gramın medyanı verilir (5 g'a yuvarlı; 10 g altı 1 g'a).
 */
export function toPortionHistory(rows: readonly PortionEntryRow[]): NutritionPortion[] {
  const groups = new Map<string, { name: string; totals: number[]; perUnit: number[]; units: string[] }>();
  for (const row of rows.slice(0, MAX_PORTION_ROWS)) {
    const grams = toFiniteNumber(row.grams, 0);
    const key = foldText(row.name ?? "");
    if (grams <= 0 || !key) continue;
    const group = groups.get(key) ?? { name: row.name.trim().slice(0, MEAL_ITEM_LIMITS.nameLength), totals: [], perUnit: [], units: [] };
    group.totals.push(grams);
    const unit = row.unit?.trim().toLocaleLowerCase("tr-TR") ?? "";
    const quantity = toFiniteNumber(row.quantity, 0);
    if (COUNT_UNITS.has(unit) && quantity > 0) {
      group.perUnit.push(grams / quantity);
      group.units.push(unit === "tane" ? "adet" : unit);
    }
    groups.set(key, group);
  }

  const round = (grams: number) => (grams < 10 ? Math.max(1, Math.round(grams)) : Math.round(grams / 5) * 5);
  return [...groups.values()]
    .filter((group) => group.totals.length >= MIN_PORTION_COUNT)
    .sort((a, b) => b.totals.length - a.totals.length)
    .slice(0, MAX_PORTION_FOODS)
    .map((group) => {
      // Birim: adetli kayıtların en sık birimi; kayıtların yarısından azı adetliyse toplam gram verilir.
      if (group.perUnit.length * 2 > group.totals.length) {
        const counts = new Map<string, number>();
        for (const unit of group.units) counts.set(unit, (counts.get(unit) ?? 0) + 1);
        const unit = [...counts].sort((a, b) => b[1] - a[1])[0][0];
        return { name: group.name, grams: round(median(group.perUnit)), unit };
      }
      return { name: group.name, grams: round(median(group.totals)), unit: null };
    });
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
