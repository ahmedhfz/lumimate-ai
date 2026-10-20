import { Plus } from "lucide-react";
import { formatDateLabel } from "@/lib/features/date/formatting";
import type { AppTask } from "@/lib/features/tasks/types";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { PlanTaskItem } from "@/components/dashboard/plan/PlanTaskItem";

type SelectedDayAgendaProps = {
  dateKey: string;
  tasks: AppTask[];
  onAddTask: (dateKey: string) => void;
  onEditTask: (task: AppTask) => void;
  onToggleTask: (task: AppTask) => void | Promise<unknown>;
  onDeleteTask: (taskId: string) => void | Promise<unknown>;
};

export function SelectedDayAgenda({
  dateKey,
  tasks,
  onAddTask,
  onEditTask,
  onToggleTask,
  onDeleteTask,
}: SelectedDayAgendaProps) {
  return (
    <Card className="p-5" padding="none">
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.03em] text-primary">Seçili gün</p>
          <h2 className="mt-1 text-xl font-semibold capitalize text-ink">{formatDateLabel(dateKey)}</h2>
          <p className="mt-1 text-sm font-medium text-[#6B6684]">{tasks.length} görev planlandı.</p>
        </div>
        <Button variant="secondary" className="min-h-11 w-full sm:w-auto lg:min-h-0" onClick={() => onAddTask(dateKey)}>
          <Plus size={18} /> Görev ekle
        </Button>
      </div>

      <div className="mt-4 space-y-3">
        {tasks.length > 0 ? (
          tasks.map((task) => (
            <PlanTaskItem
              key={task.id}
              task={task}
              onEditTask={onEditTask}
              onToggleTask={onToggleTask}
              onDeleteTask={onDeleteTask}
            />
          ))
        ) : (
          <div className="rounded-[18px] border border-dashed border-primary/25 bg-lilac/45 p-5 text-sm font-medium text-[#53607C]">
            Bu gün boş. Yeni görev ekleyerek planı netleştir.
          </div>
        )}
      </div>
    </Card>
  );
}
