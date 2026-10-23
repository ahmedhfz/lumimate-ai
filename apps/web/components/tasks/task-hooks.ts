"use client";

import { useState } from "react";

/**
 * Panelin her açılışında artan sayaç. İçerik `key` olarak kullanır ki form/görünüm her açılışta
 * taze başlasın (kapanış animasyonu sürerken yeniden açılsa bile eski taslak kalmasın).
 * React'in "önceki prop'a göre state ayarlama" kalıbı: geçiş render sırasında yakalanır.
 */
export function useOpenSession(open: boolean): number {
  const [state, setState] = useState({ open, session: open ? 1 : 0 });
  if (state.open !== open) {
    const next = { open, session: open ? state.session + 1 : state.session };
    setState(next);
    return next.session;
  }
  return state.session;
}

/** Masaüstü (≥1024 ve ince işaretçi): panel açılınca başlık alanına odaklanmak güvenli. */
export function prefersFieldAutofocus(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(min-width: 1024px) and (pointer: fine)").matches;
}
