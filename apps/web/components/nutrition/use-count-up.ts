"use client";

import { useEffect, useRef, useState } from "react";
import { useLmReducedMotion } from "@/components/ui/glass";

/**
 * Sayıyı önceki değerden yenisine yumuşakça sayar (prototipteki tick: halka, hedef kutuları). Bileşen bağlanınca
 * 0'dan başlar; "Hareketi azalt" açıkken doğrudan hedef değeri döner. Yalnız ekrandaki tamsayı değişince render olur.
 * Kapalı paneldeki sayaçlar boşuna çalışmasın diye paneli içeriğinde (Sheet açıkken bağlanan alt bileşende) kullanın.
 */
export function useCountUp(target: number, durationMs = 1200) {
  const reduceMotion = useLmReducedMotion();
  const [shown, setShown] = useState(0);
  // Kesirli ara değer: hedef animasyon sürerken değişirse sayım kaldığı yerden devam eder.
  const currentRef = useRef(0);

  useEffect(() => {
    if (reduceMotion) {
      currentRef.current = target;
      return;
    }
    const from = currentRef.current;
    const startedAt = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - startedAt) / durationMs));
      // ease-out (premium eğrisine yakın): başta hızlı, sonda yavaş.
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = from + (target - from) * eased;
      currentRef.current = value;
      // Aynı tamsayıda React güncellemeyi atlar (her karede render olmaz).
      setShown(Math.round(value));
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [target, durationMs, reduceMotion]);

  return reduceMotion ? target : shown;
}
