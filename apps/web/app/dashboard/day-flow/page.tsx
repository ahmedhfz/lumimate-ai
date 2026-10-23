"use client";

import { useCallback, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import { TaskDetailSheet } from "@/components/tasks/TaskDetailSheet";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { TaskUndoToast } from "@/components/tasks/TaskUndoToast";
import { longDateLabel } from "@/components/tasks/task-visuals";
import { Button, ErrorNotice, useRetry } from "@/components/ui/glass";
import { FlowSnake } from "@/components/dashboard/day-flow/FlowSnake";
import { FlowTaskGrid } from "@/components/dashboard/day-flow/FlowTaskGrid";
import { FlowWave, waveWindow } from "@/components/dashboard/day-flow/FlowWave";
import { FlowLegend, FlowProgress } from "@/components/dashboard/day-flow/flow-visuals";
import {
  useIstanbulNowMinutes,
  useLevelReady,
  useToggleTaskWithToast,
  useUndoDeleteWithToast,
} from "@/components/dashboard/today/today-hooks";
import { isOpenTask, isTaskInProgress } from "@/components/dashboard/today/today-model";
import { selectTasksForDate } from "@/lib/features/tasks/selectors";
import { getTodayDateKey, type AppTask, type TaskFormValues } from "@/lib/task-data";
import { useDashboardDefaultTaskRange, useDashboardTasks } from "@/lib/use-dashboard-data";

// Gün Akışı (Bugün'ün alt görünümü). <768: P2 dikey yılan yol (bütün görevler). ≥768: P3 yatay dalga (en fazla 5 görev:
// sıradaki görevin çevresi + günün hedefi, bkz. waveWindow) ve "Bugünün görevleri" ızgarası. Düğüm tamamlar/geri alır,
// kart görev detayını açar. Sıradaki (mavi) görev yalnız saati gelmişse "Şu an" diye etiketlenir (Bugün ile aynı kural).
// "‹ Bugün" geri kontrolü 1024 altında kabuğun üst barında, üstünde sayfa başlığında.

export default function DayFlowPage() {
  const todayKey = getTodayDateKey();
  const titleId = useId();
  const {
    tasks,
    todayRangeTasks,
    todayRangeStatus,
    error,
    reload,
    saveTask,
    toggleTask,
    deleteTask,
    deletedTask,
    undoDeleteTask,
    dismissDeletedTask,
  } = useDashboardTasks();
  useDashboardDefaultTaskRange();
  const levelReady = useLevelReady();
  const nowMinutes = useIstanbulNowMinutes();
  const toggleWithToast = useToggleTaskWithToast(toggleTask);
  const undoDelete = useUndoDeleteWithToast(undoDeleteTask);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const tasksReady = todayRangeStatus === "ready";
  const showError = !tasksReady && Boolean(error);
  // "Tekrar dene" sürerken iskelet yerine not kalır (düğme odakta, spinner'lı); sonuç gelince içerik ya da not.
  const { retrying, retry } = useRetry(() => reload({ showLoading: true }));
  const todayTasks = useMemo(() => selectTasksForDate(todayRangeTasks, todayKey), [todayRangeTasks, todayKey]);
  const doneCount = todayTasks.filter((task) => !isOpenTask(task)).length;
  const percent = todayTasks.length ? Math.round((doneCount / todayTasks.length) * 100) : 0;
  const ready = levelReady && tasksReady;
  const wave = useMemo(() => waveWindow(todayTasks), [todayTasks]);
  // Lejantta mavinin adı: haritadaki vurgulu görev (ilk açık görev) şu an sürüyorsa "Şu an", değilse "Sıradaki".
  const firstOpenTask = todayTasks.find(isOpenTask);
  const currentLive = Boolean(firstOpenTask && nowMinutes !== null && isTaskInProgress(firstOpenTask, nowMinutes));

  const openTask = useCallback((task: AppTask) => setDetailTaskId(task.id), []);
  const toggle = useCallback((task: AppTask) => void toggleWithToast(task), [toggleWithToast]);
  const detailTask =
    (detailTaskId &&
      (tasks.find((task) => task.id === detailTaskId) ?? todayRangeTasks.find((task) => task.id === detailTaskId))) ||
    null;

  const handleCreate = async (values: TaskFormValues) => {
    const result = await saveTask(values);
    if (!result.ok) throw new Error(result.error);
    setCreateOpen(false);
  };

  return (
    <main aria-labelledby={titleId} className="md:flex md:flex-col md:gap-d-20">
      <header className="lm-rise flex flex-col gap-d-14 md:flex-row md:flex-wrap md:items-end md:justify-between md:gap-x-[20px] md:gap-y-[16px]">
        <div className="min-w-0">
          <Link
            href="/dashboard/today"
            aria-label="Bugün'e dön"
            className="lm-btn2 glass-control lm-hv mb-[14px] hidden gap-[2px] pl-[8px] pr-[16px] font-[650] lg:inline-flex"
          >
            <SolarIcon name="alt-arrow-left" size={17} />
            Bugün
          </Link>
          <h1 id={titleId} className="lm-h1">
            Gün Akışı
          </h1>
          <p className="lm-sub">{longDateLabel(todayKey, todayKey)} ritmini takip et.</p>
        </div>
        <div className="flex flex-wrap gap-[8px] md:gap-[10px]">
          <button
            type="button"
            className="lm-btn2 glass-control lm-hv gap-[6px]"
            onClick={() => setCreateOpen(true)}
          >
            <SolarIcon name="add-circle" size={16} />
            Görev
          </button>
          <Link href="/dashboard/plan" className="lm-btn lm-hv h-[44px] gap-[6px] rounded-full px-[16px] text-[14px] lg:px-[18px]">
            <SolarIcon name="pen" variant="bold" size={16} />
            Planı düzenle
          </Link>
        </div>
      </header>

      <div ref={contentRef} tabIndex={-1} className="mt-d-18 outline-none md:mt-0 md:flex md:flex-col md:gap-d-20">
        {showError || (retrying && !tasksReady) ? (
          // Veri katmanının ham hatası ("TypeError: Failed to fetch", RPC mesajı) kullanıcıya gösterilmez.
          <ErrorNotice title="Görevler yüklenemedi." onRetry={retry} retrying={retrying} />
        ) : !tasksReady ? (
          <div role="status" className="glass-card rounded-[30px] p-[16px] md:rounded-[32px] md:p-[24px]">
            <span className="sr-only">Gün akışı yükleniyor…</span>
            <div aria-hidden="true" className="flex flex-col gap-[16px]">
              {[0, 1, 2].map((index) => (
                <span key={index} className="h-[68px] rounded-[16px] bg-lm-track motion-safe:animate-pulse" />
              ))}
            </div>
          </div>
        ) : todayTasks.length === 0 ? (
          <section
            aria-label="Akış haritası"
            className="glass-card lm-rise flex flex-col items-center rounded-[30px] px-[20px] py-[40px] text-center md:rounded-[32px] md:py-[56px]"
          >
            <span
              aria-hidden="true"
              className="grid h-[52px] w-[52px] place-items-center rounded-[16px] bg-lm-pri-soft text-lm-pri-text"
            >
              <SolarIcon name="routing-2" size={24} />
            </span>
            <h2 className="lm-h2 mt-[14px]">Bugünün akışı boş</h2>
            <p className="lm-sub max-w-[340px]">İlk görevi ekleyince gün akışın burada saat sırasıyla görünür.</p>
            <Button className="mt-[18px]" size="md" onClick={() => setCreateOpen(true)}>
              Görev ekle
            </Button>
          </section>
        ) : (
          <>
            {/* Mobil (P2) */}
            <section
              aria-label="Akış haritası"
              className="glass-card lm-rise rounded-[30px] p-[16px] md:hidden"
              style={{ animationDelay: "80ms" }}
            >
              <FlowSnake
                tasks={todayTasks}
                ready={ready}
                nowMinutes={nowMinutes}
                onOpenTask={openTask}
                onToggleTask={toggle}
              />
              <div className="mt-[14px] flex flex-col gap-[12px] border-t border-lm-track pt-[14px]">
                <FlowLegend className="gap-x-[14px] gap-y-[6px]" currentLive={currentLive} />
                <FlowProgress percent={percent} ready={ready} />
              </div>
            </section>

            {/* ≥768 (P3) */}
            <section
              aria-label="Akış haritası"
              className="glass-card lm-rise hidden rounded-[32px] px-[24px] pt-[20px] md:block"
              style={{ animationDelay: "80ms" }}
            >
              <FlowWave wave={wave} ready={ready} nowMinutes={nowMinutes} onOpenTask={openTask} onToggleTask={toggle} />
              <div className="flex flex-wrap items-center justify-between gap-x-[20px] gap-y-[12px] border-t border-lm-track pb-[20px] pt-[16px]">
                <FlowLegend className="gap-x-[18px] gap-y-[8px]" currentLive={currentLive} />
                <FlowProgress
                  percent={percent}
                  ready={ready}
                  className="min-w-[260px] px-[16px]"
                  barClassName="min-w-[120px]"
                />
              </div>
            </section>
            <div className="hidden md:block">
              <FlowTaskGrid
                tasks={todayTasks}
                shownCount={wave.tasks.length}
                onOpenTask={openTask}
                onToggleTask={toggle}
              />
            </div>
          </>
        )}
      </div>

      <TaskFormModal
        open={createOpen}
        mode="create"
        defaultDate={todayKey}
        onClose={() => setCreateOpen(false)}
        onSubmit={handleCreate}
      />
      <TaskDetailSheet
        open={detailTask !== null}
        task={detailTask}
        onClose={() => setDetailTaskId(null)}
        onToggle={toggleTask}
        onSave={saveTask}
        onDelete={deleteTask}
        returnFocusFallbackRef={contentRef}
      />
      <TaskUndoToast task={deletedTask} onUndo={undoDelete} onDismiss={dismissDeletedTask} />
    </main>
  );
}
