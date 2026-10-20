"use client";

import { useEffect, useRef, useState } from "react";
import { isTaskDateKey } from "@lumimate/shared";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, Grid2X2 } from "lucide-react";
import { AppTask, TaskFormValues, getMonthDays, getTodayDateKey, getWeekDays } from "@/lib/task-data";
import { selectTaskById, selectTasksForDate, selectTasksForDateKeys } from "@/lib/features/tasks/selectors";
import { useDashboardTaskRange, useDashboardTasks } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/Card";
import { RobotMascot } from "@/components/mascot/RobotMascot";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { TaskUndoToast } from "@/components/tasks/TaskUndoToast";
import { MonthlyCalendar } from "@/components/dashboard/plan/MonthlyCalendar";
import { PlanSummary } from "@/components/dashboard/plan/PlanSummary";
import { SelectedDayAgenda } from "@/components/dashboard/plan/SelectedDayAgenda";
import { WeeklyCalendar } from "@/components/dashboard/plan/WeeklyCalendar";

type PlanViewMode = "weekly" | "monthly";

export default function PlanPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const todayKey = getTodayDateKey();
  const { tasks, loading, error, saveTask, toggleTask, deleteTask, deletedTask, undoDeleteTask, dismissDeletedTask } = useDashboardTasks();
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [viewMode, setViewMode] = useState<PlanViewMode>("weekly");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const agendaRef = useRef<HTMLDivElement>(null);
  const taskFromQuery = searchParams.get("task");
  const dateFromQuery = searchParams.get("date");

  const weekDays = getWeekDays(selectedDate);
  const monthDays = getMonthDays(selectedDate);
  const weekDateKeys = new Set(weekDays.map((day) => day.key));
  const monthDateKeys = new Set(monthDays.filter((day) => day.currentMonth).map((day) => day.key));
  const visibleTasks = selectTasksForDateKeys(tasks, viewMode === "weekly" ? weekDateKeys : monthDateKeys);
  const editingTask = selectTaskById(tasks, editingTaskId);
  const selectedDayTasks = selectTasksForDate(tasks, selectedDate);

  // Query tarihi yalnız değiştiğinde uygulanır; kullanıcının sonraki tarih seçimini geri almaz.
  useEffect(() => {
    if (dateFromQuery && isTaskDateKey(dateFromQuery)) setSelectedDate(dateFromQuery);
  }, [dateFromQuery]);

  const rangeFrom = viewMode === "weekly" ? weekDays[0].key : monthDays[0].key;
  const rangeTo = (viewMode === "weekly" ? weekDays.at(-1)?.key : monthDays.at(-1)?.key) ?? rangeFrom;

  useDashboardTaskRange({ from: rangeFrom, to: rangeTo });

  useEffect(() => {
    if (!taskFromQuery) return;

    const task = selectTaskById(tasks, taskFromQuery);
    if (!task) return;

    setSelectedDate(dateFromQuery || task.dueDate);
    setEditingTaskId(task.id);
    setModalOpen(true);
  }, [dateFromQuery, taskFromQuery, tasks]);

  // xl altında ajanda takvimin altında kalır; kullanıcı gün seçince ajandaya kaydırılır.
  const selectDayFromCalendar = (dateKey: string) => {
    setSelectedDate(dateKey);
    const agenda = agendaRef.current;
    if (!agenda || window.matchMedia("(min-width: 1280px)").matches) return;

    // Ajanda başlığı sticky header'ın altında değil ve zaten görünürse kaydırılmaz;
    // davranış (smooth/reduced-motion) global scroll-behavior'dan gelir.
    const { top } = agenda.getBoundingClientRect();
    const headerOffset = parseFloat(getComputedStyle(agenda).scrollMarginTop) || 0;
    if (top >= headerOffset && top < window.innerHeight * 0.6) return;
    agenda.scrollIntoView({ block: "start" });
  };

  const openCreateModal = (dateKey = selectedDate) => {
    setSelectedDate(dateKey);
    setEditingTaskId(null);
    setModalOpen(true);
  };

  const openEditModal = (task: AppTask) => {
    setEditingTaskId(task.id);
    setSelectedDate(task.dueDate);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingTaskId(null);

    if (taskFromQuery) {
      router.replace("/dashboard/plan", { scroll: false });
    }
  };

  const handleSaveTask = async (values: TaskFormValues) => {
    const result = await saveTask(values, editingTask?.id);
    if (!result.ok) throw new Error(result.error);
    closeModal();
  };

  return (
    <main className="space-y-5">
      <section className="flex max-w-[920px] flex-col gap-4">
        <div>
          <h1 className="text-[34px] font-semibold leading-tight text-ink">Plan</h1>
          <p className="mt-1.5 text-base font-normal text-[#4F4A68]">{loading ? "Plan verileri yükleniyor." : "Haftayı takvimden seç, günün görevlerini ajandada yönet."}</p>
        </div>
        <div className="grid gap-3 sm:flex sm:flex-wrap">
          <div className="grid min-h-12 w-full grid-cols-2 rounded-[16px] border border-border bg-white p-1 shadow-soft sm:w-auto sm:min-w-[254px]">
            <button
              type="button"
              onClick={() => setViewMode("weekly")}
              className={cn("inline-flex min-h-11 items-center justify-center gap-2 rounded-[13px] px-4 text-sm font-medium transition lg:min-h-10", viewMode === "weekly" ? "bg-primary-soft text-white shadow-button" : "text-[#4F4A68] hover:bg-lilac hover:text-primary")}
            >
              <Grid2X2 size={18} /> Haftalık
            </button>
            <button
              type="button"
              onClick={() => setViewMode("monthly")}
              className={cn("inline-flex min-h-11 items-center justify-center gap-2 rounded-[13px] px-4 text-sm font-medium transition lg:min-h-10", viewMode === "monthly" ? "bg-primary-soft text-white shadow-button" : "text-[#4F4A68] hover:bg-lilac hover:text-primary")}
            >
              <CalendarDays size={18} /> Aylık
            </button>
          </div>
          <label className="flex min-h-12 w-full items-center gap-2 rounded-[16px] border border-border bg-white px-3 text-sm font-semibold text-[#4F4A68] shadow-soft sm:w-auto">
            <CalendarDays size={18} className="text-primary" />
            <input type="date" value={selectedDate} onChange={(event) => {
              if (isTaskDateKey(event.target.value)) setSelectedDate(event.target.value);
            }} className="min-w-0 flex-1 self-stretch bg-transparent outline-none" />
          </label>
        </div>
      </section>

      {error ? (
        <Card className="border-rose/20 bg-pink-50 p-4 text-sm font-semibold text-rose" padding="none">
          {error}
        </Card>
      ) : null}

      <PlanSummary tasks={visibleTasks} />

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_410px] xl:items-start">
        {viewMode === "weekly" ? (
          <WeeklyCalendar tasks={visibleTasks} weekDays={weekDays} selectedDate={selectedDate} onSelectDate={selectDayFromCalendar} />
        ) : (
          <MonthlyCalendar tasks={visibleTasks} monthDays={monthDays} selectedDate={selectedDate} onSelectDate={selectDayFromCalendar} />
        )}

        <div ref={agendaRef} className="scroll-mt-20 lg:scroll-mt-4">
          <SelectedDayAgenda
            dateKey={selectedDate}
            tasks={selectedDayTasks}
            onAddTask={openCreateModal}
            onEditTask={openEditModal}
            onToggleTask={toggleTask}
            onDeleteTask={deleteTask}
          />
        </div>
      </section>

      <Card variant="panel" className="overflow-hidden px-4 py-4 sm:px-6" padding="none">
        <div className="relative z-10 flex items-start gap-3 sm:items-center sm:gap-4">
          <RobotMascot small className="hidden sm:grid" />
          <div>
            <h2 className="text-xl font-semibold text-ink">Planını hafif tutmak da ilerlemedir.</h2>
            <p className="mt-1 text-sm font-normal text-[#4F4A68]">Günlük detaylar Bugün sayfasında, büyük resim burada.</p>
          </div>
        </div>
      </Card>

      <TaskFormModal open={modalOpen} mode={editingTask ? "edit" : "create"} task={editingTask} defaultDate={selectedDate} onClose={closeModal} onSubmit={handleSaveTask} />
      <TaskUndoToast task={deletedTask} onUndo={undoDeleteTask} onDismiss={dismissDeletedTask} />
    </main>
  );
}
