import assert from "node:assert/strict";
import test from "node:test";

import {
  addedMessage,
  buildWeeklyBars,
  buildWeightTrend,
  clampLabelAmount,
  confirmLabelFor,
  defaultMealForTime,
  describeAmount,
  entryToMealInput,
  formatKg,
  formatLitres,
  formatMacroLine,
  formatMealTime,
  formatSignedKg,
  hideEntries,
  labelToDraftSource,
  libraryFoodToMealInput,
  mealStartTime,
  planLabelAmount,
  sameMacroTargets,
  stepGoalValue,
  weightChartPoints,
  weightDiffTone,
} from "../../lib/features/nutrition/view-model.ts";
import { validateMealDraft, toMealDraft } from "../../lib/features/nutrition/meal-draft.ts";

// İstanbul UTC+3 (yaz saati yok): 05:00 İstanbul = 02:00 UTC.
const istanbul = (hhmm) => new Date(`2026-10-21T${hhmm}:00+03:00`);

test("defaultMealForTime AI ayrıştırıcısının saat kuralıyla aynı öğünü seçer (İstanbul saati)", () => {
  assert.equal(defaultMealForTime(istanbul("04:59")), "snack");
  assert.equal(defaultMealForTime(istanbul("05:00")), "breakfast");
  assert.equal(defaultMealForTime(istanbul("10:59")), "breakfast");
  assert.equal(defaultMealForTime(istanbul("11:00")), "lunch");
  assert.equal(defaultMealForTime(istanbul("15:59")), "lunch");
  assert.equal(defaultMealForTime(istanbul("16:00")), "snack");
  assert.equal(defaultMealForTime(istanbul("18:00")), "dinner");
  assert.equal(defaultMealForTime(istanbul("22:59")), "dinner");
  assert.equal(defaultMealForTime(istanbul("23:00")), "snack");
  assert.equal(defaultMealForTime(istanbul("00:30")), "snack");
});

test("onay etiketi ve başarı metni öğüne göre çekimlenir", () => {
  assert.equal(confirmLabelFor(["lunch", "lunch"]), "Öğle yemeğine ekle");
  assert.equal(confirmLabelFor(["breakfast"]), "Kahvaltıya ekle");
  assert.equal(confirmLabelFor(["snack", "dinner"]), "Öğünlere ekle");
  assert.equal(addedMessage(["Muz"], ["snack"]), "Muz ara öğüne eklendi");
  assert.equal(addedMessage(["A", "B", "C"], ["dinner", "dinner", "dinner"]), "3 kalem akşam yemeğine eklendi");
  assert.equal(addedMessage(["A", "B"], ["dinner", "lunch"]), "2 kalem eklendi");
});

test("biçimlendirme: kilo tek ondalık, işaretli fark tipografik eksi, litre, saat", () => {
  assert.equal(formatKg(78), "78,0");
  assert.equal(formatKg(76.45), "76,5");
  assert.equal(formatSignedKg(-0.6), "−0,6");
  assert.equal(formatSignedKg(0.04), "0,0");
  assert.equal(formatSignedKg(1.25), "+1,3");
  assert.equal(formatLitres(1500), "1,5 L");
  assert.equal(formatLitres(2000), "2 L");
  assert.equal(formatLitres(1250), "1,25 L");
  assert.equal(formatMealTime("2026-10-21T05:15:00Z"), "08:15");
  assert.equal(formatMealTime("geçersiz"), null);
  assert.equal(formatMealTime(null), null);
});

test("mealStartTime öğünün en erken kaydının saatini verir (liste sırasından bağımsız)", () => {
  const entries = [
    { created_at: "2026-10-21T09:40:00Z" },
    { created_at: "2026-10-21T05:15:00Z" },
    { created_at: "geçersiz" },
    { created_at: null },
  ];
  assert.equal(mealStartTime(entries), "08:15");
  assert.equal(mealStartTime([{ created_at: null }]), null);
  assert.equal(mealStartTime([]), null);
});

test("buildWeightTrend penceredeki ilk ve son kayıttan fark çıkarır, boş günleri atlar", () => {
  const week = [77.1, null, 77.0, null, 76.6, 76.5, 76.4].map((weight_kg, i) => ({ day: `2026-10-${15 + i}`, weight_kg }));
  const trend = buildWeightTrend(week);
  assert.deepEqual(trend.points.map((p) => p.index), [0, 2, 4, 5, 6]);
  assert.equal(trend.diffKg, -0.7);
  assert.equal(trend.referenceKg, 77.1);

  const single = buildWeightTrend([{ day: "2026-10-21", weight_kg: 80 }]);
  assert.equal(single.diffKg, null);
  assert.equal(single.referenceKg, 80);
  assert.deepEqual(buildWeightTrend(null), { points: [], diffKg: null, referenceKg: null });
});

test("weightDiffTone hedefe göre renk tonu verir", () => {
  assert.equal(weightDiffTone(-0.6, "lose"), "good");
  assert.equal(weightDiffTone(0.6, "lose"), "warn");
  assert.equal(weightDiffTone(0.6, "gain"), "good");
  assert.equal(weightDiffTone(-0.6, "gain"), "warn");
  assert.equal(weightDiffTone(-0.6, "maintain"), "neutral");
  assert.equal(weightDiffTone(0, "lose"), "neutral");
});

test("weightChartPoints gün sırasına göre x, sınırlı y üretir; düz seride orta çizgi", () => {
  const points = weightChartPoints([{ index: 0, kg: 77 }, { index: 6, kg: 76 }]);
  assert.deepEqual(points[0], { x: 0, y: 8 });
  assert.deepEqual(points[1], { x: 130, y: 40 });
  const flat = weightChartPoints([{ index: 3, kg: 70 }, { index: 4, kg: 70 }]);
  assert.equal(flat[0].y, 24);
  assert.equal(flat[1].x, 86.7);
  assert.deepEqual(weightChartPoints([]), []);
});

test("buildWeeklyBars kayıtlı günlerden ortalama alır, hedefi aşan ve bugünkü günü işaretler", () => {
  const week = [
    { day: "2026-10-19", kcal: 0, entry_count: 0 },
    { day: "2026-10-20", kcal: 3000, entry_count: 4 },
    { day: "2026-10-21", kcal: 1000, entry_count: 2 },
  ];
  const result = buildWeeklyBars(week, 2000, "2026-10-21");
  assert.equal(result.average, 2000);
  assert.equal(result.loggedDays, 2);
  assert.equal(result.overDays, 1);
  assert.equal(result.bars[0].heightPct, 0);
  assert.equal(result.bars[0].logged, false);
  assert.equal(result.bars[1].over, true);
  assert.equal(result.bars[2].isToday, true);
  assert.ok(Math.abs(result.bars[1].heightPct - 100 / 1.08) < 0.01);
  assert.equal(buildWeeklyBars([{ day: "2026-10-21", kcal: 0, entry_count: 0 }], 2000, "2026-10-21").average, null);
});

test("entryToMealInput silinen kaydı aynı değerlerle geri ekler, bilinmeyen kaynağı manual yapar", () => {
  const entry = {
    meal: "snack",
    name: "Çiğ badem",
    quantity: 1,
    unit: "avuç",
    grams: 25,
    kcal: 145,
    protein_g: 5.3,
    carbs_g: 5.4,
    fat_g: 12.5,
    food_id: "f1",
    source: "library",
  };
  assert.deepEqual(entryToMealInput(entry), { ...entry });
  assert.equal(entryToMealInput({ ...entry, source: "garip" }).source, "manual");
});

test("libraryFoodToMealInput kütüphane kalemini bir porsiyon olarak ekler", () => {
  const food = {
    id: "f2",
    name: "Yulaflı kahvaltı kâsesi",
    serving_description: "1 kâse (250 g)",
    serving_grams: 250,
    kcal: 390,
    protein_g: 14.5,
    carbs_g: 58,
    fat_g: 10.2,
  };
  assert.deepEqual(libraryFoodToMealInput(food, "breakfast"), {
    meal: "breakfast",
    name: "Yulaflı kahvaltı kâsesi",
    quantity: 1,
    unit: "porsiyon",
    grams: 250,
    kcal: 390,
    protein_g: 14.5,
    carbs_g: 58,
    fat_g: 10.2,
    food_id: "f2",
    source: "library",
  });
});

const LABEL = {
  product_name: "Kakaolu yulaf bar",
  serving_grams: 40,
  per_100_unit: "g",
  per_100: { kcal: 412, protein_g: 9.5, carbs_g: 58.3, fat_g: 14.8 },
  per_serving: { kcal: 165, protein_g: 3.8, carbs_g: 23.3, fat_g: 5.9 },
  notes: null,
};

test("planLabelAmount 100 g değerini tercih eder, yalnız porsiyon varsa porsiyon sayar, kalori yoksa null", () => {
  assert.deepEqual(planLabelAmount(LABEL), { mode: "grams", unit: "g", defaultAmount: 40, step: 10, min: 1, max: 5000 });
  const servingOnly = { ...LABEL, per_100_unit: null, per_100: { kcal: null, protein_g: null, carbs_g: null, fat_g: null } };
  assert.equal(planLabelAmount(servingOnly).mode, "servings");
  const unreadable = { ...servingOnly, per_serving: { kcal: null, protein_g: 2, carbs_g: null, fat_g: null } };
  assert.equal(planLabelAmount(unreadable), null);
  assert.equal(planLabelAmount({ ...LABEL, serving_grams: null }).defaultAmount, 100);
});

test("labelToDraftSource miktarla ölçekler ve onay kartı doğrulamasından geçer", () => {
  const plan = planLabelAmount(LABEL);
  const source = labelToDraftSource(LABEL, plan, 60, "snack");
  assert.deepEqual(source, {
    meal: "snack",
    name: "Kakaolu yulaf bar",
    quantity: 60,
    unit: "g",
    grams: 60,
    kcal: 247,
    protein_g: 5.7,
    carbs_g: 35,
    fat_g: 8.9,
  });
  assert.equal(validateMealDraft(toMealDraft(source, "k")).ok, true);

  const servingOnly = { ...LABEL, product_name: null, per_100_unit: null, per_100: { kcal: null, protein_g: null, carbs_g: null, fat_g: null } };
  const servings = labelToDraftSource(servingOnly, planLabelAmount(servingOnly), 1.5, "lunch");
  assert.equal(servings.name, "Paketli ürün");
  assert.equal(servings.unit, "porsiyon");
  assert.equal(servings.grams, 60);
  assert.equal(servings.kcal, 248);
  assert.equal(clampLabelAmount(plan, 0), 1);
  assert.equal(clampLabelAmount(plan, Number.NaN), 40);
});

test("stepGoalValue adımın katına oturur ve sınırda kalır", () => {
  assert.equal(stepGoalValue("kcal", 2676, 1), 2700);
  assert.equal(stepGoalValue("kcal", 2676, -1), 2650);
  assert.equal(stepGoalValue("kcal", 2700, 1), 2750);
  assert.equal(stepGoalValue("kcal", 800, -1), 800);
  assert.equal(stepGoalValue("protein", 0, -1), 0);
  assert.equal(stepGoalValue("water", 2500, 1), 2750);
  assert.equal(stepGoalValue("water", 6000, 1), 6000);
  assert.equal(sameMacroTargets({ kcal: 1, protein: 2, carbs: 3, fat: 4, water: 5 }, { kcal: 1, protein: 2, carbs: 3, fat: 4, water: 9 }), true);
});

test("formatMacroLine makroları Türkçe ondalık ve bölünmez boşlukla yazar", () => {
  assert.equal(formatMacroLine(23.24, 64.2, 12), "P 23,2 g · K 64,2 g · Y 12 g");
});

test("describeAmount miktar ve gramı yazar, gramla aynı miktarı tekrar etmez", () => {
  assert.equal(describeAmount({ quantity: 1, unit: "kase", grams: 250 }), "1 kase · 250 g");
  assert.equal(describeAmount({ quantity: 100, unit: "g", grams: 100 }), "100 g");
  assert.equal(describeAmount({ quantity: 1.5, unit: "porsiyon", grams: null }), "1,5 porsiyon");
  assert.equal(describeAmount({ quantity: null, unit: "avuç", grams: 25 }), "avuç · 25 g");
  assert.equal(describeAmount({ quantity: null, unit: null, grams: null }), "");
});

test("hideEntries geri alınabilir silmede kalemi, öğün ve gün toplamlarını ve bugünün çubuğunu düşer", () => {
  const entries = [
    { id: "a", meal: "breakfast", kcal: 300, protein_g: 10.2, carbs_g: 40.1, fat_g: 8 },
    { id: "b", meal: "breakfast", kcal: 120, protein_g: 4.1, carbs_g: 10, fat_g: 6.3 },
    { id: "c", meal: "snack", kcal: 90, protein_g: 1, carbs_g: 20, fat_g: 0.5 },
  ];
  const meal = (name, list) => ({
    meal: name,
    entry_count: list.length,
    kcal: list.reduce((sum, entry) => sum + entry.kcal, 0),
    protein_g: list.reduce((sum, entry) => sum + entry.protein_g, 0),
    carbs_g: list.reduce((sum, entry) => sum + entry.carbs_g, 0),
    fat_g: list.reduce((sum, entry) => sum + entry.fat_g, 0),
  });
  const day = {
    date: "2026-10-23",
    entries,
    meals: [meal("breakfast", entries.slice(0, 2)), meal("lunch", []), meal("dinner", []), meal("snack", entries.slice(2))],
    totals: { ...meal("all", entries), meal: undefined },
    water_ml: 500,
  };
  const week = [
    { day: "2026-10-22", kcal: 2000, entry_count: 4 },
    { day: "2026-10-23", kcal: 510, entry_count: 3 },
  ];

  const same = hideEntries(day, week, new Set());
  assert.equal(same.day, day);
  assert.equal(same.week, week);
  assert.equal(hideEntries(day, week, new Set(["yok"])).day, day);

  const { day: shown, week: shownWeek } = hideEntries(day, week, new Set(["b"]));
  assert.deepEqual(shown.entries.map((entry) => entry.id), ["a", "c"]);
  assert.deepEqual(shown.meals[0], { meal: "breakfast", entry_count: 1, kcal: 300, protein_g: 10.2, carbs_g: 40.1, fat_g: 8 });
  assert.equal(shown.meals[3], day.meals[3]);
  assert.equal(shown.totals.entry_count, 2);
  assert.equal(shown.totals.kcal, 390);
  assert.equal(shown.totals.protein_g, 11.2);
  assert.equal(shown.totals.fat_g, 8.5);
  assert.equal(shown.water_ml, 500);
  assert.deepEqual(shownWeek, [week[0], { day: "2026-10-23", kcal: 390, entry_count: 2 }]);
  assert.equal(hideEntries(day, null, new Set(["b"])).week, null);
});
