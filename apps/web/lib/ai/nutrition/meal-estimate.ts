import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToDateKey, getIstanbulDateKey, type Database, type NutritionDaySummary, type TaskDateKey } from "@lumimate/shared";
import { getReferenceIndex } from "../../nutrition-reference/dataset.ts";
import type { NutritionClient, NutritionParseOutcome } from "./common.ts";
import {
  MAX_LIBRARY_FOODS,
  MAX_PORTION_ROWS,
  PORTION_HISTORY_DAYS,
  toLibraryFoods,
  toPortionHistory,
  toTodaySummary,
} from "./context.ts";
import { groundMealParseResult, type GroundedMealParseResult } from "./grounding.ts";
import { parseMealText, type MealParseResult, type NutritionLibraryFood, type NutritionTodayEntry } from "./meal-parser.ts";

// Öğün metninden kalem hesaplayan ortak çekirdek. Beslenme ekranının ayrıştırma route'u (POST /api/nutrition/parse) ve
// asistanın `add_meal` aracı aynı bağlamı (seçili günün kayıtları, kütüphane, kişisel porsiyonlar) aynı sorgularla okur,
// aynı istemle (`parseMealText`) aynı modeli çağırır ve değerleri aynı besin referansına bağlar: aynı yemek iki yerde de
// aynı değeri alır.
//
// Route kendi sırasını korur (bağlam → kota → model): bağlam okuyucuları ayrı dışa aktarılır, route bunları çağırır.
// Asistan aracı `estimateMeal` ile hepsini tek adımda çalıştırır; kota tüketmez (sohbet mesajı hakkı zaten harcadı).
// Bu modül log/Sentry yazmaz ve sağlayıcı hatasını yakalamaz: çağıran `describeProviderError` ile kendi yoluna bağlar.

export type NutritionDb = SupabaseClient<Database>;

export type MealParseContextRead =
  | { ok: true; dayEntries: NutritionTodayEntry[]; library: NutritionLibraryFood[] }
  | { ok: false; error: unknown };

// Bağlam oturum sahibinin verisinden okunur (RLS + user_id filtresi); istemci gövdesindeki bağlama güvenilmez.
// Gün kayıtları, kalemlerin ekleneceği seçili günden okunur ("bir tane daha" o günün kayıtlarına göre çözülür).
export async function readMealParseContext(
  supabase: NutritionDb,
  userId: string,
  day: string,
  signal?: AbortSignal,
): Promise<MealParseContextRead> {
  const dayQuery = supabase.rpc("get_nutrition_day", { p_day: day });
  const foodsQuery = supabase
    .from("foods")
    .select("id, name, aliases, serving_description, serving_grams, kcal, protein_g, carbs_g, fat_g")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(MAX_LIBRARY_FOODS);

  const [dayResult, foodsResult] = await Promise.all([
    signal ? dayQuery.abortSignal(signal) : dayQuery,
    signal ? foodsQuery.abortSignal(signal) : foodsQuery,
  ]);

  if (dayResult.error || foodsResult.error) {
    return { ok: false as const, error: dayResult.error ?? foodsResult.error };
  }

  const entries = (dayResult.data as NutritionDaySummary | null)?.entries;

  return {
    ok: true as const,
    dayEntries: toTodaySummary(Array.isArray(entries) ? entries : []),
    library: toLibraryFoods(foodsResult.data ?? []),
  };
}

export type PortionHistoryOptions = {
  /** Geçmişin bittiği İstanbul günü; varsayılan şu an. */
  today?: TaskDateKey;
  signal?: AbortSignal;
  /** Okuma hatası: yalnız iyileştirme olduğu için akış durmaz, hata çağıranın loguna gider. */
  onError?: (error: unknown) => void;
};

// Kullanıcının son kayıtlarından tipik porsiyonlar (öğün ve tabak ayrıştırmasında gram tahminini kişiselleştirir).
// Yalnız iyileştirmedir: okunamazsa `onError` çağrılır ve boş listeyle devam edilir.
export async function readPortionHistory(supabase: NutritionDb, userId: string, options: PortionHistoryOptions = {}) {
  const today = options.today ?? getIstanbulDateKey();
  const query = supabase
    .from("meal_entries")
    .select("name, grams, quantity, unit")
    .eq("user_id", userId)
    .gte("eaten_on", addDaysToDateKey(today, -PORTION_HISTORY_DAYS))
    .not("grams", "is", null)
    .order("eaten_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(MAX_PORTION_ROWS);
  const { data, error } = await (options.signal ? query.abortSignal(options.signal) : query);

  if (error) {
    options.onError?.(error);
    return [];
  }
  return toPortionHistory(data ?? []);
}

export type MealEstimateRequest = {
  supabase: NutritionDb;
  userId: string;
  client: NutritionClient;
  model: string;
  /** Kullanıcının yemek tarifi (route'taki gibi kırpılmış, en fazla `MAX_MEAL_TEXT_LENGTH`). */
  text: string;
  /** Kalemlerin ekleneceği gün (YYYY-MM-DD, İstanbul). */
  day: string;
  now: Date;
  signal?: AbortSignal;
  onPortionError?: (error: unknown) => void;
};

type ParseFailure = Exclude<NutritionParseOutcome<MealParseResult>, { status: "ok" }>;

export type MealEstimate =
  | { status: "ok"; outcome: NutritionParseOutcome<MealParseResult> & { status: "ok" }; result: GroundedMealParseResult }
  /** Gün kayıtları ya da kütüphane okunamadı; model çağrılmadı. */
  | { status: "context_failed"; error: unknown }
  /** Model cevap verdi ama kullanılabilir değil (ret, max_tokens, şema hatası, boş, doğrulanamayan çıktı). */
  | { status: "failed"; outcome: ParseFailure };

/**
 * Bağlamı okur, metni öğün ayrıştırıcısına verir ve kalemleri besin referansına bağlar (route'un öğün akışının kota
 * dışındaki bütün adımları, aynı sırayla). Sağlayıcı hatası (bağlantı, HTTP, iptal) fırlatılır.
 */
export async function estimateMeal(request: MealEstimateRequest): Promise<MealEstimate> {
  const { supabase, userId, signal } = request;
  const [context, portions] = await Promise.all([
    readMealParseContext(supabase, userId, request.day, signal),
    readPortionHistory(supabase, userId, { today: getIstanbulDateKey(request.now), signal, onError: request.onPortionError }),
  ]);

  if (!context.ok) return { status: "context_failed", error: context.error };

  const outcome = await parseMealText(request.client, {
    model: request.model,
    text: request.text,
    now: request.now,
    day: request.day,
    dayEntries: context.dayEntries,
    library: context.library,
    portions,
    signal,
  });

  if (outcome.status !== "ok") return { status: "failed", outcome };
  return { status: "ok", outcome, result: groundMealParseResult(outcome.data, getReferenceIndex()) };
}
