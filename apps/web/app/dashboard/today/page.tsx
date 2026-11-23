"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { addDaysToDateKey } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { LumiIsland, firstNameOf, useDayGreeting } from "@/components/layout/LumiIsland";
import { TaskDetailSheet } from "@/components/tasks/TaskDetailSheet";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { TaskUndoToast } from "@/components/tasks/TaskUndoToast";
import { ErrorNotice, useRetry } from "@/components/ui/glass";
import { CalendarEventSheet } from "@/components/dashboard/calendar/CalendarEventSheet";
import { TodayCalendar } from "@/components/dashboard/calendar/TodayCalendar";
import { BirthdayCard } from "@/components/dashboard/today/BirthdayCard";
import { CarryEntry } from "@/components/dashboard/today/CarryEntry";
import { CarryoverSheet } from "@/components/dashboard/today/CarryoverSheet";
import { CloseDaySheet } from "@/components/dashboard/today/CloseDaySheet";
import { FirstTaskCard } from "@/components/dashboard/today/FirstTaskCard";
import { FocusCard } from "@/components/dashboard/today/FocusCard";
import { MissedTasksSheet } from "@/components/dashboard/today/MissedTasksSheet";
import { TodayHero } from "@/components/dashboard/today/TodayHero";
import { TodayLumiCard } from "@/components/dashboard/today/TodayLumiCard";
import { NutritionCard, NutritionRow } from "@/components/dashboard/today/TodayNutrition";
import type { TodayStatsData } from "@/components/dashboard/today/TodayStats";
import { UpNext } from "@/components/dashboard/today/UpNext";
import {
  CLOSE_DAY_FROM_MINUTES,
  carryoverTitle,
  closeDayModel,
  coversCarryover,
  previewTitles,
  selectCarryoverTasks,
  shouldOfferCloseDay,
  todaySlots,
} from "@/components/dashboard/today/carryover-model";
import {
  useDayClosed,
  useDropTasks,
  useFocusCompletion,
  useIstanbulNowMinutes,
  useLevelReady,
  useMoveTasksToDay,
  usePostponeTasks,
  useToggleTaskWithToast,
  useUndoDeleteWithToast,
} from "@/components/dashboard/today/today-hooks";
import { isOpenTask, isTaskMissed, missedTasks } from "@/components/dashboard/today/today-model";
import { longDateLabel } from "@/components/tasks/task-visuals";
import { useIntroSaved } from "@/components/onboarding/OnboardingContext";
import { PROFILE_CHANGED_EVENT } from "@/lib/events";
import {
  accountEmailOf,
  calendarNameOf,
  type DayEvent,
  type DisplayEvent,
} from "@/lib/features/calendar/calendar-events-model";
import { useCalendarEvents } from "@/lib/features/calendar/use-calendar-events";
import { getTaskListRange } from "@/lib/features/date/range";
import { getRemainingKcal } from "@/lib/features/nutrition/calculations";
import { fallbackProfile } from "@/lib/features/profile/mappers";
import { nextRankLabel } from "@/lib/features/profile/rank-label";
import { useNutritionDay } from "@/lib/features/nutrition/use-nutrition-day";
import { calculateTaskTempo } from "@/lib/features/tasks/calculations";
import { selectTasksForDate } from "@/lib/features/tasks/selectors";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import { clearFirstTaskSuggestion, readFirstTaskSuggestion } from "@/lib/onboarding/draft";
import { clearCloseDayFromUrl, readCloseDay } from "@/lib/quick-entry";
import { getTodayDateKey, type AppTask, type TaskFormValues } from "@/lib/task-data";
import {
  useDashboardAnalytics,
  useReportAnalyticsAge,
  useDashboardDefaultTaskRange,
  useDashboardProfile,
  useDashboardTasks,
} from "@/lib/use-dashboard-data";

// Bugün. Telefon (<768) tek kolon: tarih + tempo satırı, cam küre ve üç istatistik (kartsız, zeminde), görev sütunu
// (varsa "Günü kapat" ve "Dünden kalanlar" girişleri, Sıradaki, Sonra), beslenme satırı. ≥768 iki kolon: solda görev
// sütunu, sağda özet, beslenme ve Lumi. ≥1024 başlıkta selam, "Görev ekle" ve Lumi hapı (telefonda kabuğun üst barında).
// ?close=day (akşam bildirimi için) "Günü kapat" panelini saatten bağımsız bir kez açar.

export default function TodayPage() {
  const todayKey = getTodayDateKey();
  const titleId = useId();
  const profile = useDashboardProfile();
  const { analytics, loading: analyticsLoading } = useDashboardAnalytics();
  // Seri ve XP gösterildiği için verinin yaşı çevrimdışı şeridine bildirilir ("Son güncelleme …").
  useReportAnalyticsAge();
  const {
    tasks,
    todayRangeTasks,
    todayRangeStatus,
    todayRange,
    error,
    reload,
    saveTask,
    toggleTask,
    deleteTask,
    deletedTask,
    undoDeleteTask,
    dismissDeletedTask,
    dropTask,
    restoreTask,
  } = useDashboardTasks();
  useDashboardDefaultTaskRange();
  const nutrition = useNutritionDay();
  const nowMinutes = useIstanbulNowMinutes();
  const levelReady = useLevelReady();
  const greeting = useDayGreeting();
  const toggleWithToast = useToggleTaskWithToast(toggleTask);
  const undoDelete = useUndoDeleteWithToast(undoDeleteTask);
  const postponeTasks = usePostponeTasks(saveTask);
  const moveTasksToDay = useMoveTasksToDay(saveTask);
  const dropTasks = useDropTasks(dropTask, restoreTask);
  const canWriteOnline = useCanWriteOnline();
  const [dayClosed, markDayClosed] = useDayClosed(todayKey);
  const searchParams = useSearchParams();
  const closeDayRequested = readCloseDay(searchParams);

  const [createOpen, setCreateOpen] = useState(false);
  const [initialTaskTitle, setInitialTaskTitle] = useState("");
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [missedOpen, setMissedOpen] = useState(false);
  const [carryOpen, setCarryOpen] = useState(false);
  const [closeDayOpen, setCloseDayOpen] = useState(false);
  const handledCloseLink = useRef<string | null>(null);
  // Erteleme sürüyor: "focus" (odak kartındaki "Yarına ertele") ya da "missed" (Kaçırılanlar'da toplu taşıma).
  const [postponing, setPostponing] = useState<"focus" | "missed" | null>(null);
  const [firstTaskSuggestion, setFirstTaskSuggestion] = useState<string | null>(null);
  const shownSuggestionRef = useRef<string | null>(null);
  const focusColumnRef = useRef<HTMLDivElement>(null);
  // Google Takvim etkinlikleri: Plan'ın bu ayki aralığıyla aynı (tek okuma, iki ekran). Görev sayısına, yüzdeye ve seriye
  // girmez; görevlerin yüklenmesini beklemez.
  const calendarRange = useMemo(() => getTaskListRange(todayKey, todayKey), [todayKey]);
  const calendar = useCalendarEvents(calendarRange);
  const todayEvents = calendar.byDate.get(todayKey) ?? noEvents;
  const [openEvent, setOpenEvent] = useState<DisplayEvent | null>(null);
  const openCalendarEvent = useCallback((item: DayEvent) => setOpenEvent(item.event), []);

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

  // Dünden kalanlar: önceki 7 günün açık, tekrarsız görevleri. Liste o pencereyi tam kapsamıyorsa (aralık değişirken)
  // gösterilmez; eksik liste "kalan yok" sanılmaz.
  const carryReady = tasksReady && coversCarryover(todayRange, todayKey);
  const carryover = useMemo(
    () => (carryReady ? selectCarryoverTasks(todayRangeTasks, todayKey) : []),
    [carryReady, todayRangeTasks, todayKey],
  );
  // Günü kapat: akşam (20:00'den sonra), bugünün taşınacak açık görevi varken ve gün bu cihazda kapatılmadıysa.
  const closeDay = useMemo(() => closeDayModel(todayTasks), [todayTasks]);
  const offerCloseDay = tasksReady && shouldOfferCloseDay(closeDay, nowMinutes, dayClosed);
  const evening = nowMinutes !== null && nowMinutes >= CLOSE_DAY_FROM_MINUTES;
  // Akşam "Günü kapat" varken (ya da gün kapatıldıysa) "Kaçırılanlar" hapı gizlenir: aynı görevler için iki giriş olmaz.
  const showMissedPill = !(evening && (offerCloseDay || dayClosed));

  // Bildirimden gelen adres (?close=day): liste hazır olunca panel bir kez açılır ve parametre adresten silinir.
  useEffect(() => {
    if (!closeDayRequested) {
      handledCloseLink.current = null;
      return;
    }
    if (!tasksReady) return;
    const key = searchParams.toString();
    if (handledCloseLink.current === key) return;
    handledCloseLink.current = key;
    setCloseDayOpen(true);
    clearCloseDayFromUrl();
  }, [closeDayRequested, searchParams, tasksReady]);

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
    // Tekrarlayan görev toplu taşınmaz: kaçan tekrar birikmez, sıradaki gününde yenisi gelir.
    const moved = await postponeTasks(missed.filter((task) => !task.recurrence));
    setPostponing(null);
    if (moved > 0) setMissedOpen(false);
  };

  // Kaçırılanlar'dan bir görev: panel kapanır, görevin detayı açılır.
  const openMissedTask = (task: AppTask) => {
    setMissedOpen(false);
    setDetailTaskId(task.id);
  };

  // Dünden kalanlar: her eylem iyimser (satır hemen kalkar) ve "Geri al"lı toast gösterir. Liste boşalınca panel kapanır;
  // geri al görevleri getirse de panel kendiliğinden yeniden açılmaz.
  const afterCarryAction = (targets: AppTask[], done: number) => {
    if (done > 0 && targets.length >= carryover.length) setCarryOpen(false);
  };
  const bringToToday = async (targets: AppTask[]) => {
    // Saati bugün geçmiş olanlar sıradaki boş yarım saate dizilir (hemen "Kaçırılanlar"a düşmesinler).
    afterCarryAction(targets, await moveTasksToDay(targets, todayKey, todaySlots(targets, nowMinutes)));
  };
  const moveCarryToTomorrow = async (targets: AppTask[]) => {
    afterCarryAction(targets, await moveTasksToDay(targets, addDaysToDateKey(todayKey, 1)));
  };
  const dropCarry = (targets: AppTask[]) => {
    afterCarryAction(targets, dropTasks(targets));
  };
  const openCarryTask = (task: AppTask) => {
    setCarryOpen(false);
    setDetailTaskId(task.id);
  };

  // Günü kapat: seçilenler yarına taşınır (saat korunur), gün bu cihazda kapanır. "Böyle kalsın" yalnız kapatır.
  const closeDayMove = async (targets: AppTask[]) => {
    const moved = await moveTasksToDay(targets, addDaysToDateKey(todayKey, 1));
    if (moved === 0) return;
    markDayClosed();
    setCloseDayOpen(false);
  };
  const closeDayKeep = () => {
    markDayClosed();
    setCloseDayOpen(false);
  };
  const detailTask =
    (detailTaskId && (tasks.find((task) => task.id === detailTaskId) ?? todayRangeTasks.find((task) => task.id === detailTaskId))) ||
    null;

  return (
    <main aria-labelledby={titleId} data-mood="today" className="lm-ambient flex flex-col gap-d-14 md:gap-d-20">
      <header className="lm-rise relative z-[6] flex flex-wrap items-end justify-between gap-x-[20px] gap-y-[16px]">
        <div className="w-full min-w-0 lg:w-auto">
          {/* Tarih ve tempo düz metin (hap değil). Tarih uygulamanın ortak biçimindedir ("23 Kasım Pazartesi"; Plan,
              Gün Akışı ve etkinlik paneliyle aynı). Tempo görev sayılarından hesaplanır: yalnız açık görev varken
              anlamlı (görevsiz ya da bitmiş günde "Sakin" bir şey söylemez); liste okunmadan gösterilmez. */}
          <p className="lm-cap flex items-center justify-between gap-[8px] px-[4px] lg:justify-start lg:px-0">
            <span>{longDateLabel(todayKey, todayKey)}</span>
            {tasksReady && remainingCount > 0 ? (
              <span className="lg:before:mr-[8px] lg:before:content-['·']">{tempo} tempo</span>
            ) : null}
          </p>
          {/* Telefonda selam kabuğun Lumi adasında; başlık yalnız ekran okuyucuya. ≥1024'te başlık selamdır. */}
          <h1 id={titleId} className="lm-h1 sr-only lg:not-sr-only lg:mt-[4px]">
            {heading ?? "Bugün"}
          </h1>
        </div>
        <div className="hidden flex-wrap items-center gap-[10px] lg:flex">
          <button
            type="button"
            className="lm-btn lm-hv h-[44px] gap-[6px] rounded-[14px] pl-[12px] pr-[16px]"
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
        />
      ) : null}

      <BirthdayCard firstName={firstName} todayKey={todayKey} />

      <div className="flex flex-col gap-d-14 md:grid md:grid-cols-[minmax(0,1fr)_320px] md:items-start md:gap-d-20 lg:grid-cols-[minmax(0,1fr)_348px]">
        <TodayHero
          ratio={ratio}
          percent={percent}
          doneCount={doneCount}
          taskCount={taskCount}
          ready={ready}
          status={tasksStatus}
          pulse={phase === "success"}
          stats={stats}
          countReady={levelReady}
          className="md:col-start-2 md:row-start-1"
        />

        <div
          ref={focusColumnRef}
          tabIndex={-1}
          className="flex min-w-0 flex-col gap-d-14 outline-none md:col-start-1 md:row-span-2 md:row-start-1 md:gap-d-20"
        >
          {/* Akşam önce günün kapanışı, sonra önceki günlerden kalanlar; ikisi de yalnız söylenecek bir şey varken. */}
          {offerCloseDay ? (
            <CarryEntry
              icon="moon"
              title="Günü kapat"
              caption={closeDay.doneCount > 0 ? `Bugün ${closeDay.doneCount} görev bitti` : "Kalanları yarına taşıyabilirsin"}
              onOpen={() => setCloseDayOpen(true)}
              style={{ animationDelay: "120ms" }}
            />
          ) : null}
          {carryover.length > 0 ? (
            <CarryEntry
              icon="sunrise"
              title={carryoverTitle(carryover, todayKey)}
              caption={previewTitles(carryover)}
              onOpen={() => setCarryOpen(true)}
              style={{ animationDelay: "150ms" }}
            />
          ) : null}
          <FocusCard
            task={focus}
            phase={phase}
            burst={burst}
            loading={tasksLoading}
            error={showError}
            taskCount={taskCount}
            missedCount={missed.length}
            showMissedPill={showMissedPill}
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
          {/* Bugünün takvim etkinlikleri (salt okunur); gösterilecek etkinlik yoksa hiç çizilmez. */}
          <TodayCalendar
            todayKey={todayKey}
            events={todayEvents}
            calendars={calendar.calendars}
            nowMinutes={nowMinutes}
            onOpenEvent={openCalendarEvent}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-d-14 md:col-start-2 md:row-start-2 md:gap-d-20">
          <NutritionRow day={nutrition.day} loading={nutrition.loading} error={nutrition.error} ready={levelReady} />
          <NutritionCard
            day={nutrition.day}
            loading={nutrition.loading}
            error={nutrition.error}
            ready={levelReady}
            className="hidden md:flex"
          />
          <TodayLumiCard todayKey={todayKey} className="hidden md:flex" />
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
      <CarryoverSheet
        open={carryOpen}
        tasks={carryover}
        todayKey={todayKey}
        canWrite={canWriteOnline}
        onClose={() => setCarryOpen(false)}
        onOpenTask={openCarryTask}
        onBringToToday={(targets) => void bringToToday(targets)}
        onMoveToTomorrow={(targets) => void moveCarryToTomorrow(targets)}
        onDrop={dropCarry}
      />
      <CloseDaySheet
        open={closeDayOpen}
        model={closeDay}
        nowMinutes={nowMinutes}
        canWrite={canWriteOnline}
        onClose={() => setCloseDayOpen(false)}
        onMove={(targets) => void closeDayMove(targets)}
        onKeep={closeDayKeep}
      />
      <CalendarEventSheet
        event={openEvent}
        calendarName={openEvent ? calendarNameOf(calendar.calendars, openEvent) : null}
        accountEmail={openEvent ? accountEmailOf(calendar.calendars, calendar.accounts, openEvent) : null}
        multipleAccounts={calendar.multipleAccounts}
        onClose={() => setOpenEvent(null)}
        returnFocusFallbackRef={focusColumnRef}
      />
      <TaskUndoToast task={deletedTask} onUndo={undoDelete} onDismiss={dismissDeletedTask} />
    </main>
  );
}

const noEvents: DayEvent[] = [];

async function trackProductEvent(eventType: string, metadata: Record<string, string>) {
  await fetch("/api/product-events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventType, metadata }),
  }).catch(() => undefined);
}
