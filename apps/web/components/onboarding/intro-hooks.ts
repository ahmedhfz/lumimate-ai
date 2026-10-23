"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { useLmReducedMotion } from "@/components/ui/glass";
import { countUpProgress } from "@/lib/onboarding/body-metrics";

// Onboarding girdilerinin ortak kancaları: sürükle/dokun, sayaç animasyonu, ölçüm ve medya sorguları.

/**
 * Kısa ekran (ör. 375×667, yatay pencereler): görsel alan sıkışır, seçim satırları küçülür. Çok kısa ekran (ör. 360×640,
 * 320×568): boy kutusu daha da küçülür. onboarding.module.css'teki aynı kırılımlarla eşleşir.
 */
export const SHORT_SCREEN_QUERY = "(max-height: 700px)";
export const VERY_SHORT_SCREEN_QUERY = "(max-height: 640px)";

function subscribeMedia(query: string) {
  return (onChange: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  };
}

export function useMediaQuery(query: string, serverValue = false) {
  const subscribe = useCallback((onChange: () => void) => subscribeMedia(query)(onChange), [query]);
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}

/**
 * Sayıyı hedefe yumuşakça götürür (sayaç). instant ya da "Hareketi azalt" iken animasyonsuz.
 * İlerleme oranı 0–1'e kısılır; ara değer hedefi aşmaz.
 */
export function useTweenedNumber(target: number, durationMs: number, { instant = false, from }: { instant?: boolean; from?: number } = {}) {
  const reduceMotion = useLmReducedMotion();
  const [shown, setShown] = useState(from ?? target);
  const shownRef = useRef(from ?? target);

  useEffect(() => {
    if (instant || reduceMotion || durationMs <= 0) {
      shownRef.current = target;
      setShown(target);
      return;
    }
    const start = performance.now();
    const origin = shownRef.current;
    let frame = 0;
    const tick = (now: number) => {
      const progress = countUpProgress(now - start, durationMs);
      const value = origin + (target - origin) * progress;
      shownRef.current = value;
      setShown(value);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs, instant, reduceMotion]);

  return shown;
}

/** Elemanın genişliği (ResizeObserver). Ölçülene kadar fallback döner. */
export function useElementWidth<T extends HTMLElement>(fallback: number) {
  const [element, setElement] = useState<T | null>(null);
  const [width, setWidth] = useState(fallback);

  useEffect(() => {
    if (!element) return;
    const update = () => setWidth(element.getBoundingClientRect().width || fallback);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, fallback]);

  return { ref: setElement, width };
}

type DragOptions = {
  /** Sürükleme başındaki değer. */
  getValue: () => number;
  /** Yeni değer; instant: sürüklerken gösterge parmağı animasyonsuz izler. */
  setValue: (value: number, instant: boolean) => void;
  /** İşaretçi kaymasının (px) değer karşılığı. */
  toDelta: (dx: number, dy: number) => number;
  /** Sürüklemeden bırakılan dokunuş: dokunulan noktanın değerine gider. */
  onTap?: (point: { x: number; y: number; rect: DOMRect }) => void;
  /** Dokununca klavye odağı (gizli range input) buraya gelir; ok tuşları hemen çalışır. */
  focusTarget?: () => HTMLElement | null;
};

/** Çark ve cetvellerin işaretçi davranışı: sürükle (5 px eşik), dokun, işaretçi yakalama. */
export function useDragValue({ getValue, setValue, toDelta, onTap, focusTarget }: DragOptions) {
  const dragRef = useRef<{ x: number; y: number; v0: number; moved: boolean; id: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    dragRef.current = { x: event.clientX, y: event.clientY, v0: getValue(), moved: false, id: event.pointerId };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Yakalama desteklenmezse sürükleme yüzey üzerinde kaldıkça çalışır.
    }
    focusTarget?.()?.focus({ preventScroll: true });
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      setDragging(true);
    }
    setValue(drag.v0 + toDelta(dx, dy), true);
  };

  const end = (event: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (!cancelled && !drag.moved && onTap) {
      onTap({ x: event.clientX, y: event.clientY, rect: event.currentTarget.getBoundingClientRect() });
    }
  };

  return {
    dragging,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (event: ReactPointerEvent<HTMLElement>) => end(event, false),
      onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => end(event, true),
    },
  };
}

/** Klavye adımları (gizli range input): ok tuşları ±1, Page ±büyük adım, Home/End sınırlar. Diğer tuşlar varsayılanda kalır. */
export function stepForKey(key: string, page: number): number | "min" | "max" | null {
  switch (key) {
    case "ArrowUp":
    case "ArrowRight":
      return 1;
    case "ArrowDown":
    case "ArrowLeft":
      return -1;
    case "PageUp":
      return page;
    case "PageDown":
      return -page;
    case "Home":
      return "min";
    case "End":
      return "max";
    default:
      return null;
  }
}
