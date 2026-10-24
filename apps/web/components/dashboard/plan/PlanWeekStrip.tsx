"use client";

import type { CSSProperties } from "react";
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
  className?: string;
  style?: CSSProperties;
};

// P2 gün şeridi (<768): 7 cam gün kutusu; seçili gün dolu birincil, görev sayısı en fazla 3 nokta.
export function PlanWeekStrip({ days, selectedKey, todayKey, label, onSelect, className, style }: PlanWeekStripProps) {
  const { containerRef, onKeyDown } = useDayRoving<HTMLDivElement>({ selectedKey, onSelect, mode: "week" });

  return (
    <div
      ref={containerRef}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(styles.strip, className)}
      style={style}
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
