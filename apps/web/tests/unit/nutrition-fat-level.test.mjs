import assert from "node:assert/strict";
import test from "node:test";

import { groundMealItem } from "../../lib/ai/nutrition/grounding.ts";
import {
  FAT_QUESTION_MIN_G,
  fatPreferencesFrom,
  fatQuestionFrom,
  fatShiftLabel,
  parseStoredFat,
  withRememberedLevel,
} from "../../lib/features/nutrition/fat-level.ts";
import {
  composeTotals,
  fromParsedItem,
  fromRecentFood,
  itemFatShift,
  itemTotals,
  mergeComposeItems,
  parseStoredDraft,
  toComposeEntryInput,
  withFatLevel,
} from "../../lib/features/nutrition/meal-compose.ts";
import { buildReferenceIndex } from "../../lib/nutrition-reference/search.ts";

// Yağ sorusu: yalnız AI'ın belirgin pişirme yağı kattığı kalemde çıkar, seçim kalemin kcal ve yağını değiştirir, kayda
// fat_level yazılır ve aynı yemek bir dahaki sefere kullanıcının son seçimiyle açılır.

function parsed(overrides = {}) {
  return {
    meal: "dinner",
    name: "Patates kızartması",
    quantity: 1,
    unit: "porsiyon",
    grams: 100,
    kcal: 470,
    protein_g: 5,
    carbs_g: 55,
    fat_g: 25,
    confidence: 0.8,
    library_food_id: null,
    usda_query: null,
    added_fat_g: 15,
    value_source: "estimate",
    reference: null,
    alternatives: [],
    ...overrides,
  };
}

test("soru yalnız belirgin pişirme yağında açılır; kütüphane kalemi ve eşik altı sorulmaz", () => {
  assert.deepEqual(fatQuestionFrom(parsed()), { per100: 15, fixed: null, level: "normal", remembered: false });
  assert.equal(fatQuestionFrom(parsed({ added_fat_g: null })), null);
  assert.equal(fatQuestionFrom(parsed({ added_fat_g: undefined })), null, "alanı taşımayan eski cevap");
  assert.equal(fatQuestionFrom(parsed({ added_fat_g: FAT_QUESTION_MIN_G - 0.1 })), null);
  assert.equal(fatQuestionFrom(parsed({ library_food_id: "lib-1" })), null);
  assert.deepEqual(fatQuestionFrom(parsed({ grams: null, added_fat_g: 12 })), { per100: null, fixed: 12, level: "normal", remembered: false });
  assert.equal(fatQuestionFrom(parsed({ fat_g: 4, added_fat_g: 12 })), null, "yağ kalemin toplam yağına kırpılır, eşiğin altına iner");
});

test("az yağı yarıya indirir, bol iki katına çıkarır; kalori 9 kcal/g ile değişir", () => {
  const item = fromParsedItem(parsed(), "k1");
  assert.deepEqual(itemTotals(item), { kcal: 470, protein_g: 5, carbs_g: 55, fat_g: 25 });

  const more = withFatLevel(item, "more");
  assert.deepEqual(itemTotals(more), { kcal: 605, protein_g: 5, carbs_g: 55, fat_g: 40 });
  assert.equal(fatShiftLabel(itemFatShift(more)), "+15 g yağ · +135 kcal");

  const less = withFatLevel(item, "less");
  assert.deepEqual(itemTotals(less), { kcal: 403, protein_g: 5, carbs_g: 55, fat_g: 17.5 });
  assert.equal(fatShiftLabel(itemFatShift(less)), "−8 g yağ · −67 kcal");
  assert.equal(fatShiftLabel(itemFatShift(item)), "");
});

test("gram değişince pişirme yağı da oranla değişir; gramsız kalemde sabit kalır", () => {
  const more = withFatLevel(fromParsedItem(parsed(), "k1"), "more");
  const double = { ...more, grams: 200 };
  assert.equal(itemFatShift(double).fat_g, 30);
  assert.equal(itemTotals(double).fat_g, 80);

  const fixed = withFatLevel(fromParsedItem(parsed({ grams: null, added_fat_g: 12 }), "k2"), "less");
  assert.deepEqual(itemFatShift(fixed), { fat_g: -6, kcal: -54 });
});

test("kayıt seçilen seviyeyi taşır; soru sorulmayan kalemde fat_level gönderilmez", () => {
  const more = withFatLevel(fromParsedItem(parsed(), "k1"), "more");
  const entry = toComposeEntryInput(more, "dinner");
  assert.equal(entry.fat_level, "more");
  assert.equal(entry.kcal, 605);
  assert.equal(entry.fat_g, 40);

  assert.equal(toComposeEntryInput(fromParsedItem(parsed(), "k2"), "dinner").fat_level, "normal", "atlanan soru normal yazılır");
  const plain = toComposeEntryInput(fromParsedItem(parsed({ added_fat_g: null }), "k3"), "dinner");
  assert.equal("fat_level" in plain, false);
  const recent = toComposeEntryInput(fromRecentFood({ name: "Ayran", grams: 200, unit: "ml", quantity: 200, kcal: 76, protein_g: 4, carbs_g: 6, fat_g: 4, food_id: null }, "k4"), "lunch");
  assert.equal("fat_level" in recent, false);
});

test("son seçim yemek adına göre hatırlanır ve yeni soruyu o seviyeyle açar", () => {
  const preferences = fatPreferencesFrom([
    { name: "Patates Kızartması", fat_level: "more" },
    { name: "patates kızartması", fat_level: "less" },
    { name: "Pilav", fat_level: "normal" },
    { name: "Bozuk", fat_level: "extra" },
  ]);
  assert.equal(preferences.get("patates kizartmasi"), "more", "en yeni kayıt kazanır");
  assert.equal(preferences.has("bozuk"), false);

  const item = fromParsedItem(parsed(), "k1", preferences);
  assert.equal(item.fat.level, "more");
  assert.equal(item.fat.remembered, true);
  assert.equal(itemTotals(item).kcal, 605);

  // "normal" hatırlansa da işaret çıkmaz (zaten varsayılan); kullanıcı seçince işaret kalkar.
  const rice = withRememberedLevel(fatQuestionFrom(parsed({ name: "Pilav" })), "Pilav", preferences);
  assert.deepEqual(rice, { per100: 15, fixed: null, level: "normal", remembered: false });
  assert.equal(withFatLevel(item, "less").fat.remembered, false);
});

test("birleştirme ve taslak saklama yağ sorusunu korur", () => {
  const first = withFatLevel(fromParsedItem(parsed(), "k1"), "more");
  const second = fromParsedItem(parsed(), "k2");
  const merged = mergeComposeItems(first, second);
  assert.equal(merged.grams, 200);
  assert.equal(itemFatShift(merged).fat_g, 30);

  const stored = parseStoredDraft(
    JSON.stringify({ v: 1, items: [first, { ...second, fat: { per100: "x" } }], slot: "dinner", seq: 2 }),
  );
  assert.deepEqual(stored.items[0].fat, first.fat);
  assert.equal(stored.items[1].fat, null, "bozuk soru düşer, kalem kalır");
  assert.equal(parseStoredFat({ per100: 10, fixed: 4, level: "less" }), null, "iki taban birden olamaz");
  assert.equal(composeTotals(stored.items).kcal, 605 + 470);
});

test("besin referansına bağlanan kalemde pişirme yağı referansın yağına kırpılır; kütüphane kaleminde düşer", () => {
  const index = buildReferenceIndex([
    ["fries", "Potatoes, french fried, all types, salt added in processing, frozen, oven-heated", "Patates kızartması", [], 170, 2.7, 26.1, 6.4, []],
  ]);
  const grounded = groundMealItem(
    { ...parsed({ usda_query: "Potatoes, french fried, all types, salt added in processing, frozen, oven-heated", kcal: 280 }), added_fat_g: 20 },
    index,
  );
  assert.equal(grounded.value_source, "reference");
  assert.equal(grounded.fat_g, 6.4);
  assert.equal(grounded.added_fat_g, 6.4);

  const library = groundMealItem({ ...parsed({ library_food_id: "lib-1" }) }, index);
  assert.equal(library.added_fat_g, null);
});
