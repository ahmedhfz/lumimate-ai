"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { LumiIsland, firstNameOf, useDayGreeting } from "@/components/layout/LumiIsland";
import { TaskDetailSheet } from "@/components/tasks/TaskDetailSheet";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { TaskUndoToast } from "@/components/tasks/TaskUndoToast";
import { ErrorNotice, useRetry } from "@/components/ui/glass";
import { BirthdayCard } from "@/components/dashboard/today/BirthdayCard";
import { FirstTaskCard } from "@/components/dashboard/today/FirstTaskCard";
import { FocusCard } from "@/components/dashboard/today/FocusCard";
import { MissedTasksSheet } from "@/components/dashboard/today/MissedTasksSheet";
import { ProgressOrb } from "@/components/dashboard/today/ProgressOrb";
import { TodayLumiCard } from "@/components/dashboard/today/TodayLumiCard";
import { NutritionCard, NutritionRow } from "@/components/dashboard/today/TodayNutrition";
import { StatPills, StatRows, type TodayStatsData } from "@/components/dashboard/today/TodayStats";
import { UpNext } from "@/components/dashboard/today/UpNext";
import {
  useFocusCompletion,
  useIstanbulNowMinutes,
  useLevelReady,
  usePostponeTasks,
  useToggleTaskWithToast,
  useUndoDeleteWithToast,
} from "@/components/dashboard/today/today-hooks";
import { datePillLabel, isOpenTask, isTaskMissed, missedTasks } from "@/components/dashboard/today/today-model";
import { useIntroSaved } from "@/components/onboarding/OnboardingContext";
import { PROFILE_CHANGED_EVENT } from "@/lib/events";
import { getRemainingKcal } from "@/lib/features/nutrition/calculations";
import { fallbackProfile } from "@/lib/features/profile/mappers";
import { nextRankLabel } from "@/lib/features/profile/rank-label";
import { useNutritionDay } from "@/lib/features/nutrition/use-nutrition-day";
import { calculateTaskTempo } from "@/lib/features/tasks/calculations";
import { selectTasksForDate } from "@/lib/features/tasks/selectors";
import { clearFirstTaskSuggestion, readFirstTaskSuggestion } from "@/lib/onboarding/draft";
import { getTodayDateKey, type AppTask, type TaskFormValues } from "@/lib/task-data";
import {
  useDashboardAnalytics,
  useDashboardDefaultTaskRange,
  useDashboardProfile,
  useDashboardTasks,
} from "@/lib/use-dashboard-data";

// Bugün (P2 mobil / P3 web). <768: P2 tek kolon (tarih ve tempo hapları, küre, üç istatistik hapı, Sıradaki,
// Sonra destesi, beslenme satırı). ≥768: P3 kartları (Günün ilerlemesi | Sıradaki + Sonra listesi | Lumi + Beslenme);
// ≥1024 başlıkta selam, "Görev ekle" ve Lumi hapı (mobilde bunlar kabuğun üst barında).

const pillClass = "glass-card rounded-full px-[12px] py-[7px] text-lm-footnote font-medium";

export default function TodayPage() {
  const todayKey = getTodayDateKey();
  const titleId = useId();
  const profile = useDashboardProfile();
  const { analytics, loading: analyticsLoading } = useDashboardAnalytics();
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
  const nutrition = useNutritionDay();
  const nowMinutes = useIstanbulNowMinutes();
  const levelReady = useLevelReady();
  const greeting = useDayGreeting();
  const toggleWithToast = useToggleTaskWithToast(toggleTask);
  const undoDelete = useUndoDeleteWithToast(undoDeleteTask);
  const postponeTasks = usePostponeTasks(saveTask);

  const [createOpen, setCreateOpen] = useState(false);
  const [initialTaskTitle, setInitialTaskTitle] = useState("");
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [missedOpen, setMissedOpen] = useState(false);
  // Erteleme sürüyor: "focus" (odak kartındaki "Yarına ertele") ya da "missed" (Kaçırılanlar'da toplu taşıma).
  const [postponing, setPostponing] = useState<"focus" | "missed" | null>(null);
  const [firstTaskSuggestion, setFirstTaskSuggestion] = useState<string | null>(null);
  const shownSuggestionRef = useRef<string | null>(null);
  const focusColumnRef = useRef<HTMLDivElement>(null);

  // Bugünün görevleri: aktif aralık bugünü kapsamasa da (ör. Plan'dan gelince) bugünü içeren liste.
  const tasksReady = todayRangeStatus === "ready";
  const showError = !tasksReady && Boolean(error);
  const tasksLoading = !tasksReady && !showError;
  const tasksStatus = tasksReady ? "ready" : showError ? "error" : "loading";
  // "Tekrar dene" sürerken not yerinde kalır (veri katmanı hatayı temizlese de); düğme odakta, spinner'lı.
  const { retrying: retryingTasks, retry: retryTasks } = useRetry(() => reload({ showLoading: true }));
  const todayTasks = useMemo(() => selectTasksForDate(todayRangeTasks, todayKey), [todayRangeTasks, todayKey]);
  const taskCount = todayTasks.length;
  const doneCount = todayTasks.filter((task) => !isOpenTask(task)).length;
  const remainingCount = taskCount - doneCount;
  const ratio = taskCount ? doneCount / taskCount : 0;
  const percent = Math.round(ratio * 100);
  const tempo = calculateTaskTempo({ completedCount: doneCount, remainingCount });

  const { focus, phase, burst, complete } = useFocusCompletion(todayTasks, nowMinutes, toggleWithToast);
  // Süresi geçmiş açık görevler odak olmaz ve "Sonra"da yer almaz: "Kaçırılanlar · N" hapında toplanır.
  const missed = useMemo(() => missedTasks(todayTasks, nowMinutes), [todayTasks, nowMinutes]);
  const upcoming = useMemo(
    () =>
      todayTasks.filter(
        (task) =>
          isOpenTask(task) && task.id !== focus?.id && (nowMinutes === null || !isTaskMissed(task, nowMinutes)),
      ),
    [todayTasks, focus?.id, nowMinutes],
  );

  const ready = levelReady && tasksReady;

  // İstatistikler: yüklenirken ve okunamadığında değer yerine boş çubuk (yanıltıcı 0 XP / "Rank 1" yok). profiles ya da ranks okunamadıysa
  // profil `incomplete` gelir (fallbackProfile da öyle): XP/rank gösterilmez. Ad yalnız gerçek profilden alınır
  // (fallbackProfile'daki "Kullanıcı" selamda kullanılmaz).
  const profileReady = profile && !profile.incomplete ? profile : null;
  const displayName = profile && profile !== fallbackProfile ? profile.displayName : null;
  const nutritionProfile = nutrition.day?.profile ?? null;
  const remainingKcal = nutritionProfile ? getRemainingKcal(nutritionProfile.kcal_target, nutrition.day?.totals.kcal ?? 0) : null;
  const stats: TodayStatsData = {
    streak: analytics
      ? { status: "ready", current: analytics.streak.currentStreak, best: analytics.streak.bestStreak }
      : { status: analyticsLoading ? "loading" : "error" },
    xp: profileReady
      ? {
          status: "ready",
          total: profileReady.totalXp,
          rankName: profileReady.rankName,
          // İlerleme'deki RankCard ile aynı yardımcı (buildRankView ile aynı sonraki rank adı yedeği): iki ekran aynı metni yazar.
          toNextLabel: nextRankLabel(
            profileReady.nextRankMinXp === null
              ? null
              : (profileReady.nextRankName ?? `Rank ${profileReady.currentRank + 1}`),
            profileReady.nextRankMinXp === null ? null : profileReady.nextRankMinXp - profileReady.totalXp,
          ),
        }
      : { status: profile === null ? "loading" : "error" },
    kcal: nutrition.day
      ? nutritionProfile && remainingKcal
        ? {
            status: "ready",
            hasProfile: true,
            amount: remainingKcal.amount,
            over: remainingKcal.over,
            consumed: nutrition.day.totals.kcal,
            target: nutritionProfile.kcal_target,
          }
        : { status: "ready", hasProfile: false }
      : { status: nutrition.error && !nutrition.loading ? "error" : "loading" },
  };

  const firstName = firstNameOf(displayName);
  const heading = greeting ? (firstName ? `${greeting}, ${firstName}` : greeting) : null;

  // İlk görev önerisi localStorage'da (istemcide okunur): mount'ta ve öneri yazıldığında yeniden okunur. Bugün tanıtımı
  // bu sayfanın üstünde biter ve öneriyi yazar (intro-saved "today"); eski misafir taslağı yolu PROFILE_CHANGED yayınlar.
  // first_task_cta_shown her öneri için bir kez gönderilir.
  const refreshFirstTaskSuggestion = useCallback(() => {
    const suggestion = readFirstTaskSuggestion();
    setFirstTaskSuggestion(suggestion);
    if (shownSuggestionRef.current === suggestion) return;
    shownSuggestionRef.current = suggestion;
    if (suggestion) void trackProductEvent("first_task_cta_shown", { source: "today" });
  }, []);

  useEffect(() => {
    refreshFirstTaskSuggestion();
    window.addEventListener(PROFILE_CHANGED_EVENT, refreshFirstTaskSuggestion);
    return () => window.removeEventListener(PROFILE_CHANGED_EVENT, refreshFirstTaskSuggestion);
  }, [refreshFirstTaskSuggestion]);

  useIntroSaved((flow) => {
    if (flow === "today") refreshFirstTaskSuggestion();
  });

  const openCreate = useCallback((title = "") => {
    setInitialTaskTitle(title);
    setCreateOpen(true);
  }, []);

  const closeCreate = useCallback(() => {
    setCreateOpen(false);
    setInitialTaskTitle("");
  }, []);

  const handleCreate = async (values: TaskFormValues) => {
    const result = await saveTask(values);
    if (!result.ok) throw new Error(result.error);
    if (firstTaskSuggestion && values.title.trim() === firstTaskSuggestion) {
      clearFirstTaskSuggestion();
      refreshFirstTaskSuggestion();
    }
    closeCreate();
  };

  const addFirstTask = () => {
    if (!firstTaskSuggestion) return;
    openCreate(firstTaskSuggestion);
    void trackProductEvent("first_task_cta_clicked", { source: "today" });
  };

  const dismissFirstTask = () => {
    clearFirstTaskSuggestion();
    refreshFirstTaskSuggestion();
    void trackProductEvent("first_task_cta_dismissed", { source: "today" });
  };

  const openTask = useCallback((task: AppTask) => setDetailTaskId(task.id), []);

  const postponeFocus = async (task: AppTask) => {
    if (postponing) return;
    setPostponing("focus");
    await postponeTasks([task]);
    setPostponing(null);
  };

  const postponeMissed = async () => {
    if (postponing) return;
    setPostponing("missed");
    const moved = await postponeTasks(missed);
    setPostponing(null);
    if (moved > 0) setMissedOpen(false);
  };

  // Kaçırılanlar'dan bir görev: panel kapanır, görevin detayı açılır.
  const openMissedTask = (task: AppTask) => {
    setMissedOpen(false);
    setDetailTaskId(task.id);
  };
  const detailTask =
    (detailTaskId && (tasks.find((task) => task.id === detailTaskId) ?? todayRangeTasks.find((task) => task.id === detailTaskId))) ||
    null;

  return (
    <main aria-labelledby={titleId} className="md:flex md:flex-col md:gap-d-20">
      <header className="lm-rise relative z-[6] flex flex-wrap items-end justify-between gap-x-[20px] gap-y-[16px]">
        <div className="w-full min-w-0 lg:w-auto">
          <div className="flex items-center justify-between gap-[8px] lg:flex-wrap lg:justify-start">
            <span className={pillClass}>{datePillLabel(todayKey)}</span>
            {/* Tempo görev sayılarından hesaplanır: yalnız açık görev varken anlamlı (görevsiz ya da bitmiş günde
                "Sakin" bir şey söylemez); liste okunmadan gösterilmez. */}
            {tasksReady && remainingCount > 0 ? <span className={pillClass}>{tempo} tempo</span> : null}
          </div>
          <h1 id={titleId} className="lm-h1 sr-only lg:not-sr-only lg:mt-[14px]">
            {heading ?? "Bugün"}
          </h1>
        </div>
        <div className="hidden flex-wrap items-center gap-[10px] lg:flex">
          <button
            type="button"
            className="lm-btn lm-hv h-[44px] gap-[6px] rounded-full pl-[14px] pr-[18px]"
            onClick={() => openCreate()}
          >
            <SolarIcon name="add-circle" variant="bold" size={18} />
            Görev ekle
          </button>
          <LumiIsland variant="header" resetKey="today" />
        </div>
      </header>

      {firstTaskSuggestion ? (
        <FirstTaskCard title={firstTaskSuggestion} onAdd={addFirstTask} onDismiss={dismissFirstTask} />
      ) : null}

      {showError || (retryingTasks && !tasksReady) ? (
        // Veri katmanının ham hatası ("TypeError: Failed to fetch", RPC mesajı) kullanıcıya gösterilmez.
        <ErrorNotice
          title="Görevler yüklenemedi."
          onRetry={retryTasks}
          retrying={retryingTasks}
          className="mt-[12px] md:mt-0"
        />
      ) : null}

      <BirthdayCard firstName={firstName} todayKey={todayKey} />

      <div className="md:grid md:grid-cols-[272px_minmax(0,1fr)] md:items-stretch md:gap-d-20 min-[1360px]:grid-cols-[288px_minmax(0,1fr)_320px]">
        {/* Mobil (P2): kart dışında küre ve üç hap */}
        <div className="md:hidden">
          <div className="lm-rise mx-auto mt-[4px] w-[224px]" style={{ animationDelay: "60ms" }}>
            <ProgressOrb
              ratio={ratio}
              percent={percent}
              doneCount={doneCount}
              taskCount={taskCount}
              ready={ready}
              status={tasksStatus}
              pulse={phase === "success"}
              glassy
            />
          </div>
          <StatPills stats={stats} countReady={levelReady} />
        </div>

        {/* ≥768 (P3): Günün ilerlemesi kartı */}
        <section
          aria-label="Günün ilerlemesi"
          className="glass-card lm-rise hidden flex-col rounded-[32px] px-[calc(18px*var(--dS))] pb-[calc(18px*var(--dS))] pt-[calc(20px*var(--dS))] md:flex"
          style={{ animationDelay: "60ms" }}
        >
          {/* Tempo başlıktaki hapta; burada tekrarlanmaz. */}
          <h2 className="lm-h2">Günün ilerlemesi</h2>
          <div className="grid min-h-[248px] flex-1 place-items-center py-[8px]">
            <ProgressOrb
              ratio={ratio}
              percent={percent}
              doneCount={doneCount}
              taskCount={taskCount}
              ready={ready}
              status={tasksStatus}
              pulse={phase === "success"}
            />
          </div>
          <StatRows stats={stats} countReady={levelReady} />
        </section>

        <div ref={focusColumnRef} tabIndex={-1} className="mt-d-14 flex min-w-0 flex-col outline-none md:mt-0 md:gap-d-20">
          <FocusCard
            task={focus}
            phase={phase}
            burst={burst}
            loading={tasksLoading}
            error={showError}
            taskCount={taskCount}
            missedCount={missed.length}
            nowMinutes={nowMinutes}
            onComplete={complete}
            onOpenTask={openTask}
            onPostpone={postponeFocus}
            postponing={postponing === "focus"}
            onOpenMissed={() => setMissedOpen(true)}
            onAddTask={() => openCreate()}
          />
          {/* Hiç görev yoksa "Sonra" gösterilmez: Sıradaki kartı ilk görevi ekletir. */}
          {tasksLoading || taskCount > 0 ? (
            <UpNext tasks={upcoming} nowMinutes={nowMinutes} loading={tasksLoading} onOpenTask={openTask} />
          ) : null}
        </div>

        <div className="md:col-span-2 md:grid md:grid-cols-2 md:items-start md:gap-d-20 min-[1360px]:col-span-1 min-[1360px]:flex min-[1360px]:flex-col min-[1360px]:items-stretch">
          <TodayLumiCard todayKey={todayKey} className="hidden md:flex" />
          <NutritionRow day={nutrition.day} loading={nutrition.loading} error={nutrition.error} ready={levelReady} />
          <NutritionCard
            day={nutrition.day}
            loading={nutrition.loading}
            error={nutrition.error}
            ready={levelReady}
            className="hidden md:flex"
          />
        </div>
      </div>

      <TaskFormModal
        open={createOpen}
        mode="create"
        defaultDate={todayKey}
        initialTitle={initialTaskTitle}
        onClose={closeCreate}
        onSubmit={handleCreate}
      />
      <TaskDetailSheet
        open={detailTask !== null}
        task={detailTask}
        onClose={() => setDetailTaskId(null)}
        onToggle={toggleTask}
        onSave={saveTask}
        onDelete={deleteTask}
        returnFocusFallbackRef={focusColumnRef}
      />
      <MissedTasksSheet
        open={missedOpen}
        tasks={missed}
        onClose={() => setMissedOpen(false)}
        onOpenTask={openMissedTask}
        onPostponeAll={postponeMissed}
        busy={postponing === "missed"}
      />
      <TaskUndoToast task={deletedTask} onUndo={undoDelete} onDismiss={dismissDeletedTask} />
    </main>
  );
}

async function trackProductEvent(eventType: string, metadata: Record<string, string>) {
  await fetch("/api/product-events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventType, metadata }),
  }).catch(() => undefined);
}
