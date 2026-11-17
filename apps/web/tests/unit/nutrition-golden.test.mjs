import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { groundMealParseResult } from "../../lib/ai/nutrition/grounding.ts";
import { NUTRITION_MEAL_PROMPT_VERSION, validateMealParseOutput } from "../../lib/ai/nutrition/meal-parser.ts";
import { NUTRITION_PLATE_PROMPT_VERSION } from "../../lib/ai/nutrition/plate-parser.ts";
import { getReferenceIndex } from "../../lib/nutrition-reference/dataset.ts";

// Gerçek Claude çıktılarıyla regresyon (AI çağrısı yok): canlı modelden alınan öğün cümleleri ve tabak fotoğraflarının
// ham cevapları saklanır (alınma tarihi ve istem sürümü fixture'da); bugünkü doğrulayıcı + bağlama hattının sonucu
// (kaynak, referans, kcal) kayda geçirilir. Eşleştirici ya da referans verisi değişip sonuç değişirse test düşer:
// değişikliğin bilinçli olduğu doğrulanıp fixture'daki expected güncellenir. Prompt sürümü değişince fixture gerçek
// anahtarla (ücretli) yeniden alınmalıdır: apps/web/scripts/capture-nutrition-golden.mjs.

const fixture = JSON.parse(readFileSync(new URL("../fixtures/nutrition-ai-outputs.json", import.meta.url), "utf8"));
const index = getReferenceIndex();

const ground = (raw) =>
  groundMealParseResult(raw, index).items.map((item) => ({
    name: item.name,
    value_source: item.value_source,
    reference_id: item.reference?.id ?? null,
    kcal: item.kcal,
  }));

// Vakanın istem sürümü kendi prompt_version alanı, yoksa üst düzeydeki prompt_versions'tır. 2026-11-17'de 12 öğün vakası
// v3 istemiyle gerçek modelden yeniden alındı (scripts/capture-nutrition-golden.mjs, 12 çağrılık bütçe); 4 öğün ve 11
// tabak vakası hâlâ v2/v1 çıktısıdır: added_fat_g taşımaz, doğrulayıcı onu null sayar, bağlama regresyonu geçerlidir.
// Kalanlar yeniden alınana kadar sürüm kontrolü "todo" olarak görünür (başarısız sayılmaz, çıktıda eski vaka sayısını yazar).
const CURRENT_VERSIONS = { meal: NUTRITION_MEAL_PROMPT_VERSION, plate: NUTRITION_PLATE_PROMPT_VERSION };
const allCases = [...fixture.meals.map((row) => ["meal", row]), ...fixture.plates.map((row) => ["plate", row])];
const versionOf = (kind, row) => row.prompt_version ?? fixture.prompt_versions[kind];
const staleCases = allCases.filter(([kind, row]) => versionOf(kind, row) !== CURRENT_VERSIONS[kind]);

test(
  "fixture güncel prompt sürümleriyle alınmıştır",
  {
    todo:
      staleCases.length > 0
        ? `${staleCases.length}/${allCases.length} vaka eski istemle alındı; gerçek anahtarla yeniden alınmalı (added_fat_g)`
        : false,
  },
  () => {
    assert.deepEqual(
      staleCases.map(([kind, row]) => `${kind}: ${row.input}`),
      [],
    );
  },
);

test("güncel istemle alınan vakaların ham çıktısı added_fat_g taşır ve yağı aşmaz", () => {
  const current = allCases.filter(([kind, row]) => versionOf(kind, row) === CURRENT_VERSIONS[kind]);
  assert.ok(current.length > 0);
  for (const [, { input, raw }] of current) {
    for (const item of raw.items) {
      assert.ok("added_fat_g" in item, `${input}: ${item.name}`);
      assert.ok(item.added_fat_g === null || item.added_fat_g <= item.fat_g, `${input}: ${item.name}`);
    }
  }
});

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
