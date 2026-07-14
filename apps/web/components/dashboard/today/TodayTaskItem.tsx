import { Check, Edit3, Trash2 } from "lucide-react";
import { priorityLabel, scopeLabel } from "@/lib/task-data";
import type { AppTask } from "@/lib/features/tasks/types";
import { TodayTaskIcon } from "@/components/dashboard/today/TodayTaskIcon";

type TodayTaskItemProps = {
  task: AppTask;
  onToggle: (task: AppTask) => void | Promise<unknown>;
  onEdit: (task: AppTask) => void;
  onDelete: (taskId: string) => void | Promise<unknown>;
};

export function TodayTaskItem({ task, onToggle, onEdit, onDelete }: TodayTaskItemProps) {
  const completed = task.status === "done";

  return (
    <div className="group flex items-start gap-3 py-3">
      <button
        type="button"
        onClick={() => onToggle(task)}
        aria-label={`${task.title} durumunu değiştir`}
        className={`mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-lg border-2 ${
          completed ? "border-primary bg-primary text-white" : "border-primary/60 bg-white"
        }`}
      >
        {completed ? <Check size={15} /> : null}
      </button>
      <TodayTaskIcon task={task} />
      <button
        type="button"
        onClick={() => onEdit(task)}
        className="min-w-0 flex-1 text-left transition hover:text-primary"
      >
        <span className={`block font-semibold ${completed ? "text-muted line-through" : "text-ink"}`}>
          {task.title}
        </span>
        <span className="mt-1 flex flex-wrap gap-1.5 text-xs font-medium text-[#77718E]">
          <span>{task.startTime} - {task.endTime}</span>
          <span>• {task.category}</span>
          <span>• {scopeLabel[task.scope]}</span>
          <span>• {priorityLabel[task.priority]}</span>
        </span>
      </button>
      <div className="flex shrink-0 flex-col gap-1 2xl:flex-row 2xl:gap-0">
        <button
          type="button"
          onClick={() => onEdit(task)}
          aria-label="Görevi düzenle"
          className="grid h-9 w-9 place-items-center rounded-full text-[#7780A0] transition hover:bg-lilac hover:text-primary"
        >
          <Edit3 size={17} />
        </button>
        <button
          type="button"
          onClick={() => onDelete(task.id)}
          aria-label="Görevi sil"
          className="grid h-9 w-9 place-items-center rounded-full text-[#7780A0] transition hover:bg-pink-50 hover:text-rose"
        >
          <Trash2 size={17} />
        </button>
      </div>
    </div>
  );
}
