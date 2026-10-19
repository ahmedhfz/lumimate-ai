import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateAgeYears,
  calculateBmr,
  calculateNutritionTargets,
  MIN_KCAL_TARGET,
} from "../src/nutrition.ts";

test("yaş doğum günü geçmeden artmaz", () => {
  assert.equal(calculateAgeYears("1990-10-19", "2026-10-19"), 36);
  assert.equal(calculateAgeYears("1990-10-20", "2026-10-19"), 35);
  assert.equal(calculateAgeYears("2000-02-29", "2026-02-28"), 25);
  assert.equal(calculateAgeYears("2000-02-29", "2026-03-01"), 26);
});

test("Mifflin-St Jeor BMR cinsiyete göre +5 / -161 sabitini kullanır", () => {
  // 10×80 + 6.25×180 − 5×35 + 5 = 1755
  assert.equal(calculateBmr("male", 80, 180, 35), 1755);
  // 10×60 + 6.25×165 − 5×30 − 161 = 1320.25
  assert.equal(calculateBmr("female", 60, 165, 30), 1320.25);
});

test("kilo verme hedefi bakım kalorisinden 500 düşer ve makrolar dağıtılır", () => {
  // BMR 1755 × 1.55 = 2720.25 − 500 = 2220; protein 1.8×80 = 144;
  // yağ 2220×0.25/9 = 61.67 → 62; karbonhidrat (2220 − 576 − 558)/4 = 271.5 → 272
  assert.deepEqual(
    calculateNutritionTargets({
      sex: "male",
      birthDate: "1990-10-20",
      heightCm: 180,
      weightKg: 80,
      activityLevel: "moderate",
      goal: "lose",
      today: "2026-10-19",
    }),
    { kcalTarget: 2220, proteinGTarget: 144, carbsGTarget: 272, fatGTarget: 62 },
  );
});

test("kalori hedefi 1200 tabanının altına inmez", () => {
  // BMR 1320.25 × 1.2 = 1584.3 − 500 = 1084 → 1200; protein 108;
  // yağ 300/9 = 33.3 → 33; karbonhidrat (1200 − 432 − 297)/4 = 117.75 → 118
  assert.deepEqual(
    calculateNutritionTargets({
      sex: "female",
      birthDate: "1996-01-01",
      heightCm: 165,
      weightKg: 60,
      activityLevel: "sedentary",
      goal: "lose",
      today: "2026-10-19",
    }),
    { kcalTarget: MIN_KCAL_TARGET, proteinGTarget: 108, carbsGTarget: 118, fatGTarget: 33 },
  );
});

test("kilo alma hedefi bakım kalorisine 300 ekler", () => {
  // BMR 1320.25 × 1.375 = 1815.34 + 300 = 2115; yağ 528.75/9 = 58.75 → 59;
  // karbonhidrat (2115 − 432 − 531)/4 = 288
  assert.deepEqual(
    calculateNutritionTargets({
      sex: "female",
      birthDate: "1996-01-01",
      heightCm: 165,
      weightKg: 60,
      activityLevel: "light",
      goal: "gain",
      today: "2026-10-19",
    }),
    { kcalTarget: 2115, proteinGTarget: 108, carbsGTarget: 288, fatGTarget: 59 },
  );
});

test("hedefler veritabanı sınırlarını aşmaz", () => {
  const targets = calculateNutritionTargets({
    sex: "male",
    birthDate: "2000-01-01",
    heightCm: 210,
    weightKg: 300,
    activityLevel: "very_active",
    goal: "gain",
    today: "2026-10-19",
  });

  assert.equal(targets.kcalTarget, 6000);
  assert.equal(targets.proteinGTarget, 500);
  assert.ok(targets.carbsGTarget <= 1000);
});
