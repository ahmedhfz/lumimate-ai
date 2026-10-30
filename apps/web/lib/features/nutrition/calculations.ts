import type { NutritionMacroTotals } from "@lumimate/shared";

// Beslenme ekranlarının saf hesapları: toplamlar, kalan kalori ve ilerleme yüzdeleri.

export type MacroValues = NutritionMacroTotals;

export function roundTo(value: number, decimals: number) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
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
