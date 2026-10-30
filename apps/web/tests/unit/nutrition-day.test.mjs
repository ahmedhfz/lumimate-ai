import assert from "node:assert/strict";
import test from "node:test";

import {
  NUTRITION_PAST_DAYS,
  addedMessage,
  buildWeightTrend,
  clampNutritionDay,
  daysBeforeToday,
  nutritionDayLabel,
  nutritionDayNav,
  nutritionDayPhrase,
  shiftNutritionDay,
  weightSavedMessage,
  weightTrendForDay,
} from "../../lib/features/nutrition/view-model.ts";

// Beslenme'de geçmiş güne kayıt: gün seçimi, sınırlar, etiketler ve başarı metinleri (saf fonksiyonlar).
// 2026-10-30 Cuma.
const TODAY = "2026-10-30";
const NBSP = " ";

test("daysBeforeToday ay ve yıl sınırında gün farkını sayar", () => {
  assert.equal(daysBeforeToday(TODAY, TODAY), 0);
  assert.equal(daysBeforeToday("2026-10-29", TODAY), 1);
  assert.equal(daysBeforeToday("2026-09-30", TODAY), 30);
  assert.equal(daysBeforeToday("2026-12-31", "2027-01-01"), 1);
  assert.equal(daysBeforeToday("2026-10-31", TODAY), -1);
});

test("clampNutritionDay: bugünden ileri ve 30 günden geri gidilmez", () => {
  assert.equal(NUTRITION_PAST_DAYS, 30);
  assert.equal(clampNutritionDay("2026-10-31", TODAY), TODAY);
  assert.equal(clampNutritionDay(TODAY, TODAY), TODAY);
  assert.equal(clampNutritionDay("2026-10-29", TODAY), "2026-10-29");
  assert.equal(clampNutritionDay("2026-09-30", TODAY), "2026-09-30");
  assert.equal(clampNutritionDay("2026-09-29", TODAY), "2026-09-30");
  assert.equal(clampNutritionDay("2000-01-01", TODAY), "2026-09-30");
});

test("shiftNutritionDay günü kaydırır ve sınırlara oturtur (ay ve yıl geçişi dahil)", () => {
  assert.equal(shiftNutritionDay(TODAY, -1, TODAY), "2026-10-29");
  assert.equal(shiftNutritionDay(TODAY, 1, TODAY), TODAY);
  assert.equal(shiftNutritionDay("2026-10-29", 1, TODAY), TODAY);
  assert.equal(shiftNutritionDay("2026-09-30", -1, TODAY), "2026-09-30");
  assert.equal(shiftNutritionDay("2026-11-01", -1, "2026-11-05"), "2026-10-31");
  assert.equal(shiftNutritionDay("2027-01-01", -1, "2027-01-03"), "2026-12-31");
  assert.equal(shiftNutritionDay("2026-12-31", 1, "2027-01-03"), "2027-01-01");
});

test("nutritionDayNav: bugünde ileri, 30. günde geri kapalı", () => {
  assert.deepEqual(nutritionDayNav(TODAY, TODAY), { isToday: true, canGoBack: true, canGoForward: false });
  assert.deepEqual(nutritionDayNav("2026-10-29", TODAY), { isToday: false, canGoBack: true, canGoForward: true });
  assert.deepEqual(nutritionDayNav("2026-10-01", TODAY), { isToday: false, canGoBack: true, canGoForward: true });
  assert.deepEqual(nutritionDayNav("2026-09-30", TODAY), { isToday: false, canGoBack: false, canGoForward: true });
  // Sekme gece açık kaldıysa seçili gün sınırın bir gün dışına düşebilir: geri yine kapalı, ileri açık.
  assert.deepEqual(nutritionDayNav("2026-09-29", TODAY), { isToday: false, canGoBack: false, canGoForward: true });
});

test("nutritionDayLabel: Bugün / Dün altında tarih, daha eskisi tarih ve kaç gün önce", () => {
  assert.deepEqual(nutritionDayLabel(TODAY, TODAY), { title: "Bugün", detail: `30${NBSP}Ekim Cuma` });
  assert.deepEqual(nutritionDayLabel("2026-10-29", TODAY), { title: "Dün", detail: `29${NBSP}Ekim Perşembe` });
  assert.deepEqual(nutritionDayLabel("2026-10-28", TODAY), { title: `28${NBSP}Ekim Çarşamba`, detail: "2 gün önce" });
  assert.deepEqual(nutritionDayLabel("2026-12-31", "2027-01-10"), { title: `31${NBSP}Aralık Perşembe`, detail: "10 gün önce" });
});

test("nutritionDayPhrase: bugün yok, dün 'dün', daha eskisi ay adına uygun bulunma ekiyle", () => {
  assert.equal(nutritionDayPhrase(TODAY, TODAY), null);
  assert.equal(nutritionDayPhrase("2026-10-29", TODAY), "dün");
  assert.equal(nutritionDayPhrase("2026-10-28", TODAY), "28 Ekim'de");
  const expected = [
    "Ocak'ta",
    "Şubat'ta",
    "Mart'ta",
    "Nisan'da",
    "Mayıs'ta",
    "Haziran'da",
    "Temmuz'da",
    "Ağustos'ta",
    "Eylül'de",
    "Ekim'de",
    "Kasım'da",
    "Aralık'ta",
  ];
  expected.forEach((month, index) => {
    const key = `2026-${String(index + 1).padStart(2, "0")}-15`;
    assert.equal(nutritionDayPhrase(key, "2027-01-30"), `15 ${month}`);
  });
});

test("addedMessage geçmiş günde günü söyler; gün verilmezse metin aynı kalır", () => {
  assert.equal(addedMessage(["Yumurta"], ["breakfast"]), "Yumurta kahvaltıya eklendi");
  assert.equal(addedMessage(["Yumurta"], ["breakfast"], null), "Yumurta kahvaltıya eklendi");
  assert.equal(addedMessage(["Yumurta"], ["breakfast"], nutritionDayPhrase("2026-10-29", TODAY)), "Yumurta dün kahvaltıya eklendi");
  assert.equal(
    addedMessage(["A", "B"], ["lunch", "lunch"], nutritionDayPhrase("2026-10-28", TODAY)),
    "2 kalem 28 Ekim'de öğle yemeğine eklendi",
  );
  assert.equal(addedMessage(["A", "B"], ["lunch", "dinner"], "dün"), "2 kalem dün eklendi");
});

test("weightSavedMessage: bugün, dün ve daha eski gün", () => {
  assert.equal(weightSavedMessage(78.4, TODAY, TODAY), "Kilo kaydedildi: 78,4 kg");
  assert.equal(weightSavedMessage(78.4, "2026-10-29", TODAY), "Dünkü kilo kaydedildi: 78,4 kg");
  assert.equal(weightSavedMessage(78, "2026-10-27", TODAY), "27 Ekim kilosu kaydedildi: 78,0 kg");
});

// Son 7 gün (bugün dahil) penceresi: 24–30 Ekim.
const week = [
  { day: "2026-10-24", weight_kg: 79.0 },
  { day: "2026-10-25", weight_kg: null },
  { day: "2026-10-26", weight_kg: 78.8 },
  { day: "2026-10-27", weight_kg: null },
  { day: "2026-10-28", weight_kg: 78.5 },
  { day: "2026-10-29", weight_kg: null },
  { day: "2026-10-30", weight_kg: 78.2 },
];

test("weightTrendForDay bugün için buildWeightTrend ile aynıdır", () => {
  const { trend, referenceKg } = weightTrendForDay(week, TODAY);
  assert.deepEqual(trend, buildWeightTrend(week));
  assert.equal(referenceKg, 79.0);
  assert.equal(trend.diffKg, -0.8);
});

test("weightTrendForDay geçmiş günde pencerenin o güne kadarki kayıtlarını alır", () => {
  const { trend, referenceKg } = weightTrendForDay(week, "2026-10-26");
  assert.deepEqual(trend.points, [
    { index: 0, kg: 79.0 },
    { index: 2, kg: 78.8 },
  ]);
  assert.equal(trend.diffKg, -0.2);
  assert.equal(referenceKg, 79.0);
});

test("weightTrendForDay: tek kayıt seçili günün kendisiyse referans yok; pencereden eski günde kayıt yok", () => {
  const onlyToday = week.map((day) => ({ ...day, weight_kg: day.day === TODAY ? 78.2 : null }));
  assert.equal(weightTrendForDay(onlyToday, TODAY).referenceKg, null);

  const onlyPast = week.map((day) => ({ ...day, weight_kg: day.day === "2026-10-26" ? 78.8 : null }));
  assert.equal(weightTrendForDay(onlyPast, "2026-10-26").referenceKg, null);
  // Seçili günden önce kayıt varsa haftalık fark onun üzerinden.
  assert.equal(weightTrendForDay(onlyPast, "2026-10-28").referenceKg, 78.8);

  const old = weightTrendForDay(week, "2026-10-20");
  assert.deepEqual(old.trend.points, []);
  assert.equal(old.trend.diffKg, null);
  assert.equal(old.referenceKg, null);

  assert.equal(weightTrendForDay(null, TODAY).referenceKg, null);
});
