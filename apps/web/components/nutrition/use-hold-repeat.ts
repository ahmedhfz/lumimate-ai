"use client";

import { useCallback, useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

const repeatDelayMs = 420;
const repeatIntervalMs = 90;

/**
 * Basılı tutunca tekrarlayan adım butonu (kilo ±0,1, hedef ±50): ilk basışta bir adım, 420 ms sonra 90 ms'de bir.
 * Klavyeyle (Enter/Space, click detail 0) tek adım atar. Pasif olunca ya da bileşen kalkınca zamanlayıcı durur.
 * onStep işlevsel setState kullanmalı (tekrar sırasında güncel değer okunur).
 */
export function useHoldRepeat(onStep: () => void, disabled = false) {
  const stepRef = useRef(onStep);
  const timersRef = useRef<{ timeout?: number; interval?: number }>({});

  useEffect(() => {
    stepRef.current = onStep;
  });

  const stop = useCallback(() => {
    window.clearTimeout(timersRef.current.timeout);
    window.clearInterval(timersRef.current.interval);
    timersRef.current = {};
  }, []);

  useEffect(() => {
    if (disabled) stop();
  }, [disabled, stop]);

  useEffect(() => stop, [stop]);

  return {
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (disabled || event.button !== 0) return;
      stop();
      stepRef.current();
      timersRef.current.timeout = window.setTimeout(() => {
        timersRef.current.interval = window.setInterval(() => stepRef.current(), repeatIntervalMs);
      }, repeatDelayMs);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      // Fare/dokunma adımı pointerdown'da atıldı; yalnız klavye etkinleştirmesi burada adım atar.
      if (event.detail === 0 && !disabled) stepRef.current();
    },
    onContextMenu: (event: MouseEvent<HTMLButtonElement>) => event.preventDefault(),
  };
}
