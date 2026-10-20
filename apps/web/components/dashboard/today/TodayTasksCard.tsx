import { CalendarDays, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { AppTask } from "@/lib/features/tasks/types";
import { TodayTaskItem } from "@/components/dashboard/today/TodayTaskItem";

type TodayTasksCardProps = {
  loading: boolean;
  tasks: AppTask[];
  remainingCount: number;
  completedCount: number;
  onCreateTask: () => void;
  onToggleTask: (task: AppTask) => void | Promise<unknown>;
  onEditTask: (task: AppTask) => void;
  onDeleteTask: (taskId: string) => void | Promise<unknown>;
};

export function TodayTasksCard({
  loading,
  tasks,
  remainingCount,
  completedCount,
  onCreateTask,
  onToggleTask,
  onEditTask,
  onDeleteTask,
}: TodayTasksCardProps) {
  return (
    <Card className="flex flex-col p-5 xl:min-h-0" padding="none">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <CalendarDays size={21} className="text-primary" /> Bugünkü Görevler
          </h2>
          <p className="mt-1 text-sm font-medium text-[#6B6684]">
            {remainingCount} açık, {completedCount} tamamlanan görev var.
          </p>
        </div>
        <Button size="sm" variant="secondary" className="max-xl:h-10" onClick={onCreateTask}>
          <Plus size={17} /> Ekle
        </Button>
      </div>
      <div className="theme-scrollbar -ml-2 mt-4 min-h-0 flex-1 divide-y divide-border overflow-y-auto pl-2 pr-1">
        {loading ? (
          <div className="rounded-[18px] border border-border bg-white p-4 text-sm font-medium text-[#53607C]">
            Görevler yükleniyor.
          </div>
        ) : tasks.length > 0 ? (
          tasks.map((task) => (
            <TodayTaskItem
              key={task.id}
              task={task}
              onToggle={onToggleTask}
              onEdit={onEditTask}
              onDelete={onDeleteTask}
            />
          ))
        ) : (
          <div className="rounded-[18px] border border-dashed border-primary/25 bg-lilac/40 p-4 text-sm font-medium text-[#53607C]">
            Bugün için görev yok. İlk görevi ekleyerek günü başlat.
          </div>
        )}
      </div>
    </Card>
  );
}
