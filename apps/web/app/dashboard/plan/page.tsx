"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarReauthNote } from "@/components/dashboard/calendar/CalendarEventRow";
import { CalendarEventSheet } from "@/components/dashboard/calendar/CalendarEventSheet";
import { PlanAgenda } from "@/components/dashboard/plan/PlanAgenda";
import { PlanMonthGrid } from "@/components/dashboard/plan/PlanMonthGrid";
import { PlanPeriodNav } from "@/components/dashboard/plan/PlanPeriodNav";
import { PlanWeekBoard } from "@/components/dashboard/plan/PlanWeekBoard";
import { PlanWeekLoad } from "@/components/dashboard/plan/PlanWeekLoad";
import { PlanWeekStrip } from "@/components/dashboard/plan/PlanWeekStrip";
import {
  addDays,
  isDateKey,
  monthCellsOf,
  monthYearLabel,
  sameMonth,
  shiftMonth,
  weekKeysOf,
  weekRangeLabel,
  type PlanDay,
  type PlanViewMode,
} from "@/components/dashboard/plan/plan-dates";
import styles from "@/components/dashboard/plan/plan.module.css";
import type { DaySelectSource } from "@/components/dashboard/plan/use-day-roving";
import { SolarIcon } from "@/components/icons/solar";
import { useShellAddAction } from "@/components/layout/shell-actions";
import { TaskDetailSheet } from "@/components/tasks/TaskDetailSheet";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { TaskUndoToast } from "@/components/tasks/TaskUndoToast";
import { useToggleTaskWithToast, useUndoDeleteWithToast } from "@/components/dashboard/today/today-hooks";
import { ErrorNotice, SegmentedControl, useRetry } from "@/components/ui/glass";
import {
  accountEmailOf,
  calendarNameOf,
  type DayEvent,
  type DisplayEvent,
} from "@/lib/features/calendar/calendar-events-model";
import { useCalendarEvents } from "@/lib/features/calendar/use-calendar-events";
import { getTaskListRange } from "@/lib/features/date/range";
import { selectTaskById, sortTasksByTime } from "@/lib/features/tasks/selectors";
import { getTodayDateKey, type AppTask, type TaskFormValues } from "@/lib/task-data";
import { useDashboardTaskRange, useDashboardTasks } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";

const viewOptions = [
  { value: "week", label: "Hafta" },
  { value: "month", label: "Ay" },
] as const;

const noTasks: AppTask[] = [];

export default function PlanPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const taskFromQuery = searchParams.get("task");
  const dateFromQuery = searchParams.get("date");
  const todayKey = getTodayDateKey();
  const {
    tasks,
    loading,
    dataStatus,
    loadedRange,
    error,
    reload,
    saveTask,
    toggleTask,
    deleteTask,
    deletedTask,
    undoDeleteTask,
    dismissDeletedTask,
  } = useDashboardTasks();

  const [selectedDate, setSelectedDate] = useState<string>(() => (isDateKey(dateFromQuery) ? dateFromQuery : todayKey));
  const [viewMode, setViewMode] = useState<PlanViewMode>("week");
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [createState, setCreateState] = useState<{ open: boolean; date: string }>({ open: false, date: todayKey });
  const toggleWithToast = useToggleTaskWithToast(toggleTask);
  // Geri al sunucuda başarısız olursa görev geri gelmez; "Görev geri yüklenemedi · Tekrar dene" (Bugün ile aynı).
  const undoDelete = useUndoDeleteWithToast(undoDeleteTask);
  const mainRef = useRef<HTMLElement>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const agendaRef = useRef<HTMLElement>(null);
  const handledTaskParam = useRef<string | null>(null);
  const focusTodayPending = useRef(false);

  // Hafta ve ay görünümü aynı aralığı kullanır: seçili ayın 42 günlük ızgarası (seçili haftayı her zaman kapsar;
  // hafta ⇄ ay geçişi ve aynı ay içindeki hafta değişimi yeniden yükleme yapmaz). Bugünün ayında sağlayıcının
  // varsayılan aralığıyla aynı yardımcıdan gelir (başı "Dünden kalanlar" için geriye uzar), Bugün'den Plan'a geçişte
  // istek atılmaz.
  const range = useMemo(() => getTaskListRange(selectedDate, todayKey), [selectedDate, todayKey]);
  useDashboardTaskRange(range);
  // Google Takvim etkinlikleri aynı aralık için (salt okunur, görevlerden bağımsız yüklenir; sayılara girmez).
  const calendar = useCalendarEvents(range);
  const [openEvent, setOpenEvent] = useState<DisplayEvent | null>(null);
  // Yenilenmesi gereken hesaplar ajandanın altındaki notta adıyla söylenir; diğer hesapların etkinlikleri görünür.
  const reauthEmails = useMemo(() => calendar.reauthAccounts.map((account) => account.email), [calendar.reauthAccounts]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, AppTask[]>();
    for (const task of sortTasksByTime(tasks)) {
      const list = map.get(task.dueDate);
      if (list) list.push(task);
      else map.set(task.dueDate, [task]);
    }
    return map;
  }, [tasks]);

  const loadFailed = !loading && dataStatus !== "ready";
  // "Tekrar dene" sürerken not yerinde kalır (düğme odakta, spinner'lı); sonuç gelince kalkar ya da kalır.
  const { retrying, retry } = useRetry(() => reload({ showLoading: true }));

  // Kullanıcıya sabit Türkçe metin gösterilir; veri katmanının ham (çoğu zaman İngilizce, teknik) hatası yalnız loglanır.
  useEffect(() => {
    if (loadFailed && error) console.error("[plan] task_range_failed", error);
  }, [loadFailed, error]);
  // Gün yalnız yüklü aralıktaysa bilinir; aralık değişirken eski aralığın dışındaki günler "yükleniyor" kalır
  // (yanlışlıkla "boş" görünmesin).
  const dayOf = useCallback(
    (key: string): PlanDay => {
      const known =
        dataStatus === "ready" && loadedRange !== null && loadedRange.from <= key && key <= loadedRange.to;
      return { key, tasks: known ? (tasksByDate.get(key) ?? noTasks) : null };
    },
    [dataStatus, loadedRange, tasksByDate],
  );

  const weekKeys = useMemo(() => weekKeysOf(selectedDate), [selectedDate]);
  const weekDays = useMemo(() => weekKeys.map(dayOf), [weekKeys, dayOf]);
  const monthCells = useMemo(
    () => monthCellsOf(selectedDate).map((key) => (key ? dayOf(key) : null)),
    [selectedDate, dayOf],
  );
  const selectedDay = dayOf(selectedDate);

  const isCurrentWeek = weekKeys.includes(todayKey);
  // "Bu hafta" özeti (≥768) yalnız haftada görev varken görünür: boş haftada yedi boş şişe bilgi taşımaz (ajanda zaten
  // boş durumu söyler); yüklenirken ya da yüklenemediyse de gösterilmez.
  const weekHasTasks = weekDays.some((day) => (day.tasks?.length ?? 0) > 0);
  // Telefonda dönem satırının altındaki toplam ("17 görev · 5 tamamlandı"): şişelerin anlattığını sayıyla söyler.
  // Görünen dönemin (hafta ya da ay) bütün günleri yüklüyse ve görev varsa yazılır (boş dönemi şişeler ve ajanda söyler).
  const periodSummary = useMemo(() => {
    const days = viewMode === "week" ? weekDays : monthCells.filter((day): day is PlanDay => day !== null);
    if (days.some((day) => day.tasks === null)) return null;
    const all = days.flatMap((day) => day.tasks ?? noTasks);
    if (all.length === 0) return null;
    const done = all.filter((task) => task.status === "done").length;
    return `${all.length} görev${done > 0 ? ` · ${done} tamamlandı` : ""}`;
  }, [viewMode, weekDays, monthCells]);

  const monthYear = monthYearLabel(selectedDate);
  const weekLabel = weekRangeLabel(weekKeys);
  const periodHasToday = viewMode === "week" ? isCurrentWeek : sameMonth(selectedDate, todayKey);

  // Derin bağlantı (?task=&date=, ör. komut paletinden): tarih seçilir, görev yüklenince detayı bir kez açılır.
  useEffect(() => {
    if (isDateKey(dateFromQuery)) setSelectedDate(dateFromQuery);
  }, [dateFromQuery]);

  useEffect(() => {
    if (!taskFromQuery) {
      handledTaskParam.current = null;
      return;
    }
    if (handledTaskParam.current === taskFromQuery) return;
    const task = selectTaskById(tasks, taskFromQuery);
    if (!task) return;
    handledTaskParam.current = taskFromQuery;
    setSelectedDate(isDateKey(dateFromQuery) ? dateFromQuery : task.dueDate);
    setDetailTaskId(task.id);
  }, [dateFromQuery, taskFromQuery, tasks]);

  const detailTask = selectTaskById(tasks, detailTaskId);

  // Açık görev listeden kalktıysa (başka sekmede silindi, aralık dışına taşındı) panel kendiliğinden kapanır;
  // kimlik de bırakılır ki görev geri gelince (ör. geri al) panel beklenmedik yeniden açılmasın.
  useEffect(() => {
    if (detailTaskId && !detailTask && !loading && dataStatus === "ready") setDetailTaskId(null);
  }, [detailTaskId, detailTask, loading, dataStatus]);

  const closeDetail = () => {
    setDetailTaskId(null);
    if (taskFromQuery) router.replace("/dashboard/plan", { scroll: false });
  };

  const openCreate = (dateKey: string) => setCreateState({ open: true, date: dateKey });

  // Mobil üst bardaki "+" seçili güne görev ekler (prototip: Plan'da openAdd(planDay)).
  useShellAddAction({ label: "Görev ekle", onAdd: () => openCreate(selectedDate) });

  const handleCreate = async (values: TaskFormValues) => {
    const result = await saveTask(values);
    if (!result.ok) throw new Error(result.error);
    setCreateState((current) => ({ ...current, open: false }));
    // Prototip: eklenen görevin günü seçili olur.
    if (isDateKey(values.dueDate)) setSelectedDate(values.dueDate);
  };

  const selectDay = useCallback((dateKey: string, source: DaySelectSource) => {
    setSelectedDate(dateKey);
    if (source !== "pointer") return;
    const agenda = agendaRef.current;
    const calendar = calendarRef.current;
    if (!agenda || !calendar) return;
    const agendaTop = agenda.getBoundingClientRect().top;
    // Ajanda takvimin yanındaysa (geniş web düzeni) kaydırma gerekmez; altındaysa ve başlığı ekranın altında
    // (mobilde nav'ın arkasında) kaldıysa görünür alana kaydırılır. Alt pay kabuğun html'e verdiği
    // scroll-padding'den okunur (mobilde nav + solma bandı + safe-area; webde ve onboarding açıkken 0).
    if (agendaTop < calendar.getBoundingClientRect().bottom) return;
    const bottomChrome = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0;
    if (agendaTop < window.innerHeight - bottomChrome - 96) return;
    agenda.scrollIntoView({ block: "start" });
  }, []);

  const shiftPeriod = (direction: 1 | -1) =>
    setSelectedDate((current) => (viewMode === "week" ? addDays(current, 7 * direction) : shiftMonth(current, direction)));

  // Hafta panosundaki görev kartı: günü seçer ve görevi açar.
  const openBoardTask = (task: AppTask) => {
    setSelectedDate(task.dueDate);
    setDetailTaskId(task.id);
  };

  const openCalendarEvent = useCallback((item: DayEvent) => setOpenEvent(item.event), []);

  const goToToday = () => {
    focusTodayPending.current = true;
    setSelectedDate(todayKey);
  };

  // "Bugün" hapı bu seçimle DOM'dan kalkar; odak onunla birlikte body'ye düştüyse bugünün (artık seçili) gün
  // düğmesine taşınır. Hafta görünümünde şerit ve pano birlikte render edilir; görünür olan seçilir.
  useEffect(() => {
    if (!focusTodayPending.current || selectedDate !== todayKey) return;
    focusTodayPending.current = false;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const candidates = mainRef.current?.querySelectorAll<HTMLElement>(`[role="radio"][data-day="${todayKey}"]`);
    Array.from(candidates ?? [])
      .find((element) => element.getClientRects().length > 0)
      ?.focus();
  }, [selectedDate, todayKey]);

  const periodNav = (surface: "glass" | "tint") => (
    <PlanPeriodNav
      mode={viewMode}
      surface={surface}
      onPrev={() => shiftPeriod(-1)}
      onNext={() => shiftPeriod(1)}
      onToday={periodHasToday ? undefined : goToToday}
    />
  );

  return (
    <main ref={mainRef} data-mood="plan" className={cn("lm-ambient", styles.page)} aria-busy={loading || undefined}>
      <header className={cn("lm-rise", styles.header)}>
        {/* Dönem (hafta aralığı / ay) ve toplam takvim başlığında; başlık tek başına durur. */}
        <h1 className="lm-h1 min-w-0">Plan</h1>
        <div className={styles.headerActions}>
          <SegmentedControl
            label="Plan görünümü"
            options={viewOptions}
            value={viewMode}
            onChange={setViewMode}
            surface="glass"
            className={styles.segment}
          />
          <button
            type="button"
            className={cn("lm-btn lm-hv", styles.addButton)}
            onClick={() => openCreate(selectedDate)}
            aria-haspopup="dialog"
          >
            <SolarIcon name="add-circle" variant="bold" size={18} />
            Görev ekle
          </button>
        </div>
      </header>

      {loadFailed || (retrying && dataStatus !== "ready") ? (
        <ErrorNotice title="Plan verileri yüklenemedi." onRetry={retry} retrying={retrying} />
      ) : null}

      <div className={styles.grid}>
        <div ref={calendarRef} className={styles.calendarBlock}>
          {/* P2 dönem satırı (<768): web'de aynı gezinme kart başlığında. */}
          <div className={cn("lm-rise", styles.periodRow)} style={{ animationDelay: "60ms" }}>
            <div className="min-w-0">
              <h2 className={styles.periodLabel} aria-live="polite">
                {viewMode === "week" ? weekLabel : monthYear}
              </h2>
              {periodSummary ? <p className={styles.periodSummary}>{periodSummary}</p> : null}
            </div>
            {periodNav("glass")}
          </div>

          {viewMode === "week" ? (
            <>
              <PlanWeekStrip
                days={weekDays}
                selectedKey={selectedDate}
                todayKey={todayKey}
                label={`${weekLabel} haftası`}
                eventsByDate={calendar.byDate}
                onSelect={selectDay}
                onSwipe={shiftPeriod}
                className="lm-rise"
                style={{ animationDelay: "60ms" }}
              />
              <PlanWeekBoard
                days={weekDays}
                selectedKey={selectedDate}
                todayKey={todayKey}
                title={weekLabel}
                nav={periodNav("tint")}
                eventsByDate={calendar.byDate}
                onSelect={selectDay}
                onOpenTask={openBoardTask}
                onOpenEvent={openCalendarEvent}
                className="lm-rise"
                style={{ animationDelay: "60ms" }}
              />
            </>
          ) : (
            <PlanMonthGrid
              cells={monthCells}
              selectedKey={selectedDate}
              todayKey={todayKey}
              title={monthYear}
              nav={periodNav("tint")}
              eventsByDate={calendar.byDate}
              onSelect={selectDay}
              style={{ animationDelay: "60ms" }}
            />
          )}
        </div>

        <div className={styles.side}>
          <PlanAgenda
            ref={agendaRef}
            dateKey={selectedDate}
            todayKey={todayKey}
            tasks={selectedDay.tasks}
            events={calendar.byDate.get(selectedDate)}
            calendars={calendar.calendars}
            calendarNotice={
              calendar.reauthAccounts.length > 0 || calendar.connection === "needs_reauth" ? (
                <CalendarReauthNote emails={reauthEmails} />
              ) : null
            }
            unavailable={loadFailed}
            onOpenTask={(task) => setDetailTaskId(task.id)}
            onToggleTask={(task) => void toggleWithToast(task)}
            onOpenEvent={openCalendarEvent}
            onAddTask={() => openCreate(selectedDate)}
            style={{ animationDelay: "120ms" }}
          />
          {weekHasTasks ? (
            <PlanWeekLoad
              days={weekDays}
              selectedKey={selectedDate}
              todayKey={todayKey}
              title={isCurrentWeek ? "Bu hafta" : "Seçili hafta"}
              style={{ animationDelay: "180ms" }}
            />
          ) : null}
        </div>
      </div>

      <TaskDetailSheet
        open={detailTaskId !== null}
        task={detailTask}
        onClose={closeDetail}
        onToggle={toggleTask}
        onSave={saveTask}
        onDelete={deleteTask}
        returnFocusFallbackRef={agendaRef}
      />
      <TaskFormModal
        open={createState.open}
        mode="create"
        defaultDate={createState.date}
        onClose={() => setCreateState((current) => ({ ...current, open: false }))}
        onSubmit={handleCreate}
      />
      <CalendarEventSheet
        event={openEvent}
        calendarName={openEvent ? calendarNameOf(calendar.calendars, openEvent) : null}
        accountEmail={openEvent ? accountEmailOf(calendar.calendars, calendar.accounts, openEvent) : null}
        multipleAccounts={calendar.multipleAccounts}
        onClose={() => setOpenEvent(null)}
        returnFocusFallbackRef={agendaRef}
      />
      <TaskUndoToast task={deletedTask} onUndo={undoDelete} onDismiss={dismissDeletedTask} />
    </main>
  );
}
