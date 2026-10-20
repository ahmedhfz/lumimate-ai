import { Check, Edit3, Trash2 } from "lucide-react";
import { priorityLabel, scopeLabel } from "@/lib/task-data";
import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";

type PlanTaskItemProps = {
  task: AppTask;
  onEditTask: (task: AppTask) => void;
  onToggleTask: (task: AppTask) => void | Promise<unknown>;
  onDeleteTask: (taskId: string) => void | Promise<unknown>;
};

export function PlanTaskItem({ task, onEditTask, onToggleTask, onDeleteTask }: PlanTaskItemProps) {
  return (
    <div className="rounded-[18px] border border-border bg-hero-lilac p-3">
      <div className="flex items-start gap-3">
        {/* 44px dokunma kutusu; negatif margin 24px görsel kutunun eski hizasını korur. */}
        <button
          type="button"
          onClick={() => onToggleTask(task)}
          aria-label={`${task.title} durumunu değiştir`}
          className="relative -mx-2.5 -mb-2.5 -mt-1.5 grid size-11 shrink-0 place-items-center"
        >
          <span
            className={cn(
              "grid h-6 w-6 place-items-center rounded-md border-2",
              task.status === "done" ? "border-primary bg-primary text-white" : "border-primary/60 bg-white",
            )}
          >
            {task.status === "done" ? <Check size={15} /> : null}
          </span>
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-primary">
              {task.startTime} - {task.endTime}
            </span>
            <span className="rounded-full bg-white/80 px-2.5 py-1 text-xs font-semibold text-[#53607C]">{priorityLabel[task.priority]}</span>
          </div>
          <h3 className={cn("mt-2 font-semibold", task.status === "done" ? "text-muted line-through" : "text-ink")}>{task.title}</h3>
          <p className="mt-1 text-sm font-medium leading-6 text-[#53607C]">{task.description || "Açıklama eklenmedi."}</p>
          <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-semibold text-[#53607C]">
            <span className="rounded-full bg-white/80 px-2 py-1">{task.category}</span>
            <span className="rounded-full bg-white/80 px-2 py-1">{scopeLabel[task.scope]}</span>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={() => onEditTask(task)} aria-label="Düzenle" className="grid size-10 place-items-center rounded-[12px] border border-white/80 bg-white text-[#53607C] transition hover:text-primary">
            <Edit3 size={16} />
          </button>
          <button type="button" onClick={() => onDeleteTask(task.id)} aria-label="Sil" className="grid size-10 place-items-center rounded-[12px] border border-white/80 bg-white text-[#53607C] transition hover:text-rose">
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
