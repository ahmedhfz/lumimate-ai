"use client";

import { timeRangeLabel } from "@/components/dashboard/today/today-model";
import { taskHex } from "@/components/tasks/task-visuals";
import type { AppTask } from "@/lib/features/tasks/types";
import { TaskCheckButton } from "./TaskCheckButton";

type FlowTaskGridProps = {
  /** Kart başlığı ("Bugünün görevleri" ya da başka günde "Günün görevleri"). */
  title: string;
  tasks: AppTask[];
  onOpenTask: (task: AppTask) => void;
  onToggleTask: (task: AppTask) => void;
};

/**
 * "Bugünün görevleri" (P3): günün bütün görevleri ızgarada. Soldaki daire tek dokunuşla tamamlar / geri alır; satırın kalanı
 * görev detayını açar (haritada yer almayan görevlere de buradan ulaşılır; haritanın dışında kalanları haritadaki
 * "+N" notları zaten söyler, burada ayrıca açıklanmaz).
 */
export function FlowTaskGrid({ title, tasks, onOpenTask, onToggleTask }: FlowTaskGridProps) {
  return (
    <section
      aria-label={title}
      className="glass-card lm-rise rounded-[30px] px-[calc(22px*var(--dS))] pb-[calc(22px*var(--dS))] pt-[calc(20px*var(--dS))]"
      style={{ animationDelay: "160ms" }}
    >
      <h2 className="lm-h2">{title}</h2>
      <ul className="m-0 mt-[14px] grid list-none grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-[10px] p-0">
        {tasks.map((task) => {
          const done = task.status === "done";
          const hex = taskHex(task);
          return (
            <li
              key={task.id}
              className="glass-tint flex min-h-[60px] items-center gap-[2px] rounded-[18px] py-[8px] pl-[2px] pr-[14px]"
            >
              <TaskCheckButton task={task} onToggle={onToggleTask} />
              <button
                type="button"
                className="flex min-h-[44px] min-w-0 flex-1 items-center gap-[12px] rounded-[12px] pl-[6px] text-left"
                aria-label={`${task.title}, ${timeRangeLabel(task, "–")}. Ayrıntıları aç`}
                onClick={() => onOpenTask(task)}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                  <span
                    className="truncate text-lm-body font-semibold"
                    style={{ color: done ? "var(--ink2)" : "var(--ink)", textDecoration: done ? "line-through" : "none" }}
                  >
                    {task.title}
                  </span>
                  <span className="lm-mut truncate text-lm-footnote font-medium">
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
