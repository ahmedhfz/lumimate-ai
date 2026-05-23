"use client";

import { useEffect, useRef, useState } from "react";

type AnimatedNumberOptions = {
  duration?: number;
};

export function useAnimatedNumber(value: number, options?: AnimatedNumberOptions) {
  const duration = options?.duration ?? 720;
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

    // Ease-out kullanıyoruz; metrik hızlı tepki verir ama sonu yumuşak kapanır.
    function animate(now: number) {
      const elapsed = now - startedAt;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);

      setAnimatedValue(startValue + distance * eased);

      if (progress < 1) {
        frameId = requestAnimationFrame(animate);
      } else {
        setAnimatedValue(value);
      }
    }

    frameId = requestAnimationFrame(animate);

    return () => cancelAnimationFrame(frameId);
  }, [duration, value]);

  return displayValue;
}
