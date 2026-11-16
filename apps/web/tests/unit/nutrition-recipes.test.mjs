import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  composeDuplicates,
  formatPortionCount,
  fromLibraryHit,
  itemTotals,
  mergeComposeItems,
  parsePortionCount,
  parseStoredDraft,
  quickPortions,
  toComposeEntryInput,
  validateCompose,
  withPortionCount,
} from "../../lib/features/nutrition/meal-compose.ts";
import {
  QUICK_FATS,
  fatShareOfKcal,
  fromQuickFat,
  fromRecipe,
  fromRecipeIngredient,
  isAddedFatIngredient,
  recipePortion,
  toRecipeIngredients,
  toRecipeRecord,
  validateRecipe,
} from "../../lib/features/nutrition/recipes.ts";
import { searchFoods } from "../../lib/nutrition-reference/food-search.ts";
import { buildReferenceIndex } from "../../lib/nutrition-reference/search.ts";

// Ev yemeği tarifi: malzemeler (yağ ayrı ve görünür), verim (porsiyon ya da pişmiş ağırlık), porsiyon önizlemesi ve
// tarifin öğüne kendi birimiyle eklenmesi. Veritabanı (save_recipe) aynı hesabı yapar: pgTAP testindeki sayılarla
// (2202 kcal / 6 kepçe = 367 kcal) karşılaştırılır.

let seq = 0;
const key = () => `t${(seq += 1)}`;

function ingredient(name, grams, values, extra = {}) {
  return fromRecipeIngredient(
    { name, quantity: grams, unit: "g", grams, kcal: values[0], protein_g: values[1], carbs_g: values[2], fat_g: values[3], food_id: null, estimated: false, ...extra },
    key(),
  );
}

const BEANS = () => ingredient("Kuru fasulye, çiğ", 500, [1665, 105, 300, 6]);
const OIL = () => fromRecipeIngredient({ name: "Zeytinyağı", quantity: 4, unit: "yemek kaşığı", grams: 54, kcal: 477, protein_g: 0, carbs_g: 0, fat_g: 54, food_id: null, estimated: false }, key());
const ONION = () => ingredient("Soğan", 150, [60, 1.5, 14, 0.2], { estimated: true });

const FASULYE_ROW = {
  id: "recipe-1",
  name: "Kuru fasulye",
  kcal: 367,
  protein_g: 17.8,
  carbs_g: 52.3,
  fat_g: 10,
  serving_grams: 300,
  recipe_servings: 6,
  recipe_unit: "kepçe",
  recipe_total_grams: 1800,
};

test("ön ayarlı yağlar besin referansıyla aynı (id, değer, kaşık gramı)", () => {
  const foods = JSON.parse(readFileSync(new URL("../../lib/nutrition-reference/foods.json", import.meta.url), "utf8")).foods;
  const byId = new Map(foods.map((row) => [row[0], row]));
  for (const fat of QUICK_FATS) {
    const row = byId.get(fat.referenceId);
    assert.ok(row, fat.referenceId);
    assert.ok(row[2].startsWith(fat.name), `${fat.name} ↔ ${row[2]}`);
    assert.deepEqual(fat.per100, { kcal: row[4], protein_g: row[5], carbs_g: row[6], fat_g: row[7] });
    const spoon = row[8].find(([label]) => label === "1 tbsp" || label === "1 tablespoon");
    assert.equal(fat.spoonGrams, spoon[1], fat.name);
  }
});

test("yağ malzemesi yağ oranından ya da adından tanınır; yağlı/yağsız ürünler sayılmaz", () => {
  assert.equal(isAddedFatIngredient(OIL()), true);
  assert.equal(isAddedFatIngredient(fromQuickFat(QUICK_FATS[2], key())), true, "tereyağı (%81 yağ)");
  assert.equal(isAddedFatIngredient({ name: "Sıvı yağ", per100: null, portion: null }), true);
  assert.equal(isAddedFatIngredient({ name: "Tereyağı", per100: null, portion: null }), true);
  assert.equal(isAddedFatIngredient({ name: "Margarin", per100: null, portion: null }), true);
  assert.equal(isAddedFatIngredient(ingredient("Tam yağlı süt", 200, [122, 6.4, 9.6, 6.6])), false);
  assert.equal(isAddedFatIngredient({ name: "Yağsız yoğurt", per100: null, portion: null }), false);
  assert.equal(isAddedFatIngredient(BEANS()), false);
});

test("ön ayarlı yağ 2 yemek kaşığıdır ve kayda kaşıkla yazılır", () => {
  const oil = fromQuickFat(QUICK_FATS[0], key());
  assert.equal(oil.grams, 27);
  const [input] = toRecipeIngredients([oil]);
  assert.deepEqual(input, {
    name: "Zeytinyağı",
    quantity: 2,
    unit: "yemek kaşığı",
    grams: 27,
    kcal: 239,
    protein_g: 0,
    carbs_g: 0,
    fat_g: 27,
    food_id: null,
    estimated: false,
  });
});

test("porsiyon önizlemesi veritabanı hesabıyla aynı; yağın payı ayrı gösterilir", () => {
  const items = [BEANS(), OIL(), ONION()];
  assert.deepEqual(recipePortion(items, { servings: 6, unit: "kepçe", totalGrams: 1800 }), {
    values: { kcal: 367, protein_g: 17.8, carbs_g: 52.3, fat_g: 10 },
    grams: 300,
  });
  assert.deepEqual(recipePortion(items, { servings: null, unit: null, totalGrams: 2000 }).values.kcal, 110);
  assert.equal(recipePortion(items, { servings: 4, unit: "kase", totalGrams: null }).grams, null);
  assert.equal(Math.round(fatShareOfKcal(items) * 100), 22);
});

test("tarif doğrulaması ad, malzeme ve verimi ister; birim yalnız porsiyonla gider", () => {
  const items = [BEANS(), OIL()];
  const yieldOf = (servingsText, totalGramsText = "", unit = "kepçe") => ({ servingsText, unit, totalGramsText });

  assert.equal(validateRecipe("  ", items, yieldOf("6")).field, "name");
  assert.equal(validateRecipe("Fasulye", [], yieldOf("6")).field, "ingredients");
  assert.equal(validateRecipe("Fasulye", items, yieldOf("")).field, "servings");
  assert.equal(validateRecipe("Fasulye", items, yieldOf("0")).field, "servings");
  assert.equal(validateRecipe("Fasulye", items, yieldOf("101")).field, "servings");
  assert.equal(validateRecipe("Fasulye", items, yieldOf("", "1,5")).field, "total");
  assert.equal(validateRecipe("Fasulye", items, yieldOf("0,1")).field, "servings", "bir porsiyon 5 kg'ı geçmez ya da değer sınırı");

  assert.deepEqual(validateRecipe(" Kuru fasulye ", items, yieldOf("4,5", "1800")), {
    ok: true,
    value: { name: "Kuru fasulye", servings: 4.5, unit: "kepçe", totalGrams: 1800 },
  });
  assert.deepEqual(validateRecipe("Mercimek", items, yieldOf("", "2000")), {
    ok: true,
    value: { name: "Mercimek", servings: null, unit: null, totalGrams: 2000 },
  });
  const bad = [BEANS(), { ...ONION(), grams: null }];
  const invalid = validateRecipe("Fasulye", bad, yieldOf("6"));
  assert.equal(invalid.field, "ingredients");
  assert.equal(invalid.key, bad[1].key);
});

test("kayıtlı malzeme düzenlemeye aynı değerlerle döner ve aynı biçimde yeniden yazılır", () => {
  const row = { name: "Soğan", quantity: 2, unit: "adet", grams: 150, kcal: 60, protein_g: 1.5, carbs_g: 14, fat_g: 0.2, food_id: "food-1", estimated: true };
  const item = fromRecipeIngredient(row, key());
  assert.equal(item.estimated, true);
  assert.deepEqual(toRecipeIngredients([item]), [row]);
});

test("porsiyonlu tarif öğüne kendi birimiyle eklenir; yarım ve 1,5 porsiyon tek dokunuş", () => {
  const recipe = toRecipeRecord(FASULYE_ROW);
  const item = fromRecipe(recipe, key());
  assert.deepEqual(item.portion, { unit: "kepçe", count: 1, perUnit: { kcal: 367, protein_g: 17.8, carbs_g: 52.3, fat_g: 10 }, gramsPerUnit: 300 });
  assert.deepEqual(toComposeEntryInput(item, "dinner"), {
    meal: "dinner",
    name: "Kuru fasulye",
    quantity: 1,
    unit: "kepçe",
    grams: 300,
    kcal: 367,
    protein_g: 17.8,
    carbs_g: 52.3,
    fat_g: 10,
    food_id: "recipe-1",
    source: "library",
  });

  const more = withPortionCount(item, 1.5);
  assert.deepEqual(itemTotals(more), { kcal: 551, protein_g: 26.7, carbs_g: 78.4, fat_g: 15 });
  assert.equal(toComposeEntryInput(more, "dinner").grams, 450);
  assert.equal(validateCompose([withPortionCount(item, parsePortionCount("abc"))]).ok, false);
  assert.deepEqual(quickPortions(item), [], "porsiyon çipleri ayrıdır (½, 1, 1½, 2)");

  const noWeight = fromRecipe(toRecipeRecord({ ...FASULYE_ROW, serving_grams: null, recipe_total_grams: null }), key());
  assert.equal(toComposeEntryInput(noWeight, "dinner").grams, null);
});

test("yalnız pişmiş ağırlığı verilen tarif gramla eklenir (250 g, hızlı gram çipleri)", () => {
  const recipe = toRecipeRecord({ ...FASULYE_ROW, kcal: 110, protein_g: 5, carbs_g: 15, fat_g: 3, serving_grams: 100, recipe_servings: null, recipe_unit: null });
  assert.equal(recipe.unit, null);
  const item = fromRecipe(recipe, key());
  assert.equal(item.portion, null);
  assert.equal(item.grams, 250);
  assert.deepEqual(itemTotals(item), { kcal: 275, protein_g: 12.5, carbs_g: 37.5, fat_g: 7.5 });
  assert.deepEqual(quickPortions(item).map((portion) => portion.grams), [150, 200, 250, 300]);
});

test("porsiyon sayısı yazısı: virgül, yarım işareti ve sınırlar", () => {
  assert.equal(parsePortionCount("1,5"), 1.5);
  assert.equal(parsePortionCount(" 2 "), 2);
  assert.equal(parsePortionCount("½"), 0.5);
  assert.equal(parsePortionCount("1½"), 1.5);
  assert.equal(parsePortionCount("0"), null);
  assert.equal(parsePortionCount("0,1"), null);
  assert.equal(parsePortionCount("51"), null);
  assert.equal(parsePortionCount("bir"), null);
  assert.equal(formatPortionCount(0.5), "½");
  assert.equal(formatPortionCount(1.5), "1½");
  assert.equal(formatPortionCount(2), "2");
  assert.equal(formatPortionCount(1.25), "1,25");
});

test("aynı tarif iki kez eklenirse birleştirilebilir (porsiyonlar toplanır)", () => {
  const recipe = toRecipeRecord(FASULYE_ROW);
  const first = fromRecipe(recipe, "a");
  const second = withPortionCount(fromRecipe(recipe, "b"), 0.5);
  const [duplicate] = composeDuplicates([first, second], "dinner", true);
  assert.deepEqual(duplicate, { key: "b", of: "a", mergeable: true });
  assert.equal(mergeComposeItems(first, second).portion.count, 1.5);
});

test("taslak saklama tarif porsiyonunu korur, bozuk porsiyonu düşürür", () => {
  const item = withPortionCount(fromRecipe(toRecipeRecord(FASULYE_ROW), "a"), 2);
  const stored = parseStoredDraft(JSON.stringify({ v: 1, items: [item, { ...item, key: "b", portion: { unit: "kepçe" } }], slot: "dinner", seq: 2 }));
  assert.deepEqual(stored.items[0].portion, item.portion);
  assert.equal(stored.items[1].portion, null);
});

test("arama tarifleri işaretler ve tarif malzemesinde çiğ hâli öne alır", () => {
  const index = buildReferenceIndex([
    ["rice-raw", "Rice, white, long-grain, raw", "Pirinç, beyaz, çiğ", ["çiğ pirinç"], 365, 7.1, 80, 0.7, []],
    ["rice-boiled", "Rice, white, cooked", "Pirinç, beyaz, haşlanmış", ["haşlanmış pirinç"], 130, 2.7, 28, 0.3, []],
  ]);
  const rows = [
    { ...FASULYE_ROW, name: "Pirinç pilavım", aliases: [], serving_description: "1 kepçe", source: "recipe" },
    { id: "p1", name: "Pirinç cipsi", aliases: [], serving_description: "1 paket", serving_grams: 30, kcal: 120, protein_g: 2, carbs_g: 25, fat_g: 1, source: "open_food_facts" },
  ];
  const meal = searchFoods("pirinç", rows, index);
  assert.deepEqual(meal.reference.map((hit) => hit.id), ["rice-boiled", "rice-raw"]);
  assert.equal(meal.library[0].recipe, true);
  assert.equal(meal.library[0].recipe_unit, "kepçe");
  assert.equal("recipe" in meal.library[1], false);

  const recipe = searchFoods("pirinç", rows, index, { preferRaw: true });
  assert.deepEqual(recipe.reference.map((hit) => hit.id), ["rice-raw", "rice-boiled"]);

  const added = fromLibraryHit(meal.library[0], "k");
  assert.equal(added.portion.unit, "kepçe");
  assert.equal(added.portion.gramsPerUnit, 300);
});
