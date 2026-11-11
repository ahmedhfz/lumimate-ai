// Beslenme ekranının prototip (P2/P3) renk eşlemeleri ve ortak görünüm sınıfları.
import type { NutritionMeal } from "@lumimate/shared";
import type { SolarIconName } from "@/components/icons/solar";

/** Öğün adının yanındaki ikon: günün saatine göre (Öğle'de sun-2; sun Bugün sekmesinin ikonu). */
export const MEAL_ICONS: Record<NutritionMeal, SolarIconName> = {
  breakfast: "sunrise",
  snack: "cup-hot",
  lunch: "sun-2",
  dinner: "moon",
};

/** Makro ve su renkleri: düz anlam renkleri (protein --pri, karbonhidrat ve su --help, yağ --warn). */
export const MACRO_TONES = {
  protein: { label: "Protein", short: "Protein", fill: "var(--pri)" },
  carbs: { label: "Karbonhidrat", short: "Karb.", fill: "var(--help)" },
  fat: { label: "Yağ", short: "Yağ", fill: "var(--warn)" },
  water: { label: "Su", short: "Su", fill: "var(--help)" },
} as const;

/** Haftalık kilo farkının metin rengi (weightDiffTone: hedefe göre iyi / dikkat / nötr). */
export const WEIGHT_TONE_CLASS = { good: "text-lm-ok-text", warn: "text-lm-warn-text", neutral: "text-lm-ink2" } as const;

/**
 * Panellerin iki butonlu alt satırı: 360 px altında uzun etiketler ("Elle düzenle", "Akşam yemeğine ekle") yan
 * yana sığmadığı için butonlar tam genişlikte alt alta dizilir (sütunda flex-1 yerine kendi yükseklikleri).
 */
export const STEP_ACTIONS_CLASS = "flex gap-2 max-[359px]:flex-col max-[359px]:[&>*]:flex-none";
