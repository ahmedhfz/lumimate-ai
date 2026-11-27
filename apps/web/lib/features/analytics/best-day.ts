// "En verimli gün" kuralı: tek kaynak. İlerleme'nin "Son 7 gün" kartı ve İçgörüler'i (components/progress/progress-model.ts),
// haftalık değerlendirme (lib/features/weekly-review/stats.ts: panel satırı, kural tabanlı metin, modele giden
// WEEK_STATS) ve Lumi sohbetinin bağlamı (lib/ai/context-builder.ts: weeklyTrend.bestDay) aynı kuralı buradan alır.
// Bağımlılığı yoktur; birim testleri modülü Node ile doğrudan çalıştırır.

/** "En verimli gün" için gün, en yakın günden en az bu kadar fazla görev tamamlamış olmalı (açık ara önde). */
export const BEST_DAY_MIN_LEAD = 2;

/**
 * En çok görev tamamlanan gün, yalnız açık ara öndeyse: en az iki aktif gün var ve ikinci en iyi günden en az
 * BEST_DAY_MIN_LEAD görev fazla. Eşitlik (1-1-1, 3-3-1), tek aktif gün ve bir görevlik fark (2-1, 4-3) null döner; 3-1 ya
 * da 5-3-1 o günü döner. Bir haftalık veriden genelleme zaten zayıf: iddia yalnız fark belirginken.
 */
export function pickBestDay<T>(days: readonly T[], completed: (day: T) => number): T | null {
  let best: T | null = null;
  let bestCount = 0;
  let secondCount = 0;
  let activeDays = 0;
  for (const day of days) {
    const count = completed(day);
    if (count <= 0) continue;
    activeDays += 1;
    if (count > bestCount) {
      secondCount = bestCount;
      bestCount = count;
      best = day;
    } else if (count > secondCount) {
      secondCount = count;
    }
  }
  if (activeDays < 2) return null;
  return bestCount - secondCount >= BEST_DAY_MIN_LEAD ? best : null;
}
