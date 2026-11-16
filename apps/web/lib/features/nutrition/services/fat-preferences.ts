import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, DataResult, MealFatLevel } from "@lumimate/shared";
import { getNutritionErrorMessage } from "@/lib/features/nutrition/errors";
import { fatPreferencesFrom } from "@/lib/features/nutrition/fat-level";

// Yağ sorusunun hafızası: kullanıcının yemek başına son "az / normal / bol" seçimi, kayıtların fat_level sütunundan
// okunur (salt okunur, RLS ile yalnız oturum sahibinin kalemleri). Ayrı tablo yoktur; seçim kayıtla birlikte yazılır.

/** Okunan en yeni yağ seçimi sayısı: aynı yemek tekrar ettikçe yalnız sonuncusu sayılır. */
export const FAT_PREFERENCE_ROW_LIMIT = 200;

export async function fetchFatPreferences(supabase: SupabaseClient<Database>): Promise<DataResult<Map<string, MealFatLevel>>> {
  const { data, error } = await supabase
    .from("meal_entries")
    .select("name, fat_level")
    .not("fat_level", "is", null)
    .order("created_at", { ascending: false })
    .limit(FAT_PREFERENCE_ROW_LIMIT);

  if (error) return { status: "error", error: getNutritionErrorMessage(error, "Yağ seçimlerin alınamadı.") };
  return { status: "ready", data: fatPreferencesFrom(data ?? []) };
}
