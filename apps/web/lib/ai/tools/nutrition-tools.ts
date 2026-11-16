// Asistanın beslenme araçları: günün özetini okuma, su / kilo / öğün kaydı, öğün kalemi düzeltme ve kayıt silme.
//
// ÜRÜN KURALLARI
//   - Su, kilo, öğün ekleme ve öğün düzeltme doğrudan uygulanır, "geri al" sunulur; kayıt silme onay kartı ister.
//   - Öğün değerlerini sohbet modeli tahmin etmez. `add_meal` kullanıcının tarifini beslenme ekranının hesaplayıcısına
//     verir (`lib/ai/nutrition/meal-estimate.ts`: aynı bağlam, istem, model ve besin referansı) ve kalemleri ekranın
//     dönüşümüyle (`fromParsedItem` → `toComposeEntries`) yazar: aynı yemek iki yerde aynı değeri alır. Bu hesaplama
//     günlük AI hakkı düşmez (sohbet mesajı zaten düştü); maliyet için ham içerik taşımayan bir `ai_logs` satırı yazılır.
//   - Öğün düzeltmesi ekranın düzenleme kuralını kullanır (`editMealDraft`): gram ya da miktar değişince, ayrıca
//     verilmeyen kalori ve makrolar kayıttaki orana göre ölçeklenir.
//   - Model gerçek kimlik görmez: öğün kalemi `m1`, su kaydı `w1`, kilo kaydı `k1`. Kilo kaydının kimliği gündür (tabloda
//     kullanıcı + gün benzersizdir, silme RPC'si günle çalışır).
//   - Tarih RPC'den önce denetlenir: 2000-01-01 ≤ tarih ≤ İstanbul bugünü + 1 (DB `nutrition_check_day` ile aynı kural).
//   - Geri alma, kayıt sonradan değiştiyse `stale_record` ile reddedilir; yarıda kalan geri alma yeniden denenebilir.
//   - "Zaten böyle" (kilo zaten aynı, kalem zaten bu değerlerde) hata değildir: `prepare` `noop(mesaj)` döner.
//   - `add_meal` kartı hesaplamadan önce kullanıcının tarifini gösterir; uygulandıktan sonra kart özeti (`card`)
//     hesaplanan kalemleri ve toplamı gösterir ("Öğün eklendi: Öğle", "Tavuklu pilav · 520 kcal · 32 g protein").
//
// Yazmalar RPC iledir (tablolarda authenticated'a yazma yoktur). RPC hata kodları: 22023 geçersiz değer ya da tarih,
// P0002 bulunamadı, 42501 oturum yok. Ham hata modele ve karta gitmez; konsola yalnız işlem adı ve kod yazılır.

import {
  addDaysToDateKey,
  getIstanbulDateKey,
  MEAL_ENTRY_SOURCES,
  NUTRITION_MEALS,
  type MealEntryInput,
  type MealEntrySource,
  type NutritionMeal,
  type TaskDateKey,
} from "@lumimate/shared";
import { createAIChatLog } from "../ai-logger.ts";
import { createClaudeClient, describeProviderError } from "../anthropic-client.ts";
import { describeNutritionFailure, getNutritionModel, type NutritionClient } from "../nutrition/common.ts";
import { MAX_MEAL_TEXT_LENGTH, MEAL_ITEM_LIMITS } from "../nutrition/limits.ts";
import { estimateMeal, type MealEstimate } from "../nutrition/meal-estimate.ts";
import { NUTRITION_MEAL_PROMPT_VERSION } from "../nutrition/meal-parser.ts";
import { formatDateKey, formatNumber, MEAL_LABELS } from "../../features/nutrition/labels.ts";
import { fromParsedItem, toComposeEntries, validateCompose } from "../../features/nutrition/meal-compose.ts";
import { editMealDraft, entryToMealDraft, startMealDraftEdit, validateMealDraft, type MealDraft } from "../../features/nutrition/meal-draft.ts";
import type { ActionDiffRow, ActionPreview, ActionResultCard } from "./action-view.ts";
import { TOOL_ERROR } from "./constants.ts";
import { aliasFor, isRefAliasOf, lookupRef, normalizeRefAlias, resolveRef, type RefKind } from "./refs.ts";
import {
  arrayOf,
  dateKey,
  enumOf,
  integer,
  invalidInput,
  nullable,
  number,
  object,
  optional,
  ref,
  string,
  uuid,
  type Validator,
} from "./validate.ts";
import {
  fail,
  noop,
  ok,
  type AnyToolDefinition,
  type ExecuteOutcome,
  type Json,
  type ReadToolDefinition,
  type Result,
  type ToolCallContext,
  type WriteToolDefinition,
} from "./types.ts";

// =====================================================================================================================
// Sabitler ve ortak yardımcılar
// =====================================================================================================================

const MIN_NUTRITION_DATE = "2000-01-01";
/** Öğün hesaplayıcısı (Opus) tipik olarak 3-13 sn sürer; bağlam okuma ve yazma dahil aracın bütün aşamalarına üst sınır. */
const ADD_MEAL_TIMEOUT_MS = 60_000;
/** `ai_logs.route`: asistan aracından yapılan öğün hesaplaması (beslenme ekranındaki `/api/nutrition/parse`'tan ayrılır). */
const ADD_MEAL_LOG_ROUTE = "ai-tool/add_meal";
/** Gün özetinde modele giden en fazla kalem ve su kaydı (sonuç kısa kalsın). */
const MAX_DAY_ENTRIES = 50;
const MAX_DAY_WATER_LOGS = 20;
const RESULT_NAME_LENGTH = 60;

const MEAL_ENTRY_COLUMNS =
  "id, eaten_on, meal, name, quantity, unit, grams, kcal, protein_g, carbs_g, fat_g, food_id, source, raw_input, created_at, updated_at";

type DbError = { code?: string | null } | null | undefined;

function logDbProblem(operation: string, error: DbError) {
  // Ham DB mesajı (kullanıcı verisi içerebilir) yazılmaz; yalnız işlem ve kod.
  console.error(`[ai-tools] nutrition.${operation}`, error?.code || "unknown");
}

/** RPC / sorgu hatasını kısa araç hatasına çevirir. */
function dbFailure(operation: string, error: DbError, messages: { fallback: string; invalid?: string; notFound?: string }) {
  switch (error?.code) {
    case "22023":
      return fail("invalid_values", messages.invalid ?? "Değerlerden biri ya da tarih geçersiz; kayıt yapılmadı.");
    case "P0002":
      return fail(TOOL_ERROR.notFound, messages.notFound ?? "Kayıt bulunamadı.");
    case "42501":
      return fail("not_authenticated", "Oturum doğrulanamadı; işlem yapılmadı.");
    default:
      logDbProblem(operation, error);
      return fail("nutrition_db_failed", messages.fallback);
  }
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const round = (value: number, decimals: number) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};
const toNumber = (value: unknown): number | null => {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isMeal = (value: unknown): value is NutritionMeal => (NUTRITION_MEALS as readonly unknown[]).includes(value);

function checkNutritionDate(date: TaskDateKey, now: Date): Result<TaskDateKey> {
  const latest = addDaysToDateKey(getIstanbulDateKey(now), 1);
  if (date < MIN_NUTRITION_DATE || date > latest) {
    return fail("date_out_of_range", `Tarih ${MIN_NUTRITION_DATE} ile ${latest} arasında olmalı; ileri günlere kayıt yapılmaz.`);
  }
  return ok(date);
}

// ---------------------------------------------------------------------------------------------------------------------
// Kart metinleri
// ---------------------------------------------------------------------------------------------------------------------

const quantityFormatter = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

function dayLabel(date: string, now: Date) {
  const today = getIstanbulDateKey(now);
  if (date === today) return "Bugün";
  if (date === addDaysToDateKey(today, -1)) return "Dün";
  if (date === addDaysToDateKey(today, 1)) return "Yarın";
  return date.slice(0, 4) === today.slice(0, 4) ? formatDateKey(date) : `${formatDateKey(date)} ${date.slice(0, 4)}`;
}

const kcalText = (kcal: number) => `${formatNumber(Math.round(kcal))} kcal`;
const kgText = (kg: number) => `${formatNumber(kg)} kg`;
const mlText = (ml: number) => `${formatNumber(ml)} ml`;
const macroText = (values: { protein_g: number; carbs_g: number; fat_g: number }) =>
  `${formatNumber(values.protein_g)} g protein · ${formatNumber(values.carbs_g)} g karbonhidrat · ${formatNumber(values.fat_g)} g yağ`;

/** "Tavuklu pilav · 520 kcal · 32 g protein" */
const entrySummary = (entry: { name: string; kcal: number; protein_g: number }) =>
  `${clip(entry.name, RESULT_NAME_LENGTH)} · ${kcalText(entry.kcal)} · ${formatNumber(entry.protein_g)} g protein`;

/** "2 adet · 100 g", "150 g"; miktar bilinmiyorsa "—". */
function amountText(entry: { quantity: number | null; unit: string | null; grams: number | null }) {
  const parts: string[] = [];
  if (entry.quantity !== null && entry.unit) parts.push(`${quantityFormatter.format(entry.quantity)} ${entry.unit}`);
  const sameAsQuantity = entry.unit?.trim().toLocaleLowerCase("tr-TR") === "g" && entry.quantity === entry.grams;
  if (entry.grams !== null && !sameAsQuantity) parts.push(`${formatNumber(entry.grams)} g`);
  return parts.length > 0 ? parts.join(" · ") : "—";
}

// =====================================================================================================================
// Öğün kalemi okuma ve anlık görüntü
// =====================================================================================================================

/** Bayatlık denetiminin ve "önce → sonra"nın karşılaştırdığı alanlar (DB hassasiyetine yuvarlı). */
type MealSnapshot = {
  eaten_on: TaskDateKey;
  meal: NutritionMeal;
  name: string;
  quantity: number | null;
  unit: string | null;
  grams: number | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

type MealEntryRecord = {
  id: string;
  snapshot: MealSnapshot;
  foodId: string | null;
  source: MealEntrySource;
  rawInput: string | null;
  createdAt: string;
  updatedAt: string;
  /** `entryToMealDraft` girdisi (ekranın düzenleme formu). */
  row: Parameters<typeof entryToMealDraft>[0];
};

function toSnapshot(value: unknown): MealSnapshot | null {
  if (!isRecord(value)) return null;
  const kcal = toNumber(value.kcal);
  if (typeof value.eaten_on !== "string" || !isMeal(value.meal) || typeof value.name !== "string" || kcal === null) return null;

  const nullableRounded = (field: unknown, decimals: number) => {
    const parsed = toNumber(field);
    return parsed === null ? null : round(parsed, decimals);
  };
  const unit = typeof value.unit === "string" && value.unit.trim() ? value.unit.trim() : null;

  return {
    eaten_on: value.eaten_on.slice(0, 10) as TaskDateKey,
    meal: value.meal,
    name: value.name.trim(),
    quantity: nullableRounded(value.quantity, 2),
    unit,
    grams: nullableRounded(value.grams, 1),
    kcal: Math.round(kcal),
    protein_g: round(toNumber(value.protein_g) ?? 0, 1),
    carbs_g: round(toNumber(value.carbs_g) ?? 0, 1),
    fat_g: round(toNumber(value.fat_g) ?? 0, 1),
  };
}

const SNAPSHOT_FIELDS = ["eaten_on", "meal", "name", "quantity", "unit", "grams", "kcal", "protein_g", "carbs_g", "fat_g"] as const;

function sameSnapshot(a: MealSnapshot, b: MealSnapshot) {
  return SNAPSHOT_FIELDS.every((field) => a[field] === b[field]);
}

function toMealEntryRecord(value: unknown): MealEntryRecord | null {
  if (!isRecord(value) || typeof value.id !== "string") return null;
  const snapshot = toSnapshot(value);
  if (!snapshot) return null;
  const source = (MEAL_ENTRY_SOURCES as readonly unknown[]).includes(value.source) ? (value.source as MealEntrySource) : "manual";

  return {
    id: value.id,
    snapshot,
    foodId: typeof value.food_id === "string" ? value.food_id : null,
    source,
    rawInput: typeof value.raw_input === "string" && value.raw_input.trim() ? value.raw_input : null,
    createdAt: typeof value.created_at === "string" ? value.created_at : "",
    updatedAt: typeof value.updated_at === "string" ? value.updated_at : "",
    row: {
      ...snapshot,
      id: value.id,
      food_id: typeof value.food_id === "string" ? value.food_id : null,
      source,
      raw_input: typeof value.raw_input === "string" ? value.raw_input : null,
      // Yağ seçimi (20261116110000) yalnız kayıt bilgisidir; düzenleme formu kullanmaz, sütun okunmadıysa null.
      fat_level: typeof value.fat_level === "string" ? value.fat_level : null,
      created_at: typeof value.created_at === "string" ? value.created_at : "",
      updated_at: typeof value.updated_at === "string" ? value.updated_at : "",
    },
  };
}

async function readMealEntry(ctx: ToolCallContext, id: string): Promise<Result<MealEntryRecord | null>> {
  const { data, error } = await ctx.db
    .from("meal_entries")
    .select(MEAL_ENTRY_COLUMNS)
    .eq("user_id", ctx.userId)
    .eq("id", id)
    .abortSignal(ctx.signal)
    .maybeSingle();

  if (error) return dbFailure("meal_entry_read", error, { fallback: "Öğün kalemi okunamadı." });
  if (data === null) return ok(null);
  const record = toMealEntryRecord(data);
  if (!record) {
    logDbProblem("meal_entry_unreadable", null);
    return fail("nutrition_db_failed", "Öğün kalemi okunamadı.");
  }
  return ok(record);
}

const MEAL_ENTRY_GONE = "Öğün kalemi bulunamadı; silinmiş olabilir.";

/** add_meal_entries; bağlı kütüphane kalemi bu arada silindiyse (P0002) kalemler bağlantısız bir kez daha denenir. */
async function insertMealEntries(ctx: ToolCallContext, eatenOn: TaskDateKey, items: MealEntryInput[], rawInput: string | null) {
  const insert = (list: MealEntryInput[]) =>
    ctx.db.rpc("add_meal_entries", { p_eaten_on: eatenOn, p_items: list, p_raw_input: rawInput }).abortSignal(ctx.signal);

  let { data, error } = await insert(items);
  if (error?.code === "P0002" && items.some((item) => item.food_id)) {
    ({ data, error } = await insert(items.map((item) => ({ ...item, food_id: null }))));
  }
  return { data: Array.isArray(data) ? (data as unknown[]) : [], error };
}

async function writeMealSnapshot(ctx: ToolCallContext, entryId: string, snapshot: MealSnapshot) {
  return ctx.db
    .rpc("update_meal_entry", {
      p_entry_id: entryId,
      p_eaten_on: snapshot.eaten_on,
      p_meal: snapshot.meal,
      p_name: snapshot.name,
      p_quantity: snapshot.quantity,
      p_unit: snapshot.unit,
      p_grams: snapshot.grams,
      p_kcal: snapshot.kcal,
      p_protein_g: snapshot.protein_g,
      p_carbs_g: snapshot.carbs_g,
      p_fat_g: snapshot.fat_g,
    })
    .abortSignal(ctx.signal);
}

/** Modele dönen kısa kalem özeti (takma kimlikli, öğünsüz: gün özetinde kalemler öğüne göre gruplanır). */
function entryFields(ctx: ToolCallContext, id: string, entry: MealSnapshot) {
  return {
    id: aliasFor(ctx.turn.refs, "meal_entry", id),
    name: clip(entry.name, RESULT_NAME_LENGTH),
    kcal: entry.kcal,
    protein_g: entry.protein_g,
    carbs_g: entry.carbs_g,
    fat_g: entry.fat_g,
    ...(entry.quantity !== null ? { quantity: entry.quantity } : {}),
    ...(entry.unit !== null ? { unit: entry.unit } : {}),
    ...(entry.grams !== null ? { grams: entry.grams } : {}),
  };
}

function entryForModel(ctx: ToolCallContext, id: string, entry: MealSnapshot) {
  return { meal: entry.meal, ...entryFields(ctx, id, entry) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Kilo ve su okuma
// ---------------------------------------------------------------------------------------------------------------------

const sameKg = (a: number, b: number) => round(a, 1) === round(b, 1);

async function readWeight(ctx: ToolCallContext, date: TaskDateKey): Promise<Result<number | null>> {
  const { data, error } = await ctx.db
    .from("weight_logs")
    .select("weight_kg")
    .eq("user_id", ctx.userId)
    .eq("logged_on", date)
    .abortSignal(ctx.signal)
    .maybeSingle();

  if (error) return dbFailure("weight_read", error, { fallback: "Kilo kaydı okunamadı." });
  const kg = toNumber(data?.weight_kg);
  return ok(kg === null ? null : round(kg, 1));
}

/** Günün su toplamı (sonuç için; okunamazsa null, yazma etkilenmez). */
async function readWaterTotal(ctx: ToolCallContext, date: TaskDateKey): Promise<number | null> {
  const { data, error } = await ctx.db
    .from("water_logs")
    .select("amount_ml")
    .eq("user_id", ctx.userId)
    .eq("logged_on", date)
    .abortSignal(ctx.signal);

  if (error || !Array.isArray(data)) return null;
  return data.reduce((sum, row) => sum + (toNumber(row?.amount_ml) ?? 0), 0);
}

// =====================================================================================================================
// get_nutrition_day (okuma)
// =====================================================================================================================

const dayInput = object({
  date: dateKey({ description: "Gün (YYYY-MM-DD). 'bugün', 'dün' gibi ifadeleri bağlamdaki bugüne göre çevir." }),
});
type DayParams = { date: TaskDateKey };

function toDayResult(summary: Record<string, unknown>, date: TaskDateKey, ctx: ToolCallContext): Json {
  const entries = (Array.isArray(summary.entries) ? summary.entries : []).flatMap((row) => {
    const record = toMealEntryRecord(row);
    return record ? [record] : [];
  });
  const shownEntries = entries.slice(0, MAX_DAY_ENTRIES);

  const meals = NUTRITION_MEALS.flatMap((meal) => {
    const items = shownEntries.filter((entry) => entry.snapshot.meal === meal);
    if (items.length === 0) return [];
    return [
      {
        meal,
        kcal: items.reduce((sum, entry) => sum + entry.snapshot.kcal, 0),
        items: items.map((entry) => entryFields(ctx, entry.id, entry.snapshot)),
      },
    ];
  });

  const totalsRecord = isRecord(summary.totals) ? summary.totals : {};
  const totals = {
    kcal: Math.round(toNumber(totalsRecord.kcal) ?? 0),
    protein_g: round(toNumber(totalsRecord.protein_g) ?? 0, 1),
    carbs_g: round(toNumber(totalsRecord.carbs_g) ?? 0, 1),
    fat_g: round(toNumber(totalsRecord.fat_g) ?? 0, 1),
  };

  const profile = isRecord(summary.profile) ? summary.profile : null;
  const targets = profile
    ? {
        kcal: toNumber(profile.kcal_target),
        protein_g: toNumber(profile.protein_g_target),
        carbs_g: toNumber(profile.carbs_g_target),
        fat_g: toNumber(profile.fat_g_target),
        water_ml: toNumber(profile.water_ml_target),
      }
    : null;

  const waterLogs = (Array.isArray(summary.water_logs) ? summary.water_logs : []).flatMap((row) => {
    const amount = isRecord(row) ? toNumber(row.amount_ml) : null;
    return isRecord(row) && typeof row.id === "string" && amount !== null ? [{ id: row.id, ml: amount }] : [];
  });

  const weightKg = toNumber(summary.weight_kg);
  const latest = isRecord(summary.latest_weight) ? summary.latest_weight : null;
  const latestKg = latest ? toNumber(latest.weight_kg) : null;

  return {
    date,
    totals,
    ...(targets ? { targets } : {}),
    meals,
    ...(entries.length > shownEntries.length ? { entries_not_shown: entries.length - shownEntries.length } : {}),
    water: {
      total_ml: Math.round(toNumber(summary.water_ml) ?? 0),
      logs: waterLogs.slice(0, MAX_DAY_WATER_LOGS).map((log) => ({ id: aliasFor(ctx.turn.refs, "water_log", log.id), ml: log.ml })),
      ...(waterLogs.length > MAX_DAY_WATER_LOGS ? { logs_not_shown: waterLogs.length - MAX_DAY_WATER_LOGS } : {}),
    },
    weight: weightKg === null ? null : { id: aliasFor(ctx.turn.refs, "weight_log", date), kg: round(weightKg, 1) },
    ...(weightKg === null && latest && latestKg !== null && typeof latest.logged_on === "string"
      ? { last_weight: { date: latest.logged_on, kg: round(latestKg, 1) } }
      : {}),
  };
}

const getNutritionDay: ReadToolDefinition<DayParams> = {
  name: "get_nutrition_day",
  version: 1,
  kind: "read",
  domain: "nutrition",
  effect: "internal",
  description:
    "Bir günün beslenme özetini okur: toplam kalori ve makrolar, hedefler, öğünlere göre kalemler (takma kimlik m1…), su kayıtları (w1…) ve o günün kilosu (k1). Kullanıcı ne yediğini, kalan kalorisini, suyunu ya da kilosunu sorduğunda ve bir kaydı düzeltmeden ya da silmeden önce kimliklerini almak için kullan.",
  inputSchema: dayInput.schema,
  validate: (raw) => dayInput.parse(raw),
  async run(params, ctx) {
    const date = checkNutritionDate(params.date, ctx.now);
    if (!date.ok) return date;

    const { data, error } = await ctx.db.rpc("get_nutrition_day", { p_day: params.date }).abortSignal(ctx.signal);
    if (error) return dbFailure("get_nutrition_day", error, { fallback: "Beslenme verileri okunamadı." });
    if (!isRecord(data) || !Array.isArray(data.entries) || !Array.isArray(data.water_logs)) {
      logDbProblem("get_nutrition_day_incomplete", null);
      return fail("nutrition_db_failed", "Beslenme verisi eksik döndü.");
    }
    return ok(toDayResult(data, params.date, ctx));
  },
};

// =====================================================================================================================
// log_water (doğrudan)
// =====================================================================================================================

const waterInput = object({
  date: dateKey({ description: "Suyun içildiği gün (YYYY-MM-DD)." }),
  amount_ml: integer({
    min: 1,
    max: 5000,
    description:
      "Toplam miktar, ml. 1 su bardağı ≈ 200 ml, 1 çay bardağı ≈ 100 ml, 1 küçük şişe ≈ 500 ml. Birden çok bardak tek çağrıda toplam olarak yazılır (iki bardak = 400).",
  }),
});
type WaterParams = { date: TaskDateKey; amount_ml: number };
type WaterArgs = { date: TaskDateKey; amountMl: number };
const waterArgs = object({ date: dateKey(), amountMl: integer({ min: 1, max: 5000 }) });
const waterUndo = object({ logId: uuid() });

const INVALID_UNDO = "Geri alma bilgisi geçersiz.";

const logWater: WriteToolDefinition<WaterParams, WaterArgs> = {
  name: "log_water",
  version: 1,
  kind: "write",
  risk: "direct",
  domain: "nutrition",
  effect: "internal",
  strict: true,
  description:
    "Su kaydı ekler (hemen uygulanır, kullanıcı geri alabilir). Kullanıcı su içtiğini söylediğinde kullan. Miktar tek çağrıda toplam ml'dir: 'iki bardak su' 400 ml'lik tek çağrıdır; aynı çağrıyı tekrarlama (aynı mesajda aynı çağrı yalnız bir kez uygulanır). Su dışındaki içecekler (ayran, çay, kahve, meyve suyu) öğündür, add_meal ile eklenir.",
  inputSchema: waterInput.schema,
  validate: (raw) => waterInput.parse(raw),
  async prepare(params, ctx) {
    const date = checkNutritionDate(params.date, ctx.now);
    if (!date.ok) return date;
    return ok({
      args: { date: params.date, amountMl: params.amount_ml },
      preview: { title: `Su ekle: ${mlText(params.amount_ml)}`, lines: [dayLabel(params.date, ctx.now)], warnings: [], undoable: true },
    });
  },
  parseArgs: (stored) => waterArgs.parse(stored),
  async execute(args, ctx) {
    const { data, error } = await ctx.db
      .rpc("add_water_log", { p_logged_on: args.date, p_amount_ml: args.amountMl })
      .abortSignal(ctx.signal);
    if (error) return dbFailure("add_water_log", error, { invalid: "Su miktarı ya da tarih geçersiz; kayıt yapılmadı.", fallback: "Su kaydedilemedi." });

    const id = isRecord(data) && typeof data.id === "string" ? data.id : null;
    const total = await readWaterTotal(ctx, args.date);
    const modelResult = {
      ...(id ? { id: aliasFor(ctx.turn.refs, "water_log", id) } : {}),
      date: args.date,
      added_ml: args.amountMl,
      ...(total !== null ? { day_total_ml: total } : {}),
    };
    // Kimlik dönmediyse (beklenmez) yazma yine olmuştur; eylem geri alınamaz olarak kaydedilir.
    if (!id) logDbProblem("add_water_log_missing_id", null);
    return ok<ExecuteOutcome>(id ? { modelResult, undo: { logId: id } } : { modelResult });
  },
  async undo(payload, ctx) {
    const parsed = waterUndo.parse(payload);
    if (!parsed.ok) return fail("invalid_undo", INVALID_UNDO);

    const { error } = await ctx.db.rpc("delete_water_log", { p_log_id: parsed.value.logId }).abortSignal(ctx.signal);
    // Kayıt zaten yoksa istenen sonuç oluşmuştur. Su kaydı düzenlenemez; "sonradan değişti" durumu yoktur.
    if (error && error.code !== "P0002") return dbFailure("delete_water_log", error, { fallback: "Su kaydı geri alınamadı." });
    return ok(null);
  },
};

// =====================================================================================================================
// log_weight (doğrudan)
// =====================================================================================================================

const weightInput = object({
  date: dateKey({ description: "Tartılan gün (YYYY-MM-DD)." }),
  weight_kg: number({ min: 20, max: 400, decimals: 1, description: "Kilo, kg (0,1 hassasiyetinde)." }),
});
type WeightParams = { date: TaskDateKey; weight_kg: number };
type WeightArgs = { date: TaskDateKey; weightKg: number };
const weightArgs = object({ date: dateKey(), weightKg: number({ min: 20, max: 400, decimals: 1 }) });
const weightUndo = object({
  date: dateKey(),
  previousKg: nullable(number({ min: 20, max: 400, decimals: 1 })),
  appliedKg: number({ min: 20, max: 400, decimals: 1 }),
});

async function upsertWeight(ctx: ToolCallContext, date: TaskDateKey, weightKg: number) {
  return ctx.db.rpc("upsert_weight_log", { p_logged_on: date, p_weight_kg: weightKg }).abortSignal(ctx.signal);
}

async function deleteWeight(ctx: ToolCallContext, date: TaskDateKey) {
  return ctx.db.rpc("delete_weight_log", { p_logged_on: date }).abortSignal(ctx.signal);
}

const logWeight: WriteToolDefinition<WeightParams, WeightArgs> = {
  name: "log_weight",
  version: 1,
  kind: "write",
  risk: "direct",
  domain: "nutrition",
  effect: "internal",
  strict: true,
  description:
    "Bir günün kilosunu kaydeder; o güne kayıtlı kilo varsa yenisiyle değiştirir (hemen uygulanır, geri alınınca önceki değer döner). Kullanıcı tartıldığını ya da kilosunu söylediğinde kullan.",
  inputSchema: weightInput.schema,
  validate: (raw) => weightInput.parse(raw),
  async prepare(params, ctx) {
    const date = checkNutritionDate(params.date, ctx.now);
    if (!date.ok) return date;
    const current = await readWeight(ctx, params.date);
    if (!current.ok) return current;
    if (current.value !== null && sameKg(current.value, params.weight_kg)) {
      return noop(`Bu günün kilosu zaten ${kgText(current.value)}; değişiklik yapılmadı.`);
    }

    const diff: ActionDiffRow[] | undefined =
      current.value !== null ? [{ label: "Kilo", before: kgText(current.value), after: kgText(params.weight_kg) }] : undefined;
    return ok({
      args: { date: params.date, weightKg: params.weight_kg },
      preview: {
        title: `Kilo kaydet: ${kgText(params.weight_kg)}`,
        lines: [dayLabel(params.date, ctx.now)],
        ...(diff ? { diff } : {}),
        warnings: [],
        undoable: true,
      },
    });
  },
  parseArgs: (stored) => weightArgs.parse(stored),
  async execute(args, ctx) {
    // Önceki değer yazmadan hemen önce okunur (onaylı yolda kart hazırlandıktan sonra değişmiş olabilir).
    const previous = await readWeight(ctx, args.date);
    if (!previous.ok) return previous;

    const { data, error } = await upsertWeight(ctx, args.date, args.weightKg);
    if (error) return dbFailure("upsert_weight_log", error, { invalid: "Kilo ya da tarih geçersiz; kayıt yapılmadı.", fallback: "Kilo kaydedilemedi." });

    const savedKg = isRecord(data) ? toNumber(data.weight_kg) : null;
    const applied = round(savedKg ?? args.weightKg, 1);
    return ok({
      modelResult: {
        id: aliasFor(ctx.turn.refs, "weight_log", args.date),
        date: args.date,
        weight_kg: applied,
        ...(previous.value !== null ? { previous_kg: previous.value } : {}),
      },
      undo: { date: args.date, previousKg: previous.value, appliedKg: applied },
    });
  },
  async undo(payload, ctx) {
    const parsed = weightUndo.parse(payload);
    if (!parsed.ok) return fail("invalid_undo", INVALID_UNDO);
    const { date, previousKg, appliedKg } = parsed.value;

    const current = await readWeight(ctx, date);
    if (!current.ok) return current;

    // Yarıda kalmış bir geri alma sonrası yeniden deneme: istenen durum zaten oluşmuş.
    if (current.value === null && previousKg === null) return ok(null);
    if (current.value !== null && previousKg !== null && sameKg(current.value, previousKg) && !sameKg(previousKg, appliedKg)) {
      return ok(null);
    }
    if (current.value === null || !sameKg(current.value, appliedKg)) {
      return fail(TOOL_ERROR.staleRecord, "Kilo kaydı bu arada değişti; geri alınmadı.");
    }

    if (previousKg === null) {
      const { error } = await deleteWeight(ctx, date);
      if (error && error.code !== "P0002") return dbFailure("delete_weight_log", error, { fallback: "Kilo kaydı geri alınamadı." });
      return ok(null);
    }
    const { error } = await upsertWeight(ctx, date, previousKg);
    if (error) return dbFailure("upsert_weight_log", error, { fallback: "Kilo kaydı geri alınamadı." });
    return ok(null);
  },
};

// =====================================================================================================================
// add_meal (doğrudan; değerleri beslenme ekranının hesaplayıcısı bulur)
// =====================================================================================================================

const addMealInput = object({
  date: dateKey({ description: "Öğünün yendiği gün (YYYY-MM-DD)." }),
  text: string({
    max: MAX_MEAL_TEXT_LENGTH,
    multiline: true,
    description:
      "Kullanıcının yediklerini anlattığı metin; kendi sözleri ve miktarlarıyla (ör. 'öğlen 1 tabak tavuklu pilav ve 1 ayran'). Kalori ya da makro yazma; değerleri hesaplayıcı bulur.",
  }),
  meal: optional(
    enumOf(NUTRITION_MEALS, {
      description:
        "Öğün: breakfast (kahvaltı), lunch (öğle), dinner (akşam), snack (ara öğün). Yalnız kullanıcı öğünü açıkça söylediyse ver; söylemediyse boş bırak, hesaplayıcı metne ve saate göre seçer.",
    }),
  ),
});
type AddMealParams = { date: TaskDateKey; text: string; meal?: NutritionMeal };
type AddMealArgs = { date: TaskDateKey; text: string; meal?: NutritionMeal };
const addMealArgs = object({
  date: dateKey(),
  text: string({ max: MAX_MEAL_TEXT_LENGTH, multiline: true }),
  meal: optional(enumOf(NUTRITION_MEALS)),
});
/** Geri alma yükü yalnız kimlik listesidir (30 kalemde bile küçük); "sonradan değişti" `updated_at` ile anlaşılır. */
const addMealUndo = object({ ids: arrayOf(uuid(), { min: 1, max: 30 }) });

/** Hesaplayıcı bağımlılıkları (testte sahte istemci verilir). Varsayılan: route'la aynı anahtar, istemci ve model. */
export type MealEstimatorConfig = {
  apiKey: () => string | undefined;
  createClient: (apiKey: string) => NutritionClient;
  model: () => string;
};

const DEFAULT_ESTIMATOR: MealEstimatorConfig = {
  apiKey: () => process.env.ANTHROPIC_API_KEY?.trim() || undefined,
  createClient: (apiKey) => createClaudeClient(apiKey),
  model: () => getNutritionModel(),
};

const withNote = (message: string, notes: string | null) => (notes ? `${message} Hesaplayıcının notu: ${clip(notes, 200)}` : message);

function mealLine(meal: NutritionMeal | undefined, date: TaskDateKey, now: Date) {
  return meal ? `${MEAL_LABELS[meal]} · ${dayLabel(date, now)}` : `${dayLabel(date, now)} · öğün metne ve saate göre seçilir`;
}

/** Kartta en fazla bu kadar kalem satırı (omurga 8 satır gösterir: kalemler + "ve N kalem daha" + toplam). */
const CARD_ITEM_LINES = 6;

/**
 * Uygulanan öğünün kart özeti: hangi öğün(ler)e eklendi, kalem başına kalori ve protein, birden çok kalemde toplam.
 * Metin kullanıcının kendi verisidir (yediklerinden hesaplanan kalemler); harici içerik yok.
 */
function mealResultCard(
  items: readonly { meal: NutritionMeal; name: string; kcal: number; protein_g: number }[],
  date: TaskDateKey,
  now: Date,
): ActionResultCard {
  const meals = NUTRITION_MEALS.filter((meal) => items.some((item) => item.meal === meal)).map((meal) => MEAL_LABELS[meal]);
  const day = date === getIstanbulDateKey(now) ? "" : ` · ${dayLabel(date, now)}`;
  const shown = items.length <= CARD_ITEM_LINES + 1 ? items : items.slice(0, CARD_ITEM_LINES);
  const rest = items.length - shown.length;
  const kcal = items.reduce((total, item) => total + item.kcal, 0);
  const protein = round(items.reduce((total, item) => total + item.protein_g, 0), 1);

  return {
    title: `Öğün eklendi: ${meals.join(", ") || "Öğün"}${day}`,
    lines: [
      ...shown.map(entrySummary),
      ...(rest > 0 ? [`ve ${rest} kalem daha`] : []),
      ...(items.length > 1 ? [`Toplam: ${kcalText(kcal)} · ${formatNumber(protein)} g protein`] : []),
    ],
  };
}

function createAddMeal(estimator: MealEstimatorConfig, timeoutMs: number): WriteToolDefinition<AddMealParams, AddMealArgs> {
  return {
    name: "add_meal",
    version: 1,
    kind: "write",
    risk: "direct",
    domain: "nutrition",
    effect: "internal",
    strict: true,
    timeoutMs,
    description:
      "Kullanıcının yediklerini öğün kalemleri olarak kaydeder (hemen uygulanır, kullanıcı geri alabilir). Kalori ve makroları SEN TAHMİN ETME: kullanıcının anlattığını text'e yaz; değerleri beslenme ekranındaki öğün hesaplayıcısı bulur ve kalemler öyle kaydedilir. Bir seferde yenenlerin hepsini tek çağrıda ver; aynı yemeği iki kez çağırma. Sonuçtaki kalemleri ve kaloriyi kullanıcıya bildir ('estimated' kalemin değeri tahminidir). Metinde yiyecek bulunamazsa kayıt yapılmaz. Su için log_water kullan.",
    inputSchema: addMealInput.schema,
    validate: (raw) => addMealInput.parse(raw),
    async prepare(params, ctx) {
      const date = checkNutritionDate(params.date, ctx.now);
      if (!date.ok) return date;
      // Kart hesaplamadan önce hazırlanır: değerler henüz bilinmez, kullanıcının tarifi gösterilir.
      const shown = params.text.replace(/\s+/g, " ").trim();
      return ok({
        args: { date: params.date, text: params.text, ...(params.meal ? { meal: params.meal } : {}) },
        preview: {
          title: `Öğün ekle: ${clip(shown, 80)}`,
          lines: [mealLine(params.meal, params.date, ctx.now), "Kalori ve makrolar beslenme hesaplayıcısıyla bulunur."],
          warnings: [],
          undoable: true,
        },
      });
    },
    parseArgs: (stored) => addMealArgs.parse(stored) as Result<AddMealArgs>,
    async execute(args, ctx) {
      const startedAt = Date.now();
      const model = estimator.model();
      // Maliyet/gözlem satırı: `/api/nutrition/parse`'ın `nutrition_parse` deseni; metin, bağlam ve kalemler yazılmaz.
      const writeLog = (fields: Omit<Parameters<typeof createAIChatLog>[0], "supabase" | "userId" | "route" | "routeType" | "promptVersion" | "latencyMs">) =>
        createAIChatLog({
          supabase: ctx.db,
          userId: ctx.userId,
          route: ADD_MEAL_LOG_ROUTE,
          routeType: "nutrition_parse",
          promptVersion: NUTRITION_MEAL_PROMPT_VERSION,
          latencyMs: Math.max(0, Date.now() - startedAt),
          ...fields,
        });

      const apiKey = estimator.apiKey();
      if (!apiKey) {
        console.error("[ai-tools] add_meal.missing_provider_config");
        await writeLog({ model, success: false, errorType: "missing_provider_config", errorMessage: "AI provider is not configured." });
        return fail("meal_estimator_unavailable", "Öğün hesaplayıcı şu an kullanılamıyor; öğün eklenmedi.");
      }

      let estimate: MealEstimate;
      try {
        estimate = await estimateMeal({
          supabase: ctx.db,
          userId: ctx.userId,
          client: estimator.createClient(apiKey),
          model,
          text: args.text,
          day: args.date,
          now: ctx.now,
          signal: ctx.signal,
          onPortionError: (error) => logDbProblem("add_meal.portion_history_read", error as DbError),
        });
      } catch (error) {
        if (ctx.signal.aborted) {
          await writeLog({ model, success: false, errorType: "tool_timeout", errorMessage: "Meal estimate aborted by tool timeout." });
          return fail(TOOL_ERROR.timeout, "Öğün zamanında hesaplanamadı; öğün eklenmedi.");
        }
        const failure = describeProviderError(error);
        console.error(`[ai-tools] add_meal.${failure.errorType}`, failure.status ?? "");
        await writeLog({ model, success: false, errorType: failure.errorType, errorMessage: failure.errorMessage });
        return fail("meal_estimate_failed", "Öğün değerleri şu an hesaplanamadı; öğün eklenmedi. Biraz sonra tekrar denenebilir.");
      }

      if (estimate.status === "context_failed") {
        if (ctx.signal.aborted) {
          await writeLog({ success: false, errorType: "tool_timeout", errorMessage: "Meal estimate aborted by tool timeout." });
          return fail(TOOL_ERROR.timeout, "Öğün zamanında hesaplanamadı; öğün eklenmedi.");
        }
        logDbProblem("add_meal.context_read", estimate.error as DbError);
        await writeLog({ success: false, errorType: "nutrition_context_read_failed", errorMessage: "Nutrition context read failed." });
        return fail("nutrition_db_failed", "Beslenme verileri okunamadı; öğün eklenmedi.");
      }

      if (estimate.status === "failed") {
        const failure = describeNutritionFailure(estimate.outcome);
        await writeLog({
          model: estimate.outcome.model,
          ...estimate.outcome.tokenUsage,
          success: false,
          errorType: failure.errorType,
          errorMessage: failure.errorMessage,
        });
        return fail(estimate.outcome.status === "refusal" ? "meal_estimate_refused" : "meal_estimate_failed", `${failure.userMessage} Öğün eklenmedi.`);
      }

      const { outcome, result } = estimate;
      const logSuccess = () => writeLog({ model: outcome.model, ...outcome.tokenUsage, success: true });

      if (result.items.length === 0) {
        await logSuccess();
        return fail("no_food_found", withNote("Metinde yiyecek ya da içecek bulunamadı; öğün eklenmedi.", result.notes));
      }

      // Ekranın onay kartı dönüşümü: kullanıcı hiçbir şeyi değiştirmeden "Ekle"ye bastığında yazılanın aynısı.
      const composed = result.items.map((item, index) => fromParsedItem(item, `ai-${index}`));
      const validation = validateCompose(composed);
      if (!validation.ok) {
        await logSuccess();
        return fail("invalid_meal_values", `${validation.error} Öğün eklenmedi.`);
      }
      const slot = args.meal ?? composed[0].meal ?? "snack";
      const entries = toComposeEntries(composed, slot, args.meal !== undefined);

      // Zaman aşımı hesaplama sırasında dolduysa yazma yapılmaz (yürütücü sonucu zaten "bilinmiyor" diye bildirdi).
      if (ctx.signal.aborted) {
        await logSuccess();
        return fail(TOOL_ERROR.timeout, "Öğün zamanında hesaplanamadı; öğün eklenmedi.");
      }

      const rawInput = args.text.trim().slice(0, MAX_MEAL_TEXT_LENGTH) || null;
      const [written] = await Promise.all([insertMealEntries(ctx, args.date, entries, rawInput), logSuccess()]);
      if (written.error) {
        return dbFailure("add_meal_entries", written.error, { invalid: "Hesaplanan kalemler kaydedilemedi (geçersiz değer ya da tarih).", fallback: "Öğün kaydedilemedi." });
      }

      const rows = written.data.flatMap((row) => {
        const record = toMealEntryRecord(row);
        return record ? [record] : [];
      });
      const added = rows.map((row, index) => ({
        ...entryForModel(ctx, row.id, row.snapshot),
        ...(composed[index]?.estimated ? { estimated: true } : {}),
      }));
      const sum = (field: "kcal" | "protein_g" | "carbs_g" | "fat_g") => round(rows.reduce((total, row) => total + row.snapshot[field], 0), 1);
      const modelResult = {
        date: args.date,
        added,
        total: { kcal: sum("kcal"), protein_g: sum("protein_g"), carbs_g: sum("carbs_g"), fat_g: sum("fat_g") },
        ...(result.notes ? { notes: clip(result.notes, 300) } : {}),
      };
      const readable = rows.length === entries.length;
      // Kartta yazılanın aynısı: DB'nin döndürdüğü satırlar; okunamadıysa yazılan kalemler.
      const card = mealResultCard(
        readable
          ? rows.map((row) => row.snapshot)
          : entries.map((entry) => ({ meal: entry.meal, name: entry.name, kcal: entry.kcal, protein_g: entry.protein_g ?? 0 })),
        args.date,
        ctx.now,
      );

      // Kimlikler dönmediyse (beklenmez) yazma yine olmuştur; eylem geri alınamaz olarak kaydedilir.
      if (!readable) {
        logDbProblem("add_meal_entries_unreadable_rows", null);
        return ok<ExecuteOutcome>({ modelResult: { ...modelResult, added_count: entries.length }, card });
      }
      return ok<ExecuteOutcome>({ modelResult, undo: { ids: rows.map((row) => row.id) }, card });
    },
    async undo(payload, ctx) {
      const parsed = addMealUndo.parse(payload);
      if (!parsed.ok) return fail("invalid_undo", INVALID_UNDO);

      const { data, error } = await ctx.db
        .from("meal_entries")
        .select("id, created_at, updated_at")
        .eq("user_id", ctx.userId)
        .in("id", parsed.value.ids)
        .abortSignal(ctx.signal);
      if (error) return dbFailure("add_meal.undo_read", error, { fallback: "Öğün kalemleri okunamadı; geri alınmadı." });

      const rows = (Array.isArray(data) ? data : []).filter((row): row is { id: string; created_at: string; updated_at: string } =>
        isRecord(row) && typeof row.id === "string",
      );
      // Eklendikten sonra düzenlenen kalem (updated_at ≠ created_at) varsa hiçbiri silinmez. Zaten silinmiş kalem atlanır.
      if (rows.some((row) => row.updated_at !== row.created_at)) {
        return fail(TOOL_ERROR.staleRecord, "Eklenen kalemlerden biri sonradan değişti; geri alınmadı.");
      }

      const results = await Promise.all(
        rows.map((row) => ctx.db.rpc("delete_meal_entry", { p_entry_id: row.id }).abortSignal(ctx.signal)),
      );
      const failed = results.find((result) => result.error && result.error.code !== "P0002");
      if (failed) return dbFailure("add_meal.undo_delete", failed.error, { fallback: "Öğün kalemleri geri alınamadı." });
      return ok(null);
    },
  };
}

// =====================================================================================================================
// update_meal_entry (doğrudan; strict değil)
// =====================================================================================================================

const updateFields = {
  name: optional(string({ max: MEAL_ITEM_LIMITS.nameLength, description: "Yeni ad." })),
  meal: optional(enumOf(NUTRITION_MEALS, { description: "Yeni öğün: breakfast, lunch, dinner, snack." })),
  date: optional(dateKey({ description: "Kalemi başka bir güne taşı (YYYY-MM-DD)." })),
  quantity: optional(number({ min: 0.01, max: MEAL_ITEM_LIMITS.maxQuantity, decimals: 2, description: "Yeni miktar (unit ile, ör. 2 adet)." })),
  unit: optional(string({ max: MEAL_ITEM_LIMITS.unitLength, description: "Miktarın birimi (adet, dilim, kase, g, ml…)." })),
  grams: optional(number({ min: 0.1, max: MEAL_ITEM_LIMITS.maxGrams, decimals: 1, description: "Yeni toplam gram (içecekte ml)." })),
  kcal: optional(integer({ min: 0, max: MEAL_ITEM_LIMITS.maxKcal, description: "Yeni toplam kalori (yalnız kullanıcı söylediyse)." })),
  protein_g: optional(number({ min: 0, max: MEAL_ITEM_LIMITS.maxMacroGrams, decimals: 1, description: "Yeni toplam protein, g." })),
  carbs_g: optional(number({ min: 0, max: MEAL_ITEM_LIMITS.maxMacroGrams, decimals: 1, description: "Yeni toplam karbonhidrat, g." })),
  fat_g: optional(number({ min: 0, max: MEAL_ITEM_LIMITS.maxMacroGrams, decimals: 1, description: "Yeni toplam yağ, g." })),
};
const updateInput = object({
  entry: ref("meal_entry", { description: "Düzeltilecek öğün kaleminin takma kimliği (m1); önce get_nutrition_day ile al." }),
  ...updateFields,
});
type UpdateParams = {
  entry: string;
  name?: string;
  meal?: NutritionMeal;
  date?: TaskDateKey;
  quantity?: number;
  unit?: string;
  grams?: number;
  kcal?: number;
  protein_g?: number;
  carbs_g?: number;
  fat_g?: number;
};
const UPDATE_FIELD_NAMES = Object.keys(updateFields) as (keyof typeof updateFields)[];

const snapshotValidator = object({
  eaten_on: dateKey(),
  meal: enumOf(NUTRITION_MEALS, { caseSensitive: true }),
  name: string({ max: MEAL_ITEM_LIMITS.nameLength }),
  quantity: nullable(number({ min: 0, max: MEAL_ITEM_LIMITS.maxQuantity, decimals: 2 })),
  unit: nullable(string({ max: MEAL_ITEM_LIMITS.unitLength })),
  grams: nullable(number({ min: 0, max: MEAL_ITEM_LIMITS.maxGrams, decimals: 1 })),
  kcal: integer({ min: 0, max: MEAL_ITEM_LIMITS.maxKcal }),
  protein_g: number({ min: 0, max: MEAL_ITEM_LIMITS.maxMacroGrams, decimals: 1 }),
  carbs_g: number({ min: 0, max: MEAL_ITEM_LIMITS.maxMacroGrams, decimals: 1 }),
  fat_g: number({ min: 0, max: MEAL_ITEM_LIMITS.maxMacroGrams, decimals: 1 }),
});
type UpdateArgs = { entryId: string; base: MealSnapshot; next: MealSnapshot };
const updateArgs = object({ entryId: uuid(), base: snapshotValidator, next: snapshotValidator });
const updateUndo = object({ entryId: uuid(), before: snapshotValidator, after: snapshotValidator });

/** Ekranın düzenleme formundaki sayı metni ("12,5"). */
const draftNumber = (value: number) => String(value).replace(".", ",");

/**
 * Değişiklikleri ekranın düzenleme kuralıyla uygular (`editMealDraft`): gram ya da miktar değişince ayrıca verilmeyen
 * kalori ve makrolar kayıttaki orana göre ölçeklenir; açıkça verilen değer her zaman kazanır. Sonuç ekranın formuyla
 * aynı doğrulamadan geçer.
 */
function applyMealEdits(record: MealEntryRecord, params: UpdateParams): Result<MealSnapshot> {
  let edit = startMealDraftEdit(entryToMealDraft(record.row));
  const set = <K extends keyof MealDraft>(key: K, value: MealDraft[K]) => {
    edit = editMealDraft(edit, key, value);
  };

  if (params.name !== undefined) set("name", params.name);
  if (params.meal !== undefined) set("meal", params.meal);
  if (params.unit !== undefined) set("unit", params.unit);
  if (params.quantity !== undefined) set("quantity", draftNumber(params.quantity));
  if (params.grams !== undefined) set("grams", draftNumber(params.grams));
  for (const field of ["kcal", "protein_g", "carbs_g", "fat_g"] as const) {
    const value = params[field];
    if (value !== undefined) set(field, draftNumber(value));
  }

  const validated = validateMealDraft(edit.draft);
  if (!validated.ok) return invalidInput(undefined, validated.error);
  const values = validated.value;
  return ok({
    eaten_on: params.date ?? record.snapshot.eaten_on,
    meal: values.meal,
    name: values.name,
    quantity: values.quantity,
    unit: values.unit,
    grams: values.grams,
    kcal: Math.round(values.kcal),
    protein_g: round(values.protein_g, 1),
    carbs_g: round(values.carbs_g, 1),
    fat_g: round(values.fat_g, 1),
  });
}

function snapshotDiff(before: MealSnapshot, after: MealSnapshot, now: Date): ActionDiffRow[] {
  const rows: ActionDiffRow[] = [];
  const add = (label: string, a: string, b: string) => {
    if (a !== b) rows.push({ label, before: a, after: b });
  };
  add("Ad", before.name, after.name);
  add("Öğün", MEAL_LABELS[before.meal], MEAL_LABELS[after.meal]);
  add("Gün", dayLabel(before.eaten_on, now), dayLabel(after.eaten_on, now));
  add("Miktar", amountText(before), amountText(after));
  add("Kalori", kcalText(before.kcal), kcalText(after.kcal));
  add("Makrolar", macroText(before), macroText(after));
  return rows;
}

const updateMealEntry: WriteToolDefinition<UpdateParams, UpdateArgs> = {
  name: "update_meal_entry",
  version: 1,
  kind: "write",
  risk: "direct",
  domain: "nutrition",
  effect: "internal",
  description:
    "Kayıtlı bir öğün kalemini düzeltir (hemen uygulanır, kullanıcı geri alabilir). Önce get_nutrition_day ile kalemin kimliğini (m1) al ve yalnız değişen alanları ver. Gram ya da miktar değişince, verilmeyen kalori ve makrolar beslenme ekranındaki gibi kaydın kendi oranına göre ölçeklenir; kullanıcı yeni kaloriyi ya da makroyu açıkça söylemedikçe kcal/makro uydurma. Kalemi bambaşka bir yemekle değiştirmek için add_meal ile yenisini ekleyip eskisini delete_nutrition_record ile sil.",
  inputSchema: updateInput.schema,
  validate(raw) {
    const parsed = updateInput.parse(raw);
    if (!parsed.ok) return parsed;
    if (!UPDATE_FIELD_NAMES.some((field) => parsed.value[field] !== undefined)) {
      return invalidInput(undefined, "değiştirilecek en az bir alan ver (name, meal, date, quantity, unit, grams, kcal, protein_g, carbs_g, fat_g).");
    }
    return ok(parsed.value as UpdateParams);
  },
  async prepare(params, ctx) {
    const id = resolveRef(ctx.turn.refs, "meal_entry", params.entry);
    if (!id.ok) return id;
    if (params.date !== undefined) {
      const date = checkNutritionDate(params.date, ctx.now);
      if (!date.ok) return date;
    }

    const record = await readMealEntry(ctx, id.value);
    if (!record.ok) return record;
    if (!record.value) return fail(TOOL_ERROR.notFound, MEAL_ENTRY_GONE);

    const next = applyMealEdits(record.value, params);
    if (!next.ok) return next;
    const base = record.value.snapshot;
    if (sameSnapshot(base, next.value)) return noop("Kalem zaten bu değerlerde; değişiklik yapılmadı.");

    return ok({
      args: { entryId: id.value, base, next: next.value },
      preview: {
        title: `Kalemi düzenle: ${clip(base.name, RESULT_NAME_LENGTH)}`,
        lines: [`${MEAL_LABELS[next.value.meal]} · ${dayLabel(next.value.eaten_on, ctx.now)}`],
        diff: snapshotDiff(base, next.value, ctx.now),
        warnings: [],
        undoable: true,
      },
    });
  },
  parseArgs: (stored) => updateArgs.parse(stored) as Result<UpdateArgs>,
  async execute(args, ctx) {
    const record = await readMealEntry(ctx, args.entryId);
    if (!record.ok) return record;
    if (!record.value) return fail(TOOL_ERROR.notFound, MEAL_ENTRY_GONE);
    // Onaylı yolda kart hazırlandıktan sonra kalem değiştiyse kartta gösterilen değişiklik uygulanmaz.
    if (!sameSnapshot(record.value.snapshot, args.base)) {
      return fail(TOOL_ERROR.staleRecord, "Kalem bu arada değişti; düzenleme yapılmadı.");
    }

    const { data, error } = await writeMealSnapshot(ctx, args.entryId, args.next);
    if (error) return dbFailure("update_meal_entry", error, { invalid: "Yeni değerlerden biri geçersiz; düzenleme yapılmadı.", notFound: MEAL_ENTRY_GONE, fallback: "Kalem güncellenemedi." });

    const after = toSnapshot(data) ?? args.next;
    return ok({
      modelResult: { updated: entryForModel(ctx, args.entryId, after), date: after.eaten_on },
      undo: { entryId: args.entryId, before: args.base, after },
    });
  },
  async undo(payload, ctx) {
    const parsed = updateUndo.parse(payload);
    if (!parsed.ok) return fail("invalid_undo", INVALID_UNDO);
    const { entryId, before, after } = parsed.value as { entryId: string; before: MealSnapshot; after: MealSnapshot };

    const record = await readMealEntry(ctx, entryId);
    if (!record.ok) return record;
    if (!record.value) return fail(TOOL_ERROR.notFound, "Kalem bu arada silinmiş; geri alınmadı.");
    if (sameSnapshot(record.value.snapshot, before)) return ok(null);
    if (!sameSnapshot(record.value.snapshot, after)) {
      return fail(TOOL_ERROR.staleRecord, "Kalem sonradan değişti; geri alınmadı.");
    }

    const { error } = await writeMealSnapshot(ctx, entryId, before);
    if (error) return dbFailure("update_meal_entry_undo", error, { notFound: "Kalem bu arada silinmiş; geri alınmadı.", fallback: "Düzenleme geri alınamadı." });
    return ok(null);
  },
};

// =====================================================================================================================
// delete_nutrition_record (onaylı)
// =====================================================================================================================

const DELETABLE_KINDS = ["meal_entry", "water_log", "weight_log"] as const satisfies readonly RefKind[];
type DeletableKind = (typeof DELETABLE_KINDS)[number];

/** Öğün kalemi (m1), su kaydı (w1) ya da kilo kaydı (k1) takma kimliği. */
const nutritionRecordRef: Validator<string> = {
  schema: {
    type: "string",
    pattern: "^[mwk][1-9][0-9]*$",
    description: "Silinecek kaydın takma kimliği: öğün kalemi (m1), su kaydı (w1) ya da kilo kaydı (k1). Önce get_nutrition_day ile al.",
  },
  optional: false,
  nullable: false,
  parse(value, path = "") {
    if (typeof value === "string" && DELETABLE_KINDS.some((kind) => isRefAliasOf(kind, value))) return ok(normalizeRefAlias(value));
    return invalidInput(path, "m1, w1 ya da k1 gibi bir beslenme kaydı takma kimliği olmalı.");
  },
};

const deleteInput = object({ record: nutritionRecordRef });
type DeleteParams = { record: string };

type DeleteArgs =
  | { kind: "meal_entry"; entryId: string; snapshot: MealSnapshot }
  | { kind: "water_log"; logId: string; date: TaskDateKey; amountMl: number }
  | { kind: "weight_log"; date: TaskDateKey; weightKg: number };

const deleteMealArgs = object({ kind: enumOf(["meal_entry"], { caseSensitive: true }), entryId: uuid(), snapshot: snapshotValidator });
const deleteWaterArgs = object({
  kind: enumOf(["water_log"], { caseSensitive: true }),
  logId: uuid(),
  date: dateKey(),
  amountMl: integer({ min: 1, max: 5000 }),
});
const deleteWeightArgs = object({
  kind: enumOf(["weight_log"], { caseSensitive: true }),
  date: dateKey(),
  weightKg: number({ min: 20, max: 400, decimals: 1 }),
});

function parseDeleteArgs(stored: unknown): Result<DeleteArgs> {
  const kind = isRecord(stored) ? stored.kind : null;
  if (kind === "meal_entry") return deleteMealArgs.parse(stored) as Result<DeleteArgs>;
  if (kind === "water_log") return deleteWaterArgs.parse(stored) as Result<DeleteArgs>;
  if (kind === "weight_log") return deleteWeightArgs.parse(stored) as Result<DeleteArgs>;
  return invalidInput("kind", "bilinmeyen kayıt türü.");
}

/** Silinen öğün kaleminin "Geri al"ı için tam görüntü (kütüphane bağı, kaynak ve ham girdi dahil; kimlik yenilenir). */
const restoreMealUndo = object({
  kind: enumOf(["meal_entry"], { caseSensitive: true }),
  snapshot: snapshotValidator,
  foodId: nullable(uuid()),
  source: enumOf(MEAL_ENTRY_SOURCES, { caseSensitive: true }),
  rawInput: nullable(string({ max: MAX_MEAL_TEXT_LENGTH, multiline: true })),
});
const restoreWaterUndo = object({ kind: enumOf(["water_log"], { caseSensitive: true }), date: dateKey(), amountMl: integer({ min: 1, max: 5000 }) });
const restoreWeightUndo = object({
  kind: enumOf(["weight_log"], { caseSensitive: true }),
  date: dateKey(),
  weightKg: number({ min: 20, max: 400, decimals: 1 }),
});

async function readWaterLog(ctx: ToolCallContext, id: string): Promise<Result<{ date: TaskDateKey; amountMl: number } | null>> {
  const { data, error } = await ctx.db
    .from("water_logs")
    .select("id, logged_on, amount_ml")
    .eq("user_id", ctx.userId)
    .eq("id", id)
    .abortSignal(ctx.signal)
    .maybeSingle();
  if (error) return dbFailure("water_read", error, { fallback: "Su kaydı okunamadı." });
  if (data === null) return ok(null);
  const amount = toNumber(data.amount_ml);
  if (typeof data.logged_on !== "string" || amount === null) return fail("nutrition_db_failed", "Su kaydı okunamadı.");
  return ok({ date: data.logged_on.slice(0, 10) as TaskDateKey, amountMl: amount });
}

const deleteNutritionRecord: WriteToolDefinition<DeleteParams, DeleteArgs> = {
  name: "delete_nutrition_record",
  version: 1,
  kind: "write",
  risk: "approval",
  domain: "nutrition",
  effect: "internal",
  description:
    "Tek bir beslenme kaydını siler: öğün kalemi (m1), su kaydı (w1) ya da günün kilosu (k1). Önce get_nutrition_day ile kimliği al. Silme kullanıcıya onay kartı olarak gösterilir; kullanıcı onaylamadan silinmiş sayılmaz. Her çağrı tek kayıt siler.",
  inputSchema: deleteInput.schema,
  validate: (raw) => deleteInput.parse(raw),
  async prepare(params, ctx) {
    const target = lookupRef(ctx.turn.refs, params.record);
    if (!target || !(DELETABLE_KINDS as readonly string[]).includes(target.kind)) {
      return fail(TOOL_ERROR.unknownRef, `${params.record} bu konuşmada tanımlı değil; önce get_nutrition_day ile günün kayıtlarını listele.`);
    }
    const kind = target.kind as DeletableKind;

    if (kind === "meal_entry") {
      const record = await readMealEntry(ctx, target.id);
      if (!record.ok) return record;
      if (!record.value) return fail(TOOL_ERROR.notFound, MEAL_ENTRY_GONE);
      const snapshot = record.value.snapshot;
      const preview: ActionPreview = {
        title: `Sil: ${entrySummary(snapshot)}`,
        lines: [`${MEAL_LABELS[snapshot.meal]} · ${dayLabel(snapshot.eaten_on, ctx.now)}`, macroText(snapshot)],
        warnings: [],
        undoable: true,
      };
      return ok({ args: { kind, entryId: target.id, snapshot }, preview });
    }

    if (kind === "water_log") {
      const log = await readWaterLog(ctx, target.id);
      if (!log.ok) return log;
      if (!log.value) return fail(TOOL_ERROR.notFound, "Su kaydı bulunamadı; silinmiş olabilir.");
      return ok({
        args: { kind, logId: target.id, date: log.value.date, amountMl: log.value.amountMl },
        preview: { title: `Su kaydını sil: ${mlText(log.value.amountMl)}`, lines: [dayLabel(log.value.date, ctx.now)], warnings: [], undoable: true },
      });
    }

    const date = target.id as TaskDateKey;
    const weight = await readWeight(ctx, date);
    if (!weight.ok) return weight;
    if (weight.value === null) return fail(TOOL_ERROR.notFound, "Bu güne kayıtlı kilo yok.");
    return ok({
      args: { kind, date, weightKg: weight.value },
      preview: { title: `Kilo kaydını sil: ${kgText(weight.value)}`, lines: [dayLabel(date, ctx.now)], warnings: [], undoable: true },
    });
  },
  parseArgs: parseDeleteArgs,
  async execute(args, ctx) {
    if (args.kind === "meal_entry") {
      const record = await readMealEntry(ctx, args.entryId);
      if (!record.ok) return record;
      if (!record.value) return fail(TOOL_ERROR.notFound, "Kalem zaten silinmiş.");
      if (!sameSnapshot(record.value.snapshot, args.snapshot)) {
        return fail(TOOL_ERROR.staleRecord, "Kalem kart hazırlandıktan sonra değişti; silinmedi.");
      }
      const { error } = await ctx.db.rpc("delete_meal_entry", { p_entry_id: args.entryId }).abortSignal(ctx.signal);
      if (error) return dbFailure("delete_meal_entry", error, { notFound: "Kalem zaten silinmiş.", fallback: "Kalem silinemedi." });
      return ok({
        modelResult: { deleted: { kind: "meal_entry", name: clip(args.snapshot.name, RESULT_NAME_LENGTH), kcal: args.snapshot.kcal, date: args.snapshot.eaten_on } },
        undo: {
          kind: "meal_entry",
          snapshot: args.snapshot,
          foodId: record.value.foodId,
          source: record.value.source,
          rawInput: record.value.rawInput ? record.value.rawInput.slice(0, MAX_MEAL_TEXT_LENGTH) : null,
        },
      });
    }

    if (args.kind === "water_log") {
      const { error } = await ctx.db.rpc("delete_water_log", { p_log_id: args.logId }).abortSignal(ctx.signal);
      if (error) return dbFailure("delete_water_log", error, { notFound: "Su kaydı zaten silinmiş.", fallback: "Su kaydı silinemedi." });
      return ok({
        modelResult: { deleted: { kind: "water_log", ml: args.amountMl, date: args.date } },
        undo: { kind: "water_log", date: args.date, amountMl: args.amountMl },
      });
    }

    const current = await readWeight(ctx, args.date);
    if (!current.ok) return current;
    if (current.value === null) return fail(TOOL_ERROR.notFound, "Kilo kaydı zaten silinmiş.");
    if (!sameKg(current.value, args.weightKg)) return fail(TOOL_ERROR.staleRecord, "Kilo kart hazırlandıktan sonra değişti; silinmedi.");
    const { error } = await deleteWeight(ctx, args.date);
    if (error) return dbFailure("delete_weight_log", error, { notFound: "Kilo kaydı zaten silinmiş.", fallback: "Kilo kaydı silinemedi." });
    return ok({
      modelResult: { deleted: { kind: "weight_log", kg: args.weightKg, date: args.date } },
      undo: { kind: "weight_log", date: args.date, weightKg: args.weightKg },
    });
  },
  async undo(payload, ctx) {
    const kind = isRecord(payload) ? payload.kind : null;

    if (kind === "meal_entry") {
      const parsed = restoreMealUndo.parse(payload);
      if (!parsed.ok) return fail("invalid_undo", INVALID_UNDO);
      const { snapshot, foodId, source, rawInput } = parsed.value as {
        snapshot: MealSnapshot;
        foodId: string | null;
        source: MealEntrySource;
        rawInput: string | null;
      };
      // Şemada geri yükleme yok: kalem aynı değerlerle yeniden eklenir, kimliği yenidir.
      const item: MealEntryInput = {
        meal: snapshot.meal,
        name: snapshot.name,
        quantity: snapshot.quantity,
        unit: snapshot.unit,
        grams: snapshot.grams,
        kcal: snapshot.kcal,
        protein_g: snapshot.protein_g,
        carbs_g: snapshot.carbs_g,
        fat_g: snapshot.fat_g,
        food_id: foodId,
        source,
      };
      const { error } = await insertMealEntries(ctx, snapshot.eaten_on, [item], rawInput);
      if (error) return dbFailure("restore_meal_entry", error, { fallback: "Kalem geri getirilemedi." });
      return ok(null);
    }

    if (kind === "water_log") {
      const parsed = restoreWaterUndo.parse(payload);
      if (!parsed.ok) return fail("invalid_undo", INVALID_UNDO);
      const { error } = await ctx.db
        .rpc("add_water_log", { p_logged_on: parsed.value.date, p_amount_ml: parsed.value.amountMl })
        .abortSignal(ctx.signal);
      if (error) return dbFailure("restore_water_log", error, { fallback: "Su kaydı geri getirilemedi." });
      return ok(null);
    }

    if (kind === "weight_log") {
      const parsed = restoreWeightUndo.parse(payload);
      if (!parsed.ok) return fail("invalid_undo", INVALID_UNDO);
      const current = await readWeight(ctx, parsed.value.date);
      if (!current.ok) return current;
      if (current.value !== null) {
        // Aynı değer zaten yerindeyse (yarıda kalmış geri alma) başarı; o güne yeni bir kilo yazıldıysa ezilmez.
        return sameKg(current.value, parsed.value.weightKg)
          ? ok(null)
          : fail(TOOL_ERROR.staleRecord, "Bu güne bu arada yeni bir kilo yazılmış; geri alınmadı.");
      }
      const { error } = await upsertWeight(ctx, parsed.value.date, parsed.value.weightKg);
      if (error) return dbFailure("restore_weight_log", error, { fallback: "Kilo kaydı geri getirilemedi." });
      return ok(null);
    }

    return fail("invalid_undo", INVALID_UNDO);
  },
};

// =====================================================================================================================
// Dışa aktarım
// =====================================================================================================================

export type NutritionToolsOptions = {
  /** Öğün hesaplayıcısının bağımlılıkları (test). */
  estimator?: Partial<MealEstimatorConfig>;
  /** `add_meal` zaman aşımı (test). */
  addMealTimeoutMs?: number;
};

/** Beslenme araçları, kayıt sırasıyla. Uygulama `NUTRITION_TOOLS`'u kullanır; testler sahte hesaplayıcıyla kurar. */
export function createNutritionTools(options: NutritionToolsOptions = {}): AnyToolDefinition[] {
  const estimator: MealEstimatorConfig = { ...DEFAULT_ESTIMATOR, ...options.estimator };
  return [
    getNutritionDay,
    logWater,
    logWeight,
    createAddMeal(estimator, options.addMealTimeoutMs ?? ADD_MEAL_TIMEOUT_MS),
    updateMealEntry,
    deleteNutritionRecord,
  ] as AnyToolDefinition[];
}

export const NUTRITION_TOOLS: AnyToolDefinition[] = createNutritionTools();
