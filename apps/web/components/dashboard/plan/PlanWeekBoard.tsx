"use client";

import type { CSSProperties, MouseEvent, ReactNode } from "react";
import calendarStyles from "@/components/dashboard/calendar/calendar.module.css";
import { SolarIcon } from "@/components/icons/solar";
import { RecurrenceMark } from "@/components/tasks/RecurrenceMark";
import { dayNumber, taskHex, weekdayShort } from "@/components/tasks/task-visuals";
import {
  dayEventTimeLabel,
  eventCountLabel,
  eventTitle,
  mergeAgenda,
  moreLabel,
  type DayEvent,
} from "@/lib/features/calendar/calendar-events-model";
import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";
import { dayAriaLabel, type PlanDay } from "./plan-dates";
import styles from "./plan.module.css";
import { useDayRoving, type DaySelectSource } from "./use-day-roving";

const MAX_ITEMS = 5;
const noEvents: DayEvent[] = [];
const noEventMap: ReadonlyMap<string, DayEvent[]> = new Map();

type PlanWeekBoardProps = {
  days: PlanDay[];
  selectedKey: string;
  todayKey: string;
  /** "19 – 25 Ekim" */
  title: string;
  /** Kart başlığının sağındaki dönem gezinmesi. */
  nav: ReactNode;
  /** Günlerin Google Takvim etkinlikleri (salt okunur). */
  eventsByDate?: ReadonlyMap<string, DayEvent[]>;
  onSelect: (dateKey: string, source: DaySelectSource) => void;
  /** Sütundaki görev kartına tıklanınca görev detayı (sayfa günü de seçer). */
  onOpenTask: (task: AppTask) => void;
  /** Sütundaki etkinlik çipine tıklanınca etkinliğin ayrıntısı (sayfa günü de seçer). */
  onOpenEvent?: (item: DayEvent) => void;
  className?: string;
  style?: CSSProperties;
};

// Hafta panosu (≥768): tek kartta ince çizgiyle ayrılmış 7 kolon; her kolon gün başlığı (bugün "Bugün"), en fazla 5
// çip (görev: solda renk çubuğu, dolu; takvim etkinliği: ince çerçeveli, renksiz, saatin önünde takvim ikonu) ve
// "+N görev/etkinlik". Tüm gün etkinlikleri başta, sonra görevler ve saatli etkinlikler saat sırasıyla. Bugünün kolonu
// hafif lila, seçili günün rakamı dolu mürekkep. Boş gün yalnız başlığıyla kalır. Kolon bir gün düğmesidir
// (radiogroup); içindeki çipe tıklamak görevi ya da etkinliği açar. Çipler düğmenin içinde olduğu için ayrı odak durağı
// değildir (iç içe etkileşimli öğe yok); klavyede aynı görev ve etkinlikler seçili günün ajandasından açılır.
export function PlanWeekBoard({
  days,
  selectedKey,
  todayKey,
  title,
  nav,
  eventsByDate = noEventMap,
  onSelect,
  onOpenTask,
  onOpenEvent,
  className,
  style,
}: PlanWeekBoardProps) {
  const { containerRef, onKeyDown } = useDayRoving<HTMLDivElement>({ selectedKey, onSelect, mode: "week" });

  const handleColumnClick = (event: MouseEvent<HTMLButtonElement>, dayKey: string, tasks: AppTask[], dayEvents: DayEvent[]) => {
    const target = event.target as Element;
    const taskId = target.closest<HTMLElement>("[data-task-id]")?.dataset.taskId;
    const task = taskId ? tasks.find((item) => item.id === taskId) : undefined;
    if (task) return onOpenTask(task);
    const eventKey = target.closest<HTMLElement>("[data-event-key]")?.dataset.eventKey;
    const item = eventKey ? dayEvents.find((candidate) => candidate.key === eventKey) : undefined;
    if (item && onOpenEvent) {
      onSelect(dayKey, "pointer");
      return onOpenEvent(item);
    }
    onSelect(dayKey, "pointer");
  };

  return (
    <section aria-label="Hafta görünümü" className={cn("glass-card", styles.board, className)} style={style}>
      <div className={styles.cardHead}>
        <h2 className="lm-h2" aria-live="polite">
          {title}
        </h2>
        {nav}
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
          const tasks = day.tasks ?? [];
          const dayEvents = day.tasks ? (eventsByDate.get(day.key) ?? noEvents) : noEvents;
          const entries = mergeAgenda(tasks, dayEvents);
          const shown = entries.slice(0, MAX_ITEMS);
          const hidden = entries.slice(MAX_ITEMS);
          const more = moreLabel(
            hidden.filter((entry) => entry.kind === "task").length,
            hidden.filter((entry) => entry.kind === "event").length,
          );
          return (
            <button
              key={day.key}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              data-day={day.key}
              aria-label={`${dayAriaLabel(day, todayKey)}${eventCountLabel(dayEvents.length)}`}
              onClick={(event) => handleColumnClick(event, day.key, tasks, dayEvents)}
              className={cn(styles.col, today && styles.isToday)}
            >
              {/* Görevler sütunda listelendiği için başlıkta ayrıca sayı noktası yok (mobil şeritte var). */}
              <span className={styles.colHead}>
                <span className={styles.colWd}>{today ? "Bugün" : weekdayShort(day.key)}</span>
                <span className={styles.colNum}>{dayNumber(day.key)}</span>
              </span>
              {shown.length > 0 ? (
                <span className={styles.items}>
                  {shown.map((entry) =>
                    entry.kind === "event" ? (
                      <span key={`event:${entry.item.key}`} data-event-key={entry.item.key} className={calendarStyles.chip}>
                        <span className={calendarStyles.chipTime}>
                          <SolarIcon name="calendar" size={11} className="flex-none" />
                          {dayEventTimeLabel(entry.item)}
                        </span>
                        <span className={calendarStyles.chipTitle}>{eventTitle(entry.item.event)}</span>
                      </span>
                    ) : (
                      <span
                        key={entry.task.id}
                        data-task-id={entry.task.id}
                        className={styles.item}
                        style={{ borderLeftColor: taskHex(entry.task) }}
                      >
                        <span className={styles.itemTime}>
                          {entry.task.startTime}
                          <RecurrenceMark task={entry.task} size={11} className="ml-[3px] inline-block align-[-1px]" />
                        </span>
                        <span className={cn(styles.itemTitle, entry.task.status === "done" && styles.isDone)}>
                          {entry.task.title}
                        </span>
                      </span>
                    ),
                  )}
                  {more ? <span className={styles.more}>{more}</span> : null}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
