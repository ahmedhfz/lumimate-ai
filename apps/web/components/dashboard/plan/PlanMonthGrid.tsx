"use client";

import type { CSSProperties, ReactNode } from "react";
import calendarStyles from "@/components/dashboard/calendar/calendar.module.css";
import { SolarIcon } from "@/components/icons/solar";
import { dayNumber, taskHex } from "@/components/tasks/task-visuals";
import { eventCountLabel, type DayEvent } from "@/lib/features/calendar/calendar-events-model";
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
  /** Kart başlığındaki dönem gezinmesi (≥768). */
  nav: ReactNode;
  /** Google Takvim etkinlikleri: telefonda rakamda küçük halka, ≥768'de "N etkinlik" satırı (görev tüpüne girmez). */
  eventsByDate?: ReadonlyMap<string, DayEvent[]>;
  onSelect: (dateKey: string, source: DaySelectSource) => void;
  style?: CSSProperties;
};

// Ay takvimi. <768: zeminde serbest ızgara, 48 px hücre; görevli günün altında küçük bir cam tüp (sıvı genişliği o günün
// yükü, ayın en yoğun gününe oranla; koyu kısım tamamlananlar: hafta şişelerinin küçük karşılığı). ≥768: cam kartta ince
// çizgili ızgara, 96 px hücre, görev renk noktaları ve "N görev" / "Tamamlandı". Aynı DOM; görünüm CSS ile değişir (kart
// yüzeyi ayrı bir katmandır, telefonda gizli).
export function PlanMonthGrid({ cells, selectedKey, todayKey, title, nav, eventsByDate, onSelect, style }: PlanMonthGridProps) {
  const { containerRef, onKeyDown } = useDayRoving<HTMLDivElement>({ selectedKey, onSelect, mode: "month" });
  // Tüp ölçeği: ayın en yoğun günü (en az 4 görev; tek görevli günler dolu tüp gibi görünmesin).
  const busiest = Math.max(4, ...cells.map((day) => day?.tasks?.length ?? 0));

  return (
    <section aria-label={`${title} takvimi`} className={cn("lm-rise", styles.month)} style={style}>
      <div aria-hidden="true" className={cn("glass-card", styles.monthSurface)} />
      <div className={cn(styles.cardHead, styles.monthHead, styles.monthBody)}>
        <h2 className="lm-h2" aria-live="polite">
          {title}
        </h2>
        {nav}
      </div>
      <div aria-hidden="true" className={cn(styles.monthWeekdays, styles.monthBody)}>
        {monthWeekdayLabels.map((label) => (
          <span key={label} className={styles.monthWd}>
            {label}
          </span>
        ))}
      </div>
      <div
        ref={containerRef}
        role="radiogroup"
        aria-label={title}
        onKeyDown={onKeyDown}
        className={cn(styles.monthDays, styles.monthBody)}
      >
        {cells.map((day, index) => {
          if (!day) return <span key={`blank-${index}`} aria-hidden="true" />;
          const on = day.key === selectedKey;
          const today = day.key === todayKey;
          const tasks = day.tasks ?? [];
          const eventCount = eventsByDate?.get(day.key)?.length ?? 0;
          const doneCount = tasks.filter((task) => task.status === "done").length;
          const allDone = tasks.length > 0 && doneCount === tasks.length;
          // Tek görev de görünür kalsın diye en az %30.
          const level = Math.max(30, Math.min(100, (tasks.length / busiest) * 100));
          return (
            <button
              key={day.key}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              data-day={day.key}
              aria-label={`${dayAriaLabel(day, todayKey)}${eventCountLabel(eventCount)}`}
              onClick={() => onSelect(day.key, "pointer")}
              className={cn(styles.cell, today && styles.isToday)}
            >
              <span className={styles.cellNum}>
                {dayNumber(day.key)}
                {eventCount > 0 ? <span aria-hidden="true" className={cn(calendarStyles.dayMark, styles.cellDayMark)} /> : null}
              </span>
              {tasks.length > 0 ? (
                <>
                  <span aria-hidden="true" className={styles.cellTube}>
                    <span className={cn("lm-liquid", styles.cellTubeFill)} data-tone="soft" style={{ width: `${level}%` }} />
                    <span
                      className={cn("lm-liquid", styles.cellTubeFill)}
                      data-tone="pri"
                      style={{ width: `${(level * doneCount) / tasks.length}%` }}
                    />
                  </span>
                  <span aria-hidden="true" className={styles.cellEvents}>
                    <span className={styles.cellColorDots}>
                      {tasks.slice(0, MAX_COLOR_DOTS).map((task) => (
                        <span
                          key={task.id}
                          className={styles.cellColorDot}
                          // Tamamlanan görevin noktası sönük.
                          style={{ background: task.status === "done" ? "var(--ink3)" : taskHex(task) }}
                        />
                      ))}
                    </span>
                    <span className={styles.cellCount}>{allDone ? "Tamamlandı" : `${tasks.length} görev`}</span>
                  </span>
                </>
              ) : null}
              {eventCount > 0 ? (
                <span aria-hidden="true" className={styles.cellEventCount}>
                  <SolarIcon name="calendar" size={11} className="flex-none" />
                  {eventCount} etkinlik
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
