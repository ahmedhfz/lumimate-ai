"use client";

import type { Ref } from "react";
import { ISO_WEEKDAYS, isTaskDateKey, type TaskDateKey, type TaskRecurrenceRule } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { Chip } from "@/components/ui/glass";
import {
  monthEndNote,
  recurrenceChoiceOf,
  recurrenceChoiceOptions,
  recurrenceSummary,
  ruleForChoice,
  toggleRecurrenceWeekday,
  weekdayLongLabels,
  weekdayShortLabels,
} from "@/lib/features/tasks/recurrence";
import { cn } from "@/lib/utils";
import { shortDateLabel } from "./task-visuals";

type RecurrenceFieldsProps = {
  idPrefix: string;
  /** Seçili kural; null = tekrarlamaz. */
  rule: TaskRecurrenceRule | null;
  /** "Tekrarlamaz" seçeneği (yeni görevde var, kural düzenlemede yok). */
  allowNone: boolean;
  /** Varsayılanların günü: seçili günler bu günün hafta günüyle, aylık bu günün ayın günüyle başlar. */
  anchorDate: TaskDateKey;
  /** Aylık kuralda gösterilen ayın günü (yeni görevde başlangıç gününden gelir). */
  monthDay: number | null;
  /** Bitiş tarihinin en erken değeri (başlangıç ya da bugün). */
  minEndDate: TaskDateKey;
  todayKey: string;
  /** İlk örnek seçilen günden farklıysa bilgi ("İlk görev: …"). */
  hint?: string | null;
  error?: string | null;
  groupRef?: Ref<HTMLDivElement>;
  onChange: (rule: TaskRecurrenceRule | null) => void;
};

/**
 * Görev formunun "Tekrar" bölümü: tür çipleri (Tekrarlamaz / Her gün / Hafta içi / Seçili günler / Her ay), seçili
 * günlerde yedi gün çipi, aylıkta ayın günü notu ve bitiş (Bitmez / tarih). Telefon önce: her çip 44 px yüksekliğinde,
 * yedi gün çipi 390 px'te tek satıra sığar.
 */
export function RecurrenceFields({
  idPrefix,
  rule,
  allowNone,
  anchorDate,
  monthDay,
  minEndDate,
  todayKey,
  hint,
  error,
  groupRef,
  onChange,
}: RecurrenceFieldsProps) {
  const ids = {
    kind: `${idPrefix}-repeat`,
    days: `${idPrefix}-repeat-days`,
    end: `${idPrefix}-repeat-end`,
    message: `${idPrefix}-repeat-message`,
  };
  const choice = recurrenceChoiceOf(rule);
  const options = allowNone ? recurrenceChoiceOptions : recurrenceChoiceOptions.filter((option) => option.value !== "none");
  const endsOn = rule?.endsOn ?? null;
  const note = rule?.kind === "monthly" ? monthEndNote(monthDay) : null;

  return (
    <>
      <p id={ids.kind} className="lm-cap mt-[14px] lg:mt-4">
        Tekrar
      </p>
      <div
        ref={groupRef}
        role="group"
        aria-labelledby={ids.kind}
        aria-describedby={error || hint ? ids.message : undefined}
        className="mt-2 grid grid-cols-6 gap-2"
      >
        {options.map((option, index) => (
          <Chip
            key={option.value}
            selected={choice === option.value}
            className={cn(
              "h-11 px-1",
              // 5 seçenek: üstte üç, altta iki; 4 seçenek: 2 × 2.
              allowNone && index < 3 ? "col-span-2" : "col-span-3",
            )}
            onClick={() => onChange(ruleForChoice(option.value, rule, anchorDate))}
          >
            {option.label}
          </Chip>
        ))}
      </div>

      {rule?.kind === "weekly" ? (
        <div
          id={ids.days}
          role="group"
          aria-label="Tekrar günleri"
          // 390 px ve üstünde yedi gün tek satırda; daha dar ekranda 4 + 3 satır. Komşu güne yanlış dokunma payı:
          // 390–429'da 6 px (çip ~43–47 px genişlik), 430 ve üstünde 8 px.
          className="mt-2 grid animate-lm-fade grid-cols-4 gap-[6px] min-[390px]:grid-cols-7 min-[430px]:gap-2"
        >
          {ISO_WEEKDAYS.map((day) => (
            <Chip
              key={day}
              selected={rule.weekdays.includes(day)}
              aria-label={weekdayLongLabels[day]}
              className="h-11 px-0"
              onClick={() => onChange(toggleRecurrenceWeekday(rule, day))}
            >
              {weekdayShortLabels[day]}
            </Chip>
          ))}
        </div>
      ) : null}

      {rule?.kind === "monthly" && monthDay ? (
        <p className="lm-cap mt-2 animate-lm-fade px-[4px] text-lm-ink2">
          {recurrenceSummary({ ...rule, monthDay })}
          {note ? ` · ${note}` : ""}
        </p>
      ) : null}

      {rule ? (
        <>
          <p id={ids.end} className="lm-cap mt-[14px] lg:mt-4">
            Bitiş
          </p>
          <div role="group" aria-labelledby={ids.end} className="mt-2 grid grid-cols-2 gap-2">
            <Chip selected={!endsOn} className="h-11" onClick={() => onChange({ ...rule, endsOn: null })}>
              Bitmez
            </Chip>
            <label
              data-selected={endsOn ? "true" : undefined}
              className={cn(
                "lm-chip lm-hv relative h-11 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-lm-pri",
                !endsOn && "glass-tint",
              )}
            >
              <SolarIcon name="calendar" size={16} className={endsOn ? undefined : "text-lm-pri-text"} />
              <span className="truncate">{endsOn ? shortDateLabel(endsOn, todayKey) : "Tarih seç"}</span>
              <input
                type="date"
                aria-label="Bitiş tarihi"
                min={minEndDate}
                value={endsOn ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  // Klavyeyle yıl yazılırken ara değerler geçmişte kalır; yalnız geçerli ve en erken günden sonrası alınır.
                  if (isTaskDateKey(value) && value >= minEndDate) onChange({ ...rule, endsOn: value });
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
        </>
      ) : null}

      {error ? (
        <p id={ids.message} role="alert" className="lm-err lg:mx-[6px]">
          {error}
        </p>
      ) : hint ? (
        <p id={ids.message} className="lm-cap mt-2 px-[4px]">
          {hint}
        </p>
      ) : null}
    </>
  );
}
