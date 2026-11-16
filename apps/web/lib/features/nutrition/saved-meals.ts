import type { NutritionDaySummary } from "@lumimate/shared";
import { fromRecentFood, type ComposeItem } from "./meal-compose.ts";

// Kayıtlı öğün (favori): günlükteki bir öğünün bütün kalemleri adlandırılıp saklanır (saved_meals + saved_meal_items);
// sonra "Öğün ekle" panelinde tek dokunuşla aynı miktarlarla taslağa eklenir. Değerler kayıt anındaki değerlerdir (ürün
// ya da tarif sonradan değişse de aynı kalır). Saf fonksiyonlar.

export const SAVED_MEAL_NAME_LENGTH = 60;

export type SavedMealItem = {
  name: string;
  quantity: number | null;
  unit: string | null;
  grams: number | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  food_id: string | null;
};

export type SavedMealRecord = { id: string; name: string; items: SavedMealItem[]; kcal: number };

type NumberLike = number | string | null;

type SavedMealRow = {
  id: string;
  name: string;
  saved_meal_items:
    | {
        position: number;
        name: string;
        quantity: NumberLike;
        unit: string | null;
        grams: NumberLike;
        kcal: NumberLike;
        protein_g: NumberLike;
        carbs_g: NumberLike;
        fat_g: NumberLike;
        food_id: string | null;
      }[]
    | null;
};

const toNumber = (value: NumberLike) => (value === null ? null : Number(value));

/** saved_meals satırı ve gömülü kalemleri (sıraya göre). */
export function toSavedMealRecord(row: SavedMealRow): SavedMealRecord {
  const items = [...(row.saved_meal_items ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((item) => ({
      name: item.name,
      quantity: toNumber(item.quantity),
      unit: item.unit,
      grams: toNumber(item.grams),
      kcal: Number(item.kcal),
      protein_g: Number(item.protein_g),
      carbs_g: Number(item.carbs_g),
      fat_g: Number(item.fat_g),
      food_id: item.food_id,
    }));
  return { id: row.id, name: row.name, items, kcal: items.reduce((sum, item) => sum + item.kcal, 0) };
}

type DayEntry = NutritionDaySummary["entries"][number];

/** Günlükteki öğün kalemlerinden kayıtlı öğün kalemleri (öğün ve kaynak bilgisi atılır; kütüphane bağı kalır). */
export function savedItemsFromEntries(entries: readonly DayEntry[]): SavedMealItem[] {
  return entries.map((entry) => ({
    name: entry.name,
    quantity: entry.quantity === null ? null : Number(entry.quantity),
    unit: entry.unit,
    grams: entry.grams === null ? null : Number(entry.grams),
    kcal: Number(entry.kcal),
    protein_g: Number(entry.protein_g),
    carbs_g: Number(entry.carbs_g),
    fat_g: Number(entry.fat_g),
    food_id: entry.food_id,
  }));
}

/**
 * Ad önerisi: kalem adları virgülle ("Menemen, Ekmek, Beyaz peynir"), 60 karaktere sığacak kadar; sığmayan kalemler
 * "+2" olur. Kullanıcı değiştirebilir.
 */
export function suggestSavedMealName(names: readonly string[]) {
  const clean = names.map((name) => name.trim()).filter(Boolean);
  if (clean.length === 0) return "";
  let picked = 0;
  let text = "";
  for (const name of clean) {
    const rest = clean.length - picked - 1;
    const candidate = picked === 0 ? name : `${text}, ${name}`;
    const suffix = rest > 0 ? ` +${rest}` : "";
    if (candidate.length + suffix.length > SAVED_MEAL_NAME_LENGTH && picked > 0) break;
    text = candidate;
    picked += 1;
  }
  const remaining = clean.length - picked;
  const named = remaining > 0 ? `${text} +${remaining}` : text;
  return named.slice(0, SAVED_MEAL_NAME_LENGTH).trim();
}

/** Kayıt öncesi ad denetimi; geçerliyse null. */
export function savedMealNameError(name: string) {
  const clean = name.trim();
  if (!clean) return "Bu öğüne bir ad ver.";
  if (clean.length > SAVED_MEAL_NAME_LENGTH) return `Ad en fazla ${SAVED_MEAL_NAME_LENGTH} karakter olabilir.`;
  return null;
}

/** Kayıtlı öğünün kalemleri taslağa aynı miktar ve değerlerle (seçili öğüne). */
export function fromSavedMeal(record: SavedMealRecord, nextKey: () => string): ComposeItem[] {
  return record.items.map((item) => fromRecentFood(item, nextKey()));
}
