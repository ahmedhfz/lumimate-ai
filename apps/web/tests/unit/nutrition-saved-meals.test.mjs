import assert from "node:assert/strict";
import test from "node:test";
import { fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// Kayıtlı öğün (favori) ve tarif servisleri: saf dönüşümler (öğünden kayda, kayıttan taslağa) ve RPC argümanları.
// Supabase istemcisi sahtedir; veritabanına gidilmez. Servisler "@/..." içe aktardığı için kancalar yüklenir.
registerRouteHooks();

const { savedItemsFromEntries, suggestSavedMealName, savedMealNameError, toSavedMealRecord, fromSavedMeal } = await import(
  "../../lib/features/nutrition/saved-meals.ts"
);
const { toComposeEntries } = await import("../../lib/features/nutrition/meal-compose.ts");
const { deleteSavedMeal, fetchSavedMeals, saveSavedMeal } = await import("../../lib/features/nutrition/services/saved-meals.ts");
const { deleteRecipe, fetchRecipes, saveRecipe } = await import("../../lib/features/nutrition/services/recipes.ts");

function rpcClient(...responses) {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => {
      calls.push({ name, args });
      return responses.shift() ?? { data: null, error: null };
    },
  };
}

function entry(overrides = {}) {
  return {
    id: "e1",
    eaten_on: "2026-11-16",
    meal: "breakfast",
    name: "Menemen",
    quantity: 1,
    unit: "porsiyon",
    grams: 220,
    kcal: 265,
    protein_g: 14,
    carbs_g: 9,
    fat_g: 19,
    food_id: null,
    source: "ai",
    raw_input: "menemen",
    fat_level: "more",
    created_at: "2026-11-16T08:00:00Z",
    updated_at: "2026-11-16T08:00:00Z",
    ...overrides,
  };
}

test("öğünden kayıtlı öğün kalemleri: miktar ve değerler kalır, öğün ve kaynak atılır", () => {
  assert.deepEqual(savedItemsFromEntries([entry(), entry({ id: "e2", name: "Ekmek", quantity: 2, unit: "dilim", grams: "50", kcal: 130, food_id: "f1" })]), [
    { name: "Menemen", quantity: 1, unit: "porsiyon", grams: 220, kcal: 265, protein_g: 14, carbs_g: 9, fat_g: 19, food_id: null },
    { name: "Ekmek", quantity: 2, unit: "dilim", grams: 50, kcal: 130, protein_g: 14, carbs_g: 9, fat_g: 19, food_id: "f1" },
  ]);
});

test("ad önerisi kalem adlarından, 60 karaktere sığmayanlar +N", () => {
  assert.equal(suggestSavedMealName(["Menemen", "Ekmek", "Beyaz peynir"]), "Menemen, Ekmek, Beyaz peynir");
  const long = suggestSavedMealName(["Izgara tavuk göğsü", "Bulgur pilavı", "Mevsim salata", "Yoğurt", "Ayran", "Çay"]);
  assert.ok(long.length <= 60, long);
  assert.match(long, /^Izgara tavuk göğsü, Bulgur pilavı, Mevsim salata.* \+\d$/);
  assert.equal(suggestSavedMealName(["x".repeat(80)]).length, 60);
  assert.equal(suggestSavedMealName([]), "");
  assert.equal(savedMealNameError("  "), "Bu öğüne bir ad ver.");
  assert.match(savedMealNameError("x".repeat(61)), /60 karakter/);
  assert.equal(savedMealNameError("Kahvaltı tabağım"), null);
});

test("kayıtlı öğün satırı sıraya dizilir; taslağa aynı miktar ve değerlerle seçili öğüne eklenir", () => {
  const record = toSavedMealRecord({
    id: "s1",
    name: "Kahvaltı tabağım",
    saved_meal_items: [
      { position: 1, name: "Ekmek", quantity: "2", unit: "dilim", grams: "50", kcal: "130", protein_g: "4", carbs_g: "24", fat_g: "1", food_id: null },
      { position: 0, name: "Menemen", quantity: null, unit: null, grams: 220, kcal: 265, protein_g: 14, carbs_g: 9, fat_g: 19, food_id: null },
    ],
  });
  assert.deepEqual(record.items.map((item) => item.name), ["Menemen", "Ekmek"]);
  assert.equal(record.kcal, 395);

  let seq = 0;
  const items = fromSavedMeal(record, () => `k${(seq += 1)}`);
  // Değerler 100 g'a çevrilip geri hesaplanır ("Son öğünler" ile aynı yol): kalori ve gram aynı, makrolarda en çok 0,1 g
  // yuvarlama farkı olabilir.
  const entries = toComposeEntries(items, "lunch", true);
  assert.deepEqual(
    entries.map(({ name, quantity, unit, grams, kcal, meal }) => ({ name, quantity, unit, grams, kcal, meal })),
    [
      { name: "Menemen", quantity: 220, unit: "g", grams: 220, kcal: 265, meal: "lunch" },
      { name: "Ekmek", quantity: 2, unit: "dilim", grams: 50, kcal: 130, meal: "lunch" },
    ],
  );
  assert.ok(Math.abs(entries[0].fat_g - 19) <= 0.1 + 1e-9, String(entries[0].fat_g));
});

test("saveSavedMeal save_saved_meal'ı çağırır; aynı ad anlaşılır hata olur", async () => {
  const items = savedItemsFromEntries([entry()]);
  const client = rpcClient({ data: { id: "s1", name: "Kahvaltı", user_id: "u", created_at: "", updated_at: "" }, error: null });
  const saved = await saveSavedMeal(client, { id: null, name: "  Kahvaltı ", items });
  assert.deepEqual(client.calls, [{ name: "save_saved_meal", args: { p_saved_meal_id: null, p_name: "Kahvaltı", p_items: items } }]);
  assert.deepEqual(saved, { ok: true, data: { id: "s1", name: "Kahvaltı", items, kcal: 265 } });

  const duplicate = await saveSavedMeal(rpcClient({ data: null, error: { code: "23505", message: "dup" } }), { id: null, name: "Kahvaltı", items });
  assert.deepEqual(duplicate, { ok: false, error: "Bu adla kayıtlı bir öğünün var; başka bir ad seç." });

  const gone = await deleteSavedMeal(rpcClient({ data: null, error: { code: "P0002", message: "gone" } }), "s1");
  assert.deepEqual(gone, { ok: true, data: undefined });
});

test("fetchSavedMeals kalemleri gömülü okur, en son güncellenen önce", async () => {
  const calls = fakeSupabase({
    tables: {
      saved_meals: () => ({
        data: [{ id: "s1", name: "Öğle", saved_meal_items: [{ position: 0, name: "Pilav", quantity: null, unit: null, grams: 150, kcal: 200, protein_g: 4, carbs_g: 40, fat_g: 3, food_id: null }] }],
        error: null,
      }),
    },
  });
  const result = await fetchSavedMeals(globalThis.__routeSupabase());
  assert.equal(result.status, "ready");
  assert.equal(result.data[0].kcal, 200);
  const [select, order, limit] = calls[0].ops;
  assert.match(select[1], /saved_meal_items\(position, name, quantity, unit, grams, kcal/);
  assert.deepEqual(order, ["order", "updated_at", { ascending: false }]);
  assert.deepEqual(limit, ["limit", 50]);
});

test("tarif servisleri: yalnız tarif satırları okunur, kayıt save_recipe ile, aynı ad anlaşılır hata", async () => {
  const calls = fakeSupabase({
    tables: {
      foods: () => ({
        data: [{ id: "r1", name: "Kuru fasulye", kcal: 367, protein_g: 17.8, carbs_g: 52.3, fat_g: 10, serving_grams: 300, recipe_servings: 6, recipe_unit: "kepçe", recipe_total_grams: 1800 }],
        error: null,
      }),
    },
  });
  const listed = await fetchRecipes(globalThis.__routeSupabase());
  assert.equal(listed.data[0].unit, "kepçe");
  assert.deepEqual(calls[0].ops[1], ["eq", "source", "recipe"]);

  const ingredients = [{ name: "Zeytinyağı", quantity: 2, unit: "yemek kaşığı", grams: 27, kcal: 239, protein_g: 0, carbs_g: 0, fat_g: 27, food_id: null, estimated: false }];
  const client = rpcClient({ data: { id: "r2", name: "Pilav", kcal: 300, protein_g: 5, carbs_g: 50, fat_g: 8, serving_grams: null, recipe_servings: 4, recipe_unit: "porsiyon", recipe_total_grams: null }, error: null });
  const saved = await saveRecipe(client, { id: null, name: "Pilav", servings: 4, unit: "porsiyon", totalGrams: null, ingredients });
  assert.deepEqual(client.calls[0], {
    name: "save_recipe",
    args: { p_recipe_id: null, p_name: "Pilav", p_servings: 4, p_unit: "porsiyon", p_total_grams: null, p_ingredients: ingredients },
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.data.servingGrams, null);

  const duplicate = await saveRecipe(rpcClient({ data: null, error: { code: "23505", message: "dup" } }), { id: null, name: "Pilav", servings: 4, unit: "porsiyon", totalGrams: null, ingredients });
  assert.deepEqual(duplicate, { ok: false, error: "Bu adla bir tarifin var; başka bir ad seç." });

  const removed = rpcClient({ data: null, error: null });
  assert.deepEqual(await deleteRecipe(removed, "r1"), { ok: true, data: undefined });
  assert.deepEqual(removed.calls, [{ name: "delete_food", args: { p_food_id: "r1" } }]);
});
