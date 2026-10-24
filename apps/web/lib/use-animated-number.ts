"use client";

import { useEffect, useRef, useState } from "react";

type AnimatedNumberOptions = {
  duration?: number;
  easing?: "easeOut" | "easeInOut";
};

function easeProgress(progress: number, easing: NonNullable<AnimatedNumberOptions["easing"]>) {
  if (easing === "easeInOut") {
    return progress < 0.5
      ? 4 * progress * progress * progress
      : 1 - Math.pow(-2 * progress + 2, 3) / 2;
  }

  return 1 - Math.pow(1 - progress, 3);
}

export function useAnimatedNumber(value: number, options?: AnimatedNumberOptions) {
  const duration = options?.duration ?? 720;
  const easing = options?.easing ?? "easeOut";
  const [displayValue, setDisplayValue] = useState(value);
  const displayValueRef = useRef(value);

  useEffect(() => {
    if (displayValueRef.current === value) return;

    function setAnimatedValue(nextValue: number) {
      displayValueRef.current = nextValue;
      setDisplayValue(nextValue);
    }

    const startValue = displayValueRef.current;
    const distance = value - startValue;
    const startedAt = performance.now();
    let frameId = 0;

    // Varsayılan ease-out hızlı tepki verir; yoğun metriklerde ease-in-out daha sakin akar.
    function animate(now: number) {
      // rAF zaman damgası startedAt'ten küçük gelebilir: ilerleme 0–1'e kısılır (negatif ara değer yok).
      // duration <= 0 ilk karede hedefe yerleşir (0'a bölme yok).
      const progress = duration > 0 ? Math.min(Math.max((now - startedAt) / duration, 0), 1) : 1;
      const eased = easeProgress(progress, easing);

      setAnimatedValue(startValue + distance * eased);

      if (progress < 1) {
        frameId = requestAnimationFrame(animate);
      } else {
        setAnimatedValue(value);
      }
    }

    frameId = requestAnimationFrame(animate);

    return () => cancelAnimationFrame(frameId);
  }, [duration, easing, value]);

  // Animasyonsuz (ör. hareketi azalt) değer bu render'da doğrudan hedeftir; state bir sonraki karede eşitlenir.
  return duration > 0 ? displayValue : value;
}
