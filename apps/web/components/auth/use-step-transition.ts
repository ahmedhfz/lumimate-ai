"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useLmReducedMotion } from "@/components/ui/glass";

// Adım geçişi (P2 stepFx): eski adım sola kayıp bulanıklaşarak çıkar, yenisi sağdan gelir.
// "Hareketi azalt"ta adım anında değişir. Boşta filter/opacity verilmez (cam kartın atası olabilir).

type Phase = "idle" | "out" | "in";

const phaseStyle: Record<Phase, CSSProperties> = {
  idle: {
    opacity: 1,
    transform: "none",
    filter: "none",
    transition: "opacity 460ms ease, transform 620ms var(--ease-premium), filter 460ms ease",
  },
  out: {
    opacity: 0,
    transform: "translateX(-32px)",
    filter: "blur(8px)",
    transition: "opacity 240ms ease, transform 260ms ease-in, filter 240ms ease",
  },
  in: { opacity: 0, transform: "translateX(32px)", filter: "blur(8px)", transition: "none" },
};

export function useStepTransition<T>(initial: T) {
  const reduceMotion = useLmReducedMotion();
  const [step, setStep] = useState<T>(initial);
  const [phase, setPhase] = useState<Phase>("idle");
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => window.clearTimeout(timer));
  }, []);

  const go = useCallback(
    (next: T) => {
      // Aynı dizi korunur (unmount temizliği bu diziyi okur).
      timers.current.forEach((timer) => window.clearTimeout(timer));
      timers.current.length = 0;
      if (reduceMotion) {
        setStep(next);
        setPhase("idle");
        return;
      }
      setPhase("out");
      timers.current.push(
        window.setTimeout(() => {
          setStep(next);
          setPhase("in");
        }, 240),
      );
      timers.current.push(window.setTimeout(() => setPhase("idle"), 290));
    },
    [reduceMotion],
  );

  return { step, go, moving: phase !== "idle", style: phaseStyle[phase] };
}
