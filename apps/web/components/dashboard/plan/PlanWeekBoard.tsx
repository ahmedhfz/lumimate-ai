"use client";

import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { RecurrenceMark } from "@/components/tasks/RecurrenceMark";
import { dayNumber, taskHex, weekdayShort } from "@/components/tasks/task-visuals";
import type { AppTask } from "@/lib/features/tasks/types";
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
  /** Sütundaki görev kartına tıklanınca görev detayı (sayfa günü de seçer). */
  onOpenTask: (task: AppTask) => void;
  className?: string;
  style?: CSSProperties;
};

// Hafta panosu (≥768): tek kartta ince çizgiyle ayrılmış 7 kolon; her kolon gün başlığı (bugün "Bugün"), en fazla 5
// görev çipi (solda renk çubuğu) ve "+N görev". Bugünün kolonu hafif lila, seçili günün rakamı dolu mürekkep.
// Boş gün yalnız başlığıyla kalır (her kolonda tekrarlanan "Boş" yazısı yok). Kolon bir gün düğmesidir (radiogroup);
// içindeki görev çipine tıklamak görevi açar. Çipler düğmenin içinde olduğu için ayrı odak durağı değildir (iç içe
// etkileşimli öğe yok); klavyede aynı görevler seçili günün ajandasından açılır.
export function PlanWeekBoard({
  days,
  selectedKey,
  todayKey,
  title,
  nav,
  onSelect,
  onOpenTask,
  className,
  style,
}: PlanWeekBoardProps) {
  const { containerRef, onKeyDown } = useDayRoving<HTMLDivElement>({ selectedKey, onSelect, mode: "week" });

  const handleColumnClick = (event: MouseEvent<HTMLButtonElement>, dayKey: string, tasks: AppTask[]) => {
    const taskId = (event.target as Element).closest<HTMLElement>("[data-task-id]")?.dataset.taskId;
    const task = taskId ? tasks.find((item) => item.id === taskId) : undefined;
    if (task) onOpenTask(task);
    else onSelect(dayKey, "pointer");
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
          const shown = tasks.slice(0, MAX_ITEMS);
          return (
            <button
              key={day.key}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              data-day={day.key}
              aria-label={dayAriaLabel(day, todayKey)}
              onClick={(event) => handleColumnClick(event, day.key, tasks)}
              className={cn(styles.col, today && styles.isToday)}
            >
              {/* Görevler sütunda listelendiği için başlıkta ayrıca sayı noktası yok (mobil şeritte var). */}
              <span className={styles.colHead}>
                <span className={styles.colWd}>{today ? "Bugün" : weekdayShort(day.key)}</span>
                <span className={styles.colNum}>{dayNumber(day.key)}</span>
              </span>
              {shown.length > 0 ? (
                <span className={styles.items}>
                  {shown.map((task) => (
                    <span
                      key={task.id}
                      data-task-id={task.id}
                      className={styles.item}
                      style={{ borderLeftColor: taskHex(task) }}
                    >
                      <span className={styles.itemTime}>
                        {task.startTime}
                        <RecurrenceMark task={task} size={11} className="ml-[3px] inline-block align-[-1px]" />
                      </span>
                      <span className={cn(styles.itemTitle, task.status === "done" && styles.isDone)}>{task.title}</span>
                    </span>
                  ))}
                  {tasks.length > MAX_ITEMS ? <span className={styles.more}>+{tasks.length - MAX_ITEMS} görev</span> : null}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
