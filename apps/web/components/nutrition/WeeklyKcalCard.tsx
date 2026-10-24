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
  onRetry: () => void;
};

const barFill = {
  today: "linear-gradient(180deg, #4E8DF7, #6D4AFF)",
  over: "linear-gradient(180deg, #FAB552, #F6A23A)",
  normal: "linear-gradient(180deg, rgba(134, 112, 255, 0.85), rgba(90, 49, 230, 0.85))",
};

// Son 7 günün kalorisi (İlerleme'deki "Son 7 gün" kartının dili: üç özet kutusu ve değerli çubuklar). Bugün mavi-mor,
// hedefi aşan gün turuncu. Ortalama yalnız kayıt girilen günlerden. ≥768'de özet solda, çubuklar sağda.
export function WeeklyKcalCard({ week, kcalTarget, todayKey, onRetry }: WeeklyKcalCardProps) {
  const ready = useAfterFirstFrame();

  const result = week ? buildWeeklyBars(week, kcalTarget, todayKey) : null;
  const stats = result
    ? [
        { label: "ort. kcal", value: result.average === null ? "–" : formatInteger(result.average) },
        { label: "kayıtlı gün", value: `${result.loggedDays}/${result.bars.length}` },
        { label: "hedef üstü", value: `${result.overDays} gün` },
      ]
    : [];

  return (
    <section
      aria-labelledby="nutrition-week-title"
      className={cn("glass-card lm-rise rounded-[30px] p-d-20 md:p-d-22", styles.weekCard)}
      style={{ animationDelay: "360ms" }}
    >
      <div className={styles.weekSummary}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 md:flex-col md:items-start">
          <h2 id="nutrition-week-title" className="lm-h2">
            Son 7 gün
          </h2>
          <p className="lm-mut text-[13px] font-semibold">{`Hedef ${formatInteger(kcalTarget)} kcal`}</p>
        </div>

        {result ? (
          <dl className={cn("mt-3 grid grid-cols-3 gap-2", styles.weekStats)}>
            {stats.map((stat) => (
              <div key={stat.label} className="glass-tint flex min-w-0 flex-col-reverse justify-end rounded-[16px] px-[10px] py-[10px] min-[400px]:px-3">
                <dt className="lm-mut text-[12px] font-semibold leading-4">{stat.label}</dt>
                <dd className="whitespace-nowrap text-[20px] font-[650] leading-[26px] tracking-[-0.02em]">{stat.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>

      {result ? (
        <div className={styles.weekChart}>
          <ul className={styles.weekBars}>
            {result.bars.map((bar) => (
              <li key={bar.day} className={styles.weekCol}>
                <span className="sr-only">
                  {`${formatDateKey(bar.day)}: ${bar.logged ? `${formatInteger(bar.kcal)} kcal` : "kayıt yok"}${bar.over ? ", hedefin üstünde" : ""}`}
                </span>
                <span aria-hidden="true" className={cn(styles.weekValue, bar.isToday ? "text-lm-ink" : "text-lm-ink2")}>
                  {bar.logged ? formatInteger(bar.kcal) : "–"}
                </span>
                <span aria-hidden="true" className={cn("glass-tint", styles.weekPill)}>
                  <span
                    className={styles.weekFill}
                    style={{
                      height: `${ready ? bar.heightPct : 0}%`,
                      background: bar.over ? barFill.over : bar.isToday ? barFill.today : barFill.normal,
                    }}
                  />
                </span>
                <span
                  aria-hidden="true"
                  className={cn(styles.weekDay, bar.isToday ? "font-bold text-lm-ink" : "font-semibold text-lm-ink2")}
                >
                  {formatWeekdayKey(bar.day)}
                </span>
              </li>
            ))}
          </ul>
          {result.overDays > 0 ? (
            <p className="lm-mut mt-3 text-[12px] font-medium leading-4">Hedefi aşan günler turuncu.</p>
          ) : null}
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 md:mt-0 md:self-center">
          <p className="lm-mut text-[14px] font-medium">Haftalık özet yüklenemedi.</p>
          <Button variant="tint" onClick={onRetry}>
            Tekrar dene
          </Button>
        </div>
      )}
    </section>
  );
}
