import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, DataResult, MutationResult } from "@lumimate/shared";
import { getNutritionErrorMessage } from "@/lib/features/nutrition/errors";
import {
  toRecipeRecord,
  type RecipeIngredientInput,
  type RecipeIngredientRow,
  type RecipeRecord,
  type RecipeSnapshot,
} from "@/lib/features/nutrition/recipes";

// Ev yemeği tarifleri: kişisel kütüphanede source = 'recipe' satırları ve malzemeleri (recipe_ingredients). Okumalar
// RLS ile yalnız oturum sahibinin satırlarıdır; yazma save_recipe (porsiyon değerini malzemelerden veritabanı hesaplar),
// silme delete_food ile yapılır. AI çağırmaz.

type SupabaseAppClient = SupabaseClient<Database>;

export const RECIPE_LIST_LIMIT = 50;

const RECIPE_COLUMNS = "id, name, kcal, protein_g, carbs_g, fat_g, serving_grams, recipe_servings, recipe_unit, recipe_total_grams";

export async function fetchRecipes(supabase: SupabaseAppClient, limit = RECIPE_LIST_LIMIT): Promise<DataResult<RecipeRecord[]>> {
  const { data, error } = await supabase
    .from("foods")
    .select(RECIPE_COLUMNS)
    .eq("source", "recipe")
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (error) return { status: "error", error: getNutritionErrorMessage(error, "Tariflerin alınamadı.") };
  return { status: "ready", data: (data ?? []).map(toRecipeRecord) };
}

export async function fetchRecipeIngredients(supabase: SupabaseAppClient, recipeId: string): Promise<DataResult<RecipeIngredientRow[]>> {
  const { data, error } = await supabase
    .from("recipe_ingredients")
    .select("name, quantity, unit, grams, kcal, protein_g, carbs_g, fat_g, food_id, estimated")
    .eq("recipe_id", recipeId)
    .order("position", { ascending: true });

  if (error) return { status: "error", error: getNutritionErrorMessage(error, "Tarifin malzemeleri alınamadı.") };
  return { status: "ready", data: data ?? [] };
}

/** Yeni tarif (`id` null) ya da var olan tarifin bütünüyle değiştirilmesi; kimlik aynı kalır, geçmiş kayıtlar değişmez. */
export async function saveRecipe(
  supabase: SupabaseAppClient,
  recipe: RecipeSnapshot & { id: string | null },
): Promise<MutationResult<RecipeRecord>> {
  const { data, error } = await supabase.rpc("save_recipe", {
    p_recipe_id: recipe.id,
    p_name: recipe.name,
    p_servings: recipe.servings,
    p_unit: recipe.unit,
    p_total_grams: recipe.totalGrams,
    p_ingredients: recipe.ingredients satisfies RecipeIngredientInput[],
  });

  if (error?.code === "23505") return { ok: false, error: "Bu adla bir tarifin var; başka bir ad seç." };
  if (error || !data) return { ok: false, error: getNutritionErrorMessage(error, "Tarif kaydedilemedi.") };
  return { ok: true, data: toRecipeRecord(data) };
}

/**
 * Tarifi siler (`delete_food`): malzemeleri de silinir; geçmiş öğün kayıtları kalır, yalnız bağları kopar. Tarif zaten
 * yoksa (P0002) istenen sonuç oluşmuştur.
 */
export async function deleteRecipe(supabase: SupabaseAppClient, recipeId: string): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("delete_food", { p_food_id: recipeId });

  if (error && error.code !== "P0002") return { ok: false, error: getNutritionErrorMessage(error, "Tarif silinemedi.") };
  return { ok: true, data: undefined };
}
