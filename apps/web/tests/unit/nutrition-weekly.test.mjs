import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Beslenme haftalık görünümü: hafta sınırları, etiketler, URL, kalori özeti ve haftalık kilo eğilimi (saf fonksiyonlar).
// weekly.ts @lumimate/shared'i (uzantısız içe aktarmalar) çalışma zamanında kullandığı için kancalar yüklenir.
registerRouteHooks();

const {
  NUTRITION_PAST_WEEKS,
  WEIGHT_TREND_WEEKS,
  buildWeekKcal,
  buildWeekWeight,
  clampNutritionWeek,
  formatKcalDiff,
  formatShortDate,
  formatWeekRange,
  formatWeekRangeLong,
  kcalDiffTone,
  kcalTolerance,
  nutritionViewSearch,
  nutritionWeekDays,
  nutritionWeekEnd,
  nutritionWeekLabel,
  nutritionWeekNav,
  nutritionWeekStart,
  parseNutritionView,
  shiftNutritionWeek,
  weeklyWeightAverages,
  weeklyWeightChart,
  weeksBeforeCurrent,
  weightTrendRange,
  weightTrendWeeks,
} = await import("../../lib/features/nutrition/weekly.ts");

// 2026-11-03 Salı; bu hafta 2 Kasım Pazartesi – 8 Kasım Pazar.
const TODAY = "2026-11-03";
const THIS_WEEK = "2026-11-02";
const LAST_WEEK = "2026-10-26";
const NBSP = " ";

const params = (query) => new URLSearchParams(query);
const row = (day, kcal, entryCount = kcal > 0 ? 2 : 0) => ({ day, kcal, entry_count: entryCount });
const fullWeek = (weekStart, values) => nutritionWeekDays(weekStart).map((day, index) => row(day, values[index] ?? 0));

test("hafta Pazartesi başlar, Pazar biter (ay ve yıl geçişi dahil)", () => {
  assert.equal(nutritionWeekStart(TODAY), THIS_WEEK);
  assert.equal(nutritionWeekStart("2026-11-08"), THIS_WEEK);
  assert.equal(nutritionWeekStart(THIS_WEEK), THIS_WEEK);
  assert.equal(nutritionWeekStart("2026-11-01"), LAST_WEEK);
  assert.equal(nutritionWeekStart("2027-01-01"), "2026-12-28");
  assert.equal(nutritionWeekStart("2026-03-01"), "2026-02-23");
  assert.equal(nutritionWeekEnd(LAST_WEEK), "2026-11-01");
  assert.equal(nutritionWeekEnd("2026-12-30"), "2027-01-03");
  assert.deepEqual(nutritionWeekDays(LAST_WEEK), [
    "2026-10-26",
    "2026-10-27",
    "2026-10-28",
    "2026-10-29",
    "2026-10-30",
    "2026-10-31",
    "2026-11-01",
  ]);
  assert.deepEqual(nutritionWeekDays("2027-01-02").slice(0, 1).concat(nutritionWeekDays("2027-01-02").slice(-1)), ["2026-12-28", "2027-01-03"]);
});

test("hafta seçimi: ileri hafta yok, en çok 52 hafta geri", () => {
  assert.equal(NUTRITION_PAST_WEEKS, 52);
  assert.equal(weeksBeforeCurrent(THIS_WEEK, TODAY), 0);
  assert.equal(weeksBeforeCurrent("2026-10-29", TODAY), 1);
  assert.equal(weeksBeforeCurrent("2026-11-10", TODAY), -1);
  assert.equal(clampNutritionWeek("2026-11-12", TODAY), THIS_WEEK);
  assert.equal(clampNutritionWeek("2026-10-29", TODAY), LAST_WEEK);
  assert.equal(clampNutritionWeek("2025-11-05", TODAY), "2025-11-03");
  assert.equal(clampNutritionWeek("2025-10-29", TODAY), "2025-11-03");
  assert.equal(clampNutritionWeek("2000-01-01", TODAY), "2025-11-03");

  assert.equal(shiftNutritionWeek(THIS_WEEK, 1, TODAY), THIS_WEEK);
  assert.equal(shiftNutritionWeek(THIS_WEEK, -1, TODAY), LAST_WEEK);
  assert.equal(shiftNutritionWeek(LAST_WEEK, 1, TODAY), THIS_WEEK);
  assert.equal(shiftNutritionWeek("2025-11-03", -1, TODAY), "2025-11-03");
  assert.equal(shiftNutritionWeek("2027-01-04", -1, "2027-01-06"), "2026-12-28");

  assert.deepEqual(nutritionWeekNav(THIS_WEEK, TODAY), { isCurrent: true, canGoBack: true, canGoForward: false });
  assert.deepEqual(nutritionWeekNav(LAST_WEEK, TODAY), { isCurrent: false, canGoBack: true, canGoForward: true });
  assert.deepEqual(nutritionWeekNav("2025-11-03", TODAY), { isCurrent: false, canGoBack: false, canGoForward: true });
  // Pazartesi açılışı: yeni hafta "bu hafta" olur, önceki hafta geçen hafta.
  assert.deepEqual(nutritionWeekNav(LAST_WEEK, "2026-11-02"), { isCurrent: false, canGoBack: true, canGoForward: true });
  assert.deepEqual(nutritionWeekNav(LAST_WEEK, "2026-11-01"), { isCurrent: true, canGoBack: true, canGoForward: false });
});

test("etiketler: kısa aralık başlıkta, uzun aralık ve kaç hafta önce ekran okuyucuda", () => {
  assert.equal(formatShortDate("2026-10-27"), `27${NBSP}Eki`);
  assert.equal(formatWeekRange(LAST_WEEK), `26${NBSP}Eki – 1${NBSP}Kas`);
  assert.equal(formatWeekRange(THIS_WEEK), `2${NBSP}– 8${NBSP}Kas`);
  assert.equal(formatWeekRange("2026-12-28"), `28${NBSP}Ara – 3${NBSP}Oca`);
  assert.equal(formatWeekRange("2026-08-12"), `10${NBSP}– 16${NBSP}Ağu`);

  assert.equal(formatWeekRangeLong(LAST_WEEK, TODAY), "26 Ekim – 1 Kasım");
  assert.equal(formatWeekRangeLong(THIS_WEEK, TODAY), "2 – 8 Kasım");
  assert.equal(formatWeekRangeLong("2025-11-03", TODAY), "3 – 9 Kasım 2025");
  assert.equal(formatWeekRangeLong("2026-12-28", "2027-01-06"), "28 Aralık 2026 – 3 Ocak 2027");

  assert.deepEqual(nutritionWeekLabel(THIS_WEEK, TODAY), { title: "Bu hafta", spoken: "Bu hafta, 2 – 8 Kasım" });
  assert.deepEqual(nutritionWeekLabel(LAST_WEEK, TODAY), { title: `26${NBSP}Eki – 1${NBSP}Kas`, spoken: "26 Ekim – 1 Kasım, geçen hafta" });
  assert.equal(nutritionWeekLabel("2026-10-12", TODAY).spoken, "12 – 18 Ekim, 3 hafta önce");
  assert.equal(nutritionWeekLabel("2025-11-03", TODAY).spoken, "3 – 9 Kasım 2025, 52 hafta önce");
});

test("URL: ?view=week hafta görünümünü, &week= bu haftadan başka haftayı taşır", () => {
  assert.deepEqual(parseNutritionView(params(""), TODAY), { view: "day", weekStart: THIS_WEEK });
  assert.deepEqual(parseNutritionView(params("view=week"), TODAY), { view: "week", weekStart: THIS_WEEK });
  assert.deepEqual(parseNutritionView(params("view=week&week=2026-10-28"), TODAY), { view: "week", weekStart: LAST_WEEK });
  assert.deepEqual(parseNutritionView(params("view=week&week=2026-02-30"), TODAY), { view: "week", weekStart: THIS_WEEK });
  assert.deepEqual(parseNutritionView(params("view=week&week=bozuk"), TODAY), { view: "week", weekStart: THIS_WEEK });
  assert.deepEqual(parseNutritionView(params("view=week&week=2026-12-01"), TODAY), { view: "week", weekStart: THIS_WEEK });
  assert.deepEqual(parseNutritionView(params("view=week&week=2020-01-01"), TODAY), { view: "week", weekStart: "2025-11-03" });
  assert.equal(parseNutritionView(params("view=ay"), TODAY).view, "day");

  assert.equal(nutritionViewSearch("", "week", THIS_WEEK, TODAY), "?view=week");
  assert.equal(nutritionViewSearch("", "week", "2026-10-30", TODAY), "?view=week&week=2026-10-26");
  assert.equal(nutritionViewSearch("?view=week&week=2026-10-26", "day", THIS_WEEK, TODAY), "");
  assert.equal(nutritionViewSearch("?view=week&week=2026-10-26", "week", THIS_WEEK, TODAY), "?view=week");
  assert.equal(nutritionViewSearch("?x=1", "week", LAST_WEEK, TODAY), "?x=1&view=week&week=2026-10-26");
  assert.equal(nutritionViewSearch("?x=1&view=week", "day", LAST_WEEK, TODAY), "?x=1");
});

test("kalori: dolu geçmiş hafta (ay geçişi), ortalama, hedef farkı ve hedef üstü günler", () => {
  const summary = buildWeekKcal(fullWeek(LAST_WEEK, [1800, 2200, 1900, 2100, 1700, 2500, 1600]), {
    weekStart: LAST_WEEK,
    todayKey: TODAY,
    kcalTarget: 2000,
    goal: "lose",
  });
  assert.equal(summary.days.length, 7);
  assert.equal(summary.days[6].day, "2026-11-01");
  assert.equal(summary.elapsedDays, 7);
  assert.equal(summary.loggedDays, 7);
  assert.equal(summary.averagedDays, 7);
  // Geçmiş haftada bugün yok: "bugün hariç" notu çıkmaz.
  assert.equal(summary.excludesToday, false);
  assert.equal(summary.averageKcal, 1971);
  assert.equal(summary.avgDiff, -29);
  assert.equal(summary.totalDiff, -200);
  assert.equal(summary.tone, "good");
  assert.deepEqual(
    summary.days.map((day) => day.over),
    [false, true, false, true, false, true, false],
  );
  // Ölçek: en yüksek gün (2500) × 1,08 = 2700; hedef çizgisi %74,1.
  assert.equal(summary.targetPct, 74.1);
  assert.equal(Math.round(summary.days[5].heightPct * 10) / 10, 92.6);
  assert.ok(summary.days.every((day) => day.canOpen && !day.isFuture && !day.isToday));
});

test("kalori: içinde bulunulan yarım hafta; bugün ortalamaya girmez, gelecek günler sayılmaz ve açılmaz", () => {
  // Bugün Salı: Pazartesi tamamlandı, Salı sürüyor. Yarına girilmiş kayıt (Çarşamba) hesaba girmez.
  const week = fullWeek(THIS_WEEK, [1500, 1300, 900]);
  const summary = buildWeekKcal(week, { weekStart: THIS_WEEK, todayKey: TODAY, kcalTarget: 1266, goal: "lose" });
  // Kayıt istikrarı bugünü sayar; ortalama ve hedef farkı yalnız tamamlanmış Pazartesi'den.
  assert.equal(summary.elapsedDays, 2);
  assert.equal(summary.loggedDays, 2);
  assert.equal(summary.averagedDays, 1);
  assert.equal(summary.excludesToday, true);
  assert.equal(summary.averageKcal, 1500);
  assert.equal(summary.avgDiff, 234);
  assert.equal(summary.totalDiff, 234);
  assert.equal(summary.tone, "warn");
  // Bugünün çubuğu çizilir (ölçek bugünü de kapsar).
  assert.equal(summary.days[1].logged, true);
  assert.equal(summary.days[1].kcal, 1300);
  assert.ok(summary.days[1].heightPct > 0);
  assert.deepEqual(
    summary.days.map((day) => [day.isToday, day.isFuture, day.logged, day.canOpen]),
    [
      [false, false, true, true],
      [true, false, true, true],
      [false, true, false, false],
      [false, true, false, false],
      [false, true, false, false],
      [false, true, false, false],
      [false, true, false, false],
    ],
  );
  assert.equal(summary.days[2].kcal, 0);
  assert.equal(summary.days[2].heightPct, 0);

  // Bugün kayıtsız: ortalama yine yalnız tamamlanmış günlerden, bugün yine hariç.
  const noToday = buildWeekKcal(fullWeek(THIS_WEEK, [1500]), { weekStart: THIS_WEEK, todayKey: TODAY, kcalTarget: 1266, goal: "lose" });
  assert.equal(noToday.loggedDays, 1);
  assert.equal(noToday.averagedDays, 1);
  assert.equal(noToday.averageKcal, 1500);
  assert.equal(noToday.excludesToday, true);
});

test("kalori: Pazartesi yalnız bugün kayıtlı; ortalamaya girecek tamamlanmış gün yok", () => {
  const monday = "2026-11-02";
  const summary = buildWeekKcal([row(monday, 900)], { weekStart: THIS_WEEK, todayKey: monday, kcalTarget: 1266, goal: "lose" });
  assert.equal(summary.elapsedDays, 1);
  assert.equal(summary.loggedDays, 1);
  assert.equal(summary.averagedDays, 0);
  assert.equal(summary.excludesToday, true);
  assert.equal(summary.averageKcal, null);
  assert.equal(summary.avgDiff, null);
  assert.equal(summary.totalDiff, null);
  assert.equal(summary.tone, "neutral");
  assert.deepEqual(
    summary.days.slice(0, 2).map((day) => [day.isToday, day.logged, day.isFuture]),
    [
      [true, true, false],
      [false, false, true],
    ],
  );
  assert.ok(summary.days[0].heightPct > 0);
  // Hafta sonu bugün (Pazar): önceki altı gün ortalamaya girer, Pazar girmez.
  const sunday = buildWeekKcal(fullWeek(THIS_WEEK, [1000, 1100, 1200, 1300, 1400, 1500, 3000]), {
    weekStart: THIS_WEEK,
    todayKey: "2026-11-08",
    kcalTarget: 1266,
    goal: "lose",
  });
  assert.equal(sunday.loggedDays, 7);
  assert.equal(sunday.averagedDays, 6);
  assert.equal(sunday.averageKcal, 1250);
  assert.equal(sunday.totalDiff, 7500 - 1266 * 6);
});

test("kalori: kayıtsız günler ortalamaya girmez; eksik satır kayıtsız sayılır", () => {
  // Pazartesi ve Perşembe kayıtlı; Salı satırı 0 kalem; Çarşamba satırı hiç yok.
  const week = [row("2026-10-26", 2100), row("2026-10-27", 0), row("2026-10-29", 1700), row("2026-10-30", 0)];
  const summary = buildWeekKcal(week, { weekStart: LAST_WEEK, todayKey: TODAY, kcalTarget: 2000, goal: "gain" });
  assert.equal(summary.elapsedDays, 7);
  assert.equal(summary.loggedDays, 2);
  assert.equal(summary.averageKcal, 1900);
  assert.equal(summary.avgDiff, -100);
  assert.equal(summary.totalDiff, -200);
  assert.equal(summary.tone, "good");
  assert.deepEqual(
    summary.days.map((day) => day.logged),
    [true, false, false, true, false, false, false],
  );
  // Kalemli ama 0 kcal gün (ör. su/çay) kayıtlı sayılır.
  const zero = buildWeekKcal([row("2026-10-26", 0, 1)], { weekStart: LAST_WEEK, todayKey: TODAY, kcalTarget: 2000, goal: "lose" });
  assert.equal(zero.loggedDays, 1);
  assert.equal(zero.averageKcal, 0);
  assert.equal(zero.days[0].heightPct, 4);
});

test("kalori: boş hafta ve hedef yok", () => {
  const empty = buildWeekKcal([], { weekStart: LAST_WEEK, todayKey: TODAY, kcalTarget: 2000, goal: "lose" });
  assert.equal(empty.loggedDays, 0);
  assert.equal(empty.elapsedDays, 7);
  assert.equal(empty.averageKcal, null);
  assert.equal(empty.avgDiff, null);
  assert.equal(empty.totalDiff, null);
  assert.equal(empty.tone, "neutral");
  assert.equal(empty.targetPct, Math.round((2000 / 2160) * 1000) / 10);
  assert.ok(empty.days.every((day) => !day.logged && day.heightPct === 0));

  for (const kcalTarget of [null, undefined, 0]) {
    const noTarget = buildWeekKcal(fullWeek(LAST_WEEK, [1800, 2400]), { weekStart: LAST_WEEK, todayKey: TODAY, kcalTarget, goal: "lose" });
    assert.equal(noTarget.target, null);
    assert.equal(noTarget.targetPct, null);
    assert.equal(noTarget.averageKcal, 2100);
    assert.equal(noTarget.avgDiff, null);
    assert.equal(noTarget.totalDiff, null);
    assert.equal(noTarget.tone, "neutral");
    assert.ok(noTarget.days.every((day) => !day.over));
    // Hedef yokken ölçek en yüksek günden: 2400 × 1,08.
    assert.equal(Math.round(noTarget.days[1].heightPct * 100) / 100, 92.59);
  }
});

test("kalori: 30 günden eski gün gün görünümünde açılmaz", () => {
  const summary = buildWeekKcal([], { weekStart: "2026-09-28", todayKey: TODAY, kcalTarget: 2000, goal: "lose" });
  // 2026-10-04 bugünden 30 gün önce; öncesi açılmaz.
  assert.deepEqual(
    summary.days.map((day) => [day.day, day.canOpen]),
    [
      ["2026-09-28", false],
      ["2026-09-29", false],
      ["2026-09-30", false],
      ["2026-10-01", false],
      ["2026-10-02", false],
      ["2026-10-03", false],
      ["2026-10-04", true],
    ],
  );
});

test("kalori farkının tonu hedefe göre; tolerans hedefin %5'i (en az 50 kcal)", () => {
  assert.equal(kcalTolerance(2000), 100);
  assert.equal(kcalTolerance(800), 50);
  // Kilo ver: hedefte ya da altında iyi, toleransın üstü dikkat.
  assert.equal(kcalDiffTone(-400, "lose", 2000), "good");
  assert.equal(kcalDiffTone(100, "lose", 2000), "good");
  assert.equal(kcalDiffTone(101, "lose", 2000), "warn");
  // Kilo al: hedefte ya da üstünde iyi.
  assert.equal(kcalDiffTone(300, "gain", 2000), "good");
  assert.equal(kcalDiffTone(-100, "gain", 2000), "good");
  assert.equal(kcalDiffTone(-101, "gain", 2000), "warn");
  // Koru: iki yönde de toleransta iyi, dışında dikkat.
  assert.equal(kcalDiffTone(-100, "maintain", 2000), "good");
  assert.equal(kcalDiffTone(100, "maintain", 2000), "good");
  assert.equal(kcalDiffTone(-150, "maintain", 2000), "warn");
  assert.equal(kcalDiffTone(150, "maintain", 2000), "warn");
  assert.equal(kcalDiffTone(500, null, 2000), "neutral");

  assert.equal(formatKcalDiff(-264), "264 kcal açık");
  assert.equal(formatKcalDiff(1320), "1.320 kcal fazla");
  assert.equal(formatKcalDiff(0.4), "Hedefte");
  assert.equal(formatKcalDiff(-0.6), "1 kcal açık");
});

test("kilo: eğilim penceresi son 12 haftada sabit, daha eski haftada seçili haftada biter", () => {
  assert.equal(WEIGHT_TREND_WEEKS, 12);
  const current = weightTrendWeeks(THIS_WEEK, TODAY);
  assert.equal(current.length, 12);
  assert.equal(current[11], THIS_WEEK);
  assert.equal(current[0], "2026-08-17");
  assert.deepEqual(weightTrendWeeks(LAST_WEEK, TODAY), current);
  assert.deepEqual(weightTrendWeeks("2026-08-17", TODAY), current);
  const older = weightTrendWeeks("2026-08-10", TODAY);
  assert.equal(older[11], "2026-08-10");
  assert.equal(older[0], "2026-05-25");
  // Okuma aralığı bir hafta öncesini de kapsar (pencerenin ilk haftası seçiliyken önceki haftayla fark için).
  const range = weightTrendRange(THIS_WEEK, TODAY);
  assert.equal(range.from, "2026-08-10");
  assert.equal(range.to, "2026-11-08");
});

test("kilo: haftalık ortalama, kayıt sayısı, ay ve yıl geçişi", () => {
  const logs = [
    { logged_on: "2026-12-29", weight_kg: 80.2 },
    { logged_on: "2027-01-02", weight_kg: "79.9" },
    { logged_on: "2027-01-03", weight_kg: 79.7 },
    { logged_on: "2027-01-05", weight_kg: 79.5 },
    { logged_on: "bozuk", weight_kg: 70 },
    { logged_on: "2027-01-06", weight_kg: "x" },
  ];
  assert.deepEqual(weeklyWeightAverages(logs, ["2026-12-28", "2027-01-04", "2026-12-21"]), [
    { weekStart: "2026-12-28", count: 3, averageKg: 79.9 },
    { weekStart: "2027-01-04", count: 1, averageKg: 79.5 },
    { weekStart: "2026-12-21", count: 0, averageKg: null },
  ]);
});

test("kilo: seçili haftanın ortalaması, önceki haftaya göre fark ve hedefe göre ton", () => {
  const logs = [
    { logged_on: "2026-10-20", weight_kg: 79.4 },
    { logged_on: "2026-10-23", weight_kg: 79.0 },
    { logged_on: "2026-10-27", weight_kg: 78.8 },
    { logged_on: "2026-10-29", weight_kg: 78.5 },
    { logged_on: "2026-11-01", weight_kg: 78.3 },
    // Yarına girilmiş kayıt sayılmaz.
    { logged_on: "2026-11-04", weight_kg: 90 },
  ];
  const lose = buildWeekWeight(logs, { weekStart: LAST_WEEK, todayKey: TODAY, goal: "lose" });
  assert.equal(lose.weeks.length, 12);
  assert.equal(lose.selectedIndex, 10);
  assert.deepEqual(lose.selected, { weekStart: LAST_WEEK, count: 3, averageKg: 78.5 });
  assert.deepEqual(lose.previous, { weekStart: "2026-10-19", count: 2, averageKg: 79.2 });
  assert.equal(lose.diffKg, -0.7);
  assert.equal(lose.tone, "good");
  assert.equal(lose.latestKg, 78.3);
  assert.equal(lose.weeks[11].averageKg, null);
  assert.equal(buildWeekWeight(logs, { weekStart: LAST_WEEK, todayKey: TODAY, goal: "gain" }).tone, "warn");
  assert.equal(buildWeekWeight(logs, { weekStart: LAST_WEEK, todayKey: TODAY, goal: "maintain" }).tone, "neutral");

  // Bu hafta kayıt yok: ortalama ve fark yok; en son kilo yine bilinir.
  const current = buildWeekWeight(logs, { weekStart: THIS_WEEK, todayKey: TODAY, goal: "lose" });
  assert.equal(current.selectedIndex, 11);
  assert.deepEqual(current.selected, { weekStart: THIS_WEEK, count: 0, averageKg: null });
  assert.equal(current.diffKg, null);
  assert.equal(current.tone, "neutral");
  assert.equal(current.latestKg, 78.3);
});

test("kilo: tek kayıt, önceki hafta kayıtsız, pencerenin ilk haftası ve hiç kayıt yok", () => {
  const single = buildWeekWeight([{ logged_on: "2026-11-02", weight_kg: 77.6 }], { weekStart: THIS_WEEK, todayKey: TODAY, goal: "lose" });
  assert.deepEqual(single.selected, { weekStart: THIS_WEEK, count: 1, averageKg: 77.6 });
  assert.equal(single.previous.averageKg, null);
  assert.equal(single.diffKg, null);
  assert.equal(single.tone, "neutral");

  // Pencerenin ilk haftası seçili: önceki hafta grafikte yok ama farka girer.
  const edge = buildWeekWeight(
    [
      { logged_on: "2026-08-12", weight_kg: 81 },
      { logged_on: "2026-08-18", weight_kg: 81.4 },
    ],
    { weekStart: "2026-08-17", todayKey: TODAY, goal: "lose" },
  );
  assert.equal(edge.selectedIndex, 0);
  assert.equal(edge.previous.weekStart, "2026-08-10");
  assert.equal(edge.diffKg, 0.4);
  assert.equal(edge.tone, "warn");

  const none = buildWeekWeight([], { weekStart: THIS_WEEK, todayKey: TODAY, goal: "lose" });
  assert.equal(none.latestKg, null);
  assert.ok(none.weeks.every((week) => week.averageKg === null && week.count === 0));
});

test("kilo grafiği: kayıtsız hafta nokta almaz ve çizgiyi böler, ara değer yok", () => {
  const weeks = [80, null, 79.5, 79, null, null, 78.6, 78.4, null, null, null, 78].map((averageKg, index) => ({
    weekStart: `w${index}`,
    averageKg,
    count: averageKg === null ? 0 : 1,
  }));
  const { points, segments } = weeklyWeightChart(weeks);
  assert.deepEqual(
    points.map((point) => point.index),
    [0, 2, 3, 6, 7, 11],
  );
  assert.deepEqual(
    segments.map((segment) => segment.map((point) => point.index)),
    [
      [2, 3],
      [6, 7],
    ],
  );
  // x yuva ortası; y yüksek kilo yukarıda (küçük y), pay içinde.
  assert.equal(points[0].x, Math.round((0.5 / 12) * 10000) / 100);
  assert.equal(points[5].x, Math.round((11.5 / 12) * 10000) / 100);
  assert.equal(points[0].y, 14);
  assert.equal(points[5].y, 86);
  assert.ok(points.every((point) => point.y >= 14 && point.y <= 86));

  // Tek nokta: ölçek en az 1 kg, nokta ortada; çizgi parçası yok.
  const single = weeklyWeightChart([{ weekStart: "w0", averageKg: null, count: 0 }, { weekStart: "w1", averageKg: 78.2, count: 1 }]);
  assert.deepEqual(single.segments, []);
  assert.equal(single.points.length, 1);
  assert.equal(single.points[0].y, 50);
  assert.deepEqual(weeklyWeightChart([{ weekStart: "w0", averageKg: null, count: 0 }]), { points: [], segments: [] });
});
