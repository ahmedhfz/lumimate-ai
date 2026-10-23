import type { NutritionMeal } from "@lumimate/shared";

// Beslenme ekranının prototip (P2/P3) renk eşlemeleri ve ortak görünüm sınıfları. Öğün kutusu zeminleri iki temada da
// aynı yarı saydam tondur; harf rengi temaya göre değişen metin token'ıdır.

export const MEAL_TONES: Record<NutritionMeal, { initial: string; background: string; color: string }> = {
  breakfast: { initial: "K", background: "rgba(246, 162, 58, 0.18)", color: "var(--warn-text)" },
  snack: { initial: "A", background: "var(--help-soft)", color: "var(--help-text)" },
  lunch: { initial: "Ö", background: "rgba(55, 201, 120, 0.18)", color: "var(--ok-text)" },
  dinner: { initial: "A", background: "var(--rose-soft)", color: "var(--rose-text)" },
};

export const MACRO_TONES = {
  protein: { label: "Protein", short: "Protein", fill: "linear-gradient(90deg, #6D4AFF, #8670FF)", dot: "#6D4AFF" },
  carbs: { label: "Karbonhidrat", short: "Karb.", fill: "linear-gradient(90deg, #4E8DF7, #6DA3FF)", dot: "#4E8DF7" },
  fat: { label: "Yağ", short: "Yağ", fill: "linear-gradient(90deg, #F6A23A, #FAB552)", dot: "#F6A23A" },
  water: { label: "Su", short: "Su", fill: "linear-gradient(90deg, #4E8DF7, #6D4AFF)", dot: "#6DA3FF" },
} as const;

/** Kalori halkası gradyanı (prototip lmKcal). */
export const KCAL_RING_STOPS = ["#37C978", "#4E8DF7"] as const;

/** Haftalık kilo farkının metin rengi (weightDiffTone: hedefe göre iyi / dikkat / nötr). */
export const WEIGHT_TONE_CLASS = { good: "text-lm-ok-text", warn: "text-lm-warn-text", neutral: "text-lm-ink2" } as const;

/**
 * Panellerin iki butonlu alt satırı: 360 px altında uzun etiketler ("Hedefleri onayla", "Akşam yemeğine ekle") yan
 * yana sığmadığı için butonlar tam genişlikte alt alta dizilir (sütunda flex-1 yerine kendi yükseklikleri).
 */
export const STEP_ACTIONS_CLASS = "flex gap-2 max-[359px]:flex-col max-[359px]:[&>*]:flex-none";
