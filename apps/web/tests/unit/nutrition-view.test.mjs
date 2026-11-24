import assert from "node:assert/strict";
import test from "node:test";

import {
  addedMessage,
  buildWeeklyBars,
  buildWeightTrend,
  defaultMealForTime,
  describeAmount,
  entryToMealInput,
  formatKg,
  formatLitres,
  formatMacroLine,
  formatSignedKg,
  hideEntries,
  MEAL_DISPLAY_ORDER,
  mealEntriesInOrder,
  mealStartTime,
  sameMacroTargets,
  stepGoalValue,
  weightChartPoints,
  weightDayLine,
  weightDiffTone,
} from "../../lib/features/nutrition/view-model.ts";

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

test("başarı metni öğüne göre çekimlenir", () => {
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
});

test("mealStartTime öğünün en erken kaydının saatini verir (liste sırasından bağımsız)", () => {
  const entries = [
    { created_at: "2026-10-21T09:40:00Z" },
    { created_at: "2026-10-21T05:15:00Z" },
    { created_at: "geçersiz" },
    { created_at: null },
  ];
  assert.equal(mealStartTime(entries, "2026-10-21"), "08:15");
  assert.equal(mealStartTime([{ created_at: null }], "2026-10-21"), null);
  assert.equal(mealStartTime([], "2026-10-21"), null);
});

test("mealStartTime geçmiş güne sonradan girilen kaydın giriş saatini öğün saati saymaz (İstanbul günü)", () => {
  // Dünün kahvaltısı bugün 21:40'ta girildi: dünün satırında saat yok.
  assert.equal(mealStartTime([{ created_at: "2026-10-22T18:40:00Z" }], "2026-10-21"), null);
  // Aynı öğünde o gün girilen kayıt varsa saat ondan gelir; sonradan girilen daha erken görünse de sayılmaz.
  const mixed = [{ created_at: "2026-10-22T18:40:00Z" }, { created_at: "2026-10-21T06:05:00Z" }];
  assert.equal(mealStartTime(mixed, "2026-10-21"), "09:05");
  // Gün sınırı İstanbul saatine göre: 21:30Z = ertesi gün 00:30.
  assert.equal(mealStartTime([{ created_at: "2026-10-21T21:30:00Z" }], "2026-10-21"), null);
  assert.equal(mealStartTime([{ created_at: "2026-10-21T21:30:00Z" }], "2026-10-22"), "00:30");
});

test("öğünler sabit tür sırasında: kahvaltı, öğle, akşam, ara öğün (saat sırayı değiştirmez)", () => {
  assert.deepEqual(MEAL_DISPLAY_ORDER, ["breakfast", "lunch", "dinner", "snack"]);
  // Ara öğün öğleden önce girilmiş olsa da sırası değişmez: satırlar türe göre dizilir.
  const entries = [
    { id: "s", meal: "snack", created_at: "2026-10-21T07:00:00Z" },
    { id: "d", meal: "dinner", created_at: "2026-10-21T16:00:00Z" },
    { id: "l", meal: "lunch", created_at: "2026-10-21T09:30:00Z" },
    { id: "b", meal: "breakfast", created_at: "2026-10-21T05:00:00Z" },
  ];
  const rows = MEAL_DISPLAY_ORDER.map((meal) => mealEntriesInOrder(entries, meal).map((entry) => entry.id).join(""));
  assert.deepEqual(rows, ["b", "l", "d", "s"]);
});

test("mealEntriesInOrder aynı öğünün kalemlerini kayıt saatine göre dizer (geliş sırasından bağımsız)", () => {
  const entries = [
    { id: "c", meal: "breakfast", created_at: "2026-10-21T05:40:00Z" },
    { id: "x", meal: "lunch", created_at: "2026-10-21T04:00:00Z" },
    { id: "n", meal: "breakfast", created_at: null },
    { id: "a", meal: "breakfast", created_at: "2026-10-21T05:10:00Z" },
    { id: "g", meal: "breakfast", created_at: "geçersiz" },
    { id: "b", meal: "breakfast", created_at: "2026-10-21T05:10:00.000+00:00" },
  ];
  // Eşit saatte geliş sırası korunur; saati okunamayanlar sona.
  assert.deepEqual(mealEntriesInOrder(entries, "breakfast").map((entry) => entry.id), ["a", "b", "c", "n", "g"]);
  assert.deepEqual(mealEntriesInOrder(entries, "snack"), []);
  // Girdi dizisi değişmez.
  assert.deepEqual(entries.map((entry) => entry.id), ["c", "x", "n", "a", "g", "b"]);
});

test("mealEntriesInOrder aynı milisaniyedeki kalemlerde sunucunun ekleme sırasını korur (mikrosaniye farkı)", () => {
  // add_meal_entries tek çağrıdaki kalemlere mikrosaniye arayla artan created_at yazar; JS Date milisaniyeye yuvarlar.
  // get_nutrition_day zaten ekleme sırasıyla döndüğü için eşit saatte geliş sırası korunmalı.
  const entries = [
    { id: "pilav", meal: "lunch", created_at: "2026-11-24T09:30:00.123401+00:00" },
    { id: "cacik", meal: "lunch", created_at: "2026-11-24T09:30:00.123452+00:00" },
    { id: "ayran", meal: "lunch", created_at: "2026-11-24T09:30:00.123498+00:00" },
  ];
  assert.deepEqual(mealEntriesInOrder(entries, "lunch").map((entry) => entry.id), ["pilav", "cacik", "ayran"]);
});

test("weightDayLine kilo panelinin gün satırını Plan ve Gün Akışı'yla aynı yazar", () => {
  const NBSP = " ";
  assert.equal(weightDayLine("Bugün", "2026-10-30"), `Bugün${NBSP}· 30${NBSP}Ekim Cuma`);
  assert.equal(weightDayLine("Dün", "2026-10-29"), `Dün${NBSP}· 29${NBSP}Ekim Perşembe`);
  // Başka gün: başlığın kendisi (zaten tam tarih).
  assert.equal(weightDayLine(`28${NBSP}Ekim Salı`, "2026-10-28"), `28${NBSP}Ekim Salı`);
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

test("buildWeeklyBars vurguyu seçili güne taşır; seçili gün pencere dışındaysa bugün vurgulu kalır", () => {
  const week = [
    { day: "2026-10-19", kcal: 1800, entry_count: 3 },
    { day: "2026-10-20", kcal: 2100, entry_count: 4 },
    { day: "2026-10-21", kcal: 900, entry_count: 1 },
  ];
  const pick = (bars, key) => bars.filter((bar) => bar[key]).map((bar) => bar.day);

  // Varsayılan (bugün seçili): görünüm değişmez.
  const today = buildWeeklyBars(week, 2000, "2026-10-21").bars;
  assert.deepEqual(pick(today, "highlighted"), ["2026-10-21"]);
  assert.deepEqual(pick(today, "isSelected"), ["2026-10-21"]);

  // Dün seçili: vurgu düne gider, bugün yalnız bugün olarak işaretli kalır.
  const yesterday = buildWeeklyBars(week, 2000, "2026-10-21", "2026-10-20").bars;
  assert.deepEqual(pick(yesterday, "highlighted"), ["2026-10-20"]);
  assert.deepEqual(pick(yesterday, "isSelected"), ["2026-10-20"]);
  assert.deepEqual(pick(yesterday, "isToday"), ["2026-10-21"]);

  // 7 gün penceresinden eski gün seçili: hiçbir çubuk seçili değil, vurgu bugünde.
  const old = buildWeeklyBars(week, 2000, "2026-10-21", "2026-10-01").bars;
  assert.deepEqual(pick(old, "highlighted"), ["2026-10-21"]);
  assert.deepEqual(pick(old, "isSelected"), []);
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
