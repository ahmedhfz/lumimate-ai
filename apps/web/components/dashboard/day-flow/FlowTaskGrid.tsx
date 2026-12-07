"use client";

import { timeRangeLabel } from "@/components/dashboard/today/today-model";
import { SolarIcon } from "@/components/icons/solar";
import { PendingMark, pendingA11yLabel } from "@/components/offline/PendingMark";
import { RecurrenceMark } from "@/components/tasks/RecurrenceMark";
import { taskHex } from "@/components/tasks/task-visuals";
import { recurrenceA11yLabel } from "@/lib/features/tasks/recurrence";
import type { AppTask } from "@/lib/features/tasks/types";
import { usePendingTaskIds } from "@/lib/offline/use-offline";
import { TaskCheckButton } from "./TaskCheckButton";

type FlowTaskGridProps = {
  /** Bölüm başlığı ("Bugünün görevleri" ya da başka günde "Günün görevleri"). */
  title: string;
  tasks: AppTask[];
  onOpenTask: (task: AppTask) => void;
  onToggleTask: (task: AppTask) => void;
};

/**
 * "Bugünün görevleri" (≥768): günün bütün görevleri, Bugün'deki "Sonra" listesiyle aynı dilde. Başlık zeminde; satırlar
 * tek kartta, ince çizgilerle ayrılmış (genişlik yettikçe 2–3 kolon). Soldaki daire tek dokunuşla tamamlar / geri alır;
 * satırın kalanı görev detayını açar (haritada yer almayan görevlere de buradan ulaşılır; haritanın dışında kalanları
 * haritadaki "+N" notları zaten söyler, burada ayrıca açıklanmaz).
 */
export function FlowTaskGrid({ title, tasks, onOpenTask, onToggleTask }: FlowTaskGridProps) {
  // Çevrimdışı eklenen ya da tamamlanan görev gönderilene kadar "bekliyor" işareti taşır.
  const pendingIds = usePendingTaskIds();
  return (
    <section aria-label={title} className="lm-rise flex flex-col gap-[10px]" style={{ animationDelay: "160ms" }}>
      <h2 className="lm-h2 flex min-h-[32px] items-center px-[4px]">
        {title} <span className="ml-[6px] font-medium text-lm-ink2">{tasks.length}</span>
      </h2>
      <div className="glass-card overflow-hidden rounded-[20px]">
        {/* Hücrelerin üst ve sol çizgileri ızgaranın dışına bir piksel taşar ve kartın kenarında kırpılır: yalnız aradaki
            çizgiler görünür (kolon sayısı genişliğe göre değişse de). Kolon en az 340 px: 768'de 2, 1280'de 3 değil 2 kolon
            (görev adına ~210 yerine ~370 px); ad en fazla iki satır. */}
        <ul className="-ml-px -mt-px mb-0 mr-0 grid list-none grid-cols-[repeat(auto-fill,minmax(340px,1fr))] p-0">
          {tasks.map((task) => {
            const done = task.status === "done";
            return (
              <li
                key={task.id}
                className="flex min-h-[62px] items-center gap-[2px] border-l border-t border-[var(--line)] pl-[6px] pr-[14px] transition-colors duration-200 hover:bg-[var(--tint)]"
              >
                <TaskCheckButton task={task} onToggle={onToggleTask} />
                <button
                  type="button"
                  // Kart taşanı kırpar: odak halkası satırın içinde kalır.
                  className="flex min-h-[62px] min-w-0 flex-1 items-center gap-[12px] rounded-[10px] py-d-8 pl-[4px] text-left focus-visible:[outline-offset:-2px]"
                  aria-label={`${task.title}, ${timeRangeLabel(task, "–")}${recurrenceA11yLabel(task)}${pendingA11yLabel(pendingIds.has(task.id))}. Ayrıntıları aç`}
                  onClick={() => onOpenTask(task)}
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                    <span
                      className="line-clamp-2 break-words text-lm-body font-semibold"
                      style={{ color: done ? "var(--ink2)" : "var(--ink)", textDecoration: done ? "line-through" : "none" }}
                    >
                      {task.title}
                    </span>
                    <span className="lm-mut flex min-w-0 items-center gap-[4px] text-lm-footnote font-medium">
                      <RecurrenceMark task={task} size={13} />
                      <span className="truncate">
                        {timeRangeLabel(task, "–")} · {task.category}
                      </span>
                      <PendingMark pending={pendingIds.has(task.id)} />
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-[8px] w-[8px] flex-none rounded-full"
                    style={{ background: taskHex(task) }}
                  />
                  <SolarIcon name="alt-arrow-right" size={15} className="flex-none opacity-40" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
