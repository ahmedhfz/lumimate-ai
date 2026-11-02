"use client";

import { formatInteger } from "@/lib/features/nutrition/view-model";
import { useCountUp } from "./use-count-up";

/**
 * Toplamlar (öğün kalorisi, makrolar) için tamsayı: ilk görünüşte gerçek değer, sonraki değişikliklerde kısa sayım
 * (sayı sıçramaz). "Hareketi azalt" açıkken doğrudan değer. Erişilebilir ad gerçek değeri taşımalıdır (ara değerler
 * yalnız görseldir).
 */
export function CountUpInteger({ value }: { value: number }) {
  return <>{formatInteger(useCountUp(value, { from: "target" }))}</>;
}
