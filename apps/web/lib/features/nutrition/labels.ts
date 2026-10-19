import type { NutritionActivityLevel, NutritionGoal, NutritionMeal, NutritionSex } from "@lumimate/shared";

export const MEAL_LABELS: Record<NutritionMeal, string> = {
  breakfast: "Kahvaltı",
  lunch: "Öğle",
  dinner: "Akşam",
  snack: "Ara öğün",
};

export const SEX_LABELS: Record<NutritionSex, string> = {
  female: "Kadın",
  male: "Erkek",
};

export const ACTIVITY_LABELS: Record<NutritionActivityLevel, { label: string; description: string }> = {
  sedentary: { label: "Hareketsiz", description: "Masa başı, egzersiz yok" },
  light: { label: "Az hareketli", description: "Haftada 1–3 gün hafif egzersiz" },
  moderate: { label: "Orta", description: "Haftada 3–5 gün egzersiz" },
  active: { label: "Hareketli", description: "Haftada 6–7 gün egzersiz" },
  very_active: { label: "Çok hareketli", description: "Ağır egzersiz veya fiziksel iş" },
};

export const GOAL_LABELS: Record<NutritionGoal, string> = {
  lose: "Kilo ver",
  maintain: "Koru",
  gain: "Kilo al",
};

const numberFormatter = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });

export function formatNumber(value: number) {
  return numberFormatter.format(value);
}

// Gün anahtarı (YYYY-MM-DD) saat dilimine kaymadan UTC gece yarısı olarak biçimlenir.
const dayFormatter = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" });
const weekdayFormatter = new Intl.DateTimeFormat("tr-TR", { weekday: "short", timeZone: "UTC" });

export function formatDateKey(dateKey: string) {
  return dayFormatter.format(new Date(`${dateKey}T00:00:00Z`));
}

export function formatWeekdayKey(dateKey: string) {
  return weekdayFormatter.format(new Date(`${dateKey}T00:00:00Z`));
}
