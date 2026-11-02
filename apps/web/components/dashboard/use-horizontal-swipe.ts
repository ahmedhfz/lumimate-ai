"use client";

import { useCallback, useEffect, useRef, type MouseEvent, type PointerEvent, type RefCallback } from "react";

/** Kaydırma sayılması için en az yatay yol (px) ve yatayın dikeye oranı. */
const MIN_DISTANCE = 48;
const AXIS_RATIO = 1.5;
/** Yatay niyetin anlaşıldığı yol (px): bundan sonra hareket tarayıcıya bırakılmaz. */
const INTENT_DISTANCE = 10;
/** Kaydırmanın hemen ardından gelen tıklama (parmağın kalktığı öğe) yutulur. */
const CLICK_GUARD_MS = 400;

/**
 * Dokunmatik yatay kaydırma (swipe): parmak ya da kalemle en az 48 px ve dikeyin 1,5 katı yatay hareket. Sola kaydırma
 * sonraki (+1), sağa kaydırma önceki (-1) dönemdir. Fare sürüklemesi sayılmaz (masaüstünde ‹ › düğmeleri var).
 * `data-swipe-ignore` taşıyan öğede (ör. kendi yatay kaydırması olan alan) başlayan hareket yok sayılır.
 *
 * Dönen nesne kapsayıcıya yayılır (`{...swipe}`; kapsayıcının kendi ref'i varsa `ref` birleştirilir). Kapsayıcıya ayrıca
 * `touch-action: pan-y pinch-zoom` verilir: dikey kaydırma ve yakınlaştırma tarayıcıda kalır.
 * - `ref` pasif olmayan bir touchmove dinleyicisi bağlar: yatay niyet anlaşılınca hareket iptal edilir. Böylece tarayıcı
 *   yatay kaydırma/fling başlatmaz; aksi halde görünmez fling sürerken gelen sonraki dokunuş (ör. "Bugün" hapı) fling'i
 *   durdurmak için yutuluyordu.
 * - Kaydırmanın bıraktığı öğedeki tıklama yutulur (ör. şeritteki gün seçilmez).
 */
export function useHorizontalSwipe<T extends HTMLElement>(onSwipe: (direction: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const horizontal = useRef(false);
  const swipedAt = useRef(Number.NEGATIVE_INFINITY);
  const onSwipeRef = useRef(onSwipe);

  useEffect(() => {
    onSwipeRef.current = onSwipe;
  });

  const ref = useCallback<RefCallback<T>>((element) => {
    if (!element) return;
    const handleTouchMove = (event: TouchEvent) => {
      const origin = start.current;
      if (!origin || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dx = touch.clientX - origin.x;
      const dy = touch.clientY - origin.y;
      if (!horizontal.current && Math.abs(dx) > INTENT_DISTANCE && Math.abs(dx) > Math.abs(dy) * AXIS_RATIO) {
        horizontal.current = true;
      }
      if (horizontal.current && event.cancelable) event.preventDefault();
    };
    element.addEventListener("touchmove", handleTouchMove, { passive: false });
    return () => element.removeEventListener("touchmove", handleTouchMove);
  }, []);

  return {
    ref,
    onPointerDown(event: PointerEvent<T>) {
      start.current = null;
      horizontal.current = false;
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      if ((event.target as Element | null)?.closest?.("[data-swipe-ignore]")) return;
      start.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
    },
    onPointerUp(event: PointerEvent<T>) {
      const origin = start.current;
      start.current = null;
      horizontal.current = false;
      if (!origin || origin.id !== event.pointerId) return;
      const dx = event.clientX - origin.x;
      const dy = event.clientY - origin.y;
      if (Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * AXIS_RATIO) return;
      swipedAt.current = performance.now();
      onSwipeRef.current(dx < 0 ? 1 : -1);
    },
    onPointerCancel() {
      start.current = null;
      horizontal.current = false;
    },
    onClickCapture(event: MouseEvent<T>) {
      if (performance.now() - swipedAt.current > CLICK_GUARD_MS) return;
      swipedAt.current = Number.NEGATIVE_INFINITY;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
