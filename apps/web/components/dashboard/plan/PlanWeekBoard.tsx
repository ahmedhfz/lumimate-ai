"use client";

import type { CSSProperties, ReactNode } from "react";
import { dayNumber, taskHex, weekdayShort } from "@/components/tasks/task-visuals";
import { cn } from "@/lib/utils";
import { dayAriaLabel, type PlanDay } from "./plan-dates";
import styles from "./plan.module.css";
import { useDayRoving, type DaySelectSource } from "./use-day-roving";

const MAX_ITEMS = 5;

type PlanWeekBoardProps = {
  days: PlanDay[];
  selectedKey: string;
  todayKey: string;
  /** "19 – 25 Ekim" */
  title: string;
  /** Kart başlığının sağındaki dönem gezinmesi. */
  nav: ReactNode;
  onSelect: (dateKey: string, source: DaySelectSource) => void;
  className?: string;
  style?: CSSProperties;
};

// P3 hafta görünümü (≥768): 7 sütun; her sütun gün başlığı (bugün "Bugün"), en fazla 5 görev kartı ve "+N görev".
export function PlanWeekBoard({ days, selectedKey, todayKey, title, nav, onSelect, className, style }: PlanWeekBoardProps) {
  const { containerRef, onKeyDown } = useDayRoving<HTMLDivElement>({ selectedKey, onSelect, mode: "week" });

  return (
    <section aria-label="Hafta görünümü" className={cn("glass-card", styles.board, className)} style={style}>
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} aria-live="polite">
          {title}
        </h2>
        <div className={styles.cardHeadEnd}>
          <span className={styles.cardHint}>Ajandasını görmek için bir güne dokun</span>
          {nav}
        </div>
      </div>
      <div
        ref={containerRef}
        role="radiogroup"
        aria-label={`${title} haftası`}
        onKeyDown={onKeyDown}
        className={styles.week}
      >
        {days.map((day) => {
          const on = day.key === selectedKey;
          const today = day.key === todayKey;
          const tasks = day.tasks;
          const shown = tasks?.slice(0, MAX_ITEMS) ?? [];
          const dots = Math.min(3, tasks?.length ?? 0);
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
              className={cn(styles.col, today && styles.isToday)}
            >
              <span className={styles.colHead}>
                <span className={styles.colWd}>{today ? "Bugün" : weekdayShort(day.key)}</span>
                <span className={styles.colNum}>{dayNumber(day.key)}</span>
                <span aria-hidden="true" className={styles.colDots}>
                  {Array.from({ length: dots }, (_, index) => (
                    <span key={index} className={styles.dot} />
                  ))}
                </span>
              </span>
              {tasks ? (
                <span className={styles.items}>
                  {shown.map((task) => (
                    <span key={task.id} className={styles.item} style={{ borderLeftColor: taskHex(task) }}>
                      <span className={styles.itemTime}>{task.startTime}</span>
                      <span className={cn(styles.itemTitle, task.status === "done" && styles.isDone)}>{task.title}</span>
                    </span>
                  ))}
                  {tasks.length > MAX_ITEMS ? <span className={styles.more}>+{tasks.length - MAX_ITEMS} görev</span> : null}
                  {tasks.length === 0 ? <span className={styles.emptyDay}>Boş</span> : null}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
