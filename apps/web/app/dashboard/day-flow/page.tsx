"use client";

import { useCallback, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { addDaysToDateKey } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { useShellAddAction } from "@/components/layout/shell-actions";
import { TaskDetailSheet } from "@/components/tasks/TaskDetailSheet";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { TaskUndoToast } from "@/components/tasks/TaskUndoToast";
import { relativeDayLabel } from "@/components/tasks/task-visuals";
import { Button, ErrorNotice, useRetry } from "@/components/ui/glass";
import { FlowSnake } from "@/components/dashboard/day-flow/FlowSnake";
import { FlowTaskGrid } from "@/components/dashboard/day-flow/FlowTaskGrid";
import { FlowWave, waveWindow } from "@/components/dashboard/day-flow/FlowWave";
import { FlowLegend, FlowProgress } from "@/components/dashboard/day-flow/flow-visuals";
import { PlanPeriodNav } from "@/components/dashboard/plan/PlanPeriodNav";
import {
  useIstanbulNowMinutes,
  useLevelReady,
  useToggleTaskWithToast,
  useUndoDeleteWithToast,
} from "@/components/dashboard/today/today-hooks";
import {
  datePillLabel,
  dayNowMinutes,
  isOpenTask,
  isTaskInProgress,
  pickFocusTask,
} from "@/components/dashboard/today/today-model";
import { useHorizontalSwipe } from "@/components/dashboard/use-horizontal-swipe";
import { getMonthGridRange } from "@/lib/features/date/range";
import { selectTasksForDate } from "@/lib/features/tasks/selectors";
import { getTodayDateKey, type AppTask, type TaskFormValues } from "@/lib/task-data";
import { useDashboardTaskRange, useDashboardTasks } from "@/lib/use-dashboard-data";

// Gün Akışı (Bugün'ün alt görünümü). <768: P2 dikey yılan yol (bütün görevler). ≥768: P3 yatay dalga (en fazla 5 görev:
// odak görevinin çevresi + günün hedefi, bkz. waveWindow) ve günün görevleri ızgarası. Düğüm tamamlar/geri alır,
// kart görev detayını açar. Mavi vurgu Bugün'deki "Sıradaki" ile aynı görevdir (pickFocusTask: şu an süren, yoksa en
// yakın gelecek görev); yalnız sürerken "Şu an" diye etiketlenir. Tarihin yanındaki ‹ › ve dokunmatikte yatay kaydırma
// günü değiştirir; ay ızgarası yüklüdür, dışına çıkınca veri katmanı yeni ayı yükler (Plan ile aynı yol).
// "‹ Bugün" geri kontrolü 1024 altında kabuğun üst barında, üstünde sayfa başlığında.

export default function DayFlowPage() {
  const todayKey = getTodayDateKey();
  const titleId = useId();
  const {
    tasks,
    dataStatus,
    loadedRange,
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
  const [selectedDate, setSelectedDate] = useState(todayKey);
  // Seçili günün ayı (42 günlük ızgara): bugünün ayında sağlayıcının varsayılan aralığıyla aynıdır (istek atılmaz).
  const range = useMemo(() => getMonthGridRange(selectedDate), [selectedDate]);
  useDashboardTaskRange(range);
  const levelReady = useLevelReady();
  const nowMinutes = useIstanbulNowMinutes();
  const toggleWithToast = useToggleTaskWithToast(toggleTask);
  const undoDelete = useUndoDeleteWithToast(undoDeleteTask);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const isToday = selectedDate === todayKey;
  // Bugün için bugünü içeren liste (aktif aralıktan bağımsız); başka günde yüklü aralık o günü kapsıyorsa o liste.
  const rangeCovers = loadedRange !== null && loadedRange.from <= selectedDate && selectedDate <= loadedRange.to;
  const tasksReady = isToday ? todayRangeStatus === "ready" : dataStatus === "ready" && rangeCovers;
  const showError = !tasksReady && Boolean(error);
  // "Tekrar dene" sürerken iskelet yerine not kalır (düğme odakta, spinner'lı); sonuç gelince içerik ya da not.
  const { retrying, retry } = useRetry(() => reload({ showLoading: true }));
  const dayTasks = useMemo(
    () => (tasksReady ? selectTasksForDate(isToday ? todayRangeTasks : tasks, selectedDate) : []),
    [tasksReady, isToday, todayRangeTasks, tasks, selectedDate],
  );
  const doneCount = dayTasks.filter((task) => !isOpenTask(task)).length;
  const percent = dayTasks.length ? Math.round((doneCount / dayTasks.length) * 100) : 0;
  const ready = levelReady && tasksReady;
  // Geçmiş günde açık görevlerin hepsi kaçırılmış (vurgu yok), gelecek günde ilk açık görev vurgulanır.
  const liveNow = isToday ? nowMinutes : null;
  const dayNow = dayNowMinutes(selectedDate, todayKey, nowMinutes);
  const focus = useMemo(() => pickFocusTask(dayTasks, dayNow), [dayTasks, dayNow]);
  const focusId = focus?.id ?? null;
  const wave = useMemo(() => waveWindow(dayTasks, focusId), [dayTasks, focusId]);
  // Lejantta mavinin adı: vurgulu görev şu an sürüyorsa "Şu an", değilse "Sıradaki".
  const currentLive = Boolean(focus && liveNow !== null && isTaskInProgress(focus, liveNow));
  const relative = relativeDayLabel(selectedDate, todayKey);

  const shiftDay = useCallback((direction: 1 | -1) => {
    setSelectedDate((current) => addDaysToDateKey(current, direction));
  }, []);
  const { ref: swipeRef, ...swipeHandlers } = useHorizontalSwipe<HTMLDivElement>(shiftDay);
  // İçerik kapsayıcısı: panelin odak dönüş yedeği (contentRef) ve gün değiştiren kaydırmanın dinleyicisi.
  const setContent = useCallback(
    (node: HTMLDivElement | null) => {
      contentRef.current = node;
      return swipeRef(node);
    },
    [swipeRef],
  );

  // Mobil üst bardaki "+" seçili güne görev ekler (Plan ile aynı).
  useShellAddAction({ label: "Görev ekle", onAdd: () => setCreateOpen(true) });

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
            className="lm-btn2 glass-control lm-hv mb-[14px] hidden gap-[2px] pl-[8px] pr-[16px] lg:inline-flex"
          >
            <SolarIcon name="alt-arrow-left" size={17} />
            Bugün
          </Link>
          <h1 id={titleId} className="lm-h1">
            Gün Akışı
          </h1>
          {/* Bugün'deki tarih hapıyla aynı biçim ("Cuma, 30 Ekim"); yanında gün gezinmesi. */}
          <div className="mt-[6px] flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[8px] md:justify-start">
            <p className="lm-sub m-0" aria-live="polite">
              {relative && relative !== "Bugün" ? `${relative} · ` : ""}
              {datePillLabel(selectedDate)}
            </p>
            <PlanPeriodNav
              mode="day"
              surface="glass"
              onPrev={() => shiftDay(-1)}
              onNext={() => shiftDay(1)}
              onToday={isToday ? undefined : () => setSelectedDate(todayKey)}
            />
          </div>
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
          <Link
            href={isToday ? "/dashboard/plan" : `/dashboard/plan?date=${encodeURIComponent(selectedDate)}`}
            className="lm-btn lm-hv h-[44px] gap-[6px] rounded-full px-[16px] lg:px-[18px]"
          >
            <SolarIcon name="pen" variant="bold" size={16} />
            Planı düzenle
          </Link>
        </div>
      </header>

      <div
        ref={setContent}
        tabIndex={-1}
        className="mt-d-18 touch-pan-y touch-pinch-zoom outline-none md:mt-0 md:flex md:flex-col md:gap-d-20"
        {...swipeHandlers}
      >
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
        ) : dayTasks.length === 0 ? (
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
            <h2 className="lm-h2 mt-[14px]">{isToday ? "Bugünün akışı boş" : "Bu günün akışı boş"}</h2>
            <Button className="mt-[16px]" size="md" onClick={() => setCreateOpen(true)}>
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
                tasks={dayTasks}
                focusId={focusId}
                ready={ready}
                nowMinutes={liveNow}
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
              <FlowWave
                wave={wave}
                focusId={focusId}
                ready={ready}
                nowMinutes={liveNow}
                onOpenTask={openTask}
                onToggleTask={toggle}
              />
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
                title={isToday ? "Bugünün görevleri" : "Günün görevleri"}
                tasks={dayTasks}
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
        defaultDate={selectedDate}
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
