"use client";

import { useState } from "react";
import {
  BarChart3,
  CalendarDays,
  Check,
  Edit3,
  Grid2X2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useLocalStorage } from "@/lib/use-local-storage";
import { cn } from "@/lib/utils";
import {
  AppTask,
  createInitialTasks,
  createTaskId,
  formatDateLabel,
  getMonthDays,
  getTodayDateKey,
  getWeekDays,
  normalizeTask,
  priorityLabel,
  scopeLabel,
  sortTasksByTime,
  taskColorAccent,
  taskStorageKey,
  TaskFormValues,
} from "@/lib/task-data";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { RobotMascot } from "@/components/mascot/RobotMascot";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";

type PlanViewMode = "weekly" | "monthly";

function PlanSummary({ tasks }: { tasks: AppTask[] }) {
  const completedCount = tasks.filter((task) => task.status === "done").length;
  const completionRate = tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0;

  return (
    <section className="grid gap-3 sm:grid-cols-3">
      {[
        ["Toplam görev", String(tasks.length)],
        ["Tamamlanan", String(completedCount)],
        ["Tamamlama", `%${completionRate}`],
      ].map((item) => (
        <Card key={item[0]} className="p-4" padding="none">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-lilac text-primary">
              <BarChart3 size={20} />
            </span>
            <div>
              <p className="text-xs font-medium text-[#77718E]">{item[0]}</p>
              <strong className="mt-1 block text-xl font-semibold text-primary">{item[1]}</strong>
            </div>
          </div>
        </Card>
      ))}
    </section>
  );
}

function WeeklyCalendarView({
  tasks,
  weekDays,
  selectedDate,
  onSelectDate,
  onOpenDay,
}: {
  tasks: AppTask[];
  weekDays: ReturnType<typeof getWeekDays>;
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
  onOpenDay: (dateKey: string) => void;
}) {
  return (
    <Card className="p-5" padding="none">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
          <Grid2X2 size={21} className="text-primary" /> Haftalık akış
        </h2>
        <span className="text-sm font-medium text-[#77718E]">
          Günlere tıklayarak görev çizelgesini aç.
        </span>
      </div>

      <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {weekDays.map((day) => {
          const dayTasks = sortTasksByTime(tasks.filter((task) => task.dueDate === day.key));
          const selected = selectedDate === day.key;

          return (
            <button
              type="button"
              key={day.key}
              onClick={() => {
                onSelectDate(day.key);
                onOpenDay(day.key);
              }}
              className={cn(
                "flex min-h-[170px] flex-col rounded-[18px] border border-border/80 bg-white/70 p-3 text-left transition hover:border-primary/30 hover:bg-lilac/35 xl:min-h-[290px]",
                day.today && "border-primary/25 bg-lilac/60",
                selected && "ring-2 ring-primary/20",
              )}
            >
              <div className="flex items-start justify-between gap-2 border-b border-border/70 pb-3">
                <div>
                  <div className="text-sm font-semibold capitalize text-ink">{day.day}</div>
                  <div className="mt-0.5 text-xs font-medium text-[#77718E]">{day.date}</div>
                </div>
                <span className="grid h-6 min-w-6 place-items-center rounded-full bg-primary/10 px-1.5 text-[11px] font-bold text-primary">
                  {dayTasks.length}
                </span>
              </div>

              <div className="mt-3 space-y-2">
                {dayTasks.length > 0 ? (
                  dayTasks.slice(0, 6).map((task) => (
                    <div
                      key={task.id}
                      className={cn(
                        "rounded-xl border px-2.5 py-2",
                        task.status === "done" ? "border-success/20 bg-green-50 text-success" : taskColorAccent[task.color],
                      )}
                    >
                      <div className="truncate text-[11px] font-semibold leading-4">{task.title}</div>
                      <div className="mt-0.5 text-[10px] font-medium opacity-75">
                        {task.startTime} - {task.endTime}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="rounded-xl border border-border bg-white px-2.5 py-2 text-[11px] font-semibold text-[#77718E]">
                    Plan yok
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

function MonthlyCalendarView({
  tasks,
  monthDays,
  selectedDate,
  onSelectDate,
  onOpenDay,
}: {
  tasks: AppTask[];
  monthDays: ReturnType<typeof getMonthDays>;
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
  onOpenDay: (dateKey: string) => void;
}) {
  return (
    <Card className="p-5" padding="none">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
          <CalendarDays size={21} className="text-primary" /> Aylık görünüm
        </h2>
        <span className="text-sm font-medium text-[#77718E]">
          Ay içindeki görev yoğunluğunu sade şekilde gösterir.
        </span>
      </div>

      <div className="mt-4 grid grid-cols-7 gap-2">
        {monthDays.slice(0, 7).map((day) => (
          <div key={`weekday-${day.key}`} className="px-2 text-center text-[11px] font-semibold capitalize text-[#77718E]">
            {day.weekday}
          </div>
        ))}
        {monthDays.map((day) => {
          const dayTasks = sortTasksByTime(tasks.filter((task) => task.dueDate === day.key));
          const selected = selectedDate === day.key;

          return (
            <button
              type="button"
              key={day.key}
              onClick={() => {
                onSelectDate(day.key);
                onOpenDay(day.key);
              }}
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

function DayScheduleModal({
  dateKey,
  tasks,
  onClose,
  onAddTask,
  onEditTask,
  onToggleTask,
  onDeleteTask,
}: {
  dateKey: string;
  tasks: AppTask[];
  onClose: () => void;
  onAddTask: (dateKey: string) => void;
  onEditTask: (task: AppTask) => void;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
}) {
  const sortedTasks = sortTasksByTime(tasks);

  return (
    <div className="fixed inset-0 z-40 grid items-end bg-[#17133A]/28 px-0 py-0 backdrop-blur-sm sm:place-items-center sm:px-4 sm:py-6">
      <div className="theme-scrollbar max-h-[92vh] w-full max-w-[820px] overflow-y-auto rounded-t-[24px] border border-border bg-white p-4 shadow-[0_28px_90px_rgba(65,40,130,0.22)] sm:max-h-full sm:rounded-[24px] sm:p-5">
        <div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.03em] text-primary">
              Gün çizelgesi
            </p>
            <h2 className="mt-1 text-2xl font-semibold capitalize text-ink">
              {formatDateLabel(dateKey)}
            </h2>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <Button variant="secondary" className="flex-1 sm:flex-none" onClick={() => onAddTask(dateKey)}>
              <Plus size={18} /> Görev ekle
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="grid h-11 w-11 place-items-center rounded-[16px] border border-border text-[#53607C] transition hover:border-primary/30 hover:bg-lilac hover:text-primary"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="mt-5 space-y-3">
          {sortedTasks.length > 0 ? (
            sortedTasks.map((task) => (
              <div
                key={task.id}
                className="grid gap-3 rounded-[18px] border border-border bg-hero-lilac p-3 sm:grid-cols-[92px_1fr]"
              >
                <div className="rounded-[14px] bg-white px-3 py-2 text-center shadow-soft">
                  <div className="text-sm font-bold text-primary">{task.startTime}</div>
                  <div className="text-xs font-semibold text-[#77718E]">{task.endTime}</div>
                </div>
                <div className={cn("rounded-[16px] border p-3", taskColorAccent[task.color])}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <h3 className="font-semibold text-ink">{task.title}</h3>
                      <p className="mt-1 text-sm font-medium text-[#53607C]">
                        {task.description || "Açıklama eklenmedi."}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-semibold text-[#53607C]">
                        <span className="rounded-full bg-white/80 px-2 py-1">{task.category}</span>
                        <span className="rounded-full bg-white/80 px-2 py-1">{scopeLabel[task.scope]}</span>
                        <span className="rounded-full bg-white/80 px-2 py-1">{priorityLabel[task.priority]}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleTask(task.id)}
                        className={cn(
                          "inline-flex h-9 items-center justify-center gap-1.5 rounded-[12px] px-3 text-xs font-semibold transition",
                          task.status === "done"
                            ? "bg-success text-white"
                            : "border border-white/80 bg-white text-[#53607C] hover:text-primary",
                        )}
                      >
                        <Check size={15} />
                        {task.status === "done" ? "Bitti" : "Bitir"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditTask(task)}
                        aria-label="Düzenle"
                        className="grid h-9 w-9 place-items-center rounded-[12px] border border-white/80 bg-white text-[#53607C] transition hover:text-primary"
                      >
                        <Edit3 size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteTask(task.id)}
                        aria-label="Sil"
                        className="grid h-9 w-9 place-items-center rounded-[12px] border border-white/80 bg-white text-[#53607C] transition hover:text-rose"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="rounded-[18px] border border-dashed border-primary/25 bg-lilac/45 p-5 text-sm font-medium text-[#53607C]">
              Bu gün için görev yok. Bu çizelgeye görev ekleyerek günü planla.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function PlanPage() {
  const todayKey = getTodayDateKey();
  const [tasks, setTasks] = useLocalStorage<AppTask[]>(taskStorageKey, createInitialTasks(todayKey));
  const [selectedDate, setSelectedDate] = useLocalStorage("gorev-takip:plan:selected-date", todayKey);
  const [viewMode, setViewMode] = useLocalStorage<PlanViewMode | "daily">("gorev-takip:plan:view-mode", "weekly");
  const [planSuggestion, setPlanSuggestion] = useLocalStorage(
    "gorev-takip:plan:suggestion",
    "Haftanı ve ayını sakin şekilde düzenle.",
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [scheduleDate, setScheduleDate] = useState<string | null>(null);

  const activeView: PlanViewMode = viewMode === "monthly" ? "monthly" : "weekly";
  const normalizedTasks = tasks.map(normalizeTask);
  const weekDays = getWeekDays(selectedDate);
  const monthDays = getMonthDays(selectedDate);
  const weekDateKeys = new Set(weekDays.map((day) => day.key));
  const monthDateKeys = new Set(monthDays.filter((day) => day.currentMonth).map((day) => day.key));
  const visibleTasks = sortTasksByTime(
    normalizedTasks.filter((task) =>
      activeView === "weekly" ? weekDateKeys.has(task.dueDate) : monthDateKeys.has(task.dueDate),
    ),
  );
  const editingTask = normalizedTasks.find((task) => task.id === editingTaskId) ?? null;
  const scheduleTasks = scheduleDate
    ? sortTasksByTime(normalizedTasks.filter((task) => task.dueDate === scheduleDate))
    : [];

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
  };

  const saveTask = (values: TaskFormValues) => {
    if (editingTask) {
      setTasks((current) =>
        current.map((task) =>
          task.id === editingTask.id
            ? {
                ...task,
                ...values,
                status: values.status ?? task.status,
                completedAt: values.status === "done" ? task.completedAt ?? new Date().toISOString() : undefined,
              }
            : task,
        ),
      );
      setPlanSuggestion("Plan bloğu güncellendi.");
    } else {
      setTasks((current) => [
        ...current,
        {
          ...values,
          id: createTaskId(),
          status: values.status ?? "todo",
          createdAt: new Date().toISOString(),
        },
      ]);
      setPlanSuggestion("Yeni görev takvime eklendi.");
    }

    closeModal();
  };

  const toggleTask = (taskId: string) => {
    setTasks((current) =>
      current.map((task) =>
        task.id === taskId
          ? {
              ...task,
              status: task.status === "done" ? "todo" : "done",
              completedAt: task.status === "done" ? undefined : new Date().toISOString(),
            }
          : task,
      ),
    );
  };

  const deleteTask = (taskId: string) => {
    setTasks((current) => current.filter((task) => task.id !== taskId));
    setPlanSuggestion("Plan bloğu kaldırıldı.");
  };

  return (
    <main className="space-y-5">
      <section className="flex max-w-[920px] flex-col gap-4">
        <div>
          <h1 className="text-[34px] font-semibold leading-tight text-ink">Plan</h1>
          <p className="mt-1.5 text-base font-normal text-[#4F4A68]">{planSuggestion}</p>
        </div>
        <div className="grid gap-3 sm:flex sm:flex-wrap">
          <div className="grid h-12 w-full grid-cols-2 rounded-[16px] border border-border bg-white p-1 shadow-soft sm:w-auto sm:min-w-[254px]">
            <button
              type="button"
              onClick={() => setViewMode("weekly")}
              className={cn(
                "inline-flex items-center justify-center gap-2 rounded-[13px] px-4 text-sm font-medium transition",
                activeView === "weekly" ? "bg-primary-soft text-white shadow-button" : "text-[#4F4A68] hover:bg-lilac hover:text-primary",
              )}
            >
              <Grid2X2 size={18} /> Haftalık
            </button>
            <button
              type="button"
              onClick={() => setViewMode("monthly")}
              className={cn(
                "inline-flex items-center justify-center gap-2 rounded-[13px] px-4 text-sm font-medium transition",
                activeView === "monthly" ? "bg-primary-soft text-white shadow-button" : "text-[#4F4A68] hover:bg-lilac hover:text-primary",
              )}
            >
              <CalendarDays size={18} /> Aylık
            </button>
          </div>
          <label className="flex h-12 w-full items-center gap-2 rounded-[16px] border border-border bg-white px-3 text-sm font-semibold text-[#4F4A68] shadow-soft sm:w-auto">
            <CalendarDays size={18} className="text-primary" />
            <input
              type="date"
              value={selectedDate}
              onChange={(event) => setSelectedDate(event.target.value)}
              className="min-w-0 flex-1 bg-transparent outline-none"
            />
          </label>
          <Button
            variant="secondary"
            className="w-full sm:w-auto"
            onClick={() =>
              setPlanSuggestion(
                activeView === "weekly"
                  ? "Haftalık akışını hafif tuttum; yoğun günleri görünür bıraktım."
                  : "Aylık görünümde yoğun günleri ayırdım ve boşlukları korudum.",
              )
            }
          >
            <Sparkles size={21} /> Sade plan öner
          </Button>
        </div>
      </section>

      <PlanSummary tasks={visibleTasks} />

      {activeView === "weekly" ? (
        <WeeklyCalendarView
          tasks={visibleTasks}
          weekDays={weekDays}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          onOpenDay={setScheduleDate}
        />
      ) : (
        <MonthlyCalendarView
          tasks={visibleTasks}
          monthDays={monthDays}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          onOpenDay={setScheduleDate}
        />
      )}

      <Card variant="panel" className="overflow-hidden px-4 py-4 sm:px-6" padding="none">
        <div className="relative z-10 flex items-start gap-3 sm:items-center sm:gap-4">
          <RobotMascot small className="hidden sm:grid" />
          <div>
            <h2 className="text-xl font-semibold text-ink">Planını hafif tutmak da ilerlemedir.</h2>
            <p className="mt-1 text-sm font-normal text-[#4F4A68]">
              Günlük detaylar Bugün sayfasında, büyük resim burada.
            </p>
          </div>
        </div>
      </Card>

      <TaskFormModal
        open={modalOpen}
        mode={editingTask ? "edit" : "create"}
        task={editingTask}
        defaultDate={selectedDate}
        onClose={closeModal}
        onSubmit={saveTask}
      />
      {scheduleDate ? (
        <DayScheduleModal
          dateKey={scheduleDate}
          tasks={scheduleTasks}
          onClose={() => setScheduleDate(null)}
          onAddTask={openCreateModal}
          onEditTask={openEditModal}
          onToggleTask={toggleTask}
          onDeleteTask={deleteTask}
        />
      ) : null}
    </main>
  );
}
