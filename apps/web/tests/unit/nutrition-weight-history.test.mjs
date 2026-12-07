import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Beslenme kilo geçmişi paneli: kayıtların temizlenmesi, aralık seçimi, değişim, gerçek tarihli zaman ekseni, kilo
// ölçeği, kayıt listesi ve metinler (saf fonksiyonlar). weight-history.ts @lumimate/shared'i (uzantısız içe aktarmalar)
// çalışma zamanında kullandığı için kancalar yüklenir.
registerRouteHooks();

const {
  WEIGHT_DOTS_MAX,
  WEIGHT_LIST_GROUP_ABOVE,
  availableWeightRanges,
  buildWeightHistory,
  formatWeightChange,
  nearestWeightPoint,
  normalizeWeightLogs,
  weightHistoryChart,
  weightLogDayLabel,
  weightComparedToLabel,
  weightMonthGroups,
  weightRangeStart,
  weightReadout,
  weightScale,
  weightSinceLabel,
  weightXTicks,
  yearAblative,
  yearDative,
} = await import("../../lib/features/nutrition/weight-history.ts");
const { weightDeletedMessage, weightSavedMessage } = await import("../../lib/features/nutrition/view-model.ts");
const { WEIGHT_HISTORY_PAGE_SIZE, fetchAllWeightLogs } = await import("../../lib/features/nutrition/services/client.ts");

// 2026-12-07 Pazartesi.
const TODAY = "2026-12-07";
const NBSP = " ";
const log = (day, kg) => ({ day, kg });

test("kayıtlar temizlenir: geçersiz ve ileri tarih atılır, gün başına bir kayıt, eskiden yeniye", () => {
  const logs = normalizeWeightLogs(
    [
      { logged_on: "2026-12-05", weight_kg: "69.6" },
      { logged_on: "2026-11-20", weight_kg: 70.2 },
      { logged_on: "2026-12-08", weight_kg: 69 },
      { logged_on: "bozuk", weight_kg: 70 },
      { logged_on: "2026-11-21", weight_kg: "abc" },
      { logged_on: "2026-11-20", weight_kg: 70.04 },
    ],
    TODAY,
  );
  assert.deepEqual(logs, [log("2026-11-20", 70), log("2026-12-05", 69.6)]);
});

test("aralıklar yalnız geçmiş o aralıktan uzunsa ve aralıkta kayıt varsa sunulur", () => {
  assert.equal(weightRangeStart("month", TODAY), "2026-11-08");
  assert.equal(weightRangeStart("quarter", TODAY), "2026-09-09");
  assert.equal(weightRangeStart("all", TODAY), null);

  assert.deepEqual(availableWeightRanges([], TODAY), ["all"]);
  // 17 günlük geçmiş: 1 ay "Tümü" ile aynı olurdu.
  assert.deepEqual(availableWeightRanges([log("2026-11-20", 70), log(TODAY, 69)], TODAY), ["all"]);
  // Aralığın ilk günündeki kayıt aralığın içindedir.
  assert.deepEqual(availableWeightRanges([log("2026-11-08", 70), log(TODAY, 69)], TODAY), ["all"]);
  assert.deepEqual(availableWeightRanges([log("2026-10-29", 71), log(TODAY, 69)], TODAY), ["month", "all"]);
  assert.deepEqual(availableWeightRanges([log("2026-08-01", 72), log(TODAY, 69)], TODAY), ["month", "quarter", "all"]);
  // Son 30 günde kayıt yok: boş grafik seçtirilmez.
  assert.deepEqual(availableWeightRanges([log("2026-08-01", 72), log("2026-10-01", 71)], TODAY), ["quarter", "all"]);
});

test("geçmiş: aralıktaki kayıtlar, ilk kayıttan son kayda değişim ve hedefe göre ton", () => {
  const logs = [log("2026-08-01", 72), log("2026-10-01", 71), log("2026-11-10", 70.4), log("2026-12-05", 69.6)];

  const all = buildWeightHistory(logs, { range: "all", todayKey: TODAY, goal: "lose" });
  assert.equal(all.range, "all");
  assert.equal(all.start, "2026-08-01");
  assert.equal(all.end, "2026-12-05");
  assert.equal(all.logs.length, 4);
  assert.equal(all.changeKg, -2.4);
  assert.equal(all.tone, "good");

  const month = buildWeightHistory(logs, { range: "month", todayKey: TODAY, goal: "lose" });
  assert.equal(month.range, "month");
  // Eksen aralığın başından (8 Kasım) değil, aralıktaki ilk kayıttan başlar; son kayıtta biter.
  assert.equal(month.start, "2026-11-10");
  assert.equal(month.end, "2026-12-05");
  assert.deepEqual(month.logs, [log("2026-11-10", 70.4), log("2026-12-05", 69.6)]);
  assert.deepEqual(month.first, log("2026-11-10", 70.4));
  assert.equal(month.changeKg, -0.8);
  assert.equal(buildWeightHistory(logs, { range: "month", todayKey: TODAY, goal: "gain" }).tone, "warn");
  assert.equal(buildWeightHistory(logs, { range: "month", todayKey: TODAY, goal: "maintain" }).tone, "neutral");

  // Seçilemeyen aralık istenirse "Tümü".
  const short = [log("2026-11-30", 70), log(TODAY, 69.5)];
  assert.equal(buildWeightHistory(short, { range: "quarter", todayKey: TODAY, goal: "lose" }).range, "all");
});

test("eksen veriyle başlar, veriyle biter: tek kayıt ortada, kayıt yoksa bugüne uzanan bir hafta", () => {
  const single = buildWeightHistory([log(TODAY, 70)], { range: "all", todayKey: TODAY, goal: "lose" });
  assert.equal(single.start, TODAY);
  assert.equal(single.end, TODAY);
  assert.equal(single.changeKg, null);
  assert.equal(single.tone, "neutral");
  const chart = weightHistoryChart(single, TODAY);
  assert.equal(chart.points.length, 1);
  assert.equal(chart.points[0].x, 50);
  assert.deepEqual(chart.segments, []);
  assert.deepEqual(
    chart.xTicks.map((tick) => [tick.label, tick.x]),
    [["Bugün", 50]],
  );

  const empty = buildWeightHistory([], { range: "all", todayKey: TODAY, goal: null });
  assert.equal(empty.start, "2026-12-01");
  assert.equal(empty.end, TODAY);
  assert.equal(empty.first, null);
  assert.deepEqual(weightHistoryChart(empty, TODAY).points, []);

  // Son kayıt eskiyse eksen bugüne uzanmaz: grafik son kayıtta biter, sağda boş günler kalmaz.
  const stale = buildWeightHistory([log("2026-11-20", 70), log("2026-11-22", 69.8)], { range: "all", todayKey: TODAY, goal: null });
  assert.equal(stale.start, "2026-11-20");
  assert.equal(stale.end, "2026-11-22");
  assert.deepEqual(
    weightHistoryChart(stale, TODAY).points.map((point) => point.x),
    [5, 95],
  );

  // Ekrandaki durum: eski bir kayıt ve son bir haftanın kayıtları. "1 ay"da ilk nokta solda, son nokta sağdadır.
  const firstWeek = [log("2026-10-20", 73), log("2026-12-01", 72.3), log("2026-12-03", 70.4), log("2026-12-06", 69.7), log(TODAY, 69.2)];
  const month = weightHistoryChart(buildWeightHistory(firstWeek, { range: "month", todayKey: TODAY, goal: "lose" }), TODAY);
  assert.deepEqual(
    month.points.map((point) => point.x),
    [5, 35, 80, 95],
  );
  assert.deepEqual(
    month.xTicks.map((tick) => [tick.label, tick.x]),
    [
      [`1${NBSP}Ara`, 5],
      [`3${NBSP}Ara`, 35],
      [`5${NBSP}Ara`, 65],
      ["Bugün", 95],
    ],
  );
  // "Tümü"de ilk etiket ilk kaydın altındadır (14 günlük geriye sayım 26 Ekim'e denk gelse de).
  const all = weightHistoryChart(buildWeightHistory(firstWeek, { range: "all", todayKey: TODAY, goal: "lose" }), TODAY);
  assert.equal(all.points[0].x, 5);
  assert.deepEqual(
    all.xTicks.map((tick) => tick.label),
    [`20${NBSP}Eki`, `9${NBSP}Kas`, `23${NBSP}Kas`, "Bugün"],
  );
  assert.equal(all.xTicks[0].x, 5);
});

test("grafik: x gerçek tarihe göre (boş günler sıkışmaz), y kilo; uzun boşluk kesikli", () => {
  const history = buildWeightHistory([log("2026-11-27", 69.9), log("2026-11-29", 69.5), log(TODAY, 69)], {
    range: "all",
    todayKey: TODAY,
    goal: "lose",
  });
  const chart = weightHistoryChart(history, TODAY);
  assert.deepEqual(
    chart.points.map((point) => point.x),
    [5, 23, 95],
  );
  assert.deepEqual(
    chart.points.map((point) => point.y),
    [20, 46.67, 80],
  );
  assert.deepEqual(
    chart.yTicks.map((tick) => [tick.label, tick.y]),
    [
      ["69", 80],
      ["69,5", 46.67],
      ["70", 13.33],
    ],
  );
  assert.deepEqual(
    chart.xTicks.map((tick) => [tick.label, tick.x]),
    [
      // Geriye sayım 28 Kasım'a denk gelir; ilk etiket ilk kaydın günüdür.
      [`27${NBSP}Kas`, 5],
      [`1${NBSP}Ara`, 41],
      [`4${NBSP}Ara`, 68],
      ["Bugün", 95],
    ],
  );
  assert.deepEqual(
    chart.segments.map((segment) => segment.gap),
    [false, false],
  );
  assert.equal(chart.showDots, true);

  const gappy = weightHistoryChart(
    buildWeightHistory([log("2026-11-01", 71), log("2026-11-21", 70), log("2026-11-28", 69.8)], { range: "all", todayKey: TODAY, goal: null }),
    TODAY,
  );
  assert.deepEqual(
    gappy.segments.map((segment) => segment.gap),
    [true, false],
  );

  // Sık kayıtta (aylar önceki bir kayıttan sonra her gün) ya da çok kayıtta noktalar ayrı ayrı çizilmez.
  const everyDay = [
    log("2026-01-01", 71),
    ...Array.from({ length: 30 }, (_, index) => log(new Date(Date.UTC(2026, 6, 1 + index)).toISOString().slice(0, 10), 70)),
  ];
  assert.equal(weightHistoryChart(buildWeightHistory(everyDay, { range: "all", todayKey: TODAY, goal: null }), TODAY).showDots, false);
  const month = Array.from({ length: 30 }, (_, index) => log(new Date(Date.UTC(2026, 10, 8 + index)).toISOString().slice(0, 10), 70));
  assert.equal(weightHistoryChart(buildWeightHistory(month, { range: "all", todayKey: TODAY, goal: null }), TODAY).showDots, true);
  const daily = Array.from({ length: WEIGHT_DOTS_MAX + 1 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 9, 1 + index)).toISOString().slice(0, 10);
    return log(date, 70 - index / 100);
  });
  assert.equal(weightHistoryChart(buildWeightHistory(daily, { range: "all", todayKey: TODAY, goal: null }), TODAY).showDots, false);
});

test("kilo ölçeği: en az 1 kg aralık, yuvarlak adımlar, en çok dört çizgi", () => {
  const flat = weightScale([70, 70]);
  assert.equal(flat.hi - flat.lo, 1.5);
  assert.equal(flat.step, 0.5);
  assert.deepEqual(flat.ticks, [69.5, 70, 70.5]);

  const wide = weightScale([68.9, 72.3]);
  assert.equal(wide.step, 2);
  assert.deepEqual(wide.ticks, [70, 72]);

  const huge = weightScale([60, 90]);
  assert.ok(huge.ticks.length <= 4 && huge.ticks.length >= 2);
  assert.equal(huge.step, 10);
});

test("zaman ekseni etiketleri: kısa eksende günler (sonuncusu Bugün), uzun eksende ay başları", () => {
  assert.deepEqual(
    weightXTicks("2026-12-01", TODAY, TODAY).map((tick) => tick.label),
    [`1${NBSP}Ara`, `3${NBSP}Ara`, `5${NBSP}Ara`, "Bugün"],
  );
  assert.deepEqual(
    // Geriye sayım 9 Kasım'a denk gelir; ilk etiket eksenin ilk günüdür.
    weightXTicks("2026-11-07", TODAY, TODAY).map((tick) => tick.label),
    [`7${NBSP}Kas`, `23${NBSP}Kas`, "Bugün"],
  );
  assert.deepEqual(
    weightXTicks("2026-05-10", TODAY, TODAY).map((tick) => [tick.day, tick.label]),
    [
      ["2026-06-01", "Haz"],
      ["2026-08-01", "Ağu"],
      ["2026-10-01", "Eki"],
      ["2026-12-01", "Ara"],
    ],
  );
  // Ocak'ta yıl da yazılır.
  assert.deepEqual(
    weightXTicks("2026-11-15", "2027-02-15", "2027-02-15").map((tick) => tick.label),
    ["Ara", "Oca 2027", "Şub"],
  );
});

test("dokunulan yere en yakın kayıt seçilir", () => {
  const points = [{ x: 5 }, { x: 23 }, { x: 95 }];
  assert.equal(nearestWeightPoint(points, 0), 0);
  assert.equal(nearestWeightPoint(points, 14), 1);
  assert.equal(nearestWeightPoint(points, 60), 2);
  assert.equal(nearestWeightPoint([], 50), -1);
});

test("kayıt listesi: yeniden eskiye; uzun liste ay ay başlıklı; fark önceki kayda göre (aralık dışındaki dahil)", () => {
  const logs = [log("2025-12-30", 72), log("2026-10-30", 71), log("2026-11-10", 70.4), log("2026-11-20", 70), log("2026-12-05", 69.6)];
  const month = buildWeightHistory(logs, { range: "month", todayKey: TODAY, goal: "lose" });
  // Kısa liste tek parça ve başlıksız; aralığın ilk kaydının farkı aralık dışındaki önceki kayda göre.
  assert.deepEqual(weightMonthGroups(logs, month, TODAY), [
    {
      key: "all",
      label: null,
      entries: [
        { day: "2026-12-05", kg: 69.6, diffKg: -0.4, label: "5 Aralık Cumartesi" },
        { day: "2026-11-20", kg: 70, diffKg: -0.4, label: "20 Kasım Cuma" },
        { day: "2026-11-10", kg: 70.4, diffKg: -0.6, label: "10 Kasım Salı" },
      ],
    },
  ]);
  const all = weightMonthGroups(logs, buildWeightHistory(logs, { range: "all", todayKey: TODAY, goal: "lose" }), TODAY);
  assert.equal(all.length, 1);
  assert.equal(all[0].label, null);
  // Tek aya düşen liste de başlıksız; kayıt yoksa grup yok.
  const sameMonth = [log("2026-11-19", 64.2), log("2026-11-26", 64.9)];
  assert.deepEqual(
    weightMonthGroups(sameMonth, buildWeightHistory(sameMonth, { range: "all", todayKey: TODAY, goal: null }), TODAY).map((group) => group.label),
    [null],
  );
  assert.deepEqual(weightMonthGroups([], buildWeightHistory([], { range: "all", todayKey: TODAY, goal: null }), TODAY), []);
  assert.equal(all[0].entries.length, 5);
  assert.equal(all[0].entries.at(-1).diffKg, null);

  // Uzun liste ay ay; başka yılın ayı yılı taşır.
  const many = [
    ...logs,
    ...Array.from({ length: WEIGHT_LIST_GROUP_ABOVE }, (_, index) => log(new Date(Date.UTC(2026, 10, 21 + index)).toISOString().slice(0, 10), 69.9)),
  ].sort((left, right) => (left.day < right.day ? -1 : 1));
  const grouped = weightMonthGroups(many, buildWeightHistory(many, { range: "all", todayKey: TODAY, goal: "lose" }), TODAY);
  assert.deepEqual(
    grouped.map((group) => [group.label, group.entries.length]),
    [
      ["Aralık", 1],
      ["Kasım", 12],
      ["Ekim", 1],
      ["Aralık 2025", 1],
    ],
  );
  assert.deepEqual(grouped[0].entries[0], { day: "2026-12-05", kg: 69.6, diffKg: -0.3, label: "5 Aralık Cumartesi" });
});

test("metinler: gün, değişimin başlangıcı, yıl eki ve değişim", () => {
  assert.deepEqual(weightLogDayLabel(TODAY, TODAY), { title: "Bugün", full: `Bugün${NBSP}· 7 Aralık Pazartesi` });
  assert.deepEqual(weightLogDayLabel("2026-12-06", TODAY), { title: "Dün", full: `Dün${NBSP}· 6 Aralık Pazar` });
  assert.deepEqual(weightLogDayLabel("2026-11-28", TODAY), { title: "28 Kasım Cumartesi", full: "28 Kasım Cumartesi" });
  assert.equal(weightLogDayLabel("2025-11-28", TODAY).full, "28 Kasım 2025 Cuma");

  assert.equal(weightSinceLabel("2026-11-12", TODAY), "12 Kasım'dan beri");
  assert.equal(weightSinceLabel("2026-03-03", TODAY), "3 Mart'tan beri");
  assert.equal(weightSinceLabel("2026-09-01", TODAY), "1 Eylül'den beri");
  assert.equal(weightSinceLabel("2025-11-12", TODAY), "12 Kasım 2025'ten beri");

  const years = [2000, 2010, 2020, 2021, 2023, 2025, 2026, 2027, 2029, 2030, 2040, 2050, 2060, 2070, 2080, 2090];
  assert.deepEqual(
    years.map(yearAblative),
    [
      "2000'den",
      "2010'dan",
      "2020'den",
      "2021'den",
      "2023'ten",
      "2025'ten",
      "2026'dan",
      "2027'den",
      "2029'dan",
      "2030'dan",
      "2040'tan",
      "2050'den",
      "2060'tan",
      "2070'ten",
      "2080'den",
      "2090'dan",
    ],
  );

  assert.equal(formatWeightChange(-2.6), "−2,6 kg");
  assert.equal(formatWeightChange(0.4), "+0,4 kg");
  assert.equal(formatWeightChange(0), "Değişmedi");
});

test("kilo düzeltme ve silme bildirimleri günü söyler", () => {
  assert.equal(weightSavedMessage(69.5, TODAY, TODAY), "Kilo kaydedildi: 69,5 kg");
  assert.equal(weightSavedMessage(69.5, TODAY, TODAY, { updated: true }), "Bugünkü kilo güncellendi: 69,5 kg");
  assert.equal(weightSavedMessage(69.5, "2026-12-06", TODAY, { updated: true }), "Dünkü kilo güncellendi: 69,5 kg");
  assert.equal(weightSavedMessage(69.5, "2026-11-28", TODAY, { updated: true }), "28 Kasım kilosu güncellendi: 69,5 kg");
  assert.equal(weightDeletedMessage(TODAY, TODAY), "Bugünkü kilo silindi");
  assert.equal(weightDeletedMessage("2026-12-06", TODAY), "Dünkü kilo silindi");
  assert.equal(weightDeletedMessage("2026-11-28", TODAY), "28 Kasım kilosu silindi");
});

test("başlık seçili kayda göre: fark seçili kayıt ile aralığın ilk kaydı arasında, etiket de ona uyar", () => {
  const logs = [log("2026-08-04", 67.8), log("2026-09-07", 66.6), log("2026-11-10", 65.3), log("2026-11-26", 64.9)];
  const all = buildWeightHistory(logs, { range: "all", todayKey: TODAY, goal: "lose" });

  // Son kayıt: aralığın başından bugüne değişim.
  assert.deepEqual(weightReadout(all, 3, { todayKey: TODAY, goal: "lose" }), {
    log: log("2026-11-26", 64.9),
    dayLabel: "26 Kasım Perşembe",
    changeKg: -2.9,
    changeText: "−2,9 kg",
    tone: "good",
    caption: "4 Ağustos'tan beri",
  });
  // Geçmiş bir kayıt: fark o kaydın, etiket "…'a göre" (bugüne kadarmış gibi okunmaz).
  assert.deepEqual(weightReadout(all, 1, { todayKey: TODAY, goal: "lose" }), {
    log: log("2026-09-07", 66.6),
    dayLabel: "7 Eylül Pazartesi",
    changeKg: -1.2,
    changeText: "−1,2 kg",
    tone: "good",
    caption: "4 Ağustos'a göre",
  });
  assert.equal(weightReadout(all, 1, { todayKey: TODAY, goal: "gain" }).tone, "warn");
  // Aralığın ilk kaydı: fark yok, yerine ne olduğu.
  assert.deepEqual(weightReadout(all, 0, { todayKey: TODAY, goal: "lose" }), {
    log: log("2026-08-04", 67.8),
    dayLabel: "4 Ağustos Salı",
    changeKg: null,
    changeText: null,
    tone: "neutral",
    caption: "İlk kayıt",
  });

  const month = buildWeightHistory(logs, { range: "month", todayKey: TODAY, goal: "lose" });
  assert.equal(weightReadout(month, 0, { todayKey: TODAY, goal: "lose" }).caption, "Son 1 ayın ilk kaydı");
  assert.equal(weightReadout(month, 1, { todayKey: TODAY, goal: "lose" }).caption, "10 Kasım'dan beri");
  const quarter = buildWeightHistory(logs, { range: "quarter", todayKey: TODAY, goal: "lose" });
  assert.equal(weightReadout(quarter, 0, { todayKey: TODAY, goal: "lose" }).caption, "Son 3 ayın ilk kaydı");

  // Değişmeyen kilo, tek kayıt ve aralık dışı sıra.
  const flat = buildWeightHistory([log("2026-11-01", 65), log("2026-11-20", 65), log(TODAY, 64)], { range: "all", todayKey: TODAY, goal: null });
  assert.equal(weightReadout(flat, 1, { todayKey: TODAY, goal: null }).changeText, "Değişmedi");
  const single = buildWeightHistory([log(TODAY, 70)], { range: "all", todayKey: TODAY, goal: null });
  assert.equal(weightReadout(single, 0, { todayKey: TODAY, goal: null }).caption, "İlk kayıt");
  assert.equal(weightReadout(single, 0, { todayKey: TODAY, goal: null }).dayLabel, `Bugün${NBSP}· 7 Aralık Pazartesi`);
  assert.equal(weightReadout(single, 5, { todayKey: TODAY, goal: null }), null);
});

test("karşılaştırma etiketi yönelme ekiyle: ay ve yıl", () => {
  assert.equal(weightComparedToLabel("2026-08-04", TODAY), "4 Ağustos'a göre");
  assert.equal(weightComparedToLabel("2026-09-01", TODAY), "1 Eylül'e göre");
  assert.equal(weightComparedToLabel("2026-10-15", TODAY), "15 Ekim'e göre");
  assert.equal(weightComparedToLabel("2026-03-03", TODAY), "3 Mart'a göre");
  assert.equal(weightComparedToLabel("2025-11-12", TODAY), "12 Kasım 2025'e göre");
  const years = [2000, 2010, 2020, 2021, 2022, 2023, 2025, 2026, 2027, 2028, 2029, 2030, 2040, 2050, 2060, 2070, 2080, 2090];
  assert.deepEqual(years.map(yearDative), [
    "2000'e",
    "2010'a",
    "2020'ye",
    "2021'e",
    "2022'ye",
    "2023'e",
    "2025'e",
    "2026'ya",
    "2027'ye",
    "2028'e",
    "2029'a",
    "2030'a",
    "2040'a",
    "2050'ye",
    "2060'a",
    "2070'e",
    "2080'e",
    "2090'a",
  ]);
});

/** Sahte `weight_logs` okuması: satırlar yeniden eskiye; sunucu bir istekte en çok `maxRows` döner. */
function weightClient(rows, { maxRows = 1000, withCount = true, error = null } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const call = { table };
      calls.push(call);
      const builder = {
        select(columns, options) {
          call.columns = columns;
          call.count = options?.count ?? null;
          return builder;
        },
        lte(column, value) {
          call.lte = [column, value];
          return builder;
        },
        order(column, options) {
          call.order = [column, options.ascending];
          return builder;
        },
        range(from, to) {
          call.range = [from, to];
          if (error) return Promise.resolve({ data: null, error, count: null });
          const end = Math.min(to, from + maxRows - 1);
          return Promise.resolve({ data: rows.slice(from, end + 1), error: null, count: call.count && withCount ? rows.length : null });
        },
      };
      return builder;
    },
  };
}

const descendingRows = (length) =>
  Array.from({ length }, (_, index) => ({ logged_on: new Date(Date.UTC(2026, 11, 7 - index)).toISOString().slice(0, 10), weight_kg: 70 }));

test("bütün kilo geçmişi yeniden eskiye sayfa sayfa okunur; en yeni kayıtlar satır sınırında kaybolmaz", async () => {
  const rows = descendingRows(2 * WEIGHT_HISTORY_PAGE_SIZE + 500);
  const client = weightClient(rows);
  const result = await fetchAllWeightLogs(client, TODAY);
  assert.equal(result.status, "ready");
  assert.equal(result.data.length, rows.length);
  // Eskiden yeniye döner; en yeni kayıt (bugün) sonda.
  assert.equal(result.data.at(-1).logged_on, TODAY);
  assert.equal(result.data[0].logged_on, rows.at(-1).logged_on);
  assert.deepEqual(
    client.calls.map((call) => call.range),
    [
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ],
  );
  assert.deepEqual(client.calls[0].order, ["logged_on", false]);
  assert.deepEqual(client.calls[0].lte, ["logged_on", TODAY]);
  assert.equal(client.calls[0].count, "exact");
  assert.equal(client.calls[1].count, null);
});

test("sunucunun satır sınırı sayfa boyundan küçükse toplam sayıya ulaşana kadar okunur", async () => {
  const client = weightClient(descendingRows(900), { maxRows: 400 });
  const result = await fetchAllWeightLogs(client, TODAY);
  assert.equal(result.data.length, 900);
  assert.deepEqual(
    client.calls.map((call) => call.range[0]),
    [0, 400, 800],
  );
});

test("toplam sayı gelmezse eksik dönen sayfa son sayfadır; hata ve bitmeyen okuma hata döner", async () => {
  const short = weightClient(descendingRows(1200), { withCount: false });
  const result = await fetchAllWeightLogs(short, TODAY);
  assert.equal(result.data.length, 1200);
  assert.equal(short.calls.length, 2);

  assert.deepEqual(await fetchAllWeightLogs(weightClient([]), TODAY), { status: "ready", data: [] });
  assert.equal((await fetchAllWeightLogs(weightClient([], { error: { message: "boom", code: "XX000" } }), TODAY)).status, "error");

  // Sonsuz dolu sayfa (toplam yok): sessizce kesmez, hata döner.
  const endless = {
    from: () => {
      const builder = {
        select: () => builder,
        lte: () => builder,
        order: () => builder,
        range: () => Promise.resolve({ data: descendingRows(WEIGHT_HISTORY_PAGE_SIZE), error: null, count: null }),
      };
      return builder;
    },
  };
  assert.deepEqual(await fetchAllWeightLogs(endless, TODAY), { status: "error", error: "Kilo kayıtlarının hepsi alınamadı." });
});
