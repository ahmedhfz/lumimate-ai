import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { groundMealParseResult } from "../../lib/ai/nutrition/grounding.ts";
import { NUTRITION_MEAL_PROMPT_VERSION, validateMealParseOutput } from "../../lib/ai/nutrition/meal-parser.ts";
import { NUTRITION_PLATE_PROMPT_VERSION } from "../../lib/ai/nutrition/plate-parser.ts";
import { getReferenceIndex } from "../../lib/nutrition-reference/dataset.ts";

// Gerçek Claude çıktılarıyla regresyon (AI çağrısı yok): 2026-10-30'da canlı alınan öğün cümleleri ve tabak
// fotoğraflarının ham cevapları saklanır; bugünkü doğrulayıcı + bağlama hattının sonucu (kaynak, referans, kcal) kayda
// geçirilir. Eşleştirici ya da referans verisi değişip sonuç değişirse test düşer: değişikliğin bilinçli olduğu
// doğrulanıp fixture'daki expected güncellenir. Prompt sürümü değişince fixture gerçek anahtarla yeniden alınmalıdır.

const fixture = JSON.parse(readFileSync(new URL("../fixtures/nutrition-ai-outputs.json", import.meta.url), "utf8"));
const index = getReferenceIndex();

const ground = (raw) =>
  groundMealParseResult(raw, index).items.map((item) => ({
    name: item.name,
    value_source: item.value_source,
    reference_id: item.reference?.id ?? null,
    kcal: item.kcal,
  }));

// 2026-11-16: istemler v3/v2 oldu (added_fat_g alanı). Fixture v2/v1 çıktılarıdır; yeni alanı taşımaz, doğrulayıcı onu
// null sayar ve bağlama regresyonu aynı kalır. Yeniden alım gerçek anahtarla (ücretli) yapılır ve kullanıcı onayı ister;
// o zamana kadar bu kontrol "todo" olarak görünür (başarısız sayılmaz, çıktıda yazar).
const fixtureCurrent =
  fixture.prompt_versions.meal === NUTRITION_MEAL_PROMPT_VERSION && fixture.prompt_versions.plate === NUTRITION_PLATE_PROMPT_VERSION;

test(
  "fixture güncel prompt sürümleriyle alınmıştır",
  { todo: fixtureCurrent ? false : "fixture eski istemle alındı; gerçek anahtarla yeniden alınmalı (added_fat_g)" },
  () => {
    assert.equal(fixture.prompt_versions.meal, NUTRITION_MEAL_PROMPT_VERSION);
    assert.equal(fixture.prompt_versions.plate, NUTRITION_PLATE_PROMPT_VERSION);
  },
);

for (const [kind, cases] of [
  ["öğün", fixture.meals],
  ["tabak", fixture.plates],
]) {
  test(`gerçek ${kind} çıktıları doğrulanır ve aynı referanslara bağlanır (${cases.length} vaka)`, () => {
    for (const { input, raw, expected } of cases) {
      assert.equal(validateMealParseOutput(raw).ok, true, input);
      assert.deepEqual(ground(raw), expected, input);
    }
  });
}

test("Türkçe ad dosyası ile üretilen referans verisi senkron", () => {
  const names = JSON.parse(readFileSync(new URL("../../../../scripts/food-reference/tr-names.json", import.meta.url), "utf8"));
  const foods = JSON.parse(readFileSync(new URL("../../lib/nutrition-reference/foods.json", import.meta.url), "utf8")).foods;
  const byId = new Map(foods.map((row) => [row[0], row]));
  const ids = Object.keys(names);

  for (const id of ids) {
    const row = byId.get(id);
    assert.ok(row, `${id} foods.json'da yok`);
    assert.equal(row[2], names[id].name, id);
    assert.deepEqual(row[3], names[id].aliases, id);
  }
  assert.equal(foods.filter((row) => row[2]).length, ids.length, "Türkçe adlı satır sayısı ad dosyasıyla aynı");
});
