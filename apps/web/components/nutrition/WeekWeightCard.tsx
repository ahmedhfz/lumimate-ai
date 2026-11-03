"use client";

import { SolarIcon } from "@/components/icons/solar";
import { Button, ErrorNotice } from "@/components/ui/glass";
import { formatKg, formatSignedKg } from "@/lib/features/nutrition/view-model";
import {
  WEIGHT_TREND_WEEKS,
  formatShortDate,
  formatWeekRangeLong,
  nutritionWeekStart,
  weeklyWeightChart,
  type WeekWeightSummary,
} from "@/lib/features/nutrition/weekly";
import { cn } from "@/lib/utils";
import { WEIGHT_TONE_CLASS } from "./meal-visuals";
import styles from "./nutrition.module.css";

type WeekWeightCardProps = {
  /** Kilo kayıtları okunamadıysa null: kart hatayı "Tekrar dene" ile gösterir. */
  summary: WeekWeightSummary | null;
  isCurrentWeek: boolean;
  todayKey: string;
  onAddWeight: () => void;
  onRetry: () => void;
  retrying: boolean;
};

const slotLeft = (index: number) => `${((index + 0.5) / WEIGHT_TREND_WEEKS) * 100}%`;

// Son 12 haftanın haftalık ortalama kilosu: çizgi yalnız ardışık kayıtlı haftaları birleştirir, kayıtsız hafta nokta
// almaz (ara değer yok) ve taban çizgisinde boş yuva olarak kalır. Seçili hafta açık bir bantla ve halkalı büyük
// noktayla (renk dışında boyutla) ayrılır. Grafik dekoratiftir; metin karşılığı ekran okuyucuya liste olarak verilir.
function WeightTrendChart({ summary, todayKey }: { summary: WeekWeightSummary; todayKey: string }) {
  const { weeks, selectedIndex } = summary;
  const { points, segments } = weeklyWeightChart(weeks);
  const lastStart = weeks[weeks.length - 1].weekStart;
  const lastLabel = lastStart === nutritionWeekStart(todayKey) ? "Bu hafta" : formatShortDate(lastStart);

  return (
    <div className="mt-4 md:mt-auto md:pt-5">
      <div aria-hidden="true" className={styles.wtChart}>
        <span className={styles.wtBand} style={{ left: `${(selectedIndex / WEIGHT_TREND_WEEKS) * 100}%`, width: `${100 / WEIGHT_TREND_WEEKS}%` }} />
        <span className={styles.wtBase} />
        {weeks.map((week, index) => (
          <span key={week.weekStart} className={styles.wtSlot} style={{ left: slotLeft(index) }} />
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          {segments.map((segment) => (
            <polyline
              key={segment[0].index}
              points={segment.map((point) => `${point.x},${point.y}`).join(" ")}
              fill="none"
              stroke="var(--pri)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {points.map((point) => (
          <span
            key={point.index}
            className={cn(styles.wtDot, point.index === selectedIndex && styles.wtDotSelected)}
            style={{ left: `${point.x}%`, top: `${point.y}%` }}
          />
        ))}
      </div>
      <div aria-hidden="true" className="lm-mut mt-2 flex justify-between gap-3 text-lm-caption font-medium">
        <span>{formatShortDate(weeks[0].weekStart)}</span>
        <span>{lastLabel}</span>
      </div>
      <ul aria-label="Son 12 haftanın ortalama kilosu" className="sr-only">
        {weeks.map((week, index) => (
          <li key={week.weekStart}>
            {`${formatWeekRangeLong(week.weekStart, todayKey)}: ${week.averageKg === null ? "kayıt yok" : `${formatKg(week.averageKg)} kg`}${
              index === selectedIndex ? ", seçili hafta" : ""
            }`}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Haftalık ortalama kilo ve kaç kayıttan hesaplandığı, önceki haftaya göre fark (rengi hedefe göre, weightDiffTone)
// ve 12 haftalık eğilim. Bu hafta kayıt yoksa "Kilo ekle" (bugüne yazar; geçmiş güne gün görünümünden eklenir).
export function WeekWeightCard({ summary, isCurrentWeek, todayKey, onAddWeight, onRetry, retrying }: WeekWeightCardProps) {
  const selected = summary?.selected ?? null;
  const hasTrend = summary ? summary.weeks.some((week) => week.averageKg !== null) : false;
  const diff = summary?.diffKg ?? null;
  const diffText =
    diff === null ? "Önceki haftada kayıt yok" : diff === 0 ? "Önceki haftayla aynı" : `${formatSignedKg(diff)} kg, önceki haftaya göre`;

  return (
    <section
      aria-labelledby="nutrition-week-weight-title"
      className="glass-card lm-rise flex min-w-0 flex-col rounded-[30px] p-d-20 md:p-d-22"
      style={{ animationDelay: "120ms" }}
    >
      <div className="flex min-h-11 items-center">
        <h2 id="nutrition-week-weight-title" className="lm-h2">
          Kilo
        </h2>
      </div>

      {!summary ? (
        <ErrorNotice compact surface="none" title="Kilo kayıtları alınamadı." onRetry={onRetry} retrying={retrying} className="mt-1" />
      ) : selected && selected.averageKg !== null ? (
        <>
          <dl className="mt-1 flex flex-col-reverse">
            <dt className="lm-mut text-lm-footnote font-medium">{`Haftalık ortalama · ${selected.count} kayıttan`}</dt>
            <dd className="text-lm-title1 font-semibold">
              {formatKg(selected.averageKg)} <span className="lm-mut text-lm-footnote font-medium">kg</span>
            </dd>
          </dl>
          <p className={cn("mt-2 text-lm-footnote font-medium", diff === null ? "text-lm-ink2" : WEIGHT_TONE_CLASS[summary.tone])}>{diffText}</p>
        </>
      ) : (
        <div className="mt-1 flex flex-col items-start gap-4">
          <p className="lm-mut text-lm-body">{isCurrentWeek ? "Bu hafta henüz kilo kaydı yok." : "Bu tarihlerde kilo kaydı yok."}</p>
          {isCurrentWeek ? (
            <Button variant="tint" onClick={onAddWeight} className="gap-[6px] pl-[12px] pr-[16px] text-lm-pri-text">
              <SolarIcon name="add-circle" size={18} />
              Kilo ekle
            </Button>
          ) : null}
        </div>
      )}

      {summary && hasTrend ? <WeightTrendChart summary={summary} todayKey={todayKey} /> : null}
    </section>
  );
}
