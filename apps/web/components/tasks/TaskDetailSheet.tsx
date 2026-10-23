"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { addDaysToDateKey, type MutationResult } from "@lumimate/shared";
import { SolarIcon, type SolarIconName } from "@/components/icons/solar";
import { Button, Sheet, useLmReducedMotion, useToast } from "@/components/ui/glass";
import { priorityLabel } from "@/lib/features/tasks/constants";
import type { AppTask, TaskFormValues } from "@/lib/features/tasks/types";
import { getTodayDateKey } from "@/lib/task-data";
import { cn } from "@/lib/utils";
import { TaskFormBody } from "./TaskForm";
import { prefersFieldAutofocus, useOpenSession } from "./task-hooks";
import { TaskToastScope } from "./task-toast";
import {
  dativeDayLabel,
  longDateLabel,
  priorityPillClass,
  priorityTextClass,
  relativeDayLabel,
  taskDurationMinutes,
  taskHex,
  taskToFormValues,
} from "./task-visuals";

type TaskView = "detail" | "edit";

export type TaskDetailSheetProps = {
  open: boolean;
  /** Gösterilen görev. Açıkken null olursa (silindi, aralık dışına taşındı) panel kapanır. */
  task: AppTask | null;
  onClose: () => void;
  /** useDashboardTasks().toggleTask (iyimser). Tamamlama toast'ını ve "+XP"yi panel gösterir. */
  onToggle: (task: AppTask) => Promise<MutationResult<void>>;
  /** useDashboardTasks().saveTask: düzenleme ve erteleme (tarih +1 gün). */
  onSave: (values: TaskFormValues, taskId?: string) => Promise<MutationResult<void>>;
  /** useDashboardTasks().deleteTask. "Görev silindi · Geri al" toast'ını sayfadaki TaskUndoToast gösterir. */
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
 * (aynı panelde forma geçer), Yarına ertele (bugün değilse "Ertesi güne"), Sil.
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
  const [busy, setBusy] = useState<"postpone" | null>(null);
  const shown = task ?? lastTask;
  const isOpen = open && task !== null;
  const session = useOpenSession(isOpen);
  const viewKey = `${session}:${shown?.id ?? ""}`;
  const [viewState, setViewState] = useState<ViewState>({ key: viewKey, view: initialView, phase: "idle" });
  const current: ViewState =
    viewState.key === viewKey ? viewState : { key: viewKey, view: initialView, phase: "idle" };
  if (viewState.key !== viewKey) setViewState(current);

  const contentRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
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
    const target = current.view === "edit" && prefersFieldAutofocus() ? titleInputRef.current : contentRef.current;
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
  const relative = relativeDayLabel(shown.dueDate, todayKey);
  const dateLabel = longDateLabel(shown.dueDate, todayKey);
  const duration = taskDurationMinutes(shown);
  const hex = taskHex(shown);
  const isEdit = current.view === "edit";

  // "Geri al" sunucuda başarısız olursa sessiz kalınmaz (kullanıcı geri alındı sanmasın). Metin sabit: veri katmanının
  // ham hatası gösterilmez (Plan'daki silme geri al hatasıyla aynı dil). Arayüz sunucu durumunda kalır: toggleTask
  // hatada listeyi yeniden okur, kaydetme hatasında değişiklik zaten uygulanmamıştır.
  const undoWith = (undo: () => Promise<MutationResult<void>>) => () =>
    void undo().then((result) => {
      if (!result.ok) showToast({ text: "Görev geri alınamadı.", kind: "info" });
    });

  const handleToggle = () => {
    const target = shown;
    const completing = target.status !== "done";
    onClose();
    // Tamamlama iyimser; toast hemen çıkar, sunucu hatasında hata toast'ı yerini alır.
    showToast(
      completing
        ? {
            text: `Görev tamamlandı · +${target.xpReward} XP`,
            kind: "done",
            onUndo: undoWith(() => onToggle({ ...target, status: "done" })),
          }
        : { text: "Görev yeniden açıldı", kind: "info" },
    );
    void onToggle(target).then((result) => {
      if (!result.ok) showToast({ text: result.error || "Görev güncellenemedi.", kind: "info" });
    });
  };

  const handlePostpone = async () => {
    const target = shown;
    if (busy || target.status === "done") return;
    const nextDate = addDaysToDateKey(target.dueDate, 1);
    setBusy("postpone");
    const result = await onSave({ ...taskToFormValues(target), dueDate: nextDate }, target.id);
    setBusy(null);
    if (!result.ok) {
      showToast({ text: result.error || "Görev ertelenemedi.", kind: "info" });
      return;
    }
    onClose();
    showToast({
      text: `Görev ${dativeDayLabel(nextDate, todayKey)} ertelendi`,
      kind: "calendar",
      onUndo: undoWith(() => onSave(taskToFormValues(target), target.id)),
    });
  };

  const handleDelete = () => {
    const target = shown;
    onClose();
    void onDelete(target.id).then((result) => {
      if (!result.ok) showToast({ text: result.error || "Görev silinemedi.", kind: "info" });
    });
  };

  const handleEditSubmit = async (values: TaskFormValues) => {
    const result = await onSave(values, shown.id);
    if (!result.ok) throw new Error(result.error);
    showToast({ text: "Görev güncellendi", kind: "done" });
    swapView("detail");
  };

  const title = isEdit ? (
    "Görevi düzenle"
  ) : (
    <span className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="mt-2 h-3 w-3 flex-none rounded-full lg:hidden"
        style={{ background: hex, boxShadow: `0 0 12px ${hex}` }}
      />
      <span
        className={cn(
          "min-w-0 break-words text-[21px] leading-[27px] lg:leading-7",
          done && "line-through decoration-[1.5px] lg:no-underline",
        )}
      >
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
      headerExtra={
        !isEdit && done ? (
          <span className="glass-tint mt-[2px] flex-none self-start rounded-full px-[10px] py-[5px] text-[12px] font-[650] leading-4 text-lm-pri-text lg:hidden">
            Tamamlandı
          </span>
        ) : null
      }
    >
      <div ref={contentRef} tabIndex={-1} className="outline-none" style={phaseStyle[current.phase]}>
        {isEdit ? (
          <TaskFormBody
            mode="edit"
            initialValues={taskToFormValues(shown)}
            todayKey={todayKey}
            onSubmit={handleEditSubmit}
            onCancel={onClose}
            titleInputRef={titleInputRef}
          />
        ) : (
          <>
            <p className="lm-sub -mt-[10px] pl-6 lg:hidden">
              {relative ? `${relative} · ` : ""}
              {dateLabel}
            </p>
            <p className="lm-cap -mt-[8px] hidden lg:block">
              {relative ?? dateLabel} · {shown.startTime}
              {shown.endTime ? `–${shown.endTime}` : ""}
            </p>

            {/* Mobil (P2): satırlı bilgi kartı */}
            <div className="glass-tint mt-[14px] rounded-[18px] px-[14px] py-[2px] lg:hidden">
              <InfoRow icon="clock-circle" label="Saat">
                {shown.startTime}
                {shown.endTime ? ` – ${shown.endTime}` : ""}
                {duration > 0 ? ` · ${duration} dk` : ""}
              </InfoRow>
              <InfoRow icon="tag" label="Kategori" bordered>
                {shown.category}
              </InfoRow>
              <InfoRow icon="flag" label="Öncelik" bordered>
                <span
                  className={cn(
                    "inline-block rounded-full px-[10px] py-1 text-[13px] font-[650] leading-4",
                    priorityPillClass[shown.priority],
                  )}
                >
                  {priorityLabel[shown.priority]}
                </span>
              </InfoRow>
              <div className="flex items-start gap-[10px] border-t border-lm-track py-[13px]">
                <SolarIcon name="document-text" size={18} className="mt-px text-lm-pri-text" />
                <p
                  className={cn(
                    "m-0 min-w-0 flex-1 whitespace-pre-line break-words text-[14px] font-medium leading-5",
                    shown.description ? "text-lm-ink" : "text-lm-ink2",
                  )}
                >
                  <span className="sr-only">Açıklama: </span>
                  {shown.description || "Açıklama yok"}
                </p>
              </div>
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
                {done ? (
                  <DetailChip className="border-transparent bg-lm-ok-soft text-lm-ok-text">
                    <SolarIcon name="check-circle" size={15} />
                    Tamamlandı
                  </DetailChip>
                ) : null}
              </ul>
              <div className="glass-tint mt-[14px] rounded-[18px] px-4 pb-[14px] pt-3">
                <p className="lm-cap">Açıklama</p>
                <p
                  className={cn(
                    "mt-[6px] whitespace-pre-line break-words text-[15px] font-medium leading-[22px]",
                    !shown.description && "text-lm-ink2",
                  )}
                >
                  {shown.description || "Açıklama yok"}
                </p>
              </div>
            </div>

            <Button fullWidth className="mt-[14px] gap-2 lg:mt-4" onClick={handleToggle}>
              <SolarIcon name={done ? "undo-left-round" : "check"} size={20} className="lg:hidden" />
              {done ? "Geri al" : "Tamamla"}
            </Button>
            <div className="mt-2 grid grid-cols-3 gap-2 lg:mt-[10px]">
              <ActionButton icon="pen" label="Düzenle" onClick={() => swapView("edit")} />
              <ActionButton
                icon="calendar-add"
                webIcon="calendar"
                label={relative === "Bugün" ? "Yarına ertele" : "Ertesi güne"}
                disabled={done}
                busy={busy === "postpone"}
                onClick={handlePostpone}
              />
              <ActionButton icon="trash-bin-minimalistic" webIcon="trash-bin-trash" label="Sil" danger onClick={handleDelete} />
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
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
  return (
    <div className={cn("flex min-h-[46px] items-center gap-[10px]", bordered && "border-t border-lm-track")}>
      <SolarIcon name={icon} size={18} className="text-lm-pri-text" />
      <span className="flex-1 text-[14px] font-semibold text-lm-ink2">{label}</span>
      <span className="text-right text-[14px] font-[650]">{children}</span>
    </div>
  );
}

function DetailChip({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <li
      className={cn(
        "glass-tint inline-flex h-8 items-center gap-[6px] rounded-full px-3 text-[13px] font-[650] text-lm-ink",
        className,
      )}
    >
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
  busy = false,
  onClick,
}: {
  icon: SolarIconName;
  webIcon?: SolarIconName;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onClick: () => void;
}) {
  const iconClass = cn("lg:h-[17px] lg:w-[17px]", !danger && "text-lm-pri-text lg:text-current");
  return (
    <button
      type="button"
      disabled={disabled}
      aria-busy={busy || undefined}
      onClick={busy ? undefined : onClick}
      className={cn(
        "glass-tint lm-press lm-hv flex h-16 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-[18px] px-1 text-[13px] font-[650] disabled:cursor-default disabled:opacity-50 lg:h-[52px] lg:flex-row lg:gap-[7px] lg:rounded-[16px] lg:px-[10px] lg:text-[14px] lg:font-semibold",
        danger ? "text-lm-rose-text" : "text-lm-ink",
      )}
    >
      {busy ? (
        <span aria-hidden="true" className="lm-spin h-[18px] w-[18px]" />
      ) : (
        <>
          <SolarIcon name={icon} size={20} className={cn(iconClass, webIcon && "lg:hidden")} />
          {webIcon ? <SolarIcon name={webIcon} size={17} className={cn(iconClass, "hidden lg:block")} /> : null}
        </>
      )}
      <span className="max-w-full text-center leading-4 lg:truncate lg:leading-5">{label}</span>
    </button>
  );
}
