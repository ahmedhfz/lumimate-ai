"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";
import { addDays, shiftMonth, weekKeysOf } from "./plan-dates";

export type DaySelectSource = "pointer" | "keyboard";

type DayRovingOptions = {
  selectedKey: string;
  onSelect: (dateKey: string, source: DaySelectSource) => void;
  /** week: ←/→ ve ↑/↓ bir gün, PageUp/PageDown bir hafta. month: ↑/↓ bir hafta, PageUp/PageDown bir ay. */
  mode: "week" | "month";
};

/**
 * Gün seçici (radiogroup) klavye davranışı: yalnız seçili gün sekme sırasında (roving tabindex), oklar seçimi
 * taşır; görünen hafta/ay dışına çıkınca dönem de değişir ve odak yeni günün düğmesine geçer.
 * Düğmeler `data-day={dateKey}` taşır; kapsayıcıya `ref` ve `onKeyDown` verilir.
 */
export function useDayRoving<T extends HTMLElement>({ selectedKey, onSelect, mode }: DayRovingOptions) {
  const containerRef = useRef<T>(null);
  const pendingFocus = useRef<string | null>(null);

  useEffect(() => {
    if (pendingFocus.current !== selectedKey) return;
    pendingFocus.current = null;
    containerRef.current?.querySelector<HTMLElement>(`[data-day="${selectedKey}"]`)?.focus();
  }, [selectedKey]);

  const onKeyDown = (event: KeyboardEvent<T>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const rowStep = mode === "month" ? 7 : 1;
    const week = weekKeysOf(selectedKey);
    let next: string | null = null;

    switch (event.key) {
      case "ArrowLeft":
        next = addDays(selectedKey, -1);
        break;
      case "ArrowRight":
        next = addDays(selectedKey, 1);
        break;
      case "ArrowUp":
        next = addDays(selectedKey, -rowStep);
        break;
      case "ArrowDown":
        next = addDays(selectedKey, rowStep);
        break;
      case "Home":
        next = week[0];
        break;
      case "End":
        next = week[6];
        break;
      case "PageUp":
        next = mode === "month" ? shiftMonth(selectedKey, -1) : addDays(selectedKey, -7);
        break;
      case "PageDown":
        next = mode === "month" ? shiftMonth(selectedKey, 1) : addDays(selectedKey, 7);
        break;
      default:
        return;
    }

    event.preventDefault();
    if (next === selectedKey) return;
    pendingFocus.current = next;
    onSelect(next, "keyboard");
  };

  return { containerRef, onKeyDown };
}
