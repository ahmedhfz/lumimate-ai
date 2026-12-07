"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from "react";
import {
  addDaysToDateKey,
  dayOfMonth,
  isRecurrenceRuleValid,
  isTaskDateKey,
  normalizeRecurrenceRule,
  type TaskDateKey,
  type TaskRecurrenceRule,
} from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { Button, Chip } from "@/components/ui/glass";
import { fitTextareaFallback } from "@/lib/field-sizing";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import { categoryDefaultColor, categoryOptions, priorityOptions, taskColorOptions } from "@/lib/features/tasks/constants";
import type { QuickToken } from "@/lib/features/tasks/quick-parse";
import { plannedRecurrence, recurrenceSummary } from "@/lib/features/tasks/recurrence";
import type { TaskFormValues } from "@/lib/features/tasks/types";
import { TASK_LEAD_OPTIONS, type TaskLeadMinutes } from "@/lib/push/preferences";
import {
  fetchTaskReminderContext,
  leadChoiceValue,
  shownLead,
  taskReminderHint,
  type TaskReminderContext,
  type TaskReminderTarget,
} from "@/lib/push/task-reminder";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { RecurrenceFields } from "./RecurrenceFields";
import styles from "./task-form.module.css";
import {
  appliedTokens,
  createFormState,
  dismissQuickToken,
  effectiveTitle,
  moveStartTime,
  withTitle,
  type TaskFormState,
} from "./quick-add";
import {
  dayNumber,
  lastStepMinute,
  longDateLabel,
  relativeDayLabel,
  shortDateLabel,
  stepFormTime,
  taskColorHex,
  toMinutes,
  weekdayShort,
} from "./task-visuals";

// Görev ekle / düzenle formu (prototip P2 "add" sheet, P3 görev paneli). Panel kabuğu (Sheet) dışarıdadır;
// bu gövde hem TaskFormModal'da hem TaskDetailSheet'in düzenleme görünümünde kullanılır.
// <1024 mobil düzen (P2), ≥1024 web düzeni (P3): lg: sınıflarıyla aynı DOM.
//
// Ekleme hızlıdır: yalnız ad ve "Ekle" görünür; tarih ve saat altta çip olarak özetlenir, gerisi "Ayrıntılar"da
// katlıdır. Addaki "yarın 9'da", "cuma 14:30" gibi ifadeler yerelde ayrıştırılır (quick-add.ts): ifade alanda
// vurgulanır, tarih/saat çipi dolu görünür, çipe dokununca geri alınır. Düzenlemede bütün alanlar açıktır.

const stripLength = 28;
const stepMinutes = 15;

// Hızlı saat çipleri: başlangıcı taşır, süreyi korur.
const timePresets = [
  { label: "Sabah", time: "09:00" },
  { label: "Öğle", time: "13:00" },
  { label: "Akşam", time: "19:00" },
] as const;

type DateMode = "today" | "tomorrow" | "pick";

/** Görev adı alanının öğesi (eklemede input, düzenlemede textarea). */
export type TitleFieldElement = HTMLInputElement | HTMLTextAreaElement;

export type TaskFormBodyProps = {
  /**
   * create: yeni görev (tekrar seçilebilir). edit: var olan görev (tekrarlı örnekte yalnız bu görev).
   * recurrence: tekrarın kuralı (tarih yerine tekrar ve bitiş; "Tekrarlamaz" yok).
   */
  mode: "create" | "edit" | "recurrence";
  initialValues: TaskFormValues;
  todayKey: string;
  /** Hata durumunda fırlatmalı; mesajı form gösterir. */
  onSubmit: (values: TaskFormValues) => void | Promise<void>;
  onCancel: () => void;
  /** Ad alanı: eklemede tek satır input, düzenlemede (uzun ad görünsün diye) 1–3 satıra büyüyen textarea. */
  titleInputRef?: Ref<TitleFieldElement>;
  /** Formun üstündeki kısa not (ör. tekrarlı görevde "yalnız bu görev"). */
  notice?: string;
  /** Kural düzenlemede: varsayılanların günü (açılan örnek) ve bitişin en erken günü. */
  recurrenceContext?: { anchorDate: TaskDateKey; minEndDate: TaskDateKey };
  /**
   * Bildirim zamanı seçiminin hedefi. Verilirse ve görev bildirimleri hesapta açıksa "Ayrıntılar"da "Bildirim" bölümü
   * görünür (başlangıçtan kaç dakika önce). Seçim değişirse `values.reminderLead` ile kaydedilir.
   */
  reminder?: TaskReminderTarget;
};

const LEAD_CHIP_LABELS: Record<TaskLeadMinutes, string> = {
  0: "Saatinde",
  5: "5 dk önce",
  10: "10 dk önce",
  15: "15 dk önce",
  30: "30 dk önce",
  60: "1 saat önce",
};

const LEAD_ARIA_LABELS: Record<TaskLeadMinutes, string> = {
  0: "Başlangıç saatinde",
  5: "5 dakika önce",
  10: "10 dakika önce",
  15: "15 dakika önce",
  30: "30 dakika önce",
  60: "1 saat önce",
};

/** Bildirim bölümünün bağlamı (genel ayar, görevin/tekrarın seçimi). Okunamazsa ya da bildirim kapalıysa null. */
function useTaskReminderContext(target: TaskReminderTarget | undefined) {
  const [context, setContext] = useState<TaskReminderContext | null>(null);
  const key = !target
    ? null
    : target.kind === "task"
      ? `task:${target.taskId}`
      : target.kind === "recurrence"
        ? `recurrence:${target.recurrenceId}`
        : "new";
  // Hedef nesnesi her çizimde yeniden kurulabilir; yalnız anahtar değişince yeniden okunur.
  useEffect(() => {
    if (!key) return;
    const [kind, id = ""] = key.split(":");
    const stable: TaskReminderTarget =
      kind === "task" ? { kind: "task", taskId: id } : kind === "recurrence" ? { kind: "recurrence", recurrenceId: id } : { kind: "new" };
    let alive = true;
    void fetchTaskReminderContext(createClient(), stable)
      .catch(() => null)
      .then((next) => {
        if (alive) setContext(next);
      });
    return () => {
      alive = false;
    };
  }, [key]);
  return key && context?.active ? context : null;
}

function submitErrorMessage(error: unknown) {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return "Görev kaydedilemedi. Tekrar dene.";
}

/** Gün şeridi: bugünden (ya da daha eski seçili günden) 28 gün; seçili gün dışarıda kalırsa şerit ondan başlar. */
function stripDays(selected: string, todayKey: string): TaskDateKey[] {
  const today = isTaskDateKey(todayKey) ? todayKey : null;
  if (!today) return [];
  const chosen = isTaskDateKey(selected) ? selected : today;
  let start: TaskDateKey = chosen < today ? chosen : today;
  if (chosen >= addDaysToDateKey(start, stripLength)) start = chosen;
  return Array.from({ length: stripLength }, (_, index) => addDaysToDateKey(start, index));
}

function dateChipLabel(dateKey: string, todayKey: string) {
  return relativeDayLabel(dateKey, todayKey) ?? shortDateLabel(dateKey, todayKey);
}

type RecurrenceFormState = {
  /** Gönderilecek kural (tekrar yoksa ya da bu modda tekrar yoksa null). */
  submitRule: TaskRecurrenceRule | null;
  /** Yeni tekrarlı görevin ilk örnek günü. */
  firstDate: TaskDateKey | null;
  error: string | null;
  hint: string | null;
  anchorDate: TaskDateKey;
  monthDay: number | null;
  minEndDate: TaskDateKey;
};

/**
 * Formdaki tekrar seçiminin türetilmiş hâli. Yeni görevde aylık gün başlangıç gününden gelir, ilk örnek bugünden önce
 * olamaz ve seçilen günden farklıysa söylenir; kaydedilemeyecek kuralda (gün seçilmedi, bitiş başlangıçtan önce, hiç
 * örnek yok) hata döner ve kaydetme kapanır.
 */
function recurrenceFormState(
  values: TaskFormValues,
  options: {
    quick: boolean;
    ruleMode: boolean;
    todayKey: string;
    recurrenceContext?: { anchorDate: TaskDateKey; minEndDate: TaskDateKey };
  },
): RecurrenceFormState {
  const today: TaskDateKey = isTaskDateKey(options.todayKey) ? options.todayKey : ("2000-01-01" as TaskDateKey);
  const rule = values.recurrence ?? null;

  if (options.ruleMode) {
    const anchorDate = options.recurrenceContext?.anchorDate ?? today;
    const minEndDate = options.recurrenceContext?.minEndDate ?? today;
    const clean = rule ? normalizeRecurrenceRule(rule) : null;
    const error = !clean
      ? "Bir tekrar seç."
      : !isRecurrenceRuleValid(clean)
        ? "En az bir gün seç."
        : clean.endsOn && clean.endsOn < minEndDate
          ? "Bitiş bugünden önce olamaz."
          : null;
    return { submitRule: clean, firstDate: null, error, hint: null, anchorDate, monthDay: clean?.monthDay ?? null, minEndDate };
  }

  const start = isTaskDateKey(values.dueDate) ? values.dueDate : today;
  const minEndDate = start < today ? today : start;
  const base = { anchorDate: start, monthDay: dayOfMonth(start), minEndDate };
  if (!options.quick || !rule) return { submitRule: null, firstDate: null, error: null, hint: null, ...base };

  const planned = plannedRecurrence(rule, start, today);
  const error = !isRecurrenceRuleValid(planned.rule)
    ? "En az bir gün seç."
    : planned.rule.endsOn && planned.rule.endsOn < minEndDate
      ? "Bitiş başlangıçtan önce olamaz."
      : !planned.firstDate
        ? "Bu tekrar bitiş tarihine kadar hiçbir güne denk gelmiyor."
        : null;
  const hint =
    !error && planned.firstDate && planned.firstDate !== values.dueDate
      ? `İlk görev: ${relativeDayLabel(planned.firstDate, today) ?? longDateLabel(planned.firstDate, today)}`
      : null;
  return { submitRule: planned.rule, firstDate: planned.firstDate, error, hint, ...base };
}

export function TaskFormBody({
  mode,
  initialValues,
  todayKey,
  onSubmit,
  onCancel,
  titleInputRef,
  notice,
  recurrenceContext,
  reminder,
}: TaskFormBodyProps) {
  const quick = mode === "create";
  const ruleMode = mode === "recurrence";
  const tomorrowKey = isTaskDateKey(todayKey) ? addDaysToDateKey(todayKey, 1) : todayKey;
  const [form, setForm] = useState<TaskFormState>(() => createFormState(initialValues));
  const values = form.values;
  const [detailsOpen, setDetailsOpen] = useState(!quick);
  const [pickOpen, setPickOpen] = useState(
    () => initialValues.dueDate !== todayKey && initialValues.dueDate !== tomorrowKey,
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  // Özet çipinden açılan bölüm: açıldıktan sonra o bölümün seçili düğmesi odaklanır.
  const [focusSection, setFocusSection] = useState<"date" | "time" | "repeat" | null>(null);
  const dateGroupRef = useRef<HTMLDivElement>(null);
  const timeGroupRef = useRef<HTMLDivElement>(null);
  const repeatGroupRef = useRef<HTMLDivElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const idPrefix = useId();
  const ids = {
    date: `${idPrefix}-date`,
    time: `${idPrefix}-time`,
    timeError: `${idPrefix}-time-error`,
    category: `${idPrefix}-category`,
    priority: `${idPrefix}-priority`,
    color: `${idPrefix}-color`,
    details: `${idPrefix}-details`,
    reminder: `${idPrefix}-reminder`,
    reminderHint: `${idPrefix}-reminder-hint`,
  };
  const reminderContext = useTaskReminderContext(reminder);

  const tokens = quick ? appliedTokens(form, todayKey) : [];
  const title = quick ? effectiveTitle(form, todayKey) : values.title.trim();
  // Bitiş boşsa (bitişsiz görev) hata yok: kayıt bitişsiz kalır.
  const timeError = Boolean(values.startTime && values.endTime && toMinutes(values.endTime) < toMinutes(values.startTime));
  const repeat = recurrenceFormState(values, { quick, ruleMode, todayKey, recurrenceContext });
  // Yeni (tekrarsız) görev çevrimdışıyken de eklenir (kuyrukta bekler); düzenleme, kural ve tekrarlı ekleme internet ister.
  const canWriteOnline = useCanWriteOnline();
  const needsInternet = mode !== "create" || Boolean(repeat.submitRule && repeat.firstDate);
  const offlineBlocked = needsInternet && !canWriteOnline;
  const canSubmit = title.length > 0 && !timeError && isTaskDateKey(values.dueDate) && !repeat.error && !offlineBlocked;
  const dateMode: DateMode = pickOpen
    ? "pick"
    : values.dueDate === todayKey
      ? "today"
      : values.dueDate === tomorrowKey
        ? "tomorrow"
        : "pick";
  // Kayıtlı görev listede olmayan (eski) bir kategoriye sahipse seçili hâliyle gösterilir ve korunur.
  const categories = categoryOptions.includes(values.category as (typeof categoryOptions)[number])
    ? categoryOptions
    : [...categoryOptions, values.category];

  const setValues = (change: (current: TaskFormValues) => TaskFormValues) => {
    setForm((current) => ({ ...current, values: change(current.values) }));
  };

  const update = <K extends keyof TaskFormValues>(key: K, value: TaskFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const handleTitle = (title: string) => {
    if (!quick) {
      update("title", title);
      return;
    }
    const next = withTitle(form, title, todayKey);
    setForm(next);
    // Ayrıştırılan tarih bugün/yarın değilse gün şeridi seçili günü göstersin.
    if (next.date && next.date !== form.date) {
      setPickOpen(next.values.dueDate !== todayKey && next.values.dueDate !== tomorrowKey);
    }
  };

  const stepTime = (key: "startTime" | "endTime", delta: number) => {
    setValues((current) => stepFormTime(current, key, delta));
  };

  const pickTime = (key: "startTime" | "endTime", time: string) => {
    // Başlangıç boşaltılamaz (saatsiz görev bu ekranlarda yok); bitiş boşalınca görev bitişsiz olur.
    if (key === "startTime") {
      if (time) setValues((current) => ({ ...current, ...moveStartTime(current, time) }));
      return;
    }
    update("endTime", time);
  };

  const openSection = (section: "date" | "time" | "repeat") => {
    setDetailsOpen(true);
    setFocusSection(section);
  };

  useEffect(() => {
    if (!focusSection || !detailsOpen) return;
    const group =
      focusSection === "date"
        ? dateGroupRef.current
        : focusSection === "time"
          ? timeGroupRef.current
          : repeatGroupRef.current;
    const target =
      group?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? group?.querySelector<HTMLElement>("button, input");
    target?.focus({ preventScroll: true });
    group?.scrollIntoView({ block: "nearest" });
    setFocusSection(null);
  }, [focusSection, detailsOpen]);

  // Açıklama alanı yazıya göre büyür: destekleyen tarayıcıda CSS (field-sizing: content, sınırlar alanın sınıflarında),
  // desteklemeyende ortak yedek ölçüm. Alan "Ayrıntılar" açılınca kurulduğu için o an da ölçülür.
  useLayoutEffect(() => {
    if (descriptionRef.current) fitTextareaFallback(descriptionRef.current);
  }, [values.description, detailsOpen]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !canSubmit) return;
    setSubmitting(true);
    setSubmitError("");
    // Tekrar yalnız yeni görevde ve kural düzenlemede gönderilir; yeni tekrarlı görevin günü ilk örneğin günüdür.
    const submitted: TaskFormValues = { ...values, title, description: values.description.trim() };
    delete submitted.recurrence;
    if (repeat.submitRule && (ruleMode || repeat.firstDate)) {
      submitted.recurrence = repeat.submitRule;
      if (quick && repeat.firstDate) submitted.dueDate = repeat.firstDate;
    }
    try {
      await onSubmit(submitted);
    } catch (error) {
      setSubmitError(submitErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  const dateLabel = dateChipLabel(values.dueDate, todayKey);

  const setRecurrence = (rule: TaskFormValues["recurrence"]) => setValues((current) => ({ ...current, recurrence: rule }));
  const recurrenceSection =
    quick || ruleMode ? (
      <RecurrenceFields
        idPrefix={idPrefix}
        rule={values.recurrence ?? null}
        allowNone={!ruleMode}
        anchorDate={repeat.anchorDate}
        monthDay={repeat.monthDay}
        minEndDate={repeat.minEndDate}
        todayKey={todayKey}
        hint={repeat.hint}
        error={repeat.error}
        groupRef={repeatGroupRef}
        onChange={setRecurrence}
      />
    ) : null;

  return (
    <form onSubmit={handleSubmit} noValidate className={cn("flex flex-col lg:mt-[2px]", styles.form)}>
      {notice ? (
        <p className="glass-tint mb-[10px] flex items-start gap-2 rounded-[14px] px-3 py-[10px] text-lm-footnote font-medium text-lm-ink2">
          <SolarIcon name="repeat" size={16} className="mt-[1px] text-lm-pri-text" />
          <span className="min-w-0">{notice}</span>
        </p>
      ) : null}
      <TitleField
        value={values.title}
        tokens={tokens}
        multiline={!quick}
        inputRef={titleInputRef}
        enterKeyHint={quick ? "go" : "done"}
        onChange={handleTitle}
      />

      {quick ? (
        // 6 px aralık ve "Ayrıntılar"ın sağ payı panel dolgusuna taşar: 360 px'te iki özet çipi ve "Ayrıntılar" tek satırda.
        <div className="mt-[10px] flex flex-wrap items-center gap-[6px]">
          {form.date || !detailsOpen ? (
            <SummaryChip
              icon="calendar"
              applied={Boolean(form.date)}
              label={dateLabel}
              name="Tarih"
              onApply={() => openSection("date")}
              onDismiss={() => setForm((current) => dismissQuickToken(current, "date"))}
            />
          ) : null}
          {form.time || !detailsOpen ? (
            <SummaryChip
              icon="clock-circle"
              applied={Boolean(form.time)}
              label={values.startTime}
              name="Saat"
              onApply={() => openSection("time")}
              onDismiss={() => setForm((current) => dismissQuickToken(current, "time"))}
            />
          ) : null}
          {values.recurrence && !detailsOpen ? (
            <SummaryChip
              icon="repeat"
              applied={false}
              label={recurrenceSummary(repeat.submitRule ?? values.recurrence)}
              name="Tekrar"
              onApply={() => openSection("repeat")}
              onDismiss={() => setRecurrence(null)}
            />
          ) : null}
          <button
            type="button"
            aria-expanded={detailsOpen}
            aria-controls={ids.details}
            onClick={() => setDetailsOpen((open) => !open)}
            className="lm-link lm-hv -mr-[6px] ml-auto gap-1 rounded-[14px] px-2"
          >
            Ayrıntılar
            <SolarIcon
              name="alt-arrow-down"
              size={16}
              className={cn("transition-transform duration-[260ms] ease-premium", detailsOpen && "rotate-180")}
            />
          </button>
        </div>
      ) : null}

      {detailsOpen ? (
        <div id={ids.details} className={cn("flex flex-col", quick && "animate-lm-fade")}>
          <label className="glass-tint lm-field mt-2 h-auto min-h-[52px] items-start rounded-[16px] lg:min-h-[54px] lg:pr-4">
            <span className="sr-only">Açıklama</span>
            <SolarIcon name="document-text" size={18} className="mt-[16px] lg:hidden" />
            {/* En çok yükseklik satırın katı (2 × dolgu + 5 satır; `lh`: panelde dokunmatikte 24, masaüstünde 22 px) ve
                alt dolgu solar: içi kayarken yarım satır görünmez. */}
            <textarea
              ref={descriptionRef}
              rows={1}
              className={cn(
                "lm-in h-auto min-h-[50px] resize-none py-[13px] text-lm-input [field-sizing:content] lg:min-h-[72px] lg:py-3",
                styles.descriptionMax,
                styles.fadeEnd,
              )}
              placeholder="Açıklama (opsiyonel)"
              value={values.description}
              onChange={(event) => update("description", event.target.value)}
            />
          </label>

          {ruleMode ? null : (
            <>
              <p id={ids.date} className="lm-cap mt-[14px] lg:mt-4">
                {/* Tekrarlı yeni görevde seçilen gün tekrarın başlangıcıdır. */}
                {quick && values.recurrence ? "Başlangıç" : "Tarih"}
              </p>
              <div
                ref={dateGroupRef}
                role="group"
                aria-labelledby={ids.date}
                className="mt-2 grid grid-cols-3 gap-2"
              >
                <Chip
                  selected={dateMode === "today"}
                  className="h-11"
                  onClick={() => {
                    setPickOpen(false);
                    update("dueDate", todayKey);
                  }}
                >
                  Bugün
                </Chip>
                <Chip
                  selected={dateMode === "tomorrow"}
                  className="h-11"
                  onClick={() => {
                    setPickOpen(false);
                    update("dueDate", tomorrowKey);
                  }}
                >
                  Yarın
                </Chip>
                <Chip selected={dateMode === "pick"} className="h-11" onClick={() => setPickOpen(true)}>
                  <span className="lg:hidden">{dateMode === "pick" ? shortDateLabel(values.dueDate, todayKey) : "Seç"}</span>
                  <span className="hidden lg:inline">Seç</span>
                </Chip>
              </div>
              {dateMode === "pick" ? (
                <DateStrip value={values.dueDate} todayKey={todayKey} onChange={(dateKey) => update("dueDate", dateKey)} />
              ) : null}
            </>
          )}

          <p id={ids.time} className="lm-cap mt-[14px] lg:mt-4">
            Saat
          </p>
          <div ref={timeGroupRef} role="group" aria-labelledby={ids.time} className="mt-2 flex flex-col gap-2">
            <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
              <TimeStepper
                label="Başlangıç"
                value={values.startTime}
                invalid={timeError}
                describedBy={timeError ? ids.timeError : undefined}
                onStep={(delta) => stepTime("startTime", delta)}
                onPick={(time) => pickTime("startTime", time)}
              />
              <TimeStepper
                label="Bitiş"
                value={values.endTime}
                invalid={timeError}
                describedBy={timeError ? ids.timeError : undefined}
                onStep={(delta) => stepTime("endTime", delta)}
                onPick={(time) => pickTime("endTime", time)}
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              {timePresets.map((preset) => (
                <Chip
                  key={preset.time}
                  selected={values.startTime === preset.time}
                  aria-label={`Başlangıç ${preset.label.toLocaleLowerCase("tr")} ${preset.time}`}
                  className="h-11 gap-[5px] px-2"
                  onClick={() => pickTime("startTime", preset.time)}
                >
                  {preset.label}
                  <span className="font-normal opacity-80">{preset.time}</span>
                </Chip>
              ))}
            </div>
          </div>
          {timeError ? (
            <p id={ids.timeError} role="alert" className="lm-err lg:mx-[6px]">
              Bitiş saati başlangıç saatinden önce olamaz.
            </p>
          ) : null}

          {reminder && reminderContext ? (
            <>
              <p id={ids.reminder} className="lm-cap mt-[14px] lg:mt-4">
                Bildirim
              </p>
              <div
                role="group"
                aria-labelledby={ids.reminder}
                aria-describedby={ids.reminderHint}
                className="mt-2 grid grid-cols-3 gap-2"
              >
                {TASK_LEAD_OPTIONS.map((lead) => (
                  <Chip
                    key={lead}
                    selected={shownLead(reminderContext, reminder, values.reminderLead) === lead}
                    aria-label={LEAD_ARIA_LABELS[lead]}
                    className="h-11 px-1"
                    onClick={() => update("reminderLead", leadChoiceValue(reminderContext, reminder, lead))}
                  >
                    {LEAD_CHIP_LABELS[lead]}
                  </Chip>
                ))}
              </div>
              <p id={ids.reminderHint} className="mt-[6px] text-lm-footnote text-lm-ink2 lg:mx-[6px]">
                {taskReminderHint(reminderContext, reminder, values.reminderLead, ruleMode || (quick && Boolean(values.recurrence)))}
              </p>
            </>
          ) : null}

          {recurrenceSection}

          <p id={ids.category} className="lm-cap mt-[14px] lg:mt-4">
            Kategori
          </p>
          <div role="group" aria-labelledby={ids.category} className="mt-2 grid grid-cols-3 gap-2 lg:flex lg:flex-wrap">
            {categories.map((category) => (
              <Chip
                key={category}
                selected={values.category === category}
                className="h-11"
                onClick={() =>
                  setValues((current) => ({
                    ...current,
                    category,
                    color: categoryDefaultColor[category] ?? current.color,
                  }))
                }
              >
                {category}
              </Chip>
            ))}
          </div>

          <p id={ids.priority} className="lm-cap mt-[14px] lg:mt-4">
            Öncelik
          </p>
          <div role="group" aria-labelledby={ids.priority} className="mt-2 grid grid-cols-4 gap-2">
            {priorityOptions.map((priority) => (
              <Chip
                key={priority.value}
                selected={values.priority === priority.value}
                className="h-11 px-1"
                onClick={() => update("priority", priority.value)}
              >
                {priority.label}
              </Chip>
            ))}
          </div>

          <p id={ids.color} className="lm-cap mt-[14px] lg:mt-4">
            Renk
          </p>
          <div
            role="group"
            aria-labelledby={ids.color}
            className="mt-[6px] flex justify-between lg:mt-2 lg:grid lg:grid-cols-6 lg:gap-2"
          >
            {taskColorOptions.map((color) => {
              const selected = values.color === color.value;
              const hex = taskColorHex[color.value];
              return (
                <button
                  key={color.value}
                  type="button"
                  aria-pressed={selected}
                  aria-label={color.label}
                  onClick={() => update("color", color.value)}
                  className="lm-press grid h-11 w-11 flex-none cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-lm-ink lm-hv lg:flex lg:w-auto lg:min-w-0 lg:items-center lg:justify-center lg:gap-[6px] lg:rounded-[14px] lg:border-[1.5px] lg:border-solid lg:border-lm-glass-border lg:bg-lm-tint lg:px-[6px] lg:text-lm-footnote lg:font-medium lg:aria-pressed:border-lm-pri lg:aria-pressed:bg-lm-pri-soft"
                >
                  <span
                    aria-hidden="true"
                    className="grid h-[30px] w-[30px] place-items-center rounded-full text-white lg:hidden"
                    style={{
                      background: hex,
                      boxShadow: selected
                        ? `0 0 0 3px var(--bg1), 0 0 0 5px ${hex}`
                        : "inset 0 1px 0 rgba(255, 255, 255, 0.35)",
                      transform: selected ? "scale(1.08)" : "none",
                      transition: "transform 420ms var(--ease-spring), box-shadow 260ms ease",
                    }}
                  >
                    {selected ? (
                      <SolarIcon
                        name="check"
                        variant="bold"
                        size={16}
                        className="animate-[lmTick_420ms_var(--ease-spring)_both]"
                      />
                    ) : null}
                  </span>
                  <span aria-hidden="true" className="hidden h-3 w-3 flex-none rounded-full lg:block" style={{ background: hex }} />
                  <span aria-hidden="true" className="hidden truncate lg:inline">
                    {color.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Uzun formda eylem satırı panelin dibine yapışır (kaydetmek için sona kaydırmak gerekmez). Hata ve "internet
          gerekli" notu düğmenin yanında kalsın diye onunla birlikte. */}
      <div className={styles.actions}>
        {submitError ? (
          <p role="alert" className="lm-err mb-[10px] mt-0">
            {submitError}
          </p>
        ) : null}
        {offlineBlocked ? (
          <OnlineRequiredNote
            className="mb-[10px]"
            text={mode === "create" ? "Tekrarlı görev için internet gerekli" : "Kaydetmek için internet gerekli"}
          />
        ) : null}
        <div className="flex gap-[10px]">
          <Button
            variant="tint"
            className="hidden h-[52px] flex-[1_1_auto] rounded-[18px] lg:inline-flex"
            onClick={onCancel}
          >
            Vazgeç
          </Button>
          <Button
            type="submit"
            fullWidth
            loading={submitting}
            disabled={!canSubmit}
            className="lg:w-auto lg:flex-[2_1_auto]"
          >
            {submitting ? "Kaydediliyor" : mode === "create" ? "Ekle" : "Kaydet"}
          </Button>
        </div>
      </div>
    </form>
  );
}

// Başlığın görünür yazımına eşlenmesi gereken hesaplanmış stiller (input UA stilleri kalıtımı keser).
const mirroredStyles = [
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-stretch",
  "font-variant",
  "font-feature-settings",
  "font-variation-settings",
  "font-kerning",
  "letter-spacing",
  "word-spacing",
  "text-transform",
  "text-indent",
];

type TitleFieldProps = {
  value: string;
  /** Başlıktan uygulanan ifadeler: alanda vurgulanır, kayıtta addan çıkar. */
  tokens: QuickToken[];
  /** Düzenleme: uzun ad tek satırda kesilmesin diye 1–3 satıra büyüyen alan (ifade vurgusu yalnız eklemede). */
  multiline: boolean;
  inputRef?: Ref<TitleFieldElement>;
  enterKeyHint: "go" | "done";
  onChange: (value: string) => void;
};

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") ref(value);
  else if (ref) ref.current = value;
}

/**
 * Görev adı alanı. Eklemede tek satır: uygulanan ifadeler alanın arkasındaki görünmez kopyada (`aria-hidden`)
 * işaretlenir: yazı alanın kendisidir, kopya yalnız vurgu zeminini çizer; kayma eşitlenir. İfade yoksa kopya çizilmez.
 * Düzenlemede ad tamamı görünsün diye alan 3 satıra kadar büyür (sonra içinde kayar); ad yine tek satırlık metindir:
 * Enter formu gönderir, yapıştırılan satır sonları (tek satır alandaki gibi) atılır.
 */
function TitleField({ value, tokens, multiline, inputRef, enterKeyHint, onChange }: TitleFieldProps) {
  if (multiline) {
    return <TitleTextarea value={value} inputRef={inputRef} enterKeyHint={enterKeyHint} onChange={onChange} />;
  }
  return <TitleInput value={value} tokens={tokens} inputRef={inputRef} enterKeyHint={enterKeyHint} onChange={onChange} />;
}

function TitleTextarea({ value, inputRef, enterKeyHint, onChange }: Omit<TitleFieldProps, "tokens" | "multiline">) {
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);
  const setField = useCallback(
    (element: HTMLTextAreaElement | null) => {
      fieldRef.current = element;
      assignRef(inputRef, element);
    },
    [inputRef],
  );

  // field-sizing desteklemeyen tarayıcıda yükseklik ölçülür (sınırlar sınıflarda).
  useLayoutEffect(() => {
    if (fieldRef.current) fitTextareaFallback(fieldRef.current);
  }, [value]);

  return (
    <label className="glass-tint lm-field h-auto min-h-[52px] items-start rounded-[16px] lg:min-h-[54px] lg:pr-4">
      <span className="sr-only">Görev adı</span>
      <textarea
        ref={setField}
        rows={1}
        // Tek satırda 52 px (input ile aynı), en çok 3 satır (task-form.module.css); alt dolgu solar, yarım satır görünmez.
        className={cn(
          "lm-in h-auto min-h-[50px] resize-none py-[13px] text-lm-input [field-sizing:content] lg:min-h-[52px] lg:py-[15px]",
          styles.titleMax,
          styles.fadeEnd,
        )}
        autoComplete="off"
        enterKeyHint={enterKeyHint}
        placeholder="Örn. Yarın 9'da dişçi"
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/[\r\n]+/g, ""))}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
    </label>
  );
}

function TitleInput({ value, tokens, inputRef, enterKeyHint, onChange }: Omit<TitleFieldProps, "multiline">) {
  // Alanın ref'i dışarıya (odak için) verilir; kopya için alan kapsayıcıdan bulunur.
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const mirrorRef = useRef<HTMLSpanElement>(null);
  const hasTokens = tokens.length > 0;
  const setField = useCallback((element: HTMLInputElement | null) => assignRef(inputRef, element), [inputRef]);

  const syncScroll = useCallback(() => {
    const input = wrapperRef.current?.querySelector("input");
    const mirror = mirrorRef.current;
    if (input && mirror) mirror.scrollLeft = input.scrollLeft;
  }, []);

  useLayoutEffect(() => {
    const input = wrapperRef.current?.querySelector("input");
    const mirror = mirrorRef.current;
    if (!hasTokens || !input || !mirror) return;
    const computed = getComputedStyle(input);
    for (const property of mirroredStyles) mirror.style.setProperty(property, computed.getPropertyValue(property));
    syncScroll();
  }, [hasTokens, syncScroll, value]);

  const segments: { text: string; mark: boolean }[] = [];
  if (hasTokens) {
    let cursor = 0;
    for (const token of [...tokens].sort((a, b) => a.start - b.start)) {
      if (token.start > cursor) segments.push({ text: value.slice(cursor, token.start), mark: false });
      segments.push({ text: value.slice(token.start, token.end), mark: true });
      cursor = token.end;
    }
    segments.push({ text: value.slice(cursor), mark: false });
  }

  return (
    <label className="glass-tint lm-field h-[52px] rounded-[16px] lg:h-[54px] lg:pr-4">
      <span className="sr-only">Görev adı</span>
      <span ref={wrapperRef} className="relative flex h-full min-w-0 flex-1">
        {hasTokens ? (
          <span
            ref={mirrorRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre text-transparent"
          >
            <span className="flex-none">
              {segments.map((segment, index) =>
                segment.mark ? (
                  <mark
                    key={index}
                    className="rounded-[6px] bg-lm-pri/15 text-transparent [box-shadow:0_0_0_2px_color-mix(in_srgb,var(--pri)_15%,transparent)]"
                  >
                    {segment.text}
                  </mark>
                ) : (
                  <span key={index}>{segment.text}</span>
                ),
              )}
              {" "}
            </span>
          </span>
        ) : null}
        <input
          ref={setField}
          className="lm-in relative"
          type="text"
          autoComplete="off"
          enterKeyHint={enterKeyHint}
          placeholder="Örn. Yarın 9'da dişçi"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onScroll={syncScroll}
          onSelect={syncScroll}
        />
      </span>
    </label>
  );
}

type SummaryChipProps = {
  icon: "calendar" | "clock-circle" | "repeat";
  /** Değer başlıktan geldi: dolu çip, dokununca geri alınır. Değilse dokununca ayrıntılardaki bölüm açılır. */
  applied: boolean;
  label: string;
  name: "Tarih" | "Saat" | "Tekrar";
  onApply: () => void;
  onDismiss: () => void;
};

function SummaryChip({ icon, applied, label, name, onApply, onDismiss }: SummaryChipProps) {
  return (
    // Yükseklik çipin kendi ölçüsü: <1024 36 px (dokunma alanı uzatılmış), ≥1024 44 px.
    <Chip
      selected={applied || undefined}
      aria-label={applied ? `${name}: ${label}, addan alındı. Geri almak için dokun` : `${name}: ${label}. Değiştir`}
      className="gap-[6px] pl-[10px] pr-3"
      onClick={applied ? onDismiss : onApply}
    >
      <SolarIcon name={icon} size={16} className={applied ? undefined : "text-lm-pri-text"} />
      {label}
      {applied ? <SolarIcon name="close" size={14} className="-mr-1 opacity-85" /> : null}
    </Chip>
  );
}

type DateStripProps = {
  value: string;
  todayKey: string;
  onChange: (dateKey: TaskDateKey) => void;
};

// Gün şeridi: mobilde kenardan kenara yatay kaydırma (48px kutular), ≥1024 bir görünümde 7 gün.
// Sonda "Diğer": şerit dışındaki bir gün için tarayıcının tarih seçicisi.
function DateStrip({ value, todayKey, onChange }: DateStripProps) {
  const stripRef = useRef<HTMLDivElement>(null);
  const days = stripDays(value, todayKey);

  // Seçili gün görünür alanda değilse ortalanır (açılışta ve "Diğer" ile şerit dışına çıkınca).
  useLayoutEffect(() => {
    const strip = stripRef.current;
    const tile = strip?.querySelector<HTMLElement>(`[data-date="${value}"]`);
    if (!strip || !tile) return;
    const left = tile.offsetLeft - strip.scrollLeft;
    if (left >= 0 && left + tile.offsetWidth <= strip.clientWidth) return;
    strip.scrollLeft = tile.offsetLeft - (strip.clientWidth - tile.offsetWidth) / 2;
  }, [value]);

  // Fareli masaüstünde dikey tekerlek şeridi yatay kaydırır (uçlara gelince panel kaymaya devam eder).
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const handleWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const max = strip.scrollWidth - strip.clientWidth;
      if (max <= 0) return;
      if ((event.deltaY < 0 && strip.scrollLeft <= 0) || (event.deltaY > 0 && strip.scrollLeft >= max - 1)) return;
      event.preventDefault();
      strip.scrollLeft += event.deltaY;
    };
    strip.addEventListener("wheel", handleWheel, { passive: false });
    return () => strip.removeEventListener("wheel", handleWheel);
  }, []);

  const tileClass =
    "flex h-[58px] w-12 flex-none flex-col items-center justify-center gap-[2px] rounded-[16px] p-0 lg:h-14 lg:w-[calc((100%-36px)/7)] lg:gap-px";

  return (
    <div
      ref={stripRef}
      role="group"
      aria-label="Gün seç"
      className="lm-hscroll relative -mx-[18px] mt-2 flex animate-[lmErr_420ms_var(--ease-premium)_both] gap-[6px] overflow-x-auto px-[18px] pb-1 pt-[2px] lg:mx-0 lg:px-0"
    >
      {days.map((dateKey) => {
        const selected = dateKey === value;
        return (
          <button
            key={dateKey}
            type="button"
            data-date={dateKey}
            aria-pressed={selected}
            aria-label={longDateLabel(dateKey, todayKey)}
            onClick={() => onChange(dateKey)}
            className={cn(
              tileClass,
              "glass-tint lm-press cursor-pointer text-lm-ink transition-colors duration-[260ms] aria-pressed:border-transparent aria-pressed:bg-lm-pri aria-pressed:text-lm-on-pri",
            )}
          >
            <span aria-hidden="true" className="text-lm-caption font-medium opacity-[0.85]">
              {dateKey === todayKey ? "Bugün" : weekdayShort(dateKey)}
            </span>
            <span aria-hidden="true" className="text-lm-headline font-semibold">
              {dayNumber(dateKey)}
            </span>
          </button>
        );
      })}
      <label className={cn(tileClass, "glass-tint relative cursor-pointer text-lm-ink focus-within:border-lm-pri")}>
        <SolarIcon name="calendar" size={18} className="text-lm-pri-text" />
        <span className="text-lm-caption font-medium">Diğer</span>
        <input
          type="date"
          aria-label="Başka bir tarih seç"
          value={isTaskDateKey(value) ? value : ""}
          onChange={(event) => {
            if (isTaskDateKey(event.target.value)) onChange(event.target.value);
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

type TimeStepperProps = {
  label: "Başlangıç" | "Bitiş";
  value: string;
  invalid: boolean;
  describedBy?: string;
  onStep: (delta: number) => void;
  /** Saat seçiciden gelen değer ("HH:MM"; bitiş temizlenince boş). */
  onPick: (time: string) => void;
};

// Saat kutusu: −/+ 15 dk (basılı tutunca tekrarlar); ortadaki değere dokununca tarayıcının saat seçicisi açılır.
// P2: 56px, şeffaf mor ikonlar; P3: yuvarlak çerçeveli butonlar. Boş değer (bitişsiz görev) "Yok" yazar; "+" bitiş
// saati ekler (stepFormTime), "−" pasiftir.
function TimeStepper({ label, value, invalid, describedBy, onStep, onPick }: TimeStepperProps) {
  const empty = !value;
  const minutes = toMinutes(value);
  return (
    <div
      className={cn(
        "glass-tint flex h-14 min-w-0 items-center justify-between rounded-[16px] px-[2px] transition-[border-color] duration-[240ms] lg:h-auto lg:gap-[6px] lg:rounded-[18px] lg:p-[6px]",
        invalid && "border-lm-rose",
      )}
    >
      <StepButton
        label={`${label} saatini 15 dakika geri al`}
        icon="minus"
        disabled={empty || minutes <= 0}
        describedBy={describedBy}
        onStep={() => onStep(-stepMinutes)}
      />
      {/* Görünür değer seçicinin üstünde durur; seçici (saydam) dokunmayı alır. Klavye odağı halkayı burada çizer. */}
      <label className="relative flex min-w-0 flex-1 cursor-pointer flex-col items-center rounded-[12px] py-[2px] lm-hv has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-lm-pri">
        <span aria-live="polite" className="flex min-w-0 flex-col items-center">
          <span className="text-lm-caption font-medium text-lm-ink2">{label}</span>
          <span className={cn("text-lm-headline font-semibold lg:text-lm-title3", empty && "text-lm-ink2")}>
            {empty ? "Yok" : value}
          </span>
        </span>
        <input
          type="time"
          step={60}
          aria-label={`${label} saati`}
          aria-describedby={describedBy}
          value={value}
          onChange={(event) => onPick(event.target.value)}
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
      <StepButton
        label={empty ? `${label} saati ekle` : `${label} saatini 15 dakika ileri al`}
        icon="add"
        disabled={minutes >= lastStepMinute}
        describedBy={describedBy}
        onStep={() => onStep(stepMinutes)}
      />
    </div>
  );
}

type StepButtonProps = {
  label: string;
  icon: "minus" | "add";
  disabled: boolean;
  describedBy?: string;
  onStep: () => void;
};

const repeatDelayMs = 450;
const repeatIntervalMs = 90;

function StepButton({ label, icon, disabled, describedBy, onStep }: StepButtonProps) {
  const timers = useRef<{ delay: number; interval: number }>({ delay: 0, interval: 0 });
  const repeated = useRef(false);

  const stop = useCallback(() => {
    window.clearTimeout(timers.current.delay);
    window.clearInterval(timers.current.interval);
  }, []);

  useEffect(() => stop, [stop]);

  // Basılı tutarken sınıra (00:00 / 23:45) gelinince buton pasifleşir; tekrar orada durur.
  useEffect(() => {
    if (disabled) stop();
  }, [disabled, stop]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || disabled) return;
    repeated.current = false;
    stop();
    timers.current.delay = window.setTimeout(() => {
      repeated.current = true;
      onStep();
      timers.current.interval = window.setInterval(onStep, repeatIntervalMs);
    }, repeatDelayMs);
  };

  // Sınırda native disabled yerine aria-disabled: klavyeyle sınıra gelince odak butonda kalır (disabled olunca odak
  // body'ye düşer, Sheet sonraki Tab'da paneli baştan başlatırdı). Pasifken tıklama ve basılı tutma adım atmaz.
  return (
    <button
      type="button"
      aria-label={label}
      aria-describedby={describedBy}
      aria-disabled={disabled || undefined}
      onPointerDown={handlePointerDown}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => {
        // Basılı tutma zaten adım attıysa bırakınca gelen tıklama ikinci kez saymaz.
        if (repeated.current) {
          repeated.current = false;
          return;
        }
        if (!disabled) onStep();
      }}
      className="lm-ib touch-manipulation select-none border-0 bg-transparent text-lm-pri-text [-webkit-touch-callout:none] lm-hv aria-disabled:cursor-default aria-disabled:opacity-50 lg:border lg:border-solid lg:border-lm-glass-border lg:bg-lm-light lg:text-lm-ink"
    >
      <SolarIcon name={icon} size={18} className="lg:h-4 lg:w-4" />
    </button>
  );
}
