"use client";

import { useEffect, useRef, useState } from "react";
import { useLmReducedMotion } from "@/components/ui/glass";

type CountUpOptions = {
  /** Bağlanınca gösterilen değer: "zero" 0'dan sayar (halkanın açılışı), "target" doğrudan gerçek değeri gösterir. */
  from?: "zero" | "target";
  /** 0'dan ilk sayımın süresi. */
  durationMs?: number;
  /** Sonraki değişikliklerin süresi: veri güncellenince sayı sıçramaz, kısa ve sakin geçer. */
  updateMs?: number;
};

/**
 * Sayıyı önceki değerden yenisine yumuşakça sayar (prototipteki tick: halka). `from: "zero"` ile bileşen bağlanınca
 * 0'dan başlar; sonraki değişiklikler `updateMs` içinde geçer. "Hareketi azalt" açıkken doğrudan hedef değeri döner.
 * Yalnız ekrandaki tamsayı değişince render olur. Kapalı paneldeki sayaçlar boşuna çalışmasın diye paneli içeriğinde
 * (Sheet açıkken bağlanan alt bileşende) kullanın.
 */
export function useCountUp(target: number, { from = "zero", durationMs = 1200, updateMs = 500 }: CountUpOptions = {}) {
  const reduceMotion = useLmReducedMotion();
  const [shown, setShown] = useState(() => (from === "target" ? Math.round(target) : 0));
  // Kesirli ara değer: hedef animasyon sürerken değişirse sayım kaldığı yerden devam eder.
  const currentRef = useRef(from === "target" ? target : 0);
  // İlk sayım yapıldı mı: sonraki değişiklikler kısa süreyle geçer.
  const settledRef = useRef(from === "target");

  useEffect(() => {
    if (reduceMotion) {
      currentRef.current = target;
      return;
    }
    const start = currentRef.current;
    const duration = settledRef.current ? updateMs : durationMs;
    settledRef.current = true;
    const startedAt = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = duration > 0 ? Math.min(1, Math.max(0, (now - startedAt) / duration)) : 1;
      // ease-out (premium eğrisine yakın): başta hızlı, sonda yavaş.
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = start + (target - start) * eased;
      currentRef.current = value;
      // Aynı tamsayıda React güncellemeyi atlar (her karede render olmaz).
      setShown(Math.round(value));
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [target, durationMs, updateMs, reduceMotion]);

  return reduceMotion ? Math.round(target) : shown;
}
