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
import { addDaysToDateKey, isTaskDateKey, type TaskDateKey } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { Button, Chip } from "@/components/ui/glass";
import { categoryDefaultColor, categoryOptions, priorityOptions, taskColorOptions } from "@/lib/features/tasks/constants";
import type { TaskFormValues } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";
import {
  dayNumber,
  lastStepMinute,
  longDateLabel,
  shortDateLabel,
  stepFormTime,
  taskColorHex,
  toMinutes,
  weekdayShort,
} from "./task-visuals";

// Görev ekle / düzenle formu (prototip P2 "add" sheet, P3 görev paneli). Panel kabuğu (Sheet) dışarıdadır;
// bu gövde hem TaskFormModal'da hem TaskDetailSheet'in düzenleme görünümünde kullanılır.
// <1024 mobil düzen (P2), ≥1024 web düzeni (P3): lg: sınıflarıyla aynı DOM.

const stripLength = 28;
const stepMinutes = 15;

type DateMode = "today" | "tomorrow" | "pick";

export type TaskFormBodyProps = {
  mode: "create" | "edit";
  initialValues: TaskFormValues;
  todayKey: string;
  /** Hata durumunda fırlatmalı; mesajı form gösterir. */
  onSubmit: (values: TaskFormValues) => void | Promise<void>;
  onCancel: () => void;
  titleInputRef?: Ref<HTMLInputElement>;
};

function submitErrorMessage(error: unknown) {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return "Görev kaydedilemedi.";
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

export function TaskFormBody({ mode, initialValues, todayKey, onSubmit, onCancel, titleInputRef }: TaskFormBodyProps) {
  const tomorrowKey = isTaskDateKey(todayKey) ? addDaysToDateKey(todayKey, 1) : todayKey;
  const [values, setValues] = useState<TaskFormValues>(initialValues);
  const [pickOpen, setPickOpen] = useState(
    () => initialValues.dueDate !== todayKey && initialValues.dueDate !== tomorrowKey,
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const idPrefix = useId();
  const ids = {
    date: `${idPrefix}-date`,
    time: `${idPrefix}-time`,
    timeError: `${idPrefix}-time-error`,
    category: `${idPrefix}-category`,
    priority: `${idPrefix}-priority`,
    color: `${idPrefix}-color`,
  };

  // Bitiş boşsa (bitişsiz görev) hata yok: kayıt bitişsiz kalır.
  const timeError = Boolean(values.startTime && values.endTime && toMinutes(values.endTime) < toMinutes(values.startTime));
  const canSubmit = values.title.trim().length > 0 && !timeError && isTaskDateKey(values.dueDate);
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

  const update = <K extends keyof TaskFormValues>(key: K, value: TaskFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const stepTime = (key: "startTime" | "endTime", delta: number) => {
    setValues((current) => stepFormTime(current, key, delta));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !canSubmit) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      await onSubmit({ ...values, title: values.title.trim(), description: values.description.trim() });
    } catch (error) {
      setSubmitError(submitErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col lg:mt-[2px]">
      <label className="glass-tint lm-field h-[52px] rounded-[16px] lg:h-[54px] lg:pr-4">
        <span className="sr-only">Görev adı</span>
        <input
          ref={titleInputRef}
          className="lm-in"
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          placeholder="Örn. Dişçiyi ara"
          value={values.title}
          onChange={(event) => update("title", event.target.value)}
        />
      </label>
      <label className="glass-tint lm-field mt-2 h-auto min-h-[52px] items-start rounded-[16px] lg:min-h-[54px] lg:pr-4">
        <span className="sr-only">Açıklama</span>
        <SolarIcon name="document-text" size={18} className="mt-[16px] lg:hidden" />
        <textarea
          rows={1}
          className="lm-in h-auto max-h-[152px] min-h-[50px] resize-none py-[13px] text-lm-input [field-sizing:content] lg:min-h-[72px] lg:py-3"
          placeholder="Açıklama (opsiyonel)"
          value={values.description}
          onChange={(event) => update("description", event.target.value)}
        />
      </label>

      <p id={ids.date} className="lm-cap mt-[14px] lg:mt-4">
        Tarih
      </p>
      <div role="group" aria-labelledby={ids.date} className="mt-2 grid grid-cols-3 gap-2 lg:gap-[6px]">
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
        <DateStrip
          value={values.dueDate}
          todayKey={todayKey}
          onChange={(dateKey) => update("dueDate", dateKey)}
        />
      ) : null}

      <p id={ids.time} className="lm-cap mt-[14px] lg:mt-4">
        Saat
      </p>
      <div role="group" aria-labelledby={ids.time} className="mt-2 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
        <TimeStepper
          label="Başlangıç"
          value={values.startTime}
          invalid={timeError}
          describedBy={timeError ? ids.timeError : undefined}
          onStep={(delta) => stepTime("startTime", delta)}
        />
        <TimeStepper
          label="Bitiş"
          value={values.endTime}
          invalid={timeError}
          describedBy={timeError ? ids.timeError : undefined}
          onStep={(delta) => stepTime("endTime", delta)}
        />
      </div>
      {timeError ? (
        <p id={ids.timeError} role="alert" className="lm-err lg:mx-[6px]">
          Bitiş saati başlangıç saatinden önce olamaz.
        </p>
      ) : null}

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
      <div role="group" aria-labelledby={ids.priority} className="mt-2 grid grid-cols-4 gap-[6px]">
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

      {submitError ? (
        <p role="alert" className="lm-err mt-[14px]">
          {submitError}
        </p>
      ) : null}
      <div className="mt-[18px] flex gap-[10px] lg:mt-5">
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
          {submitting ? "Kaydediliyor" : mode === "edit" ? "Kaydet" : "Görevi ekle"}
        </Button>
      </div>
    </form>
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
};

// Saat kutusu: −/+ 15 dk (basılı tutunca tekrarlar). P2: 56px, şeffaf mor ikonlar; P3: yuvarlak çerçeveli butonlar.
// Boş değer (bitişsiz görev) "Yok" yazar; "+" bitiş saati ekler (stepFormTime), "−" pasiftir.
function TimeStepper({ label, value, invalid, describedBy, onStep }: TimeStepperProps) {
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
      <span aria-live="polite" className="flex min-w-0 flex-col items-center">
        <span className="text-lm-caption font-medium text-lm-ink2">{label}</span>
        <span className={cn("text-lm-headline font-semibold lg:text-lm-title3", empty && "text-lm-ink2")}>
          {empty ? "Yok" : value}
        </span>
      </span>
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
