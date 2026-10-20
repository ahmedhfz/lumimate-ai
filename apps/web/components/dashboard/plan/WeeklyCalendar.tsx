import { Grid2X2 } from "lucide-react";
import { getWeekDays } from "@/lib/features/date/range";
import { selectTasksForDate } from "@/lib/features/tasks/selectors";
import { taskColorAccent } from "@/lib/task-data";
import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/Card";

type WeeklyCalendarProps = {
  tasks: AppTask[];
  weekDays: ReturnType<typeof getWeekDays>;
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
};

export function WeeklyCalendar({ tasks, weekDays, selectedDate, onSelectDate }: WeeklyCalendarProps) {
  return (
    <Card className="p-5" padding="none">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
          <Grid2X2 size={21} className="text-primary" /> Haftalık akış
        </h2>
        <span className="text-sm font-medium text-[#77718E]">Günlere tıklayarak ajandayı güncelle.</span>
      </div>

      <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 min-[1728px]:grid-cols-7">
        {weekDays.map((day) => {
          const dayTasks = selectTasksForDate(tasks, day.key);
          const selected = selectedDate === day.key;
          const empty = dayTasks.length === 0;

          return (
            <button
              type="button"
              key={day.key}
              onClick={() => onSelectDate(day.key)}
              className={cn(
                "flex min-h-[132px] flex-col rounded-[18px] border border-border/80 bg-white/70 p-3 text-left transition hover:border-primary/30 hover:bg-lilac/35 xl:min-h-[210px]",
                // xl altında boş gün tek satırlık kompakt karta iner; "Boş" etiketi sağda kalır.
                empty && "max-xl:min-h-0 max-xl:flex-row max-xl:items-start max-xl:gap-2",
                day.today && "border-primary/25 bg-lilac/60",
                selected && "ring-2 ring-primary/20",
              )}
            >
              <div className={cn("flex items-start justify-between gap-2 border-b border-border/70 pb-3", empty && "max-xl:min-w-0 max-xl:flex-1 max-xl:border-b-0 max-xl:pb-0")}>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold capitalize text-ink">{day.day}</div>
                  <div className="mt-0.5 text-xs font-medium text-[#77718E]">{day.date}</div>
                </div>
                <span className={cn("grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-primary/10 px-1.5 text-[11px] font-bold text-primary", empty && "max-xl:hidden")}>
                  {dayTasks.length}
                </span>
              </div>

              <div className={cn("mt-3 space-y-2", empty && "max-xl:mt-0")}>
                {dayTasks.length > 0 ? (
                  dayTasks.slice(0, 4).map((task) => (
                    <div
                      key={task.id}
                      className={cn(
                        "rounded-xl border px-2.5 py-2",
                        task.status === "done" ? "border-success/20 bg-green-50 text-success" : taskColorAccent[task.color],
                      )}
                    >
                      <div className="truncate text-[12px] font-semibold leading-4">{task.title}</div>
                      <div className="mt-0.5 text-[12px] font-medium opacity-75">{task.startTime} - {task.endTime}</div>
                    </div>
                  ))
                ) : (
                  <span className="inline-flex w-fit rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#8B85A3]">
                    Boş
                  </span>
                )}
                {dayTasks.length > 4 ? (
                  <div className="text-[11px] font-semibold text-[#77718E]">+{dayTasks.length - 4} görev</div>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>
    </Card>
  );
}
