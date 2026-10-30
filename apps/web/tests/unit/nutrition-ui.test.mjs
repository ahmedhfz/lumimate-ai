import assert from "node:assert/strict";
import test from "node:test";

import { getProgressPercent, getRemainingKcal } from "../../lib/features/nutrition/calculations.ts";
import { getNutritionErrorMessage } from "../../lib/features/nutrition/errors.ts";
import {
  editMealDraft,
  entryToMealDraft,
  parseDraftNumber,
  startMealDraftEdit,
  toMealDraft,
  validateMealDraft,
} from "../../lib/features/nutrition/meal-draft.ts";

function parseItem(overrides = {}) {
  return {
    meal: "lunch",
    name: "Lahmacun",
    quantity: 2,
    unit: "adet",
    grams: 360,
    kcal: 540,
    protein_g: 24.5,
    carbs_g: 70,
    fat_g: 18,
    confidence: 0.8,
    library_food_id: null,
    ...overrides,
  };
}

test("getNutritionErrorMessage RPC kodlarını Türkçe mesaja eşler, ham mesajı göstermez", () => {
  assert.match(getNutritionErrorMessage({ code: "22023", message: "Invalid meal item: x" }, "Hata"), /geçersiz/);
  assert.match(getNutritionErrorMessage({ code: "P0002" }, "Hata"), /bulunamadı/);
  assert.match(getNutritionErrorMessage({ code: "42501" }, "Hata"), /Oturum/);
  assert.match(getNutritionErrorMessage({ code: "23505" }, "Hata"), /barkod/);
  assert.equal(getNutritionErrorMessage({ code: "XX000", message: "internal detail" }, "Öğün kaydedilemedi."), "Öğün kaydedilemedi.");
  assert.equal(getNutritionErrorMessage(null, "Yedek"), "Yedek");
});

test("getRemainingKcal kalan ve aşımı ayırır, getProgressPercent 0–100 arasında kalır", () => {
  assert.deepEqual(getRemainingKcal(2000, 1450), { over: false, amount: 550 });
  assert.deepEqual(getRemainingKcal(2000, 2000), { over: false, amount: 0 });
  assert.deepEqual(getRemainingKcal(2000, 2300), { over: true, amount: 300 });
  assert.equal(getProgressPercent(500, 2000), 25);
  assert.equal(getProgressPercent(3000, 2000), 100);
  assert.equal(getProgressPercent(10, 0), 0);
  assert.equal(getProgressPercent(Number.NaN, 100), 0);
});

test("parseDraftNumber virgüllü ondalığı kabul eder, sayı olmayanı NaN döner", () => {
  assert.equal(parseDraftNumber(""), null);
  assert.equal(parseDraftNumber("  "), null);
  assert.equal(parseDraftNumber("1,5"), 1.5);
  assert.equal(parseDraftNumber("12.25"), 12.25);
  assert.ok(Number.isNaN(parseDraftNumber("-3")));
  assert.ok(Number.isNaN(parseDraftNumber("1e3")));
  assert.ok(Number.isNaN(parseDraftNumber("abc")));
});

test("toMealDraft ve validateMealDraft AI kalemini değiştirmeden geri çevirir", () => {
  const item = parseItem();
  const draft = toMealDraft(item, "k1");

  assert.equal(draft.quantity, "2");
  assert.equal(draft.unit, "adet");

  const validated = validateMealDraft(draft);
  assert.equal(validated.ok, true);
  assert.deepEqual(validated.value, {
    meal: "lunch",
    name: "Lahmacun",
    quantity: 2,
    unit: "adet",
    grams: 360,
    kcal: 540,
    protein_g: 24.5,
    carbs_g: 70,
    fat_g: 18,
  });

  const nullable = validateMealDraft(toMealDraft(parseItem({ quantity: null, unit: null, grams: null }), "k2"));
  assert.equal(nullable.ok, true);
  assert.equal(nullable.value.quantity, null);
  assert.equal(nullable.value.unit, null);
  assert.equal(nullable.value.grams, null);
});

test("validateMealDraft DB sınırlarını ve yuvarlanmış değeri uygular", () => {
  const base = toMealDraft(parseItem(), "k");
  const invalidCases = [
    { name: "   " },
    { name: "a".repeat(121) },
    { unit: "b".repeat(31) },
    { kcal: "" },
    { kcal: "10000,6" },
    { kcal: "abc" },
    { quantity: "0" },
    { quantity: "0,004" },
    { grams: "5000,06" },
    { protein_g: "1000,1" },
    { fat_g: "-1" },
    { kcal: "1.200" },
    { kcal: "540,0" },
  ];

  for (const patch of invalidCases) {
    const result = validateMealDraft({ ...base, ...patch });
    assert.equal(result.ok, false, JSON.stringify(patch));
    assert.equal(typeof result.error, "string");
  }

  const rounded = validateMealDraft({ ...base, name: "  Ayran ", unit: " ", kcal: " 100 ", protein_g: "", carbs_g: "12,34", grams: "200,04", quantity: "1,256" });
  assert.equal(rounded.ok, true);
  assert.equal(rounded.value.name, "Ayran");
  assert.equal(rounded.value.unit, null);
  assert.equal(rounded.value.kcal, 100);
  assert.equal(rounded.value.protein_g, 0);
  assert.equal(rounded.value.carbs_g, 12.3);
  assert.equal(rounded.value.grams, 200);
  assert.equal(rounded.value.quantity, 1.26);
});

test("entryToMealDraft kayıtlı kalemi düzenleme taslağına çevirir", () => {
  const draft = entryToMealDraft({
    id: "e1",
    eaten_on: "2026-10-20",
    meal: "breakfast",
    name: "Simit",
    quantity: null,
    unit: null,
    grams: 120,
    kcal: 280,
    protein_g: 9,
    carbs_g: 52,
    fat_g: 4,
    food_id: null,
    source: "ai",
    raw_input: "simit",
    created_at: "",
    updated_at: "",
  });

  assert.equal(draft.key, "e1");
  assert.equal(draft.quantity, "");
  assert.equal(draft.grams, "120");
  assert.equal(validateMealDraft(draft).ok, true);
});

test("toMealDraft ondalığı virgülle gösterir ve doğrulama aynı değeri geri okur", () => {
  const draft = toMealDraft(parseItem({ quantity: 1.5, protein_g: 12.6 }), "k");

  assert.equal(draft.quantity, "1,5");
  assert.equal(draft.protein_g, "12,6");
  const validated = validateMealDraft(draft);
  assert.equal(validated.ok, true);
  assert.equal(validated.value.quantity, 1.5);
  assert.equal(validated.value.protein_g, 12.6);
});

// Kayıtlı kalem düzenlemesi: açılıştaki değerlere oranla türetme (editMealDraft).
function startEdit(overrides = {}) {
  return startMealDraftEdit(toMealDraft(parseItem(overrides), "e1"));
}

function edits(edit, ...changes) {
  return changes.reduce((current, [key, value]) => editMealDraft(current, key, value), edit);
}

const nutrients = (draft) => [draft.kcal, draft.protein_g, draft.carbs_g, draft.fat_g];

test("editMealDraft gram değişince kcal ve makroları açılıştaki gram oranıyla ölçekler", () => {
  // Lahmacun: 2 adet, 360 g, 540 kcal, P 24,5 / K 70 / Y 18.
  const half = edits(startEdit(), ["grams", "180"]).draft;
  assert.equal(half.grams, "180");
  assert.deepEqual(nutrients(half), ["270", "12,3", "35", "9"]);
  // Adetli kalemde gram düzeltmesi adedi değiştirmez (tanelerin ağırlığı düzeltildi).
  assert.equal(half.quantity, "2");
  assert.equal(half.unit, "adet");

  // Ara yazımlar ("1" → "18" → "180") yuvarlama biriktirmez; açılıştaki grama dönünce değerler aynen geri gelir.
  const typed = edits(startEdit(), ["grams", "1"], ["grams", "18"], ["grams", "180"]).draft;
  assert.deepEqual(nutrients(typed), nutrients(half));
  const back = edits(startEdit(), ["grams", "180"], ["grams", "360"]).draft;
  assert.deepEqual(nutrients(back), ["540", "24,5", "70", "18"]);

  // Ölçeklenen taslak kayıtta doğrulamadan geçer.
  const validated = validateMealDraft(half);
  assert.equal(validated.ok, true);
  assert.equal(validated.value.kcal, 270);
  assert.equal(validated.value.protein_g, 12.3);
});

test("editMealDraft elle yazılan kcal/makro alanını bir daha değiştirmez, diğerleri ölçeklenmeye devam eder", () => {
  const edit = edits(startEdit(), ["protein_g", "30"], ["grams", "180"]);
  assert.deepEqual(nutrients(edit.draft), ["270", "30", "35", "9"]);

  const kcalEdited = edits(startEdit(), ["kcal", "500"], ["grams", "720"]).draft;
  assert.deepEqual(nutrients(kcalEdited), ["500", "49", "140", "36"]);

  // Ad ve öğün değişimi türetmeyi etkilemez.
  const renamed = edits(startEdit(), ["name", "Pide"], ["meal", "dinner"], ["grams", "180"]).draft;
  assert.equal(renamed.name, "Pide");
  assert.equal(renamed.meal, "dinner");
  assert.equal(renamed.kcal, "270");
});

test("editMealDraft açılışta gram yoksa ya da yeni gram geçersizse ölçeklemez", () => {
  for (const grams of [null, 0]) {
    const draft = edits(startEdit({ grams }), ["grams", "200"]).draft;
    assert.equal(draft.grams, "200", String(grams));
    assert.deepEqual(nutrients(draft), ["540", "24,5", "70", "18"], String(grams));
  }

  for (const grams of ["", "  ", "abc", "0", "0,04", "-5", "1e3", "5000,1", "180,"]) {
    const draft = edits(startEdit(), ["grams", grams]).draft;
    assert.equal(draft.grams, grams);
    assert.deepEqual(nutrients(draft), ["540", "24,5", "70", "18"], JSON.stringify(grams));
  }

  // Geçersiz ara değer son geçerli ölçeği bozmaz (kutu silinip yeniden yazılırken).
  const cleared = edits(startEdit(), ["grams", "180"], ["grams", ""]).draft;
  assert.deepEqual(nutrients(cleared), ["270", "12,3", "35", "9"]);
});

test("editMealDraft kcal'i tam sayıya, makroları 0,1 g'a yuvarlar; gramı DB hassasiyetinde okur", () => {
  const base = { quantity: null, unit: null, grams: 100, kcal: 155, protein_g: 13, carbs_g: 1.1, fat_g: 11 };
  const third = edits(startEdit(base), ["grams", "33"]).draft;
  // 51,15 kcal · 4,29 · 0,363 · 3,63
  assert.deepEqual(nutrients(third), ["51", "4,3", "0,4", "3,6"]);

  const comma = edits(startEdit(base), ["grams", "33,3"]).draft;
  // 51,615 kcal · 4,329 · 0,3663 · 3,663
  assert.deepEqual(nutrients(comma), ["52", "4,3", "0,4", "3,7"]);

  // "150,04" DB'de 150,0 saklanır; ölçek de 150 g'a göredir.
  const rounded = edits(startEdit(base), ["grams", "150,04"]).draft;
  assert.deepEqual(nutrients(rounded), ["233", "19,5", "1,7", "16,5"]);
});

test("editMealDraft adet değişince gramı (ve besin değerlerini) adet oranıyla günceller", () => {
  const three = edits(startEdit(), ["quantity", "3"]).draft;
  assert.equal(three.grams, "540");
  assert.deepEqual(nutrients(three), ["810", "36,8", "105", "27"]);

  const oneAndHalf = edits(startEdit(), ["quantity", "1,5"]).draft;
  assert.equal(oneAndHalf.grams, "270");

  // Birim değiştiyse adet–gram bağı kopar; elle yazılan gram da adetten türetilmez.
  const unitChanged = edits(startEdit(), ["unit", "dilim"], ["quantity", "3"]).draft;
  assert.equal(unitChanged.grams, "360");
  assert.equal(unitChanged.kcal, "540");
  const gramsTyped = edits(startEdit(), ["grams", "300"], ["quantity", "3"]).draft;
  assert.equal(gramsTyped.grams, "300");
  assert.equal(gramsTyped.kcal, "450");

  // Geçersiz adet ve gramsız kalemde türetme yok.
  assert.equal(edits(startEdit(), ["quantity", "0"]).draft.grams, "360");
  const noGrams = edits(startEdit({ grams: null, quantity: 1, unit: "porsiyon" }), ["quantity", "2"]).draft;
  assert.equal(noGrams.grams, "");
  assert.equal(noGrams.kcal, "540");
});

test("editMealDraft gram/ml birimli kalemde miktarı gramla birlikte değiştirir", () => {
  // "Öğün ekle" gramlı kalemi miktar = gram, birim "g" yazar.
  const rice = { name: "Pilav", quantity: 150, unit: "g", grams: 150, kcal: 195, protein_g: 3.8, carbs_g: 42, fat_g: 0.5 };
  const more = edits(startEdit(rice), ["grams", "200"]).draft;
  assert.equal(more.quantity, "200");
  assert.deepEqual(nutrients(more), ["260", "5,1", "56", "0,7"]);

  const byQuantity = edits(startEdit(rice), ["quantity", "200"]).draft;
  assert.equal(byQuantity.grams, "200");
  assert.equal(byQuantity.kcal, "260");

  const drink = { name: "Ayran", quantity: 1, unit: "litre", grams: 1000, kcal: 380, protein_g: 18, carbs_g: 28, fat_g: 20 };
  assert.equal(edits(startEdit(drink), ["grams", "250"]).draft.quantity, "0,25");

  // Elle yazılan miktar gramdan türetilmez.
  const quantityTyped = edits(startEdit(rice), ["quantity", "150"], ["grams", "200"]).draft;
  assert.equal(quantityTyped.quantity, "150");
});
