"use client";

import { useCallback, type CSSProperties } from "react";
import { useHorizontalSwipe } from "@/components/dashboard/use-horizontal-swipe";
import { dayNumber, weekdayShort } from "@/components/tasks/task-visuals";
import { cn } from "@/lib/utils";
import { dayAriaLabel, type PlanDay } from "./plan-dates";
import styles from "./plan.module.css";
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

// P2 gün şeridi (<768): 7 cam gün kutusu; seçili gün dolu birincil, görev sayısı en fazla 3 nokta. Dokunmatikte yatay
// kaydırma haftayı değiştirir (‹ › ile aynı).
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
        const dots = Math.min(3, day.tasks?.length ?? 0);
        return (
          <button
            key={day.key}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            data-day={day.key}
            aria-label={dayAriaLabel(day, todayKey)}
            onClick={() => onSelect(day.key, "pointer")}
            className={cn(styles.stripDay, !on && "glass-card", day.key === todayKey && styles.isToday)}
            // Dar ekranda (320–339 px) vuruş karosunun konumu sıraya bağlı (plan.module.css .stripDay::after).
            style={{ "--i": String(dayIndex) } as CSSProperties}
          >
            <span className={styles.stripWd}>{weekdayShort(day.key)}</span>
            <span className={styles.stripNum}>{dayNumber(day.key)}</span>
            <span aria-hidden="true" className={styles.dots}>
              {Array.from({ length: dots }, (_, index) => (
                <span key={index} className={styles.dot} />
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
}
