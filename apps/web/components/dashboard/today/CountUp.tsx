"use client";

import { useLmReducedMotion } from "@/components/ui/glass";
import { useAnimatedNumber } from "@/lib/use-animated-number";

const roundText = (value: number) => String(Math.round(value));

/**
 * Hedefe sayan sayı (P2 sayaçları: yüzde, XP, kcal). Yaprak bileşen: animasyon karesinde yalnız bu metin yeniden
 * render olur, sayfanın geri kalanı değil. Hareketi azalt açıkken değer doğrudan yazılır.
 */
export function CountUp({
  value,
  duration = 1400,
  format = roundText,
}: {
  value: number;
  duration?: number;
  /** Ara değeri metne çevirir (varsayılan: yuvarlanmış tam sayı). */
  format?: (value: number) => string;
}) {
  const reduceMotion = useLmReducedMotion();
  const shown = useAnimatedNumber(value, { duration: reduceMotion ? 0 : duration, easing: "easeOut" });
  return <>{format(shown)}</>;
}
