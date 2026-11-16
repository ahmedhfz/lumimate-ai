import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, DataResult, MutationResult } from "@lumimate/shared";
import { getNutritionErrorMessage } from "@/lib/features/nutrition/errors";
import { toSavedMealRecord, type SavedMealItem, type SavedMealRecord } from "@/lib/features/nutrition/saved-meals";

// Kayıtlı öğünler (saved_meals + saved_meal_items). Okuma RLS ile yalnız oturum sahibinin satırlarıdır; yazma
// save_saved_meal / delete_saved_meal RPC'leriyle. AI çağırmaz.

type SupabaseAppClient = SupabaseClient<Database>;

export const SAVED_MEAL_LIST_LIMIT = 50;

const SAVED_MEAL_COLUMNS = "id, name, saved_meal_items(position, name, quantity, unit, grams, kcal, protein_g, carbs_g, fat_g, food_id)";

export async function fetchSavedMeals(supabase: SupabaseAppClient, limit = SAVED_MEAL_LIST_LIMIT): Promise<DataResult<SavedMealRecord[]>> {
  const { data, error } = await supabase
    .from("saved_meals")
    .select(SAVED_MEAL_COLUMNS)
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (error) return { status: "error", error: getNutritionErrorMessage(error, "Kayıtlı öğünler alınamadı.") };
  return { status: "ready", data: (data ?? []).map(toSavedMealRecord) };
}

/** Yeni kayıtlı öğün (`id` null) ya da var olanın adı ve kalemleri. Aynı ad başka kayıtta varsa anlaşılır hata. */
export async function saveSavedMeal(
  supabase: SupabaseAppClient,
  meal: { id: string | null; name: string; items: SavedMealItem[] },
): Promise<MutationResult<SavedMealRecord>> {
  const { data, error } = await supabase.rpc("save_saved_meal", {
    p_saved_meal_id: meal.id,
    p_name: meal.name.trim(),
    p_items: meal.items,
  });

  if (error?.code === "23505") return { ok: false, error: "Bu adla kayıtlı bir öğünün var; başka bir ad seç." };
  if (error || !data) return { ok: false, error: getNutritionErrorMessage(error, "Öğün kaydedilemedi.") };
  // RPC kalemleri döndürmez: yazılan kalemler gönderilenlerle aynıdır (kütüphanede olmayan bağ veritabanında düşer).
  return { ok: true, data: { id: data.id, name: data.name, items: meal.items, kcal: meal.items.reduce((sum, item) => sum + item.kcal, 0) } };
}

/** Kayıtlı öğünü siler (kalemleriyle). Zaten yoksa (P0002) istenen sonuç oluşmuştur. */
export async function deleteSavedMeal(supabase: SupabaseAppClient, savedMealId: string): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("delete_saved_meal", { p_saved_meal_id: savedMealId });

  if (error && error.code !== "P0002") return { ok: false, error: getNutritionErrorMessage(error, "Kayıtlı öğün silinemedi.") };
  return { ok: true, data: undefined };
}
