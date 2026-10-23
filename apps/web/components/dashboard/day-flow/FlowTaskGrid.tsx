"use client";

import { SolarIcon } from "@/components/icons/solar";
import { timeRangeLabel } from "@/components/dashboard/today/today-model";
import { taskHex } from "@/components/tasks/task-visuals";
import type { AppTask } from "@/lib/features/tasks/types";

type FlowTaskGridProps = {
  tasks: AppTask[];
  /** Haritada gösterilen görev sayısı. */
  shownCount: number;
  onOpenTask: (task: AppTask) => void;
  onToggleTask: (task: AppTask) => void;
};

/**
 * "Bugünün görevleri" (P3): bütün görevler ızgarada. Soldaki daire tamamlar / geri alır; satırın kalanı
 * görev detayını açar (haritada yer almayan görevlere de buradan ulaşılır).
 */
export function FlowTaskGrid({ tasks, shownCount, onOpenTask, onToggleTask }: FlowTaskGridProps) {
  const note =
    shownCount < tasks.length
      ? `Haritada ${shownCount} / ${tasks.length} görev · sıradaki görev, sonrakiler ve günün hedefi`
      : `Haritada ${tasks.length} görevin tamamı`;

  return (
    <section
      aria-label="Bugünün görevleri"
      className="glass-card lm-rise rounded-[30px] px-[calc(22px*var(--dS))] pb-[calc(22px*var(--dS))] pt-[calc(20px*var(--dS))]"
      style={{ animationDelay: "160ms" }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-[16px] gap-y-[6px]">
        <h2 className="lm-h2">Bugünün görevleri</h2>
        <span className="lm-mut text-[13px] font-semibold">{note}</span>
      </div>
      <ul className="m-0 mt-[14px] grid list-none grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-[10px] p-0">
        {tasks.map((task) => {
          const done = task.status === "done";
          const hex = taskHex(task);
          return (
            <li
              key={task.id}
              className="glass-tint flex min-h-[60px] items-center gap-[2px] rounded-[18px] py-[8px] pl-[2px] pr-[14px]"
            >
              <button
                type="button"
                aria-pressed={done}
                aria-label={`${task.title}: ${done ? "tamamlandı, geri al" : "tamamla"}`}
                className="lm-press grid h-[44px] w-[44px] flex-none place-items-center rounded-full"
                onClick={() => onToggleTask(task)}
              >
                <span
                  aria-hidden="true"
                  className="box-border grid h-[28px] w-[28px] place-items-center rounded-full text-white"
                  style={{
                    background: done ? "var(--pri)" : "transparent",
                    border: `1.5px solid ${done ? "var(--pri)" : "var(--ink2)"}`,
                    transition: "background 300ms ease",
                  }}
                >
                  <SolarIcon name="check" variant="bold" size={16} style={{ opacity: done ? 1 : 0 }} />
                </span>
              </button>
              <button
                type="button"
                className="flex min-h-[44px] min-w-0 flex-1 items-center gap-[12px] rounded-[12px] pl-[6px] text-left"
                aria-label={`${task.title}, ${timeRangeLabel(task, "–")}. Ayrıntıları aç`}
                onClick={() => onOpenTask(task)}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                  <span
                    className="truncate text-[14px] font-semibold"
                    style={{ color: done ? "var(--ink2)" : "var(--ink)", textDecoration: done ? "line-through" : "none" }}
                  >
                    {task.title}
                  </span>
                  <span className="lm-mut truncate text-[12px] font-medium">
                    {timeRangeLabel(task, "–")} · {task.category}
                  </span>
                </span>
                <span aria-hidden="true" className="h-[8px] w-[8px] flex-none rounded-full" style={{ background: hex }} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
