"use client";

import { useId } from "react";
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
import { useAfterFirstFrame } from "./use-first-frame";

type WeekWeightCardProps = {
  /** Kilo kayıtları okunamadıysa null: kart hatayı "Tekrar dene" ile gösterir. */
  summary: WeekWeightSummary | null;
  isCurrentWeek: boolean;
  todayKey: string;
  onAddWeight: () => void;
  /** Kartın kendisine dokununca: kilo geçmişi paneli. */
  onOpenHistory: () => void;
  onRetry: () => void;
  retrying: boolean;
};

// Bir haftanın tekne içindeki yarı genişliği (viewBox 0–100): sıvı, kayıtlı haftanın yuvasını uçtan uca doldurur.
const HALF_SLOT = 100 / WEIGHT_TREND_WEEKS / 2;

type TankPoint = { index: number; x: number; y: number };

/** Ardışık kayıtlı haftalar tek sıvı kütlesidir; kayıtsız hafta kütleyi böler (ara değer uydurulmaz). */
function liquidRuns(points: readonly TankPoint[]) {
  const runs: TankPoint[][] = [];
  for (const point of points) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1].index === point.index - 1) run.push(point);
    else runs.push([point]);
  }
  return runs;
}

/** Sıvının yüzeyi: ilk ve son haftada yuvanın kenarına kadar düz uzar, arada haftadan haftaya eğimlidir. */
function surfacePoints(run: readonly TankPoint[]) {
  const first = run[0];
  const last = run[run.length - 1];
  return [`${first.x - HALF_SLOT},${first.y}`, ...run.map((point) => `${point.x},${point.y}`), `${last.x + HALF_SLOT},${last.y}`];
}

// Son 12 haftanın haftalık ortalama kilosu, "cam kap + sıvı" diliyle: geniş bir cam teknede sıvının yüzeyi kiloyu izler
// (kilo düştükçe seviye iner). Kayıtsız haftada sıvı yoktur, nokta da almaz. Seçili hafta sıvının üstünde yüzen beyaz
// inciyle (renk dışında boyutla) ayrılır. Grafik dekoratiftir; metin karşılığı ekran okuyucuya liste olarak verilir.
function WeightTrendChart({ summary, todayKey }: { summary: WeekWeightSummary; todayKey: string }) {
  const gradientId = useId().replace(/:/g, "");
  const ready = useAfterFirstFrame();
  const { weeks, selectedIndex } = summary;
  const { points } = weeklyWeightChart(weeks);
  const runs = liquidRuns(points);
  const lastStart = weeks[weeks.length - 1].weekStart;
  const lastLabel = lastStart === nutritionWeekStart(todayKey) ? "Bu hafta" : formatShortDate(lastStart);

  return (
    <div className="mt-4 md:mt-auto md:pt-5">
      <div aria-hidden="true" className={cn("lm-vessel", styles.wtTank, ready && styles.wtReady)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={styles.wtLiquid}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#d3caff" />
              <stop offset="1" stopColor="#a898ff" />
            </linearGradient>
          </defs>
          {runs.map((run) => {
            const surface = surfacePoints(run);
            const left = run[0].x - HALF_SLOT;
            const right = run[run.length - 1].x + HALF_SLOT;
            return (
              <g key={run[0].index}>
                <polygon points={[`${left},100`, ...surface, `${right},100`].join(" ")} fill={`url(#${gradientId})`} />
                <polyline
                  points={surface.join(" ")}
                  fill="none"
                  stroke="var(--pri)"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}
        </svg>
        <span className={styles.wtDots}>
          {points.map((point) => (
            <span
              key={point.index}
              className={cn(styles.wtDot, point.index === selectedIndex && styles.wtDotSelected)}
              style={{ left: `${point.x}%`, top: `${point.y}%` }}
            />
          ))}
        </span>
        <span className={styles.wtShine} />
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
// Kilo kayıtları okunduysa kartın tamamı kilo geçmişini açar (gerilmiş düğme; başlıktaki ok bunu gösterir).
export function WeekWeightCard({ summary, isCurrentWeek, todayKey, onAddWeight, onOpenHistory, onRetry, retrying }: WeekWeightCardProps) {
  const selected = summary?.selected ?? null;
  const hasTrend = summary ? summary.weeks.some((week) => week.averageKg !== null) : false;
  const diff = summary?.diffKg ?? null;
  const diffText =
    diff === null ? "Önceki haftada kayıt yok" : diff === 0 ? "Önceki haftayla aynı" : `${formatSignedKg(diff)} kg, önceki haftaya göre`;

  return (
    <section
      aria-labelledby="nutrition-week-weight-title"
      className="glass-card lm-rise relative flex min-w-0 flex-col rounded-[24px] p-d-20 md:p-d-22"
      style={{ animationDelay: "120ms" }}
    >
      {summary ? <button type="button" onClick={onOpenHistory} aria-label="Kilo geçmişini aç" className={styles.cardLink} /> : null}
      <div className="flex min-h-11 items-center">
        <h2 id="nutrition-week-weight-title" className="lm-h2 flex items-center gap-[2px]">
          Kilo
          {summary ? <SolarIcon name="alt-arrow-right" size={18} className="text-lm-ink3" /> : null}
        </h2>
      </div>

      {!summary ? (
        <ErrorNotice compact surface="none" title="Kilo kayıtları alınamadı." onRetry={onRetry} retrying={retrying} className="mt-1" />
      ) : selected && selected.averageKg !== null ? (
        <>
          <dl className="m-0 mt-1 flex flex-col-reverse">
            <dt className="lm-mut text-lm-footnote font-medium">{`Haftalık ortalama · ${selected.count} kayıttan`}</dt>
            <dd className="lm-num m-0 text-lm-title1">
              {formatKg(selected.averageKg)} <span className="lm-mut text-lm-footnote font-medium">kg</span>
            </dd>
          </dl>
          <p className={cn("mt-2 text-lm-footnote font-medium", diff === null ? "text-lm-ink2" : WEIGHT_TONE_CLASS[summary.tone])}>{diffText}</p>
        </>
      ) : (
        <div className="mt-1 flex flex-col items-start gap-4">
          <p className="lm-mut text-lm-body">{isCurrentWeek ? "Bu hafta henüz kilo kaydı yok." : "Bu tarihlerde kilo kaydı yok."}</p>
          {isCurrentWeek ? (
            <Button variant="tint" onClick={onAddWeight} className="relative z-[2] gap-[6px] pl-[12px] pr-[16px] text-lm-pri-text">
              <SolarIcon name="add" size={16} />
              Kilo ekle
            </Button>
          ) : null}
        </div>
      )}

      {summary && hasTrend ? <WeightTrendChart summary={summary} todayKey={todayKey} /> : null}
    </section>
  );
}
