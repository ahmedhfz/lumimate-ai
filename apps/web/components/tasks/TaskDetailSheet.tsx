"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { isTaskDateKey, type MutationResult, type TaskDateKey } from "@lumimate/shared";
import { SolarIcon, type SolarIconName } from "@/components/icons/solar";
import { OnlineRequiredNote, PendingNote } from "@/components/offline/PendingMark";
import { Button, Sheet, useLmReducedMotion, useToast } from "@/components/ui/glass";
import { priorityLabel } from "@/lib/features/tasks/constants";
import { taskFailureToastText } from "@/lib/features/tasks/feedback";
import { postponeOptions } from "@/lib/features/tasks/postpone";
import { RULE_EDIT_NOTICE, SINGLE_OCCURRENCE_NOTICE, recurrenceDetailLabel } from "@/lib/features/tasks/recurrence";
import type { AppTask, TaskFormValues, TaskRecurrenceTemplate } from "@/lib/features/tasks/types";
import { useCanWriteOnline, usePendingTaskIds } from "@/lib/offline/use-offline";
import { getTodayDateKey } from "@/lib/task-data";
import { useOptionalDashboardTasks, type SaveTaskOptions } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { TaskFormBody, type TitleFieldElement } from "./TaskForm";
import { prefersFieldAutofocus, useOpenSession } from "./task-hooks";
import { TaskToastScope } from "./task-toast";
import {
  dativeDayLabel,
  longDateLabel,
  priorityPillClass,
  priorityTextClass,
  relativeDayLabel,
  shortDateLabel,
  taskDurationMinutes,
  taskHex,
  taskToFormValues,
  timeRangeLabel,
  weekdayShort,
} from "./task-visuals";

/** detail: görev bilgisi ve eylemler; edit: yalnız bu görev; recurrence: tekrarın kuralı. */
type TaskView = "detail" | "edit" | "recurrence";

export type TaskDetailSheetProps = {
  open: boolean;
  /** Gösterilen görev. Açıkken null olursa (silindi, aralık dışına taşındı) panel kapanır. */
  task: AppTask | null;
  onClose: () => void;
  /**
   * useDashboardTasks().toggleTask (iyimser; sonuç sunucu cevabıyla gelir). Tamamlama toast'ını ve "+XP"yi panel
   * hemen gösterir; sunucu hatasında "Görev tamamlanamadı · Tekrar dene" yerini alır.
   */
  onToggle: (task: AppTask) => Promise<MutationResult<void>>;
  /**
   * useDashboardTasks().saveTask (iyimser, sunucuyu beklemez): düzenleme ve erteleme. Sunucu hatasını veri katmanının
   * bildirimi (TaskNoticeToast) "Tekrar dene"li toast olarak gösterir.
   */
  onSave: (values: TaskFormValues, taskId?: string, options?: SaveTaskOptions) => Promise<MutationResult<void>>;
  /**
   * useDashboardTasks().deleteTask (iyimser). "Görev silindi · Geri al" toast'ını sayfadaki TaskUndoToast silmeyle
   * aynı anda gösterir; sunucu hatasında panel "Görev silinemedi · Tekrar dene" gösterir.
   */
  onDelete: (taskId: string) => Promise<MutationResult<void>>;
  /** Açılış görünümü; derin bağlantıdan doğrudan düzenleme için "edit". */
  initialView?: TaskView;
  /**
   * Silmeden sonra açan satır listeden kalkar; odak buraya döner (ör. görev listesi kapsayıcısı, tabIndex=-1).
   * Verilmezse sayfanın <main>'i odaklanır.
   */
  returnFocusFallbackRef?: RefObject<HTMLElement | null>;
};

type ViewState = { key: string; view: TaskView; phase: "idle" | "out" | "in" };

// İçerik geçişi (P2 sheetFx): detay ⇄ düzenleme aynı panelde bulanıklaşarak değişir.
const phaseStyle: Record<ViewState["phase"], CSSProperties> = {
  idle: {
    opacity: 1,
    transform: "none",
    filter: "none",
    transition: "opacity 260ms ease, transform 380ms var(--ease-premium), filter 260ms ease",
  },
  out: {
    opacity: 0,
    transform: "translateY(6px)",
    filter: "blur(6px)",
    transition: "opacity 160ms ease, transform 160ms ease, filter 160ms ease",
  },
  in: { opacity: 0, transform: "translateY(10px)", filter: "blur(6px)", transition: "none" },
};

/**
 * Görev detayı paneli (P2 "task" sheet / P3 görev diyaloğu). Aksiyonlar: Tamamla / Geri al, Düzenle
 * (aynı panelde forma geçer), Ertele (Yarın / Hafta sonu / Gelecek hafta / Tarih seç), Sil. Bütün aksiyonlar
 * iyimserdir: panel hemen kapanır, toast hemen çıkar; sunucu hatasında değişiklik geri alınır ve hata toast'ı
 * "Tekrar dene" sunar.
 * Sayfada ayrıca <TaskUndoToast task={deletedTask} onUndo={undoDeleteTask} onDismiss={dismissDeletedTask} /> bulunmalı.
 */
export function TaskDetailSheet(props: TaskDetailSheetProps) {
  return (
    <TaskToastScope>
      <TaskDetailPanel {...props} />
    </TaskToastScope>
  );
}

function TaskDetailPanel({
  open,
  task,
  onClose,
  onToggle,
  onSave,
  onDelete,
  initialView = "detail",
  returnFocusFallbackRef,
}: TaskDetailSheetProps) {
  const { showToast } = useToast();
  const reduceMotion = useLmReducedMotion();
  // Kapanış animasyonu sürerken (görev silinip null olsa da) son görev gösterilmeye devam eder.
  const [lastTask, setLastTask] = useState<AppTask | null>(task);
  const shown = task ?? lastTask;
  const isOpen = open && task !== null;
  const session = useOpenSession(isOpen);
  const viewKey = `${session}:${shown?.id ?? ""}`;
  const [viewState, setViewState] = useState<ViewState>({ key: viewKey, view: initialView, phase: "idle" });
  const current: ViewState =
    viewState.key === viewKey ? viewState : { key: viewKey, view: initialView, phase: "idle" };
  if (viewState.key !== viewKey) setViewState(current);

  // Erteleme seçenekleri bu oturumda (panelin bu açılışında, bu görev için) açık mı.
  const [postponeKey, setPostponeKey] = useState<string | null>(null);
  const postponeOpen = postponeKey === viewKey;
  const postponeId = useId();
  // Tekrar eylemleri (veri katmanı bağlamından; sağlayıcı dışında gösterilmez). Onay ve yükleme bu açılışa bağlıdır.
  const tasksApi = useOptionalDashboardTasks();
  // Çevrimdışı ya da oturum yenilenmeliyken internet isteyen eylemler devre dışıdır; görev kuyrukta bekliyorsa not çıkar.
  const canWrite = useCanWriteOnline();
  const pendingIds = usePendingTaskIds();
  const [stopConfirmKey, setStopConfirmKey] = useState<string | null>(null);
  const stopConfirmOpen = stopConfirmKey === viewKey;
  const stopConfirmId = useId();
  const [busyKey, setBusyKey] = useState<{ key: string; action: "stop" | "load" } | null>(null);
  const busy = busyKey?.key === viewKey ? busyKey.action : null;
  const [ruleTemplate, setRuleTemplate] = useState<{ key: string; template: TaskRecurrenceTemplate } | null>(null);
  const template = ruleTemplate?.key === viewKey ? ruleTemplate.template : null;
  const contentRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<TitleFieldElement>(null);
  const focusAfterSwap = useRef(false);
  const swapTimers = useRef<number[]>([]);
  const todayKey = getTodayDateKey();

  useEffect(() => {
    if (task) setLastTask(task);
  }, [task]);

  // Görünüm değişince odak yeni içeriğe taşınır (Düzenle butonu DOM'dan kalkar).
  useEffect(() => {
    if (!focusAfterSwap.current) return;
    focusAfterSwap.current = false;
    const target = current.view !== "detail" && prefersFieldAutofocus() ? titleInputRef.current : contentRef.current;
    target?.focus({ preventScroll: true });
  }, [current.view]);

  // Panel kapanınca ya da görev değişince bekleyen geçiş zamanlayıcıları iptal edilir.
  useEffect(
    () => () => {
      swapTimers.current.forEach((timer) => window.clearTimeout(timer));
      swapTimers.current = [];
    },
    [viewKey],
  );

  const swapView = (view: TaskView) => {
    focusAfterSwap.current = true;
    if (reduceMotion) {
      setViewState({ key: viewKey, view, phase: "idle" });
      return;
    }
    setViewState({ ...current, phase: "out" });
    swapTimers.current.push(
      window.setTimeout(() => {
        setViewState({ key: viewKey, view, phase: "in" });
        swapTimers.current.push(window.setTimeout(() => setViewState({ key: viewKey, view, phase: "idle" }), 40));
      }, 170),
    );
  };

  if (!shown) return null;

  const done = shown.status === "done";
  const pending = pendingIds.has(shown.id);
  const relative = relativeDayLabel(shown.dueDate, todayKey);
  const dateLabel = longDateLabel(shown.dueDate, todayKey);
  const duration = taskDurationMinutes(shown);
  const hex = taskHex(shown);
  const isRule = current.view === "recurrence" && template !== null;
  const isEdit = current.view === "edit" || isRule;
  const recurrence = shown.recurrence ?? null;
  const recurrenceLabel = recurrence ? recurrenceDetailLabel(recurrence, todayKey, { active: recurrence.active }) : null;
  // Kural kimliği iyimser (yeni) görevde sunucu cevabına kadar yoktur; durmuş kural düzenlenmez.
  const canManageRecurrence = Boolean(tasksApi && recurrence?.id && recurrence.active);

  // Tamamla / yeniden aç: iyimser, toast hemen çıkar (kutlama dahil). Sunucu hatasında görev eski durumuna döner ve
  // kutlamanın yerini açık bir hata alır: "Görev tamamlanamadı · Tekrar dene" (sessiz geri dönüş yok).
  const toggleWithFeedback = (target: AppTask) => {
    const completing = target.status !== "done";
    const reopen = { ...target, status: "done" as const };
    const undoCompletion = () =>
      void onToggle(reopen).then((result) => {
        if (!result.ok) {
          showToast({ text: taskFailureToastText("reopen"), kind: "error", onRetry: undoCompletion });
        }
      });
    showToast(
      completing
        ? { text: `Görev tamamlandı · +${target.xpReward} XP`, kind: "done", onUndo: undoCompletion }
        : { text: "Görev yeniden açıldı", kind: "info" },
    );
    void onToggle(target).then((result) => {
      if (!result.ok) {
        showToast({
          text: taskFailureToastText(completing ? "complete" : "reopen"),
          kind: "error",
          onRetry: () => toggleWithFeedback(target),
        });
      }
    });
  };

  const handleToggle = () => {
    onClose();
    toggleWithFeedback(shown);
  };

  // Erteleme iyimser (saveTask sunucuyu beklemez): panel hemen kapanır, "Geri al"lı toast hemen çıkar. Sunucu hatasını
  // veri katmanının bildirimi gösterir ("Görev ertelenemedi · Tekrar dene"); geri alma eski değerleri yazar.
  const postponeTo = (dateKey: string) => {
    const target = shown;
    if (target.status === "done" || !isTaskDateKey(dateKey) || dateKey === target.dueDate) return;
    void onSave({ ...taskToFormValues(target), dueDate: dateKey }, target.id, { intent: "postpone" }).then((result) => {
      if (!result.ok) {
        showToast({ text: taskFailureToastText("postpone"), kind: "error", onRetry: () => postponeTo(dateKey) });
        return;
      }
      onClose();
      showToast({
        text: `Görev ${dativeDayLabel(dateKey, todayKey)} ertelendi`,
        kind: "calendar",
        onUndo: () => void onSave(taskToFormValues(target), target.id),
      });
    });
  };

  const deleteWithFeedback = (target: AppTask) => {
    void onDelete(target.id).then((result) => {
      if (!result.ok) {
        showToast({ text: taskFailureToastText("delete"), kind: "error", onRetry: () => deleteWithFeedback(target) });
      }
    });
  };

  const handleDelete = () => {
    onClose();
    deleteWithFeedback(shown);
  };

  const postponeChoices = done ? [] : postponeOptions(shown.dueDate, todayKey);

  const handleEditSubmit = async (values: TaskFormValues) => {
    const result = await onSave(values, shown.id);
    if (!result.ok) throw new Error(result.error);
    showToast({ text: "Görev güncellendi", kind: "done" });
    swapView("detail");
  };

  // "Tekrarı düzenle": kuralın şablonu okunur (örnek elle değişmiş olabilir), sonra kural formu açılır.
  const openRuleEdit = async () => {
    const recurrenceId = recurrence?.id;
    if (!tasksApi || !recurrenceId || busy) return;
    const key = viewKey;
    setBusyKey({ key, action: "load" });
    const result = await tasksApi.loadRecurrence(recurrenceId);
    setBusyKey((currentBusy) => (currentBusy?.key === key ? null : currentBusy));
    if (result.status !== "ready") {
      showToast({ text: "Tekrar bilgisi alınamadı", kind: "error", onRetry: () => void openRuleEdit() });
      return;
    }
    setRuleTemplate({ key, template: result.data });
    swapView("recurrence");
  };

  const handleRuleSubmit = async (values: TaskFormValues) => {
    const recurrenceId = template?.id;
    if (!tasksApi || !recurrenceId) throw new Error("Tekrar bulunamadı.");
    const result = await tasksApi.updateRecurrence(recurrenceId, values);
    if (!result.ok) throw new Error(result.error);
    showToast({ text: "Tekrar güncellendi", kind: "done" });
    swapView("detail");
  };

  // "Tekrarı durdur" onaylanınca: sunucu onayı beklenir (hangi günlerin kalkacağını sunucu bilir), sonra panel kapanır.
  const stopRecurrence = async (target: AppTask) => {
    if (!tasksApi || busy) return;
    const key = viewKey;
    setBusyKey({ key, action: "stop" });
    const result = await tasksApi.stopRecurrence(target);
    setBusyKey((currentBusy) => (currentBusy?.key === key ? null : currentBusy));
    if (!result.ok) {
      showToast({
        text: taskFailureToastText("stop-recurrence"),
        kind: "error",
        onRetry: () => void stopRecurrence(target),
      });
      return;
    }
    onClose();
    showToast({ text: "Tekrar durduruldu", kind: "info" });
  };

  const title = isRule ? (
    "Tekrarı düzenle"
  ) : isEdit ? (
    "Görevi düzenle"
  ) : (
    <span className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="mt-2 h-3 w-3 flex-none rounded-full lg:hidden"
        style={{ background: hex }}
      />
      <span className={cn("min-w-0 break-words", done && "line-through decoration-[1.5px] lg:no-underline")}>
        {shown.title}
      </span>
    </span>
  );

  return (
    <Sheet
      open={isOpen}
      onClose={onClose}
      returnFocusFallbackRef={returnFocusFallbackRef}
      title={title}
      size={isEdit ? "lg" : "md"}
    >
      <div ref={contentRef} tabIndex={-1} className="outline-none" style={phaseStyle[current.phase]}>
        {isRule && template ? (
          <TaskFormBody
            mode="recurrence"
            initialValues={template.values}
            todayKey={todayKey}
            onSubmit={handleRuleSubmit}
            onCancel={onClose}
            titleInputRef={titleInputRef}
            notice={RULE_EDIT_NOTICE}
            reminder={{ kind: "recurrence", recurrenceId: template.id }}
            recurrenceContext={{
              anchorDate: shown.dueDate,
              minEndDate: maxDateKey(template.startsOn, todayKey),
            }}
          />
        ) : isEdit ? (
          <TaskFormBody
            mode="edit"
            initialValues={taskToFormValues(shown)}
            todayKey={todayKey}
            onSubmit={handleEditSubmit}
            onCancel={onClose}
            titleInputRef={titleInputRef}
            notice={recurrence ? SINGLE_OCCURRENCE_NOTICE : undefined}
            reminder={{ kind: "task", taskId: shown.id }}
          />
        ) : (
          <>
            {/* Tarih tek biçimde: Bugün / Yarın / Dün ya da uzun tarih (ikisi birlikte değil). */}
            {/* "Tamamlandı" çipi başlık satırında değil burada: başlık, X düğmesinin yanında tam genişlik kalır. */}
            <p className="lm-sub -mt-[10px] flex flex-wrap items-center gap-2 pl-6 lg:hidden">
              <span>{relative ?? dateLabel}</span>
              {done ? (
                <span className="glass-tint flex-none rounded-full px-[10px] py-[3px] text-lm-caption font-medium text-lm-pri-text">
                  Tamamlandı
                </span>
              ) : null}
            </p>
            <p className="lm-cap -mt-[8px] hidden lg:block">
              {relative ?? dateLabel} · {timeRangeLabel(shown)}
            </p>

            {/* Mobil (P2): satırlı bilgi kartı */}
            <div className="glass-tint mt-[14px] rounded-[18px] px-[14px] py-[2px] lg:hidden">
              <InfoRow icon="clock-circle" label="Saat">
                {timeRangeLabel(shown)}
                {duration > 0 ? ` · ${duration} dk` : ""}
              </InfoRow>
              <InfoRow icon="tag" label="Kategori" bordered>
                {shown.category}
              </InfoRow>
              <InfoRow icon="flag" label="Öncelik" bordered>
                <span
                  className={
                    "inline-block rounded-full px-[10px] py-[3px] text-lm-footnote font-medium " +
                    priorityPillClass[shown.priority]
                  }
                >
                  {priorityLabel[shown.priority]}
                </span>
              </InfoRow>
              {recurrenceLabel ? (
                <InfoRow icon="repeat" label="Tekrar" bordered>
                  {recurrenceLabel}
                </InfoRow>
              ) : null}
              {/* Açıklama yoksa satır gösterilmez ("Açıklama yok" yazılmaz). */}
              {shown.description ? (
                <div className="flex items-start gap-[10px] border-t border-lm-track py-[13px]">
                  <SolarIcon name="document-text" size={18} className="mt-[2px] text-lm-pri-text" />
                  <p className="m-0 min-w-0 flex-1 whitespace-pre-line break-words text-lm-body text-lm-ink">
                    <span className="sr-only">Açıklama: </span>
                    {shown.description}
                  </p>
                </div>
              ) : null}
            </div>

            {/* Web (P3): chip satırı + açıklama kutusu */}
            <div className="hidden lg:block">
              <ul aria-label="Görev bilgileri" className="mt-3 flex flex-wrap gap-2">
                <DetailChip>
                  <span aria-hidden="true" className="h-[9px] w-[9px] rounded-full" style={{ background: hex }} />
                  {shown.category}
                </DetailChip>
                <DetailChip className={priorityTextClass[shown.priority]}>
                  <SolarIcon name="flag" size={15} />
                  {priorityLabel[shown.priority]} öncelik
                </DetailChip>
                {duration > 0 ? (
                  <DetailChip>
                    <SolarIcon name="clock-circle" size={15} />
                    {duration} dk
                  </DetailChip>
                ) : null}
                {recurrenceLabel ? (
                  <DetailChip>
                    <SolarIcon name="repeat" size={15} />
                    <span className="sr-only">Tekrar: </span>
                    {recurrenceLabel}
                  </DetailChip>
                ) : null}
                {done ? (
                  <DetailChip className="border-transparent bg-lm-ok-soft text-lm-ok-text">
                    <SolarIcon name="check-circle" size={15} />
                    Tamamlandı
                  </DetailChip>
                ) : null}
              </ul>
              {shown.description ? (
                <p className="glass-tint m-0 mt-[14px] whitespace-pre-line break-words rounded-[18px] px-4 py-3 text-lm-body">
                  <span className="sr-only">Açıklama: </span>
                  {shown.description}
                </p>
              ) : null}
            </div>

            {pending ? <PendingNote className="mt-[10px]">Gönderilmeyi bekliyor</PendingNote> : null}
            <Button fullWidth className="mt-[14px] gap-2 lg:mt-4" onClick={handleToggle}>
              <SolarIcon name={done ? "undo-left-round" : "check"} size={20} className="lg:hidden" />
              {done ? "Geri al" : "Tamamla"}
            </Button>
            {/* Tamamlama çevrimdışıyken de çalışır (kuyrukta bekler); düzenleme, erteleme ve silme internet ister. */}
            <div className="mt-2 grid grid-cols-3 gap-2 lg:mt-[10px]">
              <ActionButton icon="pen" label="Düzenle" disabled={!canWrite} onClick={() => swapView("edit")} />
              <ActionButton
                icon="calendar-add"
                webIcon="calendar"
                label="Ertele"
                disabled={done || !canWrite}
                expanded={postponeOpen}
                controls={postponeId}
                onClick={() => setPostponeKey(postponeOpen ? null : viewKey)}
              />
              <ActionButton
                icon="trash-bin-minimalistic"
                webIcon="trash-bin-trash"
                label="Sil"
                danger
                disabled={!canWrite}
                onClick={handleDelete}
              />
            </div>
            {!canWrite ? <OnlineRequiredNote className="mt-[10px] justify-center" text="Düzenleme, erteleme ve silme için internet gerekli" /> : null}
            {postponeOpen && !done && canWrite ? (
              <PostponeMenu
                id={postponeId}
                options={postponeChoices}
                dueDate={shown.dueDate}
                todayKey={todayKey}
                onPick={postponeTo}
              />
            ) : null}
            {canManageRecurrence ? (
              <>
                {/* Kural ayrı ve açık bir eylemdir: "Düzenle" yalnız bu görevi, bunlar tekrarın tamamını değiştirir. */}
                <div className="mt-2 grid grid-cols-2 gap-2 lg:mt-[10px]">
                  <Button
                    variant="tint"
                    className="min-w-0 gap-[6px] px-2 disabled:cursor-default disabled:opacity-50"
                    loading={busy === "load"}
                    disabled={!canWrite}
                    onClick={() => void openRuleEdit()}
                  >
                    <span className="truncate">Tekrarı düzenle</span>
                  </Button>
                  <Button
                    variant="tint"
                    className="min-w-0 gap-[6px] px-2 text-lm-rose-text disabled:cursor-default disabled:opacity-50"
                    aria-expanded={stopConfirmOpen}
                    aria-controls={stopConfirmOpen ? stopConfirmId : undefined}
                    disabled={!canWrite}
                    onClick={() => setStopConfirmKey(stopConfirmOpen ? null : viewKey)}
                  >
                    <span className="truncate">Tekrarı durdur</span>
                  </Button>
                </div>
                {stopConfirmOpen && canWrite ? (
                  <div
                    id={stopConfirmId}
                    role="group"
                    aria-label="Tekrarı durdurmayı onayla"
                    className="glass-tint mt-2 animate-lm-fade rounded-[16px] px-[14px] py-3"
                  >
                    <p className="m-0 text-lm-footnote font-medium text-lm-ink2">
                      Yarından itibaren yeni görev eklenmez. Bugünkü, tamamlanan ve düzenlediğin görevler kalır.
                    </p>
                    <div className="mt-[10px] grid grid-cols-2 gap-2">
                      <Button variant="tint" onClick={() => setStopConfirmKey(null)}>
                        Vazgeç
                      </Button>
                      <Button
                        variant="danger"
                        size="md"
                        loading={busy === "stop"}
                        onClick={() => void stopRecurrence(shown)}
                      >
                        Durdur
                      </Button>
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </div>
    </Sheet>
  );
}

/** İki gün anahtarından sonraki (geçersiz bugün anahtarında ilki). */
function maxDateKey(left: TaskDateKey, right: string): TaskDateKey {
  return isTaskDateKey(right) && right > left ? right : left;
}

function InfoRow({
  icon,
  label,
  bordered = false,
  children,
}: {
  icon: SolarIconName;
  label: string;
  bordered?: boolean;
  children: ReactNode;
}) {
  // Dikey dolgu: tek satırda yükseklik aynı (46 px), değer iki satıra inince satır büyür ve metin çizgilere değmez.
  return (
    <div className={cn("flex min-h-[46px] items-center gap-[10px] py-[10px]", bordered && "border-t border-lm-track")}>
      <SolarIcon name={icon} size={18} className="flex-none text-lm-pri-text" />
      <span className="flex-1 text-lm-body font-medium text-lm-ink2">{label}</span>
      <span className="min-w-0 text-right text-lm-body font-semibold [overflow-wrap:anywhere] [text-wrap:balance]">{children}</span>
    </div>
  );
}

const chipText = " text-lm-footnote font-medium";
const actionText = " text-lm-footnote font-medium lg:text-lm-body";

function DetailChip({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <li className={cn("glass-tint inline-flex h-8 items-center gap-[6px] rounded-full px-3 text-lm-ink", className) + chipText}>
      {children}
    </li>
  );
}

function ActionButton({
  icon,
  webIcon,
  label,
  danger = false,
  disabled = false,
  expanded,
  controls,
  onClick,
}: {
  icon: SolarIconName;
  webIcon?: SolarIconName;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  /** Açılır seçenekleri olan düğme (Ertele): aria-expanded + aria-controls. */
  expanded?: boolean;
  controls?: string;
  onClick: () => void;
}) {
  const iconClass = cn("lg:h-[17px] lg:w-[17px]", !danger && "text-lm-pri-text lg:text-current");
  return (
    <button
      type="button"
      disabled={disabled}
      aria-expanded={expanded}
      aria-controls={expanded ? controls : undefined}
      onClick={onClick}
      className={cn(
        "glass-tint lm-press lm-hv flex h-16 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-[18px] px-1 disabled:cursor-default disabled:opacity-50 lg:h-[52px] lg:flex-row lg:gap-[7px] lg:rounded-[16px] lg:px-[10px]",
        danger ? "text-lm-rose-text" : "text-lm-ink",
        expanded && "border-lm-pri",
      ) + actionText}
    >
      <SolarIcon name={icon} size={20} className={cn(iconClass, webIcon && "lg:hidden")} />
      {webIcon ? <SolarIcon name={webIcon} size={17} className={cn(iconClass, "hidden lg:block")} /> : null}
      <span className="max-w-full text-center lg:truncate">{label}</span>
    </button>
  );
}

const menuRowClass =
  "glass-tint lm-press lm-hv flex h-12 w-full min-w-0 cursor-pointer items-center justify-between gap-3 rounded-[16px] px-4 text-left text-lm-body font-medium text-lm-ink";

/**
 * Erteleme seçenekleri (Ertele düğmesinin altında açılır): Yarın / Hafta sonu / Gelecek hafta (yalnız mevcut tarihten
 * sonrakiler) ve tarayıcının tarih seçicisiyle "Tarih seç". Sağdaki tarih seçeneğin hangi güne düştüğünü söyler.
 */
function PostponeMenu({
  id,
  options,
  dueDate,
  todayKey,
  onPick,
}: {
  id: string;
  options: ReturnType<typeof postponeOptions>;
  dueDate: string;
  todayKey: string;
  onPick: (dateKey: string) => void;
}) {
  return (
    <div id={id} role="group" aria-label="Erteleme seçenekleri" className="mt-2 flex animate-lm-fade flex-col gap-[6px]">
      {options.map((option) => (
        <button key={option.id} type="button" className={menuRowClass} onClick={() => onPick(option.dateKey)}>
          <span className="truncate">{option.label}</span>
          <span className="flex-none text-lm-footnote font-medium text-lm-ink2">
            {weekdayShort(option.dateKey)}, {shortDateLabel(option.dateKey, todayKey)}
          </span>
        </button>
      ))}
      <label className={cn(menuRowClass, "relative focus-within:border-lm-pri")}>
        <span>Tarih seç</span>
        <SolarIcon name="calendar" size={18} className="flex-none text-lm-pri-text" />
        <input
          type="date"
          aria-label="Ertelenecek tarihi seç"
          min={todayKey}
          value={isTaskDateKey(dueDate) ? dueDate : ""}
          onChange={(event) => {
            // Klavyeyle yıl yazılırken ara değerler ("0002-…") geçmişte kalır; yalnız bugünden sonrası seçilir.
            if (isTaskDateKey(event.target.value) && event.target.value >= todayKey) onPick(event.target.value);
          }}
          onClick={(event) => {
            // Masaüstü Chromium tıklamada seçiciyi açmaz; destekleyen tarayıcılarda açık çağrılır.
            try {
              event.currentTarget.showPicker?.();
            } catch {
              /* seçici açılamazsa alan klavyeyle düzenlenebilir kalır */
            }
          }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}
