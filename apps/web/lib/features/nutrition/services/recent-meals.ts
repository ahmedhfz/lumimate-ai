import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, DataResult } from "@lumimate/shared";
import { getNutritionErrorMessage } from "@/lib/features/nutrition/errors";
import type { RecentMealRow } from "@/lib/features/nutrition/meal-compose";

// "Öğün ekle" panelinin önerileri için son öğün kalemleri: "Son yediklerin" çipleri ve "Son öğünler" (gün + öğün
// grupları) aynı okumadan türetilir. Salt okunur, RLS ile yalnız oturum sahibinin kalemleri.

/** Okunan son kalem sayısı: günde ~6 kalemle son ~10 günün öğünleri. */
export const RECENT_MEAL_ROW_LIMIT = 60;

export async function fetchRecentMealRows(
  supabase: SupabaseClient<Database>,
  limit = RECENT_MEAL_ROW_LIMIT,
): Promise<DataResult<RecentMealRow[]>> {
  const { data, error } = await supabase
    .from("meal_entries")
    .select("name, grams, unit, quantity, kcal, protein_g, carbs_g, fat_g, food_id, eaten_on, meal")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) return { status: "error", error: getNutritionErrorMessage(error, "Son yediklerin alınamadı.") };
  return {
    status: "ready",
    data: (data ?? []).map((row) => ({
      ...row,
      meal: row.meal as RecentMealRow["meal"],
      grams: row.grams === null ? null : Number(row.grams),
      quantity: row.quantity === null ? null : Number(row.quantity),
      kcal: Number(row.kcal),
      protein_g: Number(row.protein_g),
      carbs_g: Number(row.carbs_g),
      fat_g: Number(row.fat_g),
    })),
  };
}
