"use client";

import type { CSSProperties } from "react";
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

// Son 7 günün kalorisi: çizgiyle ayrılmış üç özet (ortalama, kayıtlı gün, hedef üstü) ve değerli, sıvı dolu cam tüpler. Seçili
// gün (varsayılan bugün) dolu mor ve kalın yazılı, diğer günler soluk; geçmiş gün seçiliyken bugünün gün adının altında
// nokta kalır. Hedefi aşan gün turuncu; hedef ince kesik çizgidir. Ortalama yalnız kayıt girilen günlerden. Hiç kayıt
// yoksa özet yerine tek satır; kayıtsız günün çubuğu yerine taban çizgisinde kısa iz durur, değer yazılmaz. ≥768'de
// özet solda, çubuklar sağda. 360 px altında yedi değer yan yana sığsın diye kartın yan dolgusu daralır.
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
  // Hedef çizgisinin yeri çubuklarla aynı ölçekten: kayıtlı bir günün yüksekliği / kalorisi ölçeği verir.
  const scaleBar = result?.bars.find((bar) => bar.logged && bar.kcal > 0 && bar.heightPct > 4 && bar.heightPct < 100);
  const targetRatio = scaleBar && kcalTarget > 0 ? Math.min(1, (kcalTarget * scaleBar.heightPct) / scaleBar.kcal / 100) : null;
  const chartVars = (targetRatio === null ? {} : { "--chart-target": targetRatio }) as CSSProperties;

  return (
    <section
      aria-labelledby="nutrition-week-title"
      className={cn("glass-card lm-rise rounded-[24px] p-d-20 max-[359px]:px-[14px] md:p-d-22", styles.weekCard)}
      style={{ animationDelay: "360ms" }}
    >
      <div className={styles.weekSummary}>
        <h2 id="nutrition-week-title" className="lm-h2">
          Son 7 gün
        </h2>

        {stats.length > 0 ? (
          <dl className={styles.weekStats}>
            {stats.map((stat) => (
              <div key={stat.label} className={styles.weekStat}>
                <dt className="lm-mut text-lm-caption font-medium">{stat.label}</dt>
                <dd className="m-0 whitespace-nowrap text-lm-title3 font-semibold">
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
          <div className={styles.chart} style={chartVars}>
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
                  <span aria-hidden="true" className={styles.barTrack}>
                    {bar.logged ? (
                      <span
                        className={cn(styles.bar, bar.over ? styles.barOver : bar.highlighted && styles.barNow)}
                        style={{ height: `${ready ? bar.heightPct : 0}%` }}
                      />
                    ) : (
                      <span className={cn(styles.bar, styles.barEmpty)} />
                    )}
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
            {targetRatio !== null ? <span aria-hidden="true" className={styles.chartTarget} /> : null}
          </div>
          {/* Günlük hedefin rakamı sayfa başlığında yazar; burada yalnız kesik çizginin ne olduğu söylenir. */}
          {targetRatio !== null ? (
            <p aria-hidden="true" className="lm-mut mt-3 flex items-center gap-2 text-lm-caption font-medium">
              <span className={styles.chartTargetKey} />
              Hedef
            </p>
          ) : null}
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
