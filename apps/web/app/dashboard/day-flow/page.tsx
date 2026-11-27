"use client";

import { useCallback, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { addDaysToDateKey } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { useShellAddAction } from "@/components/layout/shell-actions";
import { TaskDetailSheet } from "@/components/tasks/TaskDetailSheet";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { TaskUndoToast } from "@/components/tasks/TaskUndoToast";
import { longDateLabel, relativeLongDateLabel } from "@/components/tasks/task-visuals";
import { Button, ErrorNotice, useRetry } from "@/components/ui/glass";
import { FlowSnake } from "@/components/dashboard/day-flow/FlowSnake";
import { FlowTaskGrid } from "@/components/dashboard/day-flow/FlowTaskGrid";
import { FlowWave, waveWindow } from "@/components/dashboard/day-flow/FlowWave";
import { FlowEmptyTube, FlowLegend, FlowProgress } from "@/components/dashboard/day-flow/flow-visuals";
import { PlanPeriodNav } from "@/components/dashboard/plan/PlanPeriodNav";
import {
  useIstanbulNowMinutes,
  useLevelReady,
  useToggleTaskWithToast,
  useUndoDeleteWithToast,
} from "@/components/dashboard/today/today-hooks";
import {
  dayNowMinutes,
  flowStates,
  isOpenTask,
  isTaskInProgress,
  pickFocusTask,
} from "@/components/dashboard/today/today-model";
import { useHorizontalSwipe } from "@/components/dashboard/use-horizontal-swipe";
import { getTaskListRange } from "@/lib/features/date/range";
import { selectTasksForDate } from "@/lib/features/tasks/selectors";
import { getTodayDateKey, type AppTask, type TaskFormValues } from "@/lib/task-data";
import { useDashboardTaskRange, useDashboardTasks } from "@/lib/use-dashboard-data";

// Gün Akışı (Bugün'ün alt görünümü). <768: dikey yılan yol (bütün görevler). ≥768: yatay dalga (en fazla 5 görev:
// odak görevinin çevresi + günün hedefi, bkz. waveWindow) ve günün görevleri listesi. İmza görsel "akan tüp": yol,
// içinden sıvı akan cam bir tüp (tamamlanan kısım dolu, kalanı boş cam), düğümler cam küreler; zeminde serbest durur
// (kart yok, etiketler düz yazı). Kart yalnız görev listesi içindir. Düğüm tamamlar/geri alır, etiket görev detayını
// açar. Mavi vurgu Bugün'deki "Sıradaki" ile aynı görevdir (pickFocusTask: şu an süren, yoksa en yakın gelecek görev);
// yalnız sürerken "Şimdi" diye etiketlenir. Saati geçmiş açık görev Bugün'deki "Kaçırılanlar"la aynı kuralla "Kaçırıldı"
// diye çizilir (flowStates). Tarihin yanındaki ‹ › ve dokunmatikte yatay kaydırma günü değiştirir; ay
// ızgarası yüklüdür, dışına çıkınca veri katmanı yeni ayı yükler (Plan ile aynı yol).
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
  const range = useMemo(() => getTaskListRange(selectedDate, todayKey), [selectedDate, todayKey]);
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
  // Geçmiş günde açık görevlerin hepsi kaçırılmış (vurgu yok), gelecek günde ilk açık görev vurgulanır. Kaçırılan
  // görevler Bugün'deki "Kaçırılanlar"la aynı kuraldır (isTaskMissed): iki ekran aynı görevleri kaçırılmış sayar.
  const liveNow = isToday ? nowMinutes : null;
  const dayNow = dayNowMinutes(selectedDate, todayKey, nowMinutes);
  const focus = useMemo(() => pickFocusTask(dayTasks, dayNow), [dayTasks, dayNow]);
  const focusId = focus?.id ?? null;
  const wave = useMemo(() => waveWindow(dayTasks, focusId), [dayTasks, focusId]);
  const states = useMemo(() => flowStates(dayTasks, focusId, dayNow), [dayTasks, focusId, dayNow]);
  const waveStates = useMemo(() => flowStates(wave.tasks, focusId, dayNow), [wave.tasks, focusId, dayNow]);
  // Lejantta mavinin adı: vurgulu görev şu an sürüyorsa "Şimdi", değilse "Sıradaki".
  const currentLive = Boolean(focus && liveNow !== null && isTaskInProgress(focus, liveNow));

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
    <main aria-labelledby={titleId} data-mood="today" className="lm-ambient md:flex md:flex-col md:gap-d-20">
      {/* Telefonda "Planı düzenle" başlığın sağında (ayrı satır yok: tüp ilk ekrana sığsın); ≥768'de başlık solda,
          eylemler sağda. */}
      <header className="lm-rise relative md:flex md:flex-wrap md:items-end md:justify-between md:gap-x-[20px] md:gap-y-[16px]">
        <div className="min-w-0">
          <Link
            href="/dashboard/today"
            aria-label="Bugün'e dön"
            className="lm-btn2 glass-control lm-hv mb-[14px] hidden gap-[2px] pl-[8px] pr-[16px] lg:inline-flex"
          >
            <SolarIcon name="alt-arrow-left" size={17} />
            Bugün
          </Link>
          <h1 id={titleId} className="lm-h1 flex min-h-[44px] items-center pr-[156px] max-[359px]:pr-[52px] md:block md:min-h-0 md:pr-0">
            Gün Akışı
          </h1>
          {/* Bugün'deki tarihle aynı biçim ("30 Ekim Cuma"; başka yılda yıl da yazılır); dün ve yarın Plan ajandasıyla
              aynı yazımla ("Yarın · 31 Ekim Cumartesi"). Bugün "Bugün" yazılmaz: üst bardaki "‹ Bugün" geri bağlantısıyla
              karışmasın. Yanında gün gezinmesi. Telefonda üstteki "Planı düzenle"den 10 px aşağıda (dokunma alanları
              ayrışsın); dar ekranda alt satıra inerse de sağda kalır. */}
          <div className="mt-[10px] flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[8px] md:mt-[6px] md:justify-start">
            <p className="lm-sub m-0" aria-live="polite">
              {isToday ? longDateLabel(selectedDate, todayKey) : relativeLongDateLabel(selectedDate, todayKey)}
            </p>
            <div className="ml-auto md:ml-0">
              <PlanPeriodNav
                mode="day"
                surface="glass"
                onPrev={() => shiftDay(-1)}
                onNext={() => shiftDay(1)}
                onToday={isToday ? undefined : () => setSelectedDate(todayKey)}
              />
            </div>
          </div>
        </div>
        <div className="absolute right-0 top-0 flex gap-[10px] md:static">
          <Link
            href={isToday ? "/dashboard/plan" : `/dashboard/plan?date=${encodeURIComponent(selectedDate)}`}
            aria-label="Planı düzenle"
            className="lm-btn2 glass-control lm-hv gap-[6px] pl-[12px] pr-[14px] max-[359px]:w-[44px] max-[359px]:px-0"
          >
            <SolarIcon name="pen" size={16} />
            <span className="max-[359px]:hidden">Planı düzenle</span>
          </Link>
          {/* "Görev" yalnız web kabuğunda (≥1024); altında üst bardaki "+" aynı işi görür (Plan ile aynı). */}
          <button
            type="button"
            className="lm-btn lm-hv hidden h-[44px] gap-[6px] rounded-[14px] pl-[12px] pr-[16px] lg:inline-flex"
            onClick={() => setCreateOpen(true)}
          >
            <SolarIcon name="add-circle" variant="bold" size={18} />
            Görev
          </button>
        </div>
      </header>

      <div
        ref={setContent}
        tabIndex={-1}
        className="mt-d-14 touch-pan-y touch-pinch-zoom outline-none md:mt-0 md:flex md:flex-col md:gap-d-20"
        {...swipeHandlers}
      >
        {showError || (retrying && !tasksReady) ? (
          // Veri katmanının ham hatası ("TypeError: Failed to fetch", RPC mesajı) kullanıcıya gösterilmez.
          <ErrorNotice title="Görevler yüklenemedi." onRetry={retry} retrying={retrying} />
        ) : !tasksReady ? (
          // Akışın ilk üç durağı yerinde soluk düğüm ve etiket çubukları (zeminde, kart yok).
          <div role="status">
            <span className="sr-only">Gün akışı yükleniyor…</span>
            <div aria-hidden="true" className="flex flex-col gap-[60px] pt-[4px] motion-safe:animate-pulse">
              {[0, 1, 2].map((index) => (
                <span key={index} className={`flex items-center gap-[10px] ${index % 2 ? "flex-row-reverse" : ""}`}>
                  <span className="h-[48px] w-[48px] flex-none rounded-full bg-lm-track" />
                  <span className={`flex flex-1 flex-col gap-[8px] ${index % 2 ? "items-end" : ""}`}>
                    <span className="h-[12px] w-[52%] rounded-full bg-lm-track" />
                    <span className="h-[10px] w-[34%] rounded-full bg-lm-track" />
                  </span>
                </span>
              ))}
            </div>
          </div>
        ) : dayTasks.length === 0 ? (
          // Boş gün: içi boş bir cam tüp ve ilk durağı bekleyen boş bir küre; altında tek satır + tek eylem (zeminde).
          <section
            aria-label="Akış haritası"
            className="lm-rise flex flex-col items-center gap-[14px] pt-[20px] text-center md:pt-[40px]"
          >
            <FlowEmptyTube id={`${titleId.replace(/:/g, "")}-empty`} />
            <div>
              <h2 className="lm-h2">{isToday ? "Bugünün akışı boş" : "Bu günün akışı boş"}</h2>
              <p className="lm-sub">İlk görevi ekle, tüp dolmaya başlasın.</p>
            </div>
            <Button size="md" onClick={() => setCreateOpen(true)}>
              Görev ekle
            </Button>
          </section>
        ) : (
          <>
            {/* Telefon: üstte günün ilerlemesi (yatay cam tüp), altında yılan yol; ikisi de zeminde. Lejant en altta. */}
            <section aria-label="Akış haritası" className="lm-rise md:hidden" style={{ animationDelay: "80ms" }}>
              <FlowProgress done={doneCount} total={dayTasks.length} percent={percent} ready={ready} className="mb-d-20 px-[2px]" />
              <FlowSnake
                tasks={dayTasks}
                states={states}
                focusId={focusId}
                ready={ready}
                nowMinutes={liveNow}
                onOpenTask={openTask}
                onToggleTask={toggle}
              />
              {/* 360 px'te dört öğe ("Sıradaki" ile en uzun hâli) tek satıra sığsın diye aralık daralır; haritada
                  kaçırılan varken beş öğe sığmaz ve hizalı iki satır olur (3 + 2, balanced). */}
              <FlowLegend
                balanced
                className="mt-d-20 gap-x-[14px] gap-y-[6px] px-[2px] max-[389px]:gap-x-[10px]"
                currentLive={currentLive}
                hasMissed={states.includes("missed")}
              />
            </section>

            {/* ≥768: yatay dalga zeminde; altında lejant ve ilerleme tek satırda. */}
            <section aria-label="Akış haritası" className="lm-rise hidden md:block" style={{ animationDelay: "80ms" }}>
              <FlowWave
                wave={wave}
                states={waveStates}
                focusId={focusId}
                ready={ready}
                nowMinutes={liveNow}
                onOpenTask={openTask}
                onToggleTask={toggle}
              />
              <div className="flex flex-wrap items-center justify-between gap-x-[20px] gap-y-[12px] px-[4px]">
                <FlowLegend
                  className="gap-x-[18px] gap-y-[8px]"
                  currentLive={currentLive}
                  hasMissed={waveStates.includes("missed")}
                />
                <FlowProgress
                  done={doneCount}
                  total={dayTasks.length}
                  percent={percent}
                  ready={ready}
                  className="min-w-[300px]"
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
