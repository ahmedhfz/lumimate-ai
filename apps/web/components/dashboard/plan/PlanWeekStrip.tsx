"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { useHorizontalSwipe } from "@/components/dashboard/use-horizontal-swipe";
import { dayNumber, weekdayShort } from "@/components/tasks/task-visuals";
import { cn } from "@/lib/utils";
import { dayAriaLabel, type PlanDay } from "./plan-dates";
import styles from "./plan.module.css";
import { PlanVial, dayLoad, loadScale } from "./PlanVial";
import { useDayRoving, type DaySelectSource } from "./use-day-roving";

type PlanWeekStripProps = {
  days: PlanDay[];
  selectedKey: string;
  todayKey: string;
  /** Grubun erişilebilir adı (ör. "19 – 25 Ekim haftası"). */
  label: string;
  onSelect: (dateKey: string, source: DaySelectSource) => void;
  /** Yatay kaydırma: sola sonraki hafta (+1), sağa önceki hafta (-1). */
  onSwipe: (direction: 1 | -1) => void;
  className?: string;
  style?: CSSProperties;
};

// Hafta şişeleri (<768): ekranın imza görseli, zeminde durur. Yedi gün yedi dar cam şişe; sıvı seviyesi o günün görev
// yükü (haftanın en yoğun gününe oranla), dipteki koyu katman tamamlananlar. Şerit hem gün seçici hem haftanın yük
// grafiğidir. Seçili günün şişesi büyür ve rakamı dolu mürekkep olur; bugün mor yazılır ve sıvısı dalgalanır.
// Dokunmatikte yatay kaydırma haftayı değiştirir (‹ › ile aynı).
export function PlanWeekStrip({
  days,
  selectedKey,
  todayKey,
  label,
  onSelect,
  onSwipe,
  className,
  style,
}: PlanWeekStripProps) {
  const { containerRef, onKeyDown } = useDayRoving<HTMLDivElement>({ selectedKey, onSelect, mode: "week" });
  const { ref: swipeRef, ...swipeHandlers } = useHorizontalSwipe<HTMLDivElement>(onSwipe);
  const setContainer = useCallback(
    (node: HTMLDivElement | null) => {
      containerRef.current = node;
      return swipeRef(node);
    },
    [containerRef, swipeRef],
  );
  // Şişeler boş başlar, bir kare sonra dolar (CSS geçişi).
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const scale = loadScale(days);

  return (
    <div
      ref={setContainer}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(styles.strip, "touch-pan-y touch-pinch-zoom", className)}
      style={style}
      {...swipeHandlers}
    >
      {days.map((day, dayIndex) => {
        const on = day.key === selectedKey;
        const today = day.key === todayKey;
        return (
          <button
            // Sıraya göre anahtar: hafta değişince aynı şişeler kalır, sıvı yeni seviyeye akar (0'dan yeniden dolmaz).
            key={dayIndex}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            data-day={day.key}
            aria-label={dayAriaLabel(day, todayKey)}
            onClick={() => onSelect(day.key, "pointer")}
            className={cn(styles.stripDay, today && styles.isToday)}
            // Dar ekranda (320–339 px) vuruş karosunun konumu sıraya bağlı (plan.module.css .stripDay::after).
            style={{ "--i": String(dayIndex) } as CSSProperties}
          >
            <span className={styles.stripWd}>{weekdayShort(day.key)}</span>
            <PlanVial load={dayLoad(day.tasks)} scale={scale} ready={ready} wave={today} className={styles.stripVial} />
            <span className={styles.stripNum}>{dayNumber(day.key)}</span>
          </button>
        );
      })}
    </div>
  );
}
