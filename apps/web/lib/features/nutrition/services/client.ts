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
import { classifyRpcFailure, type SendResult } from "@/lib/offline/failure";
import type { MealDraftValues } from "@/lib/features/nutrition/meal-draft";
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

/**
 * Haftalık kilo eğilimi için `[from, to]` aralığındaki kilo kayıtları (gün başına bir kayıt, eskiden yeniye). Tablo
 * authenticated'a yalnız okumaya açıktır; RLS (`weight_logs_select_own`) yalnız kullanıcının satırlarını döner.
 */
export async function fetchWeightLogs(
  supabase: SupabaseAppClient,
  from: TaskDateKey,
  to: TaskDateKey,
): Promise<DataResult<{ logged_on: string; weight_kg: number }[]>> {
  const { data, error } = await supabase
    .from("weight_logs")
    .select("logged_on, weight_kg")
    .gte("logged_on", from)
    .lte("logged_on", to)
    .order("logged_on", { ascending: true });

  if (error) return { status: "error", error: getNutritionErrorMessage(error, "Kilo kayıtları alınamadı.") };
  return { status: "ready", data: data ?? [] };
}

/** Kilo geçmişi okumasının sayfa boyu (Supabase'in varsayılan satır sınırı, `max_rows`). */
export const WEIGHT_HISTORY_PAGE_SIZE = 1000;
/**
 * Okumanın en çok sayfası. Gün başına tek kayıt ve en eski gün 2000-01-01 olduğundan kayıt sayısı ~10 sayfayı geçemez;
 * aşılırsa okuma sessizce kesilmez, hata döner.
 */
const WEIGHT_HISTORY_MAX_PAGES = 40;

/**
 * Kullanıcının `to` gününe kadarki BÜTÜN kilo kayıtları (kilo geçmişi paneli), eskiden yeniye. Supabase bir istekte en
 * çok `max_rows` satır döner; tek istekle eskiden yeniye okumak sınırı aşınca en yeni kayıtları sessizce düşürürdü. Bu
 * yüzden yeniden eskiye sayfa sayfa okunur ve ilk sayfanın toplam sayısına (`count: "exact"`) ulaşana kadar devam edilir:
 * sunucunun sınırı sayfa boyundan küçük olsa da kayıt kaybolmaz. Toplam okunamazsa eksik dönen sayfa son sayfadır.
 * Okumalar arasında eklenen kayıt bir satırı iki sayfada gösterebilir; aynı günün tekrarını çağıran ayıklar
 * (`normalizeWeightLogs`). Hafta görünümünün dar aralıklı okuması `fetchWeightLogs`'tur.
 */
export async function fetchAllWeightLogs(
  supabase: SupabaseAppClient,
  to: TaskDateKey,
): Promise<DataResult<{ logged_on: string; weight_kg: number }[]>> {
  const rows: { logged_on: string; weight_kg: number }[] = [];
  let total: number | null = null;
  for (let page = 0; page < WEIGHT_HISTORY_MAX_PAGES; page += 1) {
    const offset = rows.length;
    const { data, error, count } = await supabase
      .from("weight_logs")
      .select("logged_on, weight_kg", page === 0 ? { count: "exact" } : undefined)
      .lte("logged_on", to)
      .order("logged_on", { ascending: false })
      .range(offset, offset + WEIGHT_HISTORY_PAGE_SIZE - 1);

    if (error) return { status: "error", error: getNutritionErrorMessage(error, "Kilo kayıtları alınamadı.") };
    if (page === 0) total = typeof count === "number" ? count : null;
    const batch = data ?? [];
    rows.push(...batch);
    const done = batch.length === 0 || (total !== null ? rows.length >= total : batch.length < WEIGHT_HISTORY_PAGE_SIZE);
    if (done) return { status: "ready", data: rows.reverse() };
  }
  return { status: "error", error: "Kilo kayıtlarının hepsi alınamadı." };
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

/**
 * Onay kartının "Ekle"si: bütün kalemler tek transaction'da yazılır, biri geçersizse hiçbiri yazılmaz. Başarıda yazılan
 * kalemlerin kimlikleri döner ("Geri al" bunları siler); cevapta satır yoksa liste boştur.
 */
export async function addMealEntries(
  supabase: SupabaseAppClient,
  eatenOn: TaskDateKey,
  items: MealEntryInput[],
  rawInput: string | null,
): Promise<MutationResult<string[]>> {
  let { data, error } = await insertMealEntries(supabase, eatenOn, items, rawInput);

  // Ayrıştırma ile onay arasında bağlı kütüphane kalemi silindiyse (P0002) kalemler bağlantısız bir kez daha denenir.
  if (error?.code === "P0002" && items.some((item) => item.food_id)) {
    ({ data, error } = await insertMealEntries(supabase, eatenOn, items.map((item) => ({ ...item, food_id: null })), rawInput));
  }

  if (error) return { ok: false, error: getNutritionErrorMessage(error, "Öğün kaydedilemedi.") };
  const ids = Array.isArray(data) ? data.map((row) => row?.id).filter((id): id is string => typeof id === "string") : [];
  return { ok: true, data: ids };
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

/**
 * Eklenen kalemlerin "Geri al"ı: kalemler tek tek silinir (toplu silme RPC'si yok). Kalem zaten yoksa (P0002: arada
 * silinmiş) istenen sonuç oluşmuştur, başarı sayılır. Bir silme başarısız olursa diğerleri yine denenir, hata döner.
 */
export async function deleteMealEntries(supabase: SupabaseAppClient, entryIds: readonly string[]): Promise<MutationResult<void>> {
  const results = await Promise.all(entryIds.map((id) => supabase.rpc("delete_meal_entry", { p_entry_id: id })));
  const failed = results.find(({ error }) => error && error.code !== "P0002");

  if (failed?.error) return { ok: false, error: getNutritionErrorMessage(failed.error, "Kalemler geri alınamadı.") };
  return { ok: true, data: undefined };
}


/** Kayıtlı öğün ve "Geri al"ın onu aynı değerlerle yeniden yazabilmesi için gereken alanlar (barkod, takma adlar, kaynak). */
export type LibraryFoodRecord = LibraryFood & {
  aliases: string[];
  barcode: string | null;
  source: string;
};

const LIBRARY_FOOD_COLUMNS = "id, name, aliases, barcode, serving_description, serving_grams, kcal, protein_g, carbs_g, fat_g, source";

/**
 * "Paketli ürünler": kişisel kütüphanenin ürünleri (barkod ve etiketle hatırlananlar), en son güncellenenden başlayarak
 * (RLS yalnız kullanıcının kalemlerini döner). Ev yemeği tarifleri ayrı listededir (services/recipes.ts).
 */
export async function fetchLibraryFoods(supabase: SupabaseAppClient, limit = 20): Promise<DataResult<LibraryFoodRecord[]>> {
  const { data, error } = await supabase
    .from("foods")
    .select(LIBRARY_FOOD_COLUMNS)
    .neq("source", "recipe")
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (error) return { status: "error", error: getNutritionErrorMessage(error, "Paketli ürünler alınamadı.") };
  return { status: "ready", data: data ?? [] };
}

/**
 * Kayıtlı öğünü kütüphaneden siler (`delete_food`). Geçmiş öğün kalemleri kalır, yalnız bağları (`food_id`) null olur.
 * Kalem zaten yoksa (P0002: başka sekmede silinmiş) istenen sonuç oluşmuştur, başarı sayılır.
 */
export async function deleteLibraryFood(supabase: SupabaseAppClient, foodId: string): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("delete_food", { p_food_id: foodId });

  if (error && error.code !== "P0002") return { ok: false, error: getNutritionErrorMessage(error, "Kayıtlı öğün silinemedi.") };
  return { ok: true, data: undefined };
}

/**
 * Silinen kayıtlı öğünün "Geri al"ı: aynı değerlerle (barkod, porsiyon, takma adlar, kaynak) `upsert_food` ile yeniden
 * yazılır. Şemada geri yükleme olmadığından kimlik yenidir; geçmiş kalemlerin silmeyle kopan bağı geri gelmez. Bu arada
 * aynı barkodlu (barkodsuzsa aynı adlı) kalem yazıldıysa o satır güncellenir, kopya oluşmaz.
 */
export async function restoreLibraryFood(supabase: SupabaseAppClient, food: LibraryFoodRecord): Promise<MutationResult<LibraryFoodRecord>> {
  const { data, error } = await supabase.rpc("upsert_food", {
    p_food_id: null,
    p_name: food.name,
    p_aliases: food.aliases,
    p_barcode: food.barcode,
    p_serving_description: food.serving_description,
    p_serving_grams: food.serving_grams,
    p_kcal: food.kcal,
    p_protein_g: food.protein_g,
    p_carbs_g: food.carbs_g,
    p_fat_g: food.fat_g,
    p_source: food.source,
  });

  if (error || !data) return { ok: false, error: getNutritionErrorMessage(error, "Kayıtlı öğün geri alınamadı.") };
  return {
    ok: true,
    data: {
      id: data.id,
      name: data.name,
      aliases: data.aliases,
      barcode: data.barcode,
      serving_description: data.serving_description,
      serving_grams: data.serving_grams,
      kcal: data.kcal,
      protein_g: data.protein_g,
      carbs_g: data.carbs_g,
      fat_g: data.fat_g,
      source: data.source,
    },
  };
}

/**
 * Okutulan paketli ürün kütüphaneye barkoduyla, ilk okutmadaki porsiyonla (bilinmiyorsa 100 g/ml) kaydedilir; bir
 * sonraki okutmada Open Food Facts'e gitmeden aynı miktarla gelir. Aynı barkodlu kalem varsa güncellenir (upsert_food
 * barkodla eşler). Kayıt biçimi `barcodeLibraryFood` (meal-compose) ile kurulur.
 */
export async function rememberBarcodeFood(
  supabase: SupabaseAppClient,
  food: {
    barcode: string;
    name: string;
    servingDescription: string;
    servingGrams: number;
    perServing: { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
    source: "open_food_facts" | "label_photo";
  },
): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("upsert_food", {
    p_food_id: null,
    p_name: food.name.slice(0, 120),
    p_aliases: [],
    p_barcode: food.barcode,
    p_serving_description: food.servingDescription,
    p_serving_grams: food.servingGrams,
    p_kcal: food.perServing.kcal,
    p_protein_g: food.perServing.protein_g,
    p_carbs_g: food.perServing.carbs_g,
    p_fat_g: food.perServing.fat_g,
    p_source: food.source,
  });

  if (error) return { ok: false, error: getNutritionErrorMessage(error, "Ürün kütüphaneye kaydedilemedi.") };
  return { ok: true, data: undefined };
}

/** Su ekler; başarıda yazılan kaydın kimliği döner (cevapta yoksa null): yazılan kayıt sayfa yenilenmeden geri alınabilir. */
export async function addWaterLog(supabase: SupabaseAppClient, day: TaskDateKey, amountMl: number): Promise<MutationResult<string | null>> {
  const { data, error } = await supabase.rpc("add_water_log", { p_logged_on: day, p_amount_ml: amountMl });

  if (error) return { ok: false, error: getNutritionErrorMessage(error, "Su kaydedilemedi.") };
  return { ok: true, data: typeof data?.id === "string" ? data.id : null };
}

/** Su kaydını siler. Kayıt zaten yoksa (P0002: başka sekmede silinmiş) istenen sonuç oluşmuştur, başarı sayılır. */
export async function deleteWaterLog(supabase: SupabaseAppClient, logId: string): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("delete_water_log", { p_log_id: logId });

  if (error && error.code !== "P0002") return { ok: false, error: getNutritionErrorMessage(error, "Su kaydı geri alınamadı.") };
  return { ok: true, data: undefined };
}

/**
 * Çevrimdışı kuyruğun su eklemesi: kayıt istemcinin ürettiği kimlikle yazılır (`add_water_log_with_id`); aynı kimlikle
 * yeniden deneme ikinci kayıt üretmez. Hata türü kuyruğun kararı içindir (lib/offline/failure.ts).
 */
export async function addWaterLogWithId(
  supabase: SupabaseAppClient,
  logId: string,
  day: TaskDateKey,
  amountMl: number,
): Promise<SendResult<string>> {
  const { data, error, status } = await supabase.rpc("add_water_log_with_id", {
    p_log_id: logId,
    p_logged_on: day,
    p_amount_ml: amountMl,
  });

  if (error) {
    // 23505 burada barkod değil, başka kullanıcının kimliği: genel metin.
    const message = error.code === "23505" ? "Su kaydedilemedi." : getNutritionErrorMessage(error, "Su kaydedilemedi.");
    return { ok: false, error: message, kind: classifyRpcFailure(error, status) };
  }
  return { ok: true, data: typeof data?.id === "string" ? data.id : logId };
}

/** Kuyruğun su silmesi. Kayıt zaten yoksa (P0002) istenen sonuç oluşmuştur, başarı sayılır. */
export async function removeWaterLog(supabase: SupabaseAppClient, logId: string): Promise<SendResult<void>> {
  const { error, status } = await supabase.rpc("delete_water_log", { p_log_id: logId });

  if (error && error.code !== "P0002") {
    return { ok: false, error: getNutritionErrorMessage(error, "Su kaydı geri alınamadı."), kind: classifyRpcFailure(error, status) };
  }
  return { ok: true, data: undefined };
}

export async function upsertWeightLog(supabase: SupabaseAppClient, day: TaskDateKey, weightKg: number): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("upsert_weight_log", { p_logged_on: day, p_weight_kg: weightKg });

  if (error) return { ok: false, error: getNutritionErrorMessage(error, "Kilo kaydedilemedi.") };
  return { ok: true, data: undefined };
}

/** Günün kilo kaydını siler. Kayıt zaten yoksa (P0002: başka sekmede silinmiş) istenen sonuç oluşmuştur, başarı sayılır. */
export async function deleteWeightLog(supabase: SupabaseAppClient, day: TaskDateKey): Promise<MutationResult<void>> {
  const { error } = await supabase.rpc("delete_weight_log", { p_logged_on: day });

  if (error && error.code !== "P0002") return { ok: false, error: getNutritionErrorMessage(error, "Kilo kaydı silinemedi.") };
  return { ok: true, data: undefined };
}

