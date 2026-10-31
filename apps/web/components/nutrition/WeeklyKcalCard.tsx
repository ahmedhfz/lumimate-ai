"use client";

import type { NutritionWeekDay } from "@lumimate/shared";
import { Button } from "@/components/ui/glass";
import { formatDateKey, formatWeekdayKey } from "@/lib/features/nutrition/labels";
import { buildWeeklyBars, formatInteger } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import styles from "./nutrition.module.css";
import { useAfterFirstFrame } from "./use-first-frame";

type WeeklyKcalCardProps = {
  week: NutritionWeekDay[] | null;
  kcalTarget: number;
  todayKey: string;
  /** Ekranda seçili gün: penceredeyse vurgu ona gider (pencere bugüne göre kalır). */
  selectedKey: string;
  onRetry: () => void;
};

const barFill = {
  highlighted: "linear-gradient(180deg, #4E8DF7, #6D4AFF)",
  over: "linear-gradient(180deg, #FAB552, #F6A23A)",
  normal: "linear-gradient(180deg, rgba(134, 112, 255, 0.85), rgba(90, 49, 230, 0.85))",
};

// Son 7 günün kalorisi (İlerleme'deki "Son 7 gün" kartının dili: üç özet kutusu ve değerli çubuklar). Seçili gün
// (varsayılan bugün) mavi-mor ve kalın; geçmiş gün seçiliyken bugünün gün adının altında nokta kalır. Hedefi aşan gün
// turuncu. Ortalama yalnız kayıt girilen günlerden. Hiç kayıt yoksa özet kutuları yerine tek satır; kayıtsız günün
// çubuğunda değer yazılmaz. ≥768'de özet solda, çubuklar sağda.
export function WeeklyKcalCard({ week, kcalTarget, todayKey, selectedKey, onRetry }: WeeklyKcalCardProps) {
  const ready = useAfterFirstFrame();

  const result = week ? buildWeeklyBars(week, kcalTarget, todayKey, selectedKey) : null;
  const stats =
    result && result.average !== null
      ? [
          { label: "Ortalama", value: formatInteger(result.average), unit: " kcal" },
          { label: "Kayıtlı gün", value: `${result.loggedDays}/${result.bars.length}`, unit: "" },
          { label: "Hedef üstü", value: `${result.overDays} gün`, unit: "" },
        ]
      : [];

  return (
    <section
      aria-labelledby="nutrition-week-title"
      className={cn("glass-card lm-rise rounded-[30px] p-d-20 md:p-d-22", styles.weekCard)}
      style={{ animationDelay: "360ms" }}
    >
      <div className={styles.weekSummary}>
        <h2 id="nutrition-week-title" className="lm-h2">
          Son 7 gün
        </h2>

        {stats.length > 0 ? (
          <dl className={cn("mt-3 grid grid-cols-3 gap-2", styles.weekStats)}>
            {stats.map((stat) => (
              <div key={stat.label} className="glass-tint flex min-w-0 flex-col-reverse justify-end rounded-[16px] px-[10px] py-[10px] min-[400px]:px-3">
                <dt className="lm-mut text-lm-caption font-medium">{stat.label}</dt>
                <dd className="whitespace-nowrap text-lm-title3 font-semibold">
                  {stat.value}
                  {stat.unit ? <span className="sr-only">{stat.unit}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
        ) : result ? (
          <p className="lm-mut mt-1 text-lm-footnote">Henüz kayıt yok</p>
        ) : null}
      </div>

      {result ? (
        <div className={styles.weekChart}>
          <ul className={styles.weekBars}>
            {result.bars.map((bar) => (
              <li key={bar.day} className={styles.weekCol}>
                <span className="sr-only">
                  {`${formatDateKey(bar.day)}: ${bar.logged ? `${formatInteger(bar.kcal)} kcal` : "kayıt yok"}${bar.over ? ", hedefin üstünde" : ""}${
                    bar.isSelected && !bar.isToday ? ", seçili gün" : bar.isToday && !bar.isSelected ? ", bugün" : ""
                  }`}
                </span>
                <span aria-hidden="true" className={cn(styles.weekValue, bar.highlighted ? "text-lm-ink" : "text-lm-ink2")}>
                  {bar.logged ? formatInteger(bar.kcal) : null}
                </span>
                <span aria-hidden="true" className={cn("glass-tint", styles.weekPill)}>
                  <span
                    className={styles.weekFill}
                    style={{
                      height: `${ready ? bar.heightPct : 0}%`,
                      background: bar.over ? barFill.over : bar.highlighted ? barFill.highlighted : barFill.normal,
                    }}
                  />
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    styles.weekDay,
                    bar.highlighted ? "font-semibold text-lm-ink" : "font-medium text-lm-ink2",
                    bar.isToday && !bar.highlighted && styles.weekToday,
                  )}
                >
                  {formatWeekdayKey(bar.day)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 md:mt-0 md:self-center">
          <p className="lm-mut text-lm-body">Haftalık özet yüklenemedi.</p>
          <Button variant="tint" onClick={onRetry}>
            Tekrar dene
          </Button>
        </div>
      )}
    </section>
  );
}
