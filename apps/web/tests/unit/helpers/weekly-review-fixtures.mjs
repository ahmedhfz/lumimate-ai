// Haftalık değerlendirme testlerinin ortak verisi: get_weekly_review RPC cevabı biçiminde (snake_case) 14 gün.
// Varsayılan hafta 2026-11-09 Pazartesi – 2026-11-15 Pazar; bugün 2026-11-16 Pazartesi (hafta bitti).

export const WEEK = "2026-11-09";
export const TODAY = "2026-11-16";

function addDays(key, amount) {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

const emptyDay = (day) => ({
  day,
  tasks_total: 0,
  tasks_done: 0,
  meal_entries: 0,
  kcal: 0,
  protein_g: 0,
  water_ml: 0,
  weight_kg: null,
});

/**
 * `week` ve `previous`: gün indeksi (0 = Pazartesi) → alanlar. `nutrition`: null ise hedef yok. `review`: saklı satır.
 */
export function rpcPayload({
  weekStart = WEEK,
  today = TODAY,
  week = {},
  previous = {},
  streakDays = 0,
  nutrition = { goal: "lose", kcal_target: 1900, protein_g_target: 120, water_ml_target: 2000 },
  review = null,
  generationLimit = 3,
} = {}) {
  const first = addDays(weekStart, -7);
  const days = Array.from({ length: 14 }, (_, index) => {
    const day = addDays(first, index);
    const overrides = index < 7 ? previous[index] : week[index - 7];
    return { ...emptyDay(day), ...(overrides ?? {}) };
  });
  return {
    week_start: weekStart,
    today,
    days,
    streak_days: streakDays,
    nutrition_profile: nutrition,
    review,
    generation_limit: generationLimit,
  };
}

/** Dolu bir hafta: görevler, 6 gün öğün (hafta sonu yüksek), su, iki haftanın kilosu. */
export function fullWeek(extra = {}) {
  return rpcPayload({
    streakDays: 9,
    week: {
      0: { tasks_total: 4, tasks_done: 3, meal_entries: 4, kcal: 1700, protein_g: 110, water_ml: 2000, weight_kg: 72.6 },
      1: { tasks_total: 5, tasks_done: 5, meal_entries: 5, kcal: 1750, protein_g: 125, water_ml: 2250, weight_kg: null },
      2: { tasks_total: 3, tasks_done: 2, meal_entries: 3, kcal: 1800, protein_g: 95, water_ml: 1500 },
      3: { tasks_total: 4, tasks_done: 3, meal_entries: 4, kcal: 1650, protein_g: 100, water_ml: 1750, weight_kg: 72.2 },
      4: { tasks_total: 3, tasks_done: 2, meal_entries: 0, kcal: 0, protein_g: 0, water_ml: 0 },
      5: { tasks_total: 2, tasks_done: 2, meal_entries: 4, kcal: 2300, protein_g: 90, water_ml: 1250 },
      6: { tasks_total: 3, tasks_done: 1, meal_entries: 3, kcal: 2150, protein_g: 85, water_ml: 1000 },
    },
    previous: {
      0: { tasks_total: 5, tasks_done: 3, meal_entries: 3, kcal: 1900, weight_kg: 73.1 },
      1: { tasks_total: 5, tasks_done: 2, meal_entries: 3, kcal: 2000 },
      2: { tasks_total: 4, tasks_done: 2 },
      3: { tasks_total: 4, tasks_done: 3, meal_entries: 2, kcal: 1800, weight_kg: 72.9 },
      4: { tasks_total: 3, tasks_done: 1 },
      5: { tasks_total: 2, tasks_done: 1 },
      6: { tasks_total: 1, tasks_done: 0 },
    },
    ...extra,
  });
}

/** Az verili hafta: 2 gün öğün, 2 görev. */
export function thinWeek(extra = {}) {
  return rpcPayload({
    week: {
      1: { tasks_total: 1, tasks_done: 1, meal_entries: 3, kcal: 1500, protein_g: 70 },
      3: { tasks_total: 1, tasks_done: 0, meal_entries: 2, kcal: 1200, protein_g: 60 },
    },
    ...extra,
  });
}
