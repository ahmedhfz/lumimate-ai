"use client";

import type { CSSProperties, ReactNode } from "react";
import { dayNumber, taskHex } from "@/components/tasks/task-visuals";
import { cn } from "@/lib/utils";
import { dayAriaLabel, monthWeekdayLabels, type PlanDay } from "./plan-dates";
import styles from "./plan.module.css";
import { useDayRoving, type DaySelectSource } from "./use-day-roving";

const MAX_COLOR_DOTS = 6;

type PlanMonthGridProps = {
  /** Pazartesi başlangıçlı hücreler; ay dışı günler null (boş hücre). */
  cells: (PlanDay | null)[];
  selectedKey: string;
  todayKey: string;
  /** "Ekim 2026" */
  title: string;
  /** "16 gün planlı" (≥768 kart başlığında); veri yoksa null. */
  summary: string | null;
  /** Kart başlığındaki dönem gezinmesi (≥768). */
  nav: ReactNode;
  onSelect: (dateKey: string, source: DaySelectSource) => void;
  style?: CSSProperties;
};

// Ay takvimi. <768 P2: 44 px hücre, görev varsa tek nokta. ≥768 P3: 96 px hücre, görev renk noktaları ve
// "N görev" / "Tamamlandı". Aynı DOM; görünüm CSS ile değişir.
export function PlanMonthGrid({ cells, selectedKey, todayKey, title, summary, nav, onSelect, style }: PlanMonthGridProps) {
  const { containerRef, onKeyDown } = useDayRoving<HTMLDivElement>({ selectedKey, onSelect, mode: "month" });

  return (
    <section aria-label={`${title} takvimi`} className={cn("glass-card lm-rise", styles.month)} style={style}>
      <div className={cn(styles.cardHead, styles.monthHead)}>
        <h2 className={styles.cardTitle} aria-live="polite">
          {title}
        </h2>
        <div className={styles.cardHeadEnd}>
          {summary ? <span className={styles.cardHint}>{summary}</span> : null}
          {nav}
        </div>
      </div>
      <div aria-hidden="true" className={styles.monthWeekdays}>
        {monthWeekdayLabels.map((label) => (
          <span key={label} className={styles.monthWd}>
            {label}
          </span>
        ))}
      </div>
      <div ref={containerRef} role="radiogroup" aria-label={title} onKeyDown={onKeyDown} className={styles.monthDays}>
        {cells.map((day, index) => {
          if (!day) return <span key={`blank-${index}`} aria-hidden="true" />;
          const on = day.key === selectedKey;
          const today = day.key === todayKey;
          const tasks = day.tasks ?? [];
          const allDone = tasks.length > 0 && tasks.every((task) => task.status === "done");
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
              className={cn(styles.cell, today && styles.isToday)}
            >
              <span className={styles.cellNum}>{dayNumber(day.key)}</span>
              {tasks.length > 0 ? (
                <>
                  <span aria-hidden="true" className={styles.cellDot} />
                  <span aria-hidden="true" className={styles.cellEvents}>
                    <span className={styles.cellColorDots}>
                      {tasks.slice(0, MAX_COLOR_DOTS).map((task) => (
                        <span
                          key={task.id}
                          className={styles.cellColorDot}
                          style={{ background: dotColor(task.status === "done", on, taskHex(task)) }}
                        />
                      ))}
                    </span>
                    <span className={styles.cellCount}>{allDone ? "Tamamlandı" : `${tasks.length} görev`}</span>
                  </span>
                </>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}

// P3: tamamlanan görev noktası sönük; seçili (dolu birincil) hücrede noktalar zemin rengine göre açılır.
function dotColor(done: boolean, selected: boolean, hex: string) {
  if (selected) return done ? "rgba(255, 255, 255, 0.55)" : "var(--on-pri)";
  return done ? "var(--ink2)" : hex;
}
