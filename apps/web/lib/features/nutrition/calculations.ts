import type { NutritionMacroTotals } from "@lumimate/shared";

// Beslenme ekranlarının saf hesapları: toplamlar, kalan kalori ve ilerleme yüzdeleri.

export type MacroValues = NutritionMacroTotals;

export function roundTo(value: number, decimals: number) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/** Kalemlerin toplamı; kcal tam sayı, makrolar 0,1 g hassasiyetinde (DB ile aynı). */
export function sumMacros(items: readonly MacroValues[]): MacroValues {
  const totals = items.reduce(
    (sum, item) => ({
      kcal: sum.kcal + item.kcal,
      protein_g: sum.protein_g + item.protein_g,
      carbs_g: sum.carbs_g + item.carbs_g,
      fat_g: sum.fat_g + item.fat_g,
    }),
    { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );

  return {
    kcal: Math.round(totals.kcal),
    protein_g: roundTo(totals.protein_g, 1),
    carbs_g: roundTo(totals.carbs_g, 1),
    fat_g: roundTo(totals.fat_g, 1),
  };
}

/** Hedefe göre kalan kalori; hedef aşıldıysa `over` true ve `amount` aşım miktarıdır. */
export function getRemainingKcal(targetKcal: number, consumedKcal: number) {
  const difference = Math.round(targetKcal - consumedKcal);
  return difference >= 0 ? { over: false, amount: difference } : { over: true, amount: -difference };
}

/** 0–100 arası ilerleme yüzdesi; hedef yoksa 0. */
export function getProgressPercent(value: number, target: number) {
  if (!Number.isFinite(value) || !Number.isFinite(target) || target <= 0) return 0;
  return Math.max(0, Math.min(100, (value / target) * 100));
}
