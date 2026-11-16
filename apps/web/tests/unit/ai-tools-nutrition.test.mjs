import assert from "node:assert/strict";
import test from "node:test";
import { createToolCallsDb, UUID_IN_TEXT } from "./helpers/ai-tools-fakes.mjs";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// Beslenme araçları uçtan uca: gerçek yürütücü ve kayıt defteri, bellek içi beslenme tabloları + RPC'ler (migration
// 20261020120000_add_nutrition'ın sözleşmesi) ve sahte öğün hesaplayıcı istemcisi (gerçek model ve veritabanı yok).
// Ayrıca `add_meal`in beslenme ekranının ayrıştırma route'uyla aynı isteği gönderip aynı kalemleri yazdığı gösterilir.
registerRouteHooks({
  "@/lib/supabase/server": SUPABASE_SERVER_STUB,
  "@sentry/nextjs": `export function withScope(fn) { fn({ setTag() {} }); }
    export function captureException() {}`,
  "@/lib/ai/anthropic-client": `export * from "__real__";
    export function createClaudeClient() { return globalThis.__claude; }`,
});

const { createNutritionTools, NUTRITION_TOOLS } = await import("../../lib/ai/tools/nutrition-tools.ts");
const { approveAction, runToolCall, undoAction } = await import("../../lib/ai/tools/executor.ts");
const { checkToolDefinitions, createToolRegistry, strictBudget } = await import("../../lib/ai/tools/registry.ts");
const { createTurnState } = await import("../../lib/ai/tools/policy.ts");
const { aliasFor } = await import("../../lib/ai/tools/refs.ts");
const { fromParsedItem, toComposeEntries } = await import("../../lib/features/nutrition/meal-compose.ts");
const { getIstanbulDateKey } = await import("@lumimate/shared");
const parseRoute = await import("../../app/api/nutrition/parse/route.ts");
const { default: Anthropic } = await import("@anthropic-ai/sdk");

const logs = [];
console.error = (...args) => logs.push(args.map(String).join(" "));

const NOW = new Date("2026-11-11T09:00:00.000Z"); // İstanbul 12:00
const TODAY = "2026-11-11";
const YESTERDAY = "2026-11-10";
const TOMORROW = "2026-11-12";
const USER = "user-1";
const ANCHORS = { threadId: "thread-1", userMessageId: "msg-1" };
const MEALS = ["breakfast", "lunch", "dinner", "snack"];
const FOOD_ID = "00000099-3333-4333-8333-333333333333";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const clone = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const body = (outcome) => JSON.parse(outcome.toolResult.content);
let toolUseSequence = 0;
const call = (name, input) => ({ toolUseId: `toolu_${(toolUseSequence += 1)}`, name, input });
let idSequence = 0;
const newId = () => `${String((idSequence += 1)).padStart(8, "0")}-2222-4222-8222-222222222222`;

function addDays(day, amount) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + amount)).toISOString().slice(0, 10);
}

// =====================================================================================================================
// Bellek içi beslenme veritabanı (RLS: hepsi USER'ın satırları) + ai_tool_calls sahtesi
// =====================================================================================================================

function createWorld({ today = TODAY } = {}) {
  const toolCalls = createToolCallsDb({ userId: USER, now: NOW });
  const entries = new Map();
  const water = new Map();
  const weights = new Map();
  const foods = [];
  const aiLogs = [];
  const calls = [];
  const fail = {};
  const state = { profile: null };
  let clock = 0;
  const stamp = () => new Date(NOW.getTime() + (clock += 1) * 1000).toISOString();
  const outOfRange = (day) =>
    typeof day !== "string" || day < "2000-01-01" || day > addDays(today, 1) ? { code: "22023", message: "Nutrition date is out of range" } : null;
  const notFound = (what) => ({ data: null, error: { code: "P0002", message: `${what} not found` } });
  const invalid = (message) => ({ data: null, error: { code: "22023", message } });

  function daySummary(day) {
    const dayEntries = [...entries.values()]
      .filter((entry) => entry.eaten_on === day)
      .sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal) || a.created_at.localeCompare(b.created_at));
    const sum = (list, field) => list.reduce((total, entry) => total + Number(entry[field]), 0);
    const totals = (list) => ({ kcal: sum(list, "kcal"), protein_g: sum(list, "protein_g"), carbs_g: sum(list, "carbs_g"), fat_g: sum(list, "fat_g") });
    const waterLogs = [...water.values()].filter((log) => log.logged_on === day);
    const latest = [...weights.values()].filter((log) => log.logged_on <= day).sort((a, b) => b.logged_on.localeCompare(a.logged_on))[0];
    return {
      date: day,
      profile: state.profile,
      entries: dayEntries.map((entry) => {
        const row = clone(entry);
        delete row.user_id;
        return row;
      }),
      meals: MEALS.map((meal) => {
        const list = dayEntries.filter((entry) => entry.meal === meal);
        return { meal, entry_count: list.length, ...totals(list) };
      }),
      totals: { entry_count: dayEntries.length, ...totals(dayEntries) },
      water_ml: waterLogs.reduce((total, log) => total + log.amount_ml, 0),
      water_logs: waterLogs.map(({ id, amount_ml, created_at }) => ({ id, amount_ml, created_at })),
      weight_kg: weights.get(day)?.weight_kg ?? null,
      latest_weight: latest ? { logged_on: latest.logged_on, weight_kg: latest.weight_kg } : null,
    };
  }

  function nutritionRpc(name, args) {
    switch (name) {
      case "get_nutrition_day":
        return { data: daySummary(args.p_day), error: null };
      case "add_meal_entries": {
        const dayError = outOfRange(args.p_eaten_on);
        if (dayError) return { data: null, error: dayError };
        if (!Array.isArray(args.p_items) || args.p_items.length < 1 || args.p_items.length > 30) return invalid("Meal items must contain between 1 and 30 entries");
        if (args.p_items.some((item) => item.food_id && !foods.some((food) => food.id === item.food_id))) return notFound("Food");
        const rows = args.p_items.map((item) => {
          const at = stamp();
          const row = {
            id: newId(),
            user_id: USER,
            eaten_on: args.p_eaten_on,
            meal: item.meal,
            name: item.name.trim(),
            quantity: item.quantity ?? null,
            unit: item.unit?.trim() || null,
            grams: item.grams ?? null,
            kcal: Math.round(item.kcal),
            protein_g: item.protein_g ?? 0,
            carbs_g: item.carbs_g ?? 0,
            fat_g: item.fat_g ?? 0,
            food_id: item.food_id ?? null,
            source: item.source,
            raw_input: args.p_raw_input?.trim() || null,
            created_at: at,
            updated_at: at,
          };
          entries.set(row.id, row);
          return clone(row);
        });
        return { data: rows, error: null };
      }
      case "update_meal_entry": {
        const dayError = outOfRange(args.p_eaten_on);
        if (dayError) return { data: null, error: dayError };
        if (!(args.p_kcal >= 0 && args.p_kcal <= 10000)) return invalid("Meal item kcal must be between 0 and 10000");
        const row = entries.get(args.p_entry_id);
        if (!row) return notFound("Meal entry");
        Object.assign(row, {
          eaten_on: args.p_eaten_on,
          meal: args.p_meal,
          name: args.p_name.trim(),
          quantity: args.p_quantity,
          unit: args.p_unit?.trim() || null,
          grams: args.p_grams,
          kcal: Math.round(args.p_kcal),
          protein_g: args.p_protein_g ?? 0,
          carbs_g: args.p_carbs_g ?? 0,
          fat_g: args.p_fat_g ?? 0,
          updated_at: stamp(),
        });
        return { data: clone(row), error: null };
      }
      case "delete_meal_entry":
        return entries.delete(args.p_entry_id) ? { data: null, error: null } : notFound("Meal entry");
      case "add_water_log": {
        const dayError = outOfRange(args.p_logged_on);
        if (dayError) return { data: null, error: dayError };
        if (!(args.p_amount_ml >= 1 && args.p_amount_ml <= 5000)) return invalid("Water amount must be between 1 and 5000 ml");
        const row = { id: newId(), user_id: USER, logged_on: args.p_logged_on, amount_ml: args.p_amount_ml, created_at: stamp() };
        water.set(row.id, row);
        return { data: clone(row), error: null };
      }
      case "delete_water_log":
        return water.delete(args.p_log_id) ? { data: null, error: null } : notFound("Water log");
      case "upsert_weight_log": {
        const dayError = outOfRange(args.p_logged_on);
        if (dayError) return { data: null, error: dayError };
        if (!(args.p_weight_kg >= 20 && args.p_weight_kg <= 400)) return invalid("Weight must be between 20 and 400 kg");
        const at = stamp();
        const existing = weights.get(args.p_logged_on);
        const row = existing
          ? Object.assign(existing, { weight_kg: Math.round(args.p_weight_kg * 10) / 10, updated_at: at })
          : { id: newId(), user_id: USER, logged_on: args.p_logged_on, weight_kg: Math.round(args.p_weight_kg * 10) / 10, created_at: at, updated_at: at };
        weights.set(args.p_logged_on, row);
        return { data: clone(row), error: null };
      }
      case "delete_weight_log":
        return weights.delete(args.p_logged_on) ? { data: null, error: null } : notFound("Weight log");
      default:
        return { data: null, error: { code: "PGRST202", message: `unknown rpc ${name}` } };
    }
  }

  // supabase-js gibi: rpc(...) beklenebilir bir builder döner, `.abortSignal()` zincirlenebilir.
  function rpc(name, args) {
    const builder = {
      signal: null,
      abortSignal(signal) {
        builder.signal = signal;
        return builder;
      },
      then(resolve, reject) {
        return Promise.resolve()
          .then(() => {
            if (name.startsWith("ai_")) return toolCalls.db.rpc(name, args);
            calls.push({ name, args: clone(args), signal: builder.signal });
            const injected = typeof fail[name] === "function" ? fail[name](args) : fail[name];
            if (injected) return { data: null, error: injected };
            return nutritionRpc(name, args);
          })
          .then(resolve, reject);
      },
    };
    return builder;
  }

  const tableRows = (table) =>
    ({ meal_entries: [...entries.values()], water_logs: [...water.values()], weight_logs: [...weights.values()], foods })[table] ?? [];

  function from(table) {
    if (table === "ai_tool_calls") return toolCalls.db.from(table);
    const query = { filters: [], in: null, insert: null, signal: null };
    const run = (single) => {
      calls.push({ name: `from:${table}`, filters: clone(query.filters), signal: query.signal });
      const injected = fail[`from:${table}`];
      if (injected) return { data: null, error: injected };
      if (query.insert) {
        if (table === "ai_logs") aiLogs.push(clone(query.insert));
        return { data: null, error: null };
      }
      let rows = tableRows(table).filter((row) => query.filters.every(([column, value]) => row[column] === value));
      if (query.in) rows = rows.filter((row) => query.in[1].includes(row[query.in[0]]));
      rows = rows.map(clone);
      return { data: single ? (rows[0] ?? null) : rows, error: null };
    };
    const builder = {
      select: () => builder,
      eq: (column, value) => (query.filters.push([column, value]), builder),
      in: (column, values) => ((query.in = [column, values]), builder),
      gte: () => builder,
      not: () => builder,
      order: () => builder,
      limit: () => builder,
      abortSignal: (signal) => ((query.signal = signal), builder),
      insert: (row) => ((query.insert = row), builder),
      maybeSingle: () => Promise.resolve().then(() => run(true)),
      then: (resolve, reject) => Promise.resolve().then(() => run(false)).then(resolve, reject),
    };
    return builder;
  }

  return {
    db: { rpc, from },
    entries,
    water,
    weights,
    foods,
    aiLogs,
    calls,
    fail,
    state,
    toolCalls,
    rpcCalls: (name) => calls.filter((entry) => entry.name === name),
    seedEntry(values = {}) {
      const at = stamp();
      const row = {
        id: newId(),
        user_id: USER,
        eaten_on: TODAY,
        meal: "lunch",
        name: "Tavuklu pilav",
        quantity: 1,
        unit: "porsiyon",
        grams: 250,
        kcal: 520,
        protein_g: 32,
        carbs_g: 60,
        fat_g: 15,
        food_id: null,
        source: "ai",
        raw_input: "öğlen tavuklu pilav",
        created_at: at,
        updated_at: at,
        ...values,
      };
      entries.set(row.id, row);
      return row.id;
    },
    seedWater(day, amountMl) {
      const row = { id: newId(), user_id: USER, logged_on: day, amount_ml: amountMl, created_at: stamp() };
      water.set(row.id, row);
      return row.id;
    },
    seedWeight(day, weightKg) {
      const at = stamp();
      weights.set(day, { id: newId(), user_id: USER, logged_on: day, weight_kg: weightKg, created_at: at, updated_at: at });
    },
    /** Kullanıcının ekrandan yaptığı düzenleme (updated_at ilerler). */
    editEntry(id, values) {
      Object.assign(entries.get(id), values, { updated_at: stamp() });
    },
  };
}

// =====================================================================================================================
// Sahte öğün hesaplayıcı istemcisi ve kurulum
// =====================================================================================================================

function mealItem(overrides = {}) {
  return {
    meal: "breakfast",
    name: "Haşlanmış yumurta",
    quantity: 2,
    unit: "adet",
    grams: 100,
    kcal: 150,
    protein_g: 12,
    carbs_g: 1,
    fat_g: 10,
    confidence: 0.9,
    library_food_id: null,
    usda_query: "Egg, whole, cooked, hard-boiled",
    ...overrides,
  };
}

const PILAV = mealItem({
  meal: "lunch",
  name: "Tavuklu pilav",
  quantity: 1,
  unit: "porsiyon",
  grams: 250,
  kcal: 520,
  protein_g: 32,
  carbs_g: 60,
  fat_g: 15,
  usda_query: null,
});

function claudeMessage(reply, extra = {}) {
  return {
    id: "msg_1",
    model: "claude-opus-5-5",
    stop_reason: "end_turn",
    stop_details: null,
    content: [{ type: "text", text: JSON.stringify(reply) }],
    usage: { input_tokens: 100, output_tokens: 20 },
    ...extra,
  };
}

function createClaude(handler) {
  const requests = [];
  const client = {
    beta: {
      messages: {
        create: async (params, options) => {
          requests.push({ params, options });
          return handler(params, options);
        },
      },
    },
  };
  return { client, requests };
}

const actionContext = (world) => ({ db: world.db, userId: USER, now: NOW, timeZone: "Europe/Istanbul" });

function setup({ reply = { items: [mealItem()], notes: null }, handler, apiKey = "test-key", timeoutMs, today = TODAY, now = NOW } = {}) {
  const world = createWorld({ today });
  const claude = createClaude(handler ?? (async () => claudeMessage(reply)));
  const tools = createNutritionTools({
    estimator: { apiKey: () => apiKey, createClient: () => claude.client, model: () => "claude-opus-5-5" },
    ...(timeoutMs ? { addMealTimeoutMs: timeoutMs } : {}),
  });
  const registry = createToolRegistry(tools);
  const newContext = () => ({ db: world.db, userId: USER, now, timeZone: "Europe/Istanbul", origin: "chat", turn: createTurnState() });
  const ctx = newContext();
  const run = (name, input, runCtx = ctx, anchors = ANCHORS) => runToolCall(call(name, input), runCtx, anchors, { registry });
  const tool = (name) => tools.find((item) => item.name === name);
  const phaseContext = () => ({ ...newContext(), signal: new AbortController().signal });

  return {
    world,
    claude,
    tools,
    tool,
    ctx,
    newContext,
    phaseContext,
    run,
    approve: (id) => approveAction(id, actionContext(world), { registry }),
    undo: (id) => undoAction(id, actionContext(world), { registry }),
  };
}

// =====================================================================================================================
// Tanımlar
// =====================================================================================================================

test("tanımlar: defter denetiminden geçer, strict bütçesi 3 opsiyonel parametreyi aşmaz, riskler ürün kuralıyla aynı", () => {
  assert.deepEqual(checkToolDefinitions(NUTRITION_TOOLS), []);
  assert.deepEqual(
    NUTRITION_TOOLS.map((tool) => tool.name),
    ["get_nutrition_day", "log_water", "log_weight", "add_meal", "update_meal_entry", "delete_nutrition_record"],
  );

  const byName = Object.fromEntries(NUTRITION_TOOLS.map((tool) => [tool.name, tool]));
  assert.deepEqual(NUTRITION_TOOLS.filter((tool) => tool.strict).map((tool) => tool.name), ["log_water", "log_weight", "add_meal"]);
  const budget = strictBudget(NUTRITION_TOOLS);
  assert.equal(budget.optionalParams, 1, "yalnız add_meal.meal opsiyonel");
  assert.ok(budget.optionalParams <= 3);
  assert.equal(budget.unionParams, 0, "birleşik tip yok");
  assert.deepEqual(byName.add_meal.inputSchema.required, ["date", "text"]);
  assert.deepEqual(byName.log_water.inputSchema.required, ["date", "amount_ml"]);
  assert.deepEqual(byName.log_weight.inputSchema.required, ["date", "weight_kg"]);

  assert.equal(byName.get_nutrition_day.kind, "read");
  for (const name of ["log_water", "log_weight", "add_meal", "update_meal_entry"]) assert.equal(byName[name].risk, "direct", name);
  assert.equal(byName.delete_nutrition_record.risk, "approval");
  for (const tool of NUTRITION_TOOLS.filter((item) => item.kind === "write")) assert.equal(typeof tool.undo, "function", tool.name);
  assert.ok(byName.add_meal.timeoutMs >= 60_000, "öğün hesaplaması için uzun zaman aşımı");
  assert.match(byName.log_water.description, /tek çağrı/);
  assert.match(byName.add_meal.description, /TAHMİN ETME/);
});

// =====================================================================================================================
// get_nutrition_day
// =====================================================================================================================

test("get_nutrition_day: kalemler, su ve kilo takma kimlikle; toplamlar ve hedefler; UUID yok", async () => {
  const { world, run } = setup();
  world.state.profile = { kcal_target: 2000, protein_g_target: 130, carbs_g_target: 220, fat_g_target: 60, water_ml_target: 2500 };
  world.seedEntry({ meal: "breakfast", name: "Simit", quantity: 1, unit: "adet", grams: 100, kcal: 280, protein_g: 9, carbs_g: 50, fat_g: 5 });
  world.seedEntry();
  world.seedWater(TODAY, 250);
  world.seedWater(TODAY, 500);
  world.seedWeight(TODAY, 72.5);
  world.seedWeight("2026-11-05", 73.4);

  const outcome = await run("get_nutrition_day", { date: TODAY });
  const reply = body(outcome);
  assert.equal(reply.status, "ok");
  assert.doesNotMatch(outcome.toolResult.content, UUID_IN_TEXT);
  assert.equal(outcome.action, null);

  const result = reply.result;
  assert.deepEqual(result.totals, { kcal: 800, protein_g: 41, carbs_g: 110, fat_g: 20 });
  assert.deepEqual(result.targets, { kcal: 2000, protein_g: 130, carbs_g: 220, fat_g: 60, water_ml: 2500 });
  assert.deepEqual(result.meals, [
    { meal: "breakfast", kcal: 280, items: [{ id: "m1", name: "Simit", kcal: 280, protein_g: 9, carbs_g: 50, fat_g: 5, quantity: 1, unit: "adet", grams: 100 }] },
    { meal: "lunch", kcal: 520, items: [{ id: "m2", name: "Tavuklu pilav", kcal: 520, protein_g: 32, carbs_g: 60, fat_g: 15, quantity: 1, unit: "porsiyon", grams: 250 }] },
  ]);
  assert.deepEqual(result.water, { total_ml: 750, logs: [{ id: "w1", ml: 250 }, { id: "w2", ml: 500 }] });
  assert.deepEqual(result.weight, { id: "k1", kg: 72.5 });
  assert.equal(result.last_weight, undefined);
  assert.equal(world.rpcCalls("get_nutrition_day")[0].signal instanceof AbortSignal, true, "iptal sinyali RPC'ye geçer");

  // Kilosu olmayan gün: son kilo bilgisi (takma kimliksiz) döner.
  const yesterday = body(await run("get_nutrition_day", { date: YESTERDAY })).result;
  assert.equal(yesterday.weight, null);
  assert.deepEqual(yesterday.last_weight, { date: "2026-11-05", kg: 73.4 });
  assert.deepEqual(yesterday.meals, []);
});

test("get_nutrition_day: tarih sınırları RPC'den önce denetlenir", async () => {
  const { world, run } = setup();

  for (const date of ["2026-11-13", "1999-12-31"]) {
    const reply = body(await run("get_nutrition_day", { date }));
    assert.equal(reply.status, "error");
    assert.equal(reply.error, "date_out_of_range");
  }
  assert.equal(body(await run("get_nutrition_day", { date: "dün" })).error, "invalid_input");
  assert.equal(body(await run("get_nutrition_day", { date: "2026-02-30" })).error, "invalid_input");
  assert.equal(world.rpcCalls("get_nutrition_day").length, 0);

  assert.equal(body(await run("get_nutrition_day", { date: TOMORROW })).status, "ok", "yarın (İstanbul + 1) izinli");
  assert.equal(body(await run("get_nutrition_day", { date: "2000-01-01" })).status, "ok");
});

// =====================================================================================================================
// log_water
// =====================================================================================================================

test("log_water: doğrudan yazar, sonuçta takma kimlik ve gün toplamı; geri al kaydı siler", async () => {
  const { world, run, undo } = setup();
  world.seedWater(TODAY, 250);

  const outcome = await run("log_water", { date: TODAY, amount_ml: 400 });
  const reply = body(outcome);
  assert.equal(reply.status, "applied");
  assert.deepEqual(reply.result, { id: "w1", date: TODAY, added_ml: 400, day_total_ml: 650 });
  assert.doesNotMatch(outcome.toolResult.content, UUID_IN_TEXT);
  assert.deepEqual(world.rpcCalls("add_water_log").map((entry) => entry.args), [{ p_logged_on: TODAY, p_amount_ml: 400 }]);
  assert.deepEqual([outcome.action.title, outcome.action.lines, outcome.action.risk, outcome.action.undoable], ["Su ekle: 400 ml", ["Bugün"], "direct", true]);

  // Aynı mesajda aynı çağrı yeniden uygulanmaz ("iki bardak" tek çağrıda toplam miktardır).
  const again = body(await run("log_water", { date: TODAY, amount_ml: 400 }));
  assert.equal(again.status, "already_applied");
  assert.equal(world.rpcCalls("add_water_log").length, 1);

  const undone = await undo(outcome.action.id);
  assert.equal(undone.ok, true);
  assert.equal(undone.action.status, "undone");
  assert.match(world.rpcCalls("delete_water_log")[0].args.p_log_id, UUID);
  assert.deepEqual([...world.water.values()].map((log) => log.amount_ml), [250]);
});

test("log_water: geri alma idempotent (kayıt zaten yoksa başarı), DB hatası ham metin taşımaz", async () => {
  const { world, tool, phaseContext } = setup();
  const water = tool("log_water");

  assert.deepEqual(await water.undo({ logId: "00000000-0000-4000-8000-000000000999" }, phaseContext()), { ok: true, value: null });
  assert.equal((await water.undo({ logId: "w1" }, phaseContext())).error.code, "invalid_undo");

  world.fail.delete_water_log = { code: "08006", message: "connection to 10.0.0.1 failed for user secret" };
  const failed = await water.undo({ logId: "00000000-0000-4000-8000-000000000999" }, phaseContext());
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, "nutrition_db_failed");
  assert.doesNotMatch(JSON.stringify(failed), /10\.0\.0\.1|secret/);
  assert.ok(logs.some((line) => line.includes("nutrition.delete_water_log") && line.includes("08006")));
  assert.ok(!logs.some((line) => line.includes("10.0.0.1")), "ham DB mesajı loglanmaz");
});

test("log_water: tarih ve miktar sınırları", async () => {
  const { world, run } = setup();

  const tomorrow = await run("log_water", { date: TOMORROW, amount_ml: 200 });
  assert.equal(body(tomorrow).status, "applied");
  assert.deepEqual(tomorrow.action.lines, ["Yarın"]);

  assert.equal(body(await run("log_water", { date: "2026-11-13", amount_ml: 200 })).error, "date_out_of_range");
  assert.equal(body(await run("log_water", { date: "1999-12-31", amount_ml: 200 })).error, "date_out_of_range");
  assert.equal(body(await run("log_water", { date: TODAY, amount_ml: 0 })).error, "invalid_input");
  assert.equal(body(await run("log_water", { date: TODAY, amount_ml: 5001 })).error, "invalid_input");
  assert.equal(body(await run("log_water", { date: TODAY, amount_ml: 250, note: "x" })).error, "invalid_input");
  assert.equal(world.rpcCalls("add_water_log").length, 1);
});

// =====================================================================================================================
// log_weight
// =====================================================================================================================

test("log_weight: önceki değer yoksa geri al kaydı siler", async () => {
  const { world, run, undo } = setup();

  const outcome = await run("log_weight", { date: TODAY, weight_kg: 72.46 });
  const reply = body(outcome);
  assert.equal(reply.status, "applied");
  assert.deepEqual(reply.result, { id: "k1", date: TODAY, weight_kg: 72.5 });
  assert.deepEqual(world.rpcCalls("upsert_weight_log").map((entry) => entry.args), [{ p_logged_on: TODAY, p_weight_kg: 72.5 }]);
  assert.equal(outcome.action.title, "Kilo kaydet: 72,5 kg");
  assert.equal(outcome.action.diff, undefined);

  assert.equal((await undo(outcome.action.id)).ok, true);
  assert.deepEqual(world.rpcCalls("delete_weight_log").map((entry) => entry.args), [{ p_logged_on: TODAY }]);
  assert.equal(world.weights.has(TODAY), false);
});

test("log_weight: önceki değer varsa kart önce → sonra gösterir, geri al önceki değeri yazar", async () => {
  const { world, run, undo } = setup();
  world.seedWeight(TODAY, 73.1);

  const outcome = await run("log_weight", { date: TODAY, weight_kg: 72.5 });
  assert.deepEqual(body(outcome).result, { id: "k1", date: TODAY, weight_kg: 72.5, previous_kg: 73.1 });
  assert.deepEqual(outcome.action.diff, [{ label: "Kilo", before: "73,1 kg", after: "72,5 kg" }]);

  assert.equal((await undo(outcome.action.id)).ok, true);
  assert.equal(world.weights.get(TODAY).weight_kg, 73.1);
  assert.deepEqual(world.rpcCalls("upsert_weight_log").at(-1).args, { p_logged_on: TODAY, p_weight_kg: 73.1 });
});

test("log_weight: kilo sonradan değiştiyse geri alma reddedilir; aynı değerde değişiklik yapılmaz", async () => {
  const { world, run, undo, tool, phaseContext } = setup();
  world.seedWeight(TODAY, 73.1);

  const outcome = await run("log_weight", { date: TODAY, weight_kg: 72.5 });
  world.seedWeight(TODAY, 71); // kullanıcı ekrandan yeni değer girdi
  const undone = await undo(outcome.action.id);
  assert.equal(undone.ok, false);
  assert.equal(undone.error.code, "stale_record");
  assert.equal(undone.action.status, "undo_failed");
  assert.equal(world.weights.get(TODAY).weight_kg, 71);

  // Yarıda kalmış geri alma yeniden denenirse (değer zaten önceki) yazmadan başarı.
  world.seedWeight(YESTERDAY, 80);
  const upserts = world.rpcCalls("upsert_weight_log").length;
  const retry = await tool("log_weight").undo({ date: YESTERDAY, previousKg: 80, appliedKg: 79 }, phaseContext());
  assert.deepEqual(retry, { ok: true, value: null });
  assert.equal(world.rpcCalls("upsert_weight_log").length, upserts);

  // Aynı değer: hata değil, "yapacak bir şey yok"; kayıt ve kart açılmaz, yazma yapılmaz.
  const rowsBefore = world.toolCalls.rows.size;
  const upsertsBefore = world.rpcCalls("upsert_weight_log").length;
  const sameOutcome = await run("log_weight", { date: TODAY, weight_kg: 71 });
  const same = body(sameOutcome);
  assert.equal(sameOutcome.toolResult.is_error, undefined);
  assert.equal(same.status, "no_change");
  assert.match(same.message, /zaten 71 kg/);
  assert.equal(sameOutcome.action, null);
  assert.equal(world.toolCalls.rows.size, rowsBefore);
  assert.equal(world.rpcCalls("upsert_weight_log").length, upsertsBefore);
  assert.equal(body(await run("log_weight", { date: "2026-11-20", weight_kg: 70 })).error, "date_out_of_range");
  assert.equal(body(await run("log_weight", { date: TODAY, weight_kg: 19 })).error, "invalid_input");
});

// =====================================================================================================================
// add_meal
// =====================================================================================================================

const MEAL_TEXT = "öğlen tavuklu pilav, sabah 2 haşlanmış yumurta";

test("add_meal: hesaplayıcının kalemlerini source 'ai' ile yazar; kota tüketmez; ai_logs ham içerik taşımaz", async () => {
  const { world, claude, run, undo } = setup({ reply: { items: [PILAV, mealItem()], notes: "Pilavı 1 tabak varsaydım." } });

  const outcome = await run("add_meal", { date: TODAY, text: MEAL_TEXT });
  const reply = body(outcome);
  assert.equal(reply.status, "applied");
  assert.doesNotMatch(outcome.toolResult.content, UUID_IN_TEXT);

  // Hesaplayıcı: iptal sinyaliyle, beslenme ekranının modeli ve istemiyle bir kez çağrıldı.
  assert.equal(claude.requests.length, 1);
  const [{ params, options }] = claude.requests;
  assert.equal(params.model, "claude-opus-5-5");
  assert.ok(options.signal instanceof AbortSignal);
  assert.match(params.messages[0].content[1].text, /<meal_text>\nöğlen tavuklu pilav, sabah 2 haşlanmış yumurta\n<\/meal_text>/);
  assert.match(params.messages[0].content[0].text, /^TARGET_DAY: 2026-11-11 \S+ \(bugün\)$/m);

  // Yazma: öğün belirtilmediği için her kalem hesaplayıcının seçtiği öğüne; değerler referansa bağlı (yumurta 155 kcal).
  const [insert] = world.rpcCalls("add_meal_entries");
  assert.equal(insert.args.p_eaten_on, TODAY);
  assert.equal(insert.args.p_raw_input, MEAL_TEXT);
  assert.deepEqual(
    insert.args.p_items.map((item) => [item.meal, item.name, item.kcal, item.source, item.food_id]),
    [
      ["lunch", "Tavuklu pilav", 520, "ai", null],
      ["breakfast", "Haşlanmış yumurta", 155, "ai", null],
    ],
  );
  assert.equal(world.calls.some((entry) => entry.name === "consume_ai_daily_usage"), false, "ek günlük hak düşülmez");

  assert.deepEqual(reply.result.added, [
    { meal: "lunch", id: "m1", name: "Tavuklu pilav", kcal: 520, protein_g: 32, carbs_g: 60, fat_g: 15, quantity: 1, unit: "porsiyon", grams: 250, estimated: true },
    { meal: "breakfast", id: "m2", name: "Haşlanmış yumurta", kcal: 155, protein_g: 12.6, carbs_g: 1.1, fat_g: 10.6, quantity: 2, unit: "adet", grams: 100 },
  ]);
  assert.deepEqual(reply.result.total, { kcal: 675, protein_g: 44.6, carbs_g: 61.1, fat_g: 25.6 });
  assert.equal(reply.result.notes, "Pilavı 1 tabak varsaydım.");

  // Önizleme hesaplamadan önce hazırlanır: kullanıcının tarifi ve gün.
  const row = world.toolCalls.rows.get(outcome.action.id);
  assert.equal(row.preview.title, `Öğün ekle: ${MEAL_TEXT}`);
  assert.deepEqual(row.preview.lines, ["Bugün · öğün metne ve saate göre seçilir", "Kalori ve makrolar beslenme hesaplayıcısıyla bulunur."]);
  // Uygulanan kart hesaplanan kalemleri ve toplamı gösterir (sonucun özeti önizlemenin üstüne konur, result'ta saklanır).
  const card = {
    title: "Öğün eklendi: Kahvaltı, Öğle",
    lines: [
      "Tavuklu pilav · 520 kcal · 32 g protein",
      "Haşlanmış yumurta · 155 kcal · 12,6 g protein",
      "Toplam: 675 kcal · 44,6 g protein",
    ],
  };
  assert.equal(outcome.action.title, card.title);
  assert.deepEqual(outcome.action.lines, card.lines);
  assert.deepEqual(outcome.action.warnings, []);
  assert.equal(outcome.action.resultSummary, true);
  assert.deepEqual(row.result.card, card);
  assert.doesNotMatch(JSON.stringify(row.result), /haşlanmış yumurta,|sabah 2/, "kullanıcının ham metni sonuçta saklanmaz");

  // Maliyet satırı: nutrition_parse deseni, metin/kalem yok.
  assert.equal(world.aiLogs.length, 1);
  const [log] = world.aiLogs;
  assert.deepEqual(
    [log.route, log.route_type, log.prompt_version, log.model, log.input_tokens, log.output_tokens, log.success, log.error_type],
    ["ai-tool/add_meal", "nutrition_parse", "nutrition-meal-v2", "claude-opus-5-5", 100, 20, true, null],
  );
  assert.doesNotMatch(JSON.stringify(log), /pilav|yumurta|Pilav/);

  const undone = await undo(outcome.action.id);
  assert.equal(undone.ok, true);
  assert.equal(world.rpcCalls("delete_meal_entry").length, 2);
  assert.equal(world.entries.size, 0);
  // Geri alınan kart da neyin geri alındığını söyler.
  assert.equal(undone.action.status, "undone");
  assert.equal(undone.action.title, card.title);
});

test("add_meal: öğün verilirse bütün kalemler o öğüne yazılır; kart öğünü gösterir", async () => {
  const { world, run } = setup({ reply: { items: [PILAV, mealItem()], notes: null } });

  const outcome = await run("add_meal", { date: YESTERDAY, text: "pilav ve yumurta", meal: "dinner" });
  assert.equal(body(outcome).status, "applied");
  assert.deepEqual(world.rpcCalls("add_meal_entries")[0].args.p_items.map((item) => item.meal), ["dinner", "dinner"]);
  assert.equal(world.rpcCalls("add_meal_entries")[0].args.p_eaten_on, YESTERDAY);
  assert.deepEqual(world.toolCalls.rows.get(outcome.action.id).preview.lines[0], "Akşam · Dün");
  // Uygulanan kart: öğün ve (bugün değilse) gün başlıkta.
  assert.equal(outcome.action.title, "Öğün eklendi: Akşam · Dün");
  assert.equal(outcome.action.lines.at(-1), "Toplam: 675 kcal · 44,6 g protein");
});

test("add_meal: çok kalemli öğünde kart 6 kalem, 've N kalem daha' ve toplam gösterir (8 satır sınırı)", async () => {
  const items = Array.from({ length: 9 }, (_, index) =>
    mealItem({ meal: "lunch", name: `Kalem ${index + 1}`, quantity: 1, unit: "porsiyon", grams: 100, kcal: 100, protein_g: 5, usda_query: null }),
  );
  const { run } = setup({ reply: { items, notes: null } });

  const outcome = await run("add_meal", { date: TODAY, text: "dokuz şey yedim", meal: "lunch" });
  assert.equal(body(outcome).status, "applied");
  assert.equal(outcome.action.title, "Öğün eklendi: Öğle");
  assert.equal(outcome.action.lines.length, 8);
  assert.deepEqual(outcome.action.lines.slice(-2), ["ve 3 kalem daha", "Toplam: 900 kcal · 45 g protein"]);
});

test("add_meal: eklenen kalem sonradan düzenlendiyse geri alma reddedilir, hiçbir kalem silinmez", async () => {
  const { world, run, undo } = setup({ reply: { items: [PILAV, mealItem()], notes: null } });

  const outcome = await run("add_meal", { date: TODAY, text: MEAL_TEXT });
  const [firstId] = [...world.entries.keys()];
  world.editEntry(firstId, { kcal: 480 });

  const undone = await undo(outcome.action.id);
  assert.equal(undone.ok, false);
  assert.equal(undone.error.code, "stale_record");
  assert.equal(world.entries.size, 2);
  assert.equal(world.rpcCalls("delete_meal_entry").length, 0);

  // Kullanıcı düzenlenen kalemi ekrandan silerse kalan kalem geri alınabilir (silinmiş kalem atlanır).
  world.entries.delete(firstId);
  const retried = await undo(outcome.action.id);
  assert.equal(retried.ok, true);
  assert.equal(world.entries.size, 0);
});

test("add_meal: kütüphane eşleşmesi bağıyla yazılır; bağlı kalem silinmişse bağsız yeniden denenir", async () => {
  const library = mealItem({ meal: "dinner", name: "Mercimek çorbası", quantity: 1, unit: "kase", grams: 250, kcal: 180, protein_g: 10, carbs_g: 25, fat_g: 4, library_food_id: FOOD_ID, usda_query: null });
  const { world, run } = setup({ reply: { items: [library], notes: null } });
  world.foods.push({ id: FOOD_ID, user_id: USER, name: "Annemin mercimek çorbası", aliases: ["mercimek"], serving_description: "1 kase", serving_grams: 250, kcal: 180, protein_g: 10, carbs_g: 25, fat_g: 4 });
  world.fail.add_meal_entries = (args) => (args.p_items.some((item) => item.food_id) ? { code: "P0002", message: "Food not found" } : null);

  const reply = body(await run("add_meal", { date: TODAY, text: "akşam bir kase mercimek çorbası" }));
  assert.equal(reply.status, "applied");
  const inserts = world.rpcCalls("add_meal_entries");
  assert.deepEqual(inserts.map((entry) => [entry.args.p_items[0].food_id, entry.args.p_items[0].source]), [
    [FOOD_ID, "library"],
    [null, "library"],
  ]);
});

test("add_meal: hesaplayıcı yiyecek bulamazsa, reddederse ya da ulaşılamazsa yazma yapılmaz", async () => {
  // Yiyecek yok
  let ctx = setup({ reply: { items: [], notes: "Bu bir yiyecek değil." } });
  let reply = body(await ctx.run("add_meal", { date: TODAY, text: "bugün çok yoruldum" }));
  assert.equal(reply.status, "error");
  assert.equal(reply.error, "no_food_found");
  assert.match(reply.message, /yiyecek ya da içecek bulunamadı.*Bu bir yiyecek değil\./);
  assert.equal(ctx.world.rpcCalls("add_meal_entries").length, 0);
  assert.equal(ctx.world.aiLogs[0].success, true);

  // Sağlayıcı reddi
  ctx = setup({ handler: async () => claudeMessage({}, { stop_reason: "refusal", stop_details: { category: "cyber" }, content: [] }) });
  reply = body(await ctx.run("add_meal", { date: TODAY, text: "yumurta" }));
  assert.equal(reply.error, "meal_estimate_refused");
  assert.doesNotMatch(reply.message, /cyber/);
  assert.equal(ctx.world.rpcCalls("add_meal_entries").length, 0);
  assert.equal(ctx.world.aiLogs[0].error_type, "provider_refusal");

  // Doğrulanamayan çıktı
  ctx = setup({ reply: { items: [mealItem({ kcal: -5 })], notes: null } });
  reply = body(await ctx.run("add_meal", { date: TODAY, text: "yumurta" }));
  assert.equal(reply.error, "meal_estimate_failed");
  assert.equal(ctx.world.aiLogs[0].error_type, "invalid_provider_output");

  // Bağlantı hatası
  ctx = setup({ handler: async () => Promise.reject(new Anthropic.APIConnectionError({ message: "down" })) });
  reply = body(await ctx.run("add_meal", { date: TODAY, text: "yumurta" }));
  assert.equal(reply.error, "meal_estimate_failed");
  assert.equal(ctx.world.rpcCalls("add_meal_entries").length, 0);
  assert.equal(ctx.world.aiLogs[0].error_type, "provider_fetch_failed");

  // Bağlam okunamazsa model çağrılmaz
  ctx = setup();
  ctx.world.fail.get_nutrition_day = { code: "08006", message: "down" };
  reply = body(await ctx.run("add_meal", { date: TODAY, text: "yumurta" }));
  assert.equal(reply.error, "nutrition_db_failed");
  assert.equal(ctx.claude.requests.length, 0);
  assert.equal(ctx.world.aiLogs[0].error_type, "nutrition_context_read_failed");

  // Anahtar yoksa model çağrılmaz
  ctx = setup({ apiKey: "" });
  reply = body(await ctx.run("add_meal", { date: TODAY, text: "yumurta" }));
  assert.equal(reply.error, "meal_estimator_unavailable");
  assert.equal(ctx.claude.requests.length, 0);

  // Tarih sınırı hesaplamadan önce
  ctx = setup();
  reply = body(await ctx.run("add_meal", { date: "2026-11-13", text: "yumurta" }));
  assert.equal(reply.error, "date_out_of_range");
  assert.equal(ctx.claude.requests.length, 0);
  assert.equal(body(await ctx.run("add_meal", { date: TODAY, text: "  " })).error, "invalid_input");
  assert.equal(body(await ctx.run("add_meal", { date: TODAY, text: "x".repeat(1001) })).error, "invalid_input");
});

test("add_meal: zaman aşımında hesaplama iptal edilir, sonuç 'bilinmiyor' döner ve yazma yapılmaz", async () => {
  const hanging = setup({
    timeoutMs: 30,
    handler: (_params, options) =>
      new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(new Anthropic.APIUserAbortError()));
      }),
  });
  const reply = body(await hanging.run("add_meal", { date: TODAY, text: "yumurta" }));
  assert.equal(reply.status, "unknown");
  assert.equal(reply.error, "timeout");
  await sleep(20);
  assert.equal(hanging.claude.requests[0].options.signal.aborted, true);
  assert.equal(hanging.world.rpcCalls("add_meal_entries").length, 0);
  assert.equal(hanging.world.aiLogs[0].error_type, "tool_timeout");

  // Hesaplayıcı sinyali yok sayıp geç dönerse de süresi dolmuş çağrı yazmaz.
  const late = setup({ timeoutMs: 30, handler: async () => (await sleep(80), claudeMessage({ items: [mealItem()], notes: null })) });
  assert.equal(body(await late.run("add_meal", { date: TODAY, text: "yumurta" })).status, "unknown");
  await sleep(120);
  assert.equal(late.claude.requests.length, 1);
  assert.equal(late.world.rpcCalls("add_meal_entries").length, 0);
});

test("add_meal: beslenme ekranının ayrıştırma route'uyla aynı istek, aynı kalem değerleri", async () => {
  const now = new Date();
  const today = getIstanbulDateKey(now);
  const food = { id: FOOD_ID, user_id: USER, name: "Annemin mercimek çorbası", aliases: ["mercimek"], serving_description: "1 kase", serving_grams: 250, kcal: 180, protein_g: 10, carbs_g: 25, fat_g: 4 };
  const reply = {
    items: [
      mealItem({ meal: "lunch" }),
      PILAV,
      mealItem({ meal: "lunch", name: "Ayran", quantity: 1, unit: "bardak", grams: 200, kcal: 76, protein_g: 3.4, carbs_g: 5.6, fat_g: 4, usda_query: "Yogurt drink" }),
      mealItem({ meal: "dinner", name: "Mercimek çorbası", quantity: 1, unit: "kase", grams: 250, kcal: 180, protein_g: 10, carbs_g: 25, fat_g: 4, library_food_id: FOOD_ID, usda_query: null }),
    ],
    notes: null,
  };
  const text = "öğlen 2 yumurta, tavuklu pilav ve ayran; akşam mercimek çorbası";
  const portionRows = [
    { name: "Pirinç pilavı", grams: 220, quantity: 1, unit: "porsiyon" },
    { name: "Pirinç pilavı", grams: 240, quantity: 240, unit: "g" },
  ];

  // Beslenme ekranı: POST /api/nutrition/parse → onay kartı dönüşümü (kullanıcı hiçbir şeyi değiştirmeden "Ekle").
  const routeRequests = [];
  globalThis.__claude = createClaude(async () => claudeMessage(reply)).client;
  const originalCreate = globalThis.__claude.beta.messages.create;
  globalThis.__claude.beta.messages.create = (params, options) => (routeRequests.push(params), originalCreate(params, options));
  process.env.ANTHROPIC_API_KEY = "test-key";
  fakeSupabase({
    user: { id: USER },
    rpc: {
      consume_ai_daily_usage: () => ({ data: { allowed: true, role: "user", limit: 5, requestCount: 1 }, error: null }),
      get_nutrition_day: () => ({ data: { entries: [{ meal: "breakfast", name: "Simit", kcal: 280 }] }, error: null }),
    },
    tables: {
      foods: () => ({ data: [food], error: null }),
      meal_entries: () => ({ data: portionRows, error: null }),
      ai_logs: () => ({ data: null, error: null }),
    },
  });
  const response = await parseRoute.POST(
    new Request("http://localhost/api/nutrition/parse", {
      method: "POST",
      // Tarayıcı fetch'i uygulamanın kendi kökenini gönderir; route aynı köken ister.
      headers: { "Content-Type": "application/json", Origin: "http://localhost" },
      body: JSON.stringify({ kind: "meal", text, day: today }),
    }),
  );
  assert.equal(response.status, 200);
  const parsed = await response.json();
  const screenEntries = toComposeEntries(
    parsed.items.map((item, index) => fromParsedItem(item, `screen-${index}`)),
    parsed.items[0].meal,
    false,
  );

  // Asistan: aynı kullanıcı verisiyle add_meal.
  const assistant = setup({ reply, today, now });
  assistant.world.foods.push(food);
  assistant.world.seedEntry({ eaten_on: today, meal: "breakfast", name: "Simit", quantity: null, unit: null, grams: null, kcal: 280, protein_g: 9, carbs_g: 50, fat_g: 5 });
  for (const row of portionRows) assistant.world.seedEntry({ eaten_on: addDays(today, -3), meal: "lunch", ...row });

  const outcome = await assistant.run("add_meal", { date: today, text });
  assert.equal(body(outcome).status, "applied");
  assert.deepEqual(assistant.world.rpcCalls("add_meal_entries")[0].args.p_items, screenEntries);

  // Model isteği aynı (yalnız saat satırı istek anına göre değişebilir).
  const [screenRequest] = routeRequests;
  const [{ params: toolRequest }] = assistant.claude.requests;
  const withoutClock = (request) => ({
    ...request,
    messages: request.messages.map((message) => ({
      ...message,
      content: message.content.map((block) => ({ ...block, text: block.text.replace(/^LOCAL_TIME: .*$/m, "LOCAL_TIME") })),
    })),
  });
  assert.deepEqual(withoutClock(toolRequest), withoutClock(screenRequest));
  assert.match(toolRequest.messages[0].content[0].text, /USER_PORTIONS: \[\{"name":"Pirinç pilavı","grams":230,"unit":null\}\]/);
  assert.match(toolRequest.messages[0].content[0].text, /DAY_ENTRIES: \[\{"meal":"breakfast","name":"Simit","kcal":280\}\]/);
});

// =====================================================================================================================
// update_meal_entry
// =====================================================================================================================

test("update_meal_entry: gram değişince kalori ve makrolar ekrandaki gibi ölçeklenir; kart önce → sonra; geri al eski değerleri yazar", async () => {
  const { world, ctx, run, undo } = setup();
  const id = world.seedEntry();
  aliasFor(ctx.turn.refs, "meal_entry", id);

  const outcome = await run("update_meal_entry", { entry: "m1", grams: 200 });
  const reply = body(outcome);
  assert.equal(reply.status, "applied");
  assert.deepEqual(world.rpcCalls("update_meal_entry")[0].args, {
    p_entry_id: id,
    p_eaten_on: TODAY,
    p_meal: "lunch",
    p_name: "Tavuklu pilav",
    p_quantity: 1,
    p_unit: "porsiyon",
    p_grams: 200,
    p_kcal: 416,
    p_protein_g: 25.6,
    p_carbs_g: 48,
    p_fat_g: 12,
  });
  assert.deepEqual(reply.result, {
    updated: { meal: "lunch", id: "m1", name: "Tavuklu pilav", kcal: 416, protein_g: 25.6, carbs_g: 48, fat_g: 12, quantity: 1, unit: "porsiyon", grams: 200 },
    date: TODAY,
  });
  assert.doesNotMatch(outcome.toolResult.content, UUID_IN_TEXT);
  assert.equal(outcome.action.title, "Kalemi düzenle: Tavuklu pilav");
  assert.deepEqual(outcome.action.diff, [
    { label: "Miktar", before: "1 porsiyon · 250 g", after: "1 porsiyon · 200 g" },
    { label: "Kalori", before: "520 kcal", after: "416 kcal" },
    { label: "Makrolar", before: "32 g protein · 60 g karbonhidrat · 15 g yağ", after: "25,6 g protein · 48 g karbonhidrat · 12 g yağ" },
  ]);

  assert.equal((await undo(outcome.action.id)).ok, true);
  const restored = world.entries.get(id);
  assert.deepEqual([restored.grams, restored.kcal, restored.protein_g, restored.carbs_g, restored.fat_g], [250, 520, 32, 60, 15]);
});

test("update_meal_entry: açıkça verilen değer ölçeklemeyi ezer; ad, öğün ve gün değişir", async () => {
  const { world, ctx, run } = setup();
  const id = world.seedEntry({ unit: "g", quantity: 250 });
  aliasFor(ctx.turn.refs, "meal_entry", id);

  const outcome = await run("update_meal_entry", { entry: "m1", grams: 200, kcal: 450, name: "Tavuk göğüslü pilav", meal: "dinner", date: YESTERDAY });
  assert.equal(body(outcome).status, "applied");
  const args = world.rpcCalls("update_meal_entry")[0].args;
  // Ağırlık biriminde miktar da gramla değişir; kcal kullanıcının değeri, makrolar ölçeklenir.
  assert.deepEqual(
    [args.p_eaten_on, args.p_meal, args.p_name, args.p_quantity, args.p_grams, args.p_kcal, args.p_protein_g],
    [YESTERDAY, "dinner", "Tavuk göğüslü pilav", 200, 200, 450, 25.6],
  );
  assert.deepEqual(
    outcome.action.diff.map((row) => row.label),
    ["Ad", "Öğün", "Gün", "Miktar", "Kalori", "Makrolar"],
  );
  assert.deepEqual(outcome.action.diff.find((row) => row.label === "Gün"), { label: "Gün", before: "Bugün", after: "Dün" });
});

test("update_meal_entry: kalem sonradan değiştiyse geri alma reddedilir; zaten geri alınmışsa yazmadan başarı", async () => {
  const { world, ctx, run, undo, tool, phaseContext } = setup();
  const id = world.seedEntry();
  aliasFor(ctx.turn.refs, "meal_entry", id);

  const outcome = await run("update_meal_entry", { entry: "m1", kcal: 600 });
  world.editEntry(id, { name: "Pilav" });
  const undone = await undo(outcome.action.id);
  assert.equal(undone.ok, false);
  assert.equal(undone.error.code, "stale_record");
  assert.equal(world.entries.get(id).kcal, 600);

  const snapshot = { eaten_on: TODAY, meal: "lunch", name: "Pilav", quantity: 1, unit: "porsiyon", grams: 250, kcal: 600, protein_g: 32, carbs_g: 60, fat_g: 15 };
  const writes = world.rpcCalls("update_meal_entry").length;
  const retry = await tool("update_meal_entry").undo({ entryId: id, before: snapshot, after: { ...snapshot, kcal: 700 } }, phaseContext());
  assert.deepEqual(retry, { ok: true, value: null });
  assert.equal(world.rpcCalls("update_meal_entry").length, writes);
});

test("update_meal_entry: geçersiz girdi, bilinmeyen kimlik, değişiklik yok (hatasız no_change) ve tarih sınırı", async () => {
  const { world, ctx, run } = setup();
  const id = world.seedEntry();
  aliasFor(ctx.turn.refs, "meal_entry", id);

  assert.equal(body(await run("update_meal_entry", { entry: "m1" })).error, "invalid_input");
  assert.equal(body(await run("update_meal_entry", { entry: "t1", kcal: 5 })).error, "invalid_input");
  assert.equal(body(await run("update_meal_entry", { entry: "m7", kcal: 5 })).error, "unknown_ref");
  const same = await run("update_meal_entry", { entry: "m1", kcal: 520 });
  assert.equal(same.toolResult.is_error, undefined);
  assert.deepEqual(body(same), { status: "no_change", message: "Kalem zaten bu değerlerde; değişiklik yapılmadı." });
  assert.equal(same.action, null);
  assert.equal(world.toolCalls.rows.size, 0);
  assert.equal(body(await run("update_meal_entry", { entry: "m1", date: "2026-11-20" })).error, "date_out_of_range");
  assert.equal(body(await run("update_meal_entry", { entry: "m1", kcal: 10001 })).error, "invalid_input");
  assert.equal(body(await run("update_meal_entry", { entry: "m1", id: "00000000-0000-4000-8000-000000000001", kcal: 1 })).error, "invalid_input");
  world.entries.delete(id);
  assert.equal(body(await run("update_meal_entry", { entry: "m1", kcal: 300 })).error, "not_found");
  assert.equal(world.rpcCalls("update_meal_entry").length, 0);
});

// =====================================================================================================================
// delete_nutrition_record
// =====================================================================================================================

test("delete_nutrition_record: öğün kalemi onay kartı ister; onayda silinir, geri al aynı değerlerle yeniden ekler", async () => {
  const { world, run, approve, undo } = setup();
  const id = world.seedEntry({ food_id: null, source: "ai", raw_input: "öğlen tavuklu pilav" });

  await run("get_nutrition_day", { date: TODAY });
  const outcome = await run("delete_nutrition_record", { record: "m1" });
  const reply = body(outcome);
  assert.equal(reply.status, "awaiting_user_approval");
  assert.equal(world.rpcCalls("delete_meal_entry").length, 0, "onaysız silinmez");
  assert.deepEqual(
    [outcome.action.status, outcome.action.risk, outcome.action.title, outcome.action.lines],
    ["pending", "approval", "Sil: Tavuklu pilav · 520 kcal · 32 g protein", ["Öğle · Bugün", "32 g protein · 60 g karbonhidrat · 15 g yağ"]],
  );

  const approved = await approve(outcome.action.id);
  assert.equal(approved.ok, true);
  assert.equal(approved.action.status, "applied");
  assert.deepEqual(world.rpcCalls("delete_meal_entry").map((entry) => entry.args), [{ p_entry_id: id }]);
  assert.equal(world.entries.size, 0);

  const undone = await undo(outcome.action.id);
  assert.equal(undone.ok, true);
  const [restore] = world.rpcCalls("add_meal_entries");
  assert.deepEqual(restore.args, {
    p_eaten_on: TODAY,
    p_items: [{ meal: "lunch", name: "Tavuklu pilav", quantity: 1, unit: "porsiyon", grams: 250, kcal: 520, protein_g: 32, carbs_g: 60, fat_g: 15, food_id: null, source: "ai" }],
    p_raw_input: "öğlen tavuklu pilav",
  });
  const [restored] = [...world.entries.values()];
  assert.notEqual(restored.id, id, "kimlik yenilenir");
});

test("delete_nutrition_record: kart hazırlandıktan sonra kalem değiştiyse onayda silinmez", async () => {
  const { world, ctx, run, approve } = setup();
  const id = world.seedEntry();
  aliasFor(ctx.turn.refs, "meal_entry", id);

  const outcome = await run("delete_nutrition_record", { record: "m1" });
  world.editEntry(id, { kcal: 300 });
  const approved = await approve(outcome.action.id);
  assert.equal(approved.ok, false);
  assert.equal(approved.error.code, "stale_record");
  assert.equal(world.entries.has(id), true);
});

test("delete_nutrition_record: su kaydı onayla silinir, geri al yeniden ekler", async () => {
  const { world, run, approve, undo } = setup();
  const id = world.seedWater(YESTERDAY, 250);

  await run("get_nutrition_day", { date: YESTERDAY });
  const outcome = await run("delete_nutrition_record", { record: "w1" });
  assert.deepEqual([outcome.action.title, outcome.action.lines], ["Su kaydını sil: 250 ml", ["Dün"]]);

  assert.equal((await approve(outcome.action.id)).ok, true);
  assert.deepEqual(world.rpcCalls("delete_water_log").map((entry) => entry.args), [{ p_log_id: id }]);
  assert.equal((await undo(outcome.action.id)).ok, true);
  assert.deepEqual(world.rpcCalls("add_water_log").map((entry) => entry.args), [{ p_logged_on: YESTERDAY, p_amount_ml: 250 }]);
});

test("delete_nutrition_record: kilo onayla silinir; geri al değeri geri yazar, bu arada yeni kilo yazıldıysa reddeder", async () => {
  let ctx = setup();
  ctx.world.seedWeight(TODAY, 72.5);
  await ctx.run("get_nutrition_day", { date: TODAY });
  let outcome = await ctx.run("delete_nutrition_record", { record: "k1" });
  assert.equal(outcome.action.title, "Kilo kaydını sil: 72,5 kg");
  assert.equal((await ctx.approve(outcome.action.id)).ok, true);
  assert.deepEqual(ctx.world.rpcCalls("delete_weight_log").map((entry) => entry.args), [{ p_logged_on: TODAY }]);
  assert.equal((await ctx.undo(outcome.action.id)).ok, true);
  assert.equal(ctx.world.weights.get(TODAY).weight_kg, 72.5);

  ctx = setup();
  ctx.world.seedWeight(TODAY, 72.5);
  await ctx.run("get_nutrition_day", { date: TODAY });
  outcome = await ctx.run("delete_nutrition_record", { record: "k1" });
  await ctx.approve(outcome.action.id);
  ctx.world.seedWeight(TODAY, 71);
  const undone = await ctx.undo(outcome.action.id);
  assert.equal(undone.ok, false);
  assert.equal(undone.error.code, "stale_record");
  assert.equal(ctx.world.weights.get(TODAY).weight_kg, 71);
});

test("delete_nutrition_record: bilinmeyen ya da yanlış biçimli kimlik", async () => {
  const { world, run } = setup();
  world.seedEntry();

  assert.equal(body(await run("delete_nutrition_record", { record: "m1" })).error, "unknown_ref", "önce listelenmeli");
  assert.equal(body(await run("delete_nutrition_record", { record: "t1" })).error, "invalid_input");
  assert.equal(body(await run("delete_nutrition_record", { record: "00000000-0000-4000-8000-000000000001" })).error, "invalid_input");
  assert.equal(body(await run("delete_nutrition_record", {})).error, "invalid_input");
  assert.equal(world.toolCalls.rows.size, 0, "kart açılmadı");
});
