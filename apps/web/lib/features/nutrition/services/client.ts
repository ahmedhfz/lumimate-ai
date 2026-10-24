import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  DataResult,
  Database,
  MealEntryInput,
  MutationResult,
  NutritionActivityLevel,
  NutritionDaySummary,
  NutritionGoal,
  NutritionSex,
  NutritionWeekDay,
  TaskDateKey,
} from "@lumimate/shared";
import { getNutritionErrorMessage } from "@/lib/features/nutrition/errors";
import { toLibraryFoodValues, toMealEntryInput, type MealDraftValues } from "@/lib/features/nutrition/meal-draft";
import type { LibraryFood } from "@/lib/features/nutrition/view-model";

// Beslenme RPC servisleri. Bütün yazmalar RPC ile yapılır (tablolarda authenticated'a insert/update yoktur).

type SupabaseAppClient = SupabaseClient<Database>;

export type NutritionProfileValues = {
  sex: NutritionSex;
  birthDate: TaskDateKey;
  heightCm: number;
  activityLevel: NutritionActivityLevel;
  goal: NutritionGoal;
  kcalTarget: number;
  proteinGTarget: number;
  carbsGTarget: number;
  fatGTarget: number;
  targetsOverridden: boolean;
  waterMlTarget: number;
};

function isNutritionDaySummary(value: unknown): value is NutritionDaySummary {
  if (!value || typeof value !== "object") return false;
  const day = value as Record<string, unknown>;
  return (
    typeof day.date === "string" &&
    Array.isArray(day.entries) &&
    Array.isArray(day.meals) &&
    Array.isArray(day.water_logs) &&
    Boolean(day.totals) &&
    typeof day.totals === "object"
  );
}

export async function fetchNutritionDay(supabase: SupabaseAppClient, day: TaskDateKey): Promise<DataResult<NutritionDaySummary>> {
  const { data, error } = await supabase.rpc("get_nutrition_day", { p_day: day });

  if (error) return { status: "error", error: getNutritionErrorMessage(error, "Beslenme verileri alınamadı.") };
  if (!isNutritionDaySummary(data)) return { status: "incomplete", reason: "Beslenme verisi eksik döndü." };
  return { status: "ready", data };
}

export async function fetchNutritionWeek(supabase: SupabaseAppClient, endDate: TaskDateKey): Promise<DataResult<NutritionWeekDay[]>> {
  const { data, error } = await supabase.rpc("get_nutrition_week", { p_end_date: endDate });

  if (error) return { status: "error", error: getNutritionErrorMessage(error, "Haftalık beslenme özeti alınamadı.") };
  return { status: "ready", data: data ?? [] };
}

/** İlk kurulumda ve kilo değiştiğinde önce günün kilosu, sonra profil yazılır (iki ayrı çağrı, atomik değil). */
export async function saveNutritionProfile(
  supabase: SupabaseAppClient,
  values: NutritionProfileValues,
  weight: { day: TaskDateKey; weightKg: number } | null,
): Promise<MutationResult<void>> {
  if (weight) {
    const weightResult = await upsertWeightLog(supabase, weight.day, weight.weightKg);
    if (!weightResult.ok) return weightResult;
  }

  const { error } = await supabase.rpc("upsert_nutrition_profile", {
    p_sex: values.sex,
    p_birth_date: values.birthDate,
    p_height_cm: values.heightCm,
    p_activity_level: values.activityLevel,
    p_goal: values.goal,
    p_kcal_target: values.kcalTarget,
    p_protein_g_target: values.proteinGTarget,
    p_carbs_g_target: values.carbsGTarget,
    p_fat_g_target: values.fatGTarget,
    p_targets_overridden: values.targetsOverridden,
    p_water_ml_target: values.waterMlTarget,
  });

  if (error) return { ok: false, error: getNutritionErrorMessage(error, "Profil kaydedilemedi.") };
  return { ok: true, data: undefined };
}

/** Onay kartının "Ekle"si: bütün kalemler tek transaction'da yazılır, biri geçersizse hiçbiri yazılmaz. */
export async function addMealEntries(
  supabase: SupabaseAppClient,
  eatenOn: TaskDateKey,
  items: MealEntryInput[],
  rawInput: string | null,
): Promise<MutationResult<void>> {
  let { error } = await insertMealEntries(supabase, eatenOn, items, rawInput);

  // Ayrıştırma ile onay arasında bağlı kütüphane kalemi silindiyse (P0002) kalemler bağlantısız bir kez daha denenir.
  if (error?.code === "P0002" && items.some((item) => item.food_id)) {
    ({ error } = await insertMealEntries(supabase, eatenOn, items.map((item) => ({ ...item, food_id: null })), rawInput));
  }

  if (error) return { ok: false, error: getNutritionErrorMessage(error, "Öğün kaydedilemedi.") };
  return { ok: true, data: undefined };
}

function insertMealEntries(supabase: SupabaseAppClient, eatenOn: TaskDateKey, items: MealEntryInput[], rawInput: string | null) {
  return supabase.rpc("add_meal_entries", { p_eaten_on: eatenOn, p_items: items, p_raw_input: rawInput });
}

export async function updateMealEntry(
  supabase: SupabaseAppClient,
  entryId: string,
  eatenOn: TaskDateKey,
  values: MealDraftValues,
): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("update_meal_entry", {
    p_entry_id: entryId,
    p_eaten_on: eatenOn,
    p_meal: values.meal,
    p_name: values.name,
    p_quantity: values.quantity,
    p_unit: values.unit,
    p_grams: values.grams,
    p_kcal: values.kcal,
    p_protein_g: values.protein_g,
    p_carbs_g: values.carbs_g,
    p_fat_g: values.fat_g,
  });

  if (error) return { ok: false, error: getNutritionErrorMessage(error, "Kalem güncellenemedi.") };
  return { ok: true, data: undefined };
}

export async function deleteMealEntry(supabase: SupabaseAppClient, entryId: string): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("delete_meal_entry", { p_entry_id: entryId });

  if (error) return { ok: false, error: getNutritionErrorMessage(error, "Kalem silinemedi.") };
  return { ok: true, data: undefined };
}

function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

/**
 * Kullanıcının düzelttiği kalemi kişisel kütüphaneye kaydeder (source ai_correction).
 * upsert_food tam değiştirme yaptığı için güncellenecek kalemin takma adları ve barkodu korunur.
 */
export async function saveFoodCorrection(
  supabase: SupabaseAppClient,
  values: MealDraftValues,
  libraryFoodId: string | null,
): Promise<MutationResult<void>> {
  const food = toLibraryFoodValues(values);
  // RPC, id yoksa barkodsuz ve aynı adlı (büyük/küçük harf duyarsız) kalemi günceller; aynı kalemi önceden okuruz.
  const existingQuery = supabase.from("foods").select("id, name, aliases, barcode");
  const { data: existing, error: readError } = libraryFoodId
    ? await existingQuery.eq("id", libraryFoodId).maybeSingle()
    : await existingQuery.is("barcode", null).ilike("name", escapeLikePattern(food.name)).order("updated_at", { ascending: false }).limit(1).maybeSingle();

  if (readError) return { ok: false, error: getNutritionErrorMessage(readError, "Kütüphane okunamadı.") };

  const aliases = new Set(existing?.aliases ?? []);
  // Kütüphane kalemi yeniden adlandırıldıysa eski ad takma ad olarak kalır; sonraki AI eşleşmesi kaybolmaz.
  if (existing && existing.name.toLocaleLowerCase("tr-TR") !== food.name.toLocaleLowerCase("tr-TR") && existing.name.length <= 60) {
    aliases.add(existing.name);
  }

  const { error } = await supabase.rpc("upsert_food", {
    p_food_id: existing?.id ?? null,
    p_name: food.name,
    p_aliases: [...aliases].slice(0, 20),
    p_barcode: existing?.barcode ?? null,
    p_serving_description: food.servingDescription,
    p_serving_grams: food.servingGrams,
    p_kcal: food.kcal,
    p_protein_g: food.protein_g,
    p_carbs_g: food.carbs_g,
    p_fat_g: food.fat_g,
    p_source: "ai_correction",
  });

  if (error) return { ok: false, error: getNutritionErrorMessage(error, "Kütüphaneye kaydedilemedi.") };
  return { ok: true, data: undefined };
}

/** "Kayıtlı öğünler": kişisel kütüphane, en son güncellenenden başlayarak (RLS yalnız kullanıcının kalemlerini döner). */
export async function fetchLibraryFoods(supabase: SupabaseAppClient, limit = 20): Promise<DataResult<LibraryFood[]>> {
  const { data, error } = await supabase
    .from("foods")
    .select("id, name, serving_description, serving_grams, kcal, protein_g, carbs_g, fat_g")
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (error) return { status: "error", error: getNutritionErrorMessage(error, "Kayıtlı öğünler alınamadı.") };
  return { status: "ready", data: data ?? [] };
}

export async function addWaterLog(supabase: SupabaseAppClient, day: TaskDateKey, amountMl: number): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("add_water_log", { p_logged_on: day, p_amount_ml: amountMl });

  if (error) return { ok: false, error: getNutritionErrorMessage(error, "Su kaydedilemedi.") };
  return { ok: true, data: undefined };
}

export async function deleteWaterLog(supabase: SupabaseAppClient, logId: string): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("delete_water_log", { p_log_id: logId });

  if (error) return { ok: false, error: getNutritionErrorMessage(error, "Su kaydı geri alınamadı.") };
  return { ok: true, data: undefined };
}

export async function upsertWeightLog(supabase: SupabaseAppClient, day: TaskDateKey, weightKg: number): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("upsert_weight_log", { p_logged_on: day, p_weight_kg: weightKg });

  if (error) return { ok: false, error: getNutritionErrorMessage(error, "Kilo kaydedilemedi.") };
  return { ok: true, data: undefined };
}

export type ConfirmedMealItem = {
  values: MealDraftValues;
  libraryFoodId: string | null;
  saveToLibrary: boolean;
};

/**
 * Onay kartının "Ekle"si: önce kalemler tek çağrıda yazılır, sonra kullanıcının işaretlediği düzeltmeler
 * kütüphaneye kaydedilir. Kütüphane hatası eklenen öğünü geri almaz; sayısı döner.
 */
export async function saveConfirmedMeal(
  supabase: SupabaseAppClient,
  { eatenOn, rawInput, items }: { eatenOn: TaskDateKey; rawInput: string; items: ConfirmedMealItem[] },
): Promise<MutationResult<{ libraryFailures: number }>> {
  const added = await addMealEntries(
    supabase,
    eatenOn,
    items.map((item) => toMealEntryInput(item.values, item.libraryFoodId)),
    rawInput.trim().slice(0, 1000) || null,
  );
  if (!added.ok) return added;

  let libraryFailures = 0;
  for (const item of items.filter((candidate) => candidate.saveToLibrary)) {
    const saved = await saveFoodCorrection(supabase, item.values, item.libraryFoodId);
    if (!saved.ok) libraryFailures += 1;
  }

  return { ok: true, data: { libraryFailures } };
}
