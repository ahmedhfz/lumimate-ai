import { CalendarDays } from "lucide-react";
import { getMonthDays } from "@/lib/features/date/range";
import { selectTasksForDate } from "@/lib/features/tasks/selectors";
import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/Card";

type MonthlyCalendarProps = {
  tasks: AppTask[];
  monthDays: ReturnType<typeof getMonthDays>;
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
};

export function MonthlyCalendar({ tasks, monthDays, selectedDate, onSelectDate }: MonthlyCalendarProps) {
  return (
    <Card className="p-5" padding="none">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
          <CalendarDays size={21} className="text-primary" /> Aylık görünüm
        </h2>
        <span className="text-sm font-medium text-[#77718E]">Ay içindeki görev yoğunluğunu sade şekilde gösterir.</span>
      </div>

      <div className="mt-4 grid grid-cols-7 gap-2">
        {monthDays.slice(0, 7).map((day) => (
          <div key={`weekday-${day.key}`} className="px-2 text-center text-[11px] font-semibold capitalize text-[#77718E]">
            {day.weekday}
          </div>
        ))}
        {monthDays.map((day) => {
          const dayTasks = selectTasksForDate(tasks, day.key);
          const selected = selectedDate === day.key;

          return (
            <button
              type="button"
              key={day.key}
              onClick={() => onSelectDate(day.key)}
              className={cn(
                "min-h-[116px] rounded-[16px] border border-border/80 bg-white/70 p-2 text-left transition hover:border-primary/30 hover:bg-lilac/35",
                !day.currentMonth && "opacity-45",
                day.today && "border-primary/30 bg-lilac/70",
                selected && "ring-2 ring-primary/20",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink">{day.dayNumber}</span>
                {dayTasks.length ? (
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                    {dayTasks.length}
                  </span>
                ) : null}
              </div>
              <div className="mt-2 space-y-1.5">
                {dayTasks.slice(0, 2).map((task) => (
                  <div key={task.id} className="truncate rounded-lg bg-lilac px-2 py-1 text-[10px] font-semibold text-primary">
                    {task.title}
                  </div>
                ))}
                {dayTasks.length > 2 ? (
                  <div className="text-[10px] font-semibold text-[#77718E]">+{dayTasks.length - 2} görev</div>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>
    </Card>
  );
}
