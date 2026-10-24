import assert from "node:assert/strict";
import test from "node:test";

import { getProgressPercent, getRemainingKcal, sumMacros } from "../../lib/features/nutrition/calculations.ts";
import { getNutritionErrorMessage } from "../../lib/features/nutrition/errors.ts";
import {
  entryToMealDraft,
  isCorrectedItem,
  parseDraftNumber,
  resolveLibraryFoodId,
  sumValidDrafts,
  toLibraryFoodValues,
  toMealDraft,
  toMealEntryInput,
  validateMealDraft,
} from "../../lib/features/nutrition/meal-draft.ts";

const LIBRARY_ID = "0b6f3c1e-8a4d-4f7e-9c2a-1d5e6f7a8b9c";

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

test("sumMacros DB hassasiyetinde toplar", () => {
  assert.deepEqual(
    sumMacros([
      { kcal: 100.4, protein_g: 0.15, carbs_g: 1.05, fat_g: 0.1 },
      { kcal: 200.4, protein_g: 0.1, carbs_g: 2, fat_g: 0.2 },
    ]),
    { kcal: 301, protein_g: 0.3, carbs_g: 3.1, fat_g: 0.3 },
  );
  assert.deepEqual(sumMacros([]), { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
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
  assert.equal(isCorrectedItem(validated.value, item), false);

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

test("isCorrectedItem besin değeri düzeltmesini algılar, öğün değişikliğini düzeltme saymaz", () => {
  const item = parseItem();
  const draft = toMealDraft(item, "k");

  assert.equal(isCorrectedItem(validateMealDraft({ ...draft, meal: "dinner" }).value, item), false);
  assert.equal(isCorrectedItem(validateMealDraft({ ...draft, kcal: "600" }).value, item), true);
  assert.equal(isCorrectedItem(validateMealDraft({ ...draft, name: "Fındık lahmacun" }).value, item), true);
  assert.equal(isCorrectedItem(validateMealDraft({ ...draft, grams: "" }).value, item), true);
});

test("resolveLibraryFoodId ad değiştiyse yanlış kütüphane eşleşmesini düşürür", () => {
  const item = parseItem({ name: "Kefir", library_food_id: LIBRARY_ID });
  const draft = toMealDraft(item, "k");

  assert.equal(resolveLibraryFoodId(validateMealDraft(draft).value, item), LIBRARY_ID);
  assert.equal(resolveLibraryFoodId(validateMealDraft({ ...draft, kcal: "90", name: " kefir " }).value, item), LIBRARY_ID);
  assert.equal(resolveLibraryFoodId(validateMealDraft({ ...draft, name: "Ayran" }).value, item), null);
  assert.equal(resolveLibraryFoodId(validateMealDraft(draft).value, parseItem()), null);
});

test("toMealEntryInput source ai ve kütüphane bağlantısıyla RPC kalemi üretir", () => {
  const values = validateMealDraft(toMealDraft(parseItem(), "k")).value;

  assert.deepEqual(toMealEntryInput(values, LIBRARY_ID), {
    meal: "lunch",
    name: "Lahmacun",
    quantity: 2,
    unit: "adet",
    grams: 360,
    kcal: 540,
    protein_g: 24.5,
    carbs_g: 70,
    fat_g: 18,
    food_id: LIBRARY_ID,
    source: "ai",
  });
  assert.equal(toMealEntryInput(values, null).food_id, null);
});

test("toLibraryFoodValues yenen miktarı tek porsiyon olarak saklar", () => {
  const values = validateMealDraft(toMealDraft(parseItem(), "k")).value;

  assert.deepEqual(toLibraryFoodValues(values), {
    name: "Lahmacun",
    servingDescription: "2 adet",
    servingGrams: 360,
    kcal: 540,
    protein_g: 24.5,
    carbs_g: 70,
    fat_g: 18,
  });
  const noAmount = validateMealDraft(toMealDraft(parseItem({ quantity: null, unit: null, grams: null }), "k")).value;
  assert.equal(toLibraryFoodValues(noAmount).servingDescription, null);
  assert.equal(toLibraryFoodValues(noAmount).servingGrams, null);
});

test("sumValidDrafts yalnız geçerli taslakları toplar", () => {
  const drafts = [
    toMealDraft(parseItem(), "a"),
    toMealDraft(parseItem({ name: "Ayran", kcal: 76, protein_g: 3.4, carbs_g: 5.3, fat_g: 4.4 }), "b"),
    { ...toMealDraft(parseItem(), "c"), kcal: "geçersiz" },
  ];

  assert.deepEqual(sumValidDrafts(drafts), { kcal: 616, protein_g: 27.9, carbs_g: 75.3, fat_g: 22.4, invalidCount: 1 });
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
