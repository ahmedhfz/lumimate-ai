"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";
import { ProgressCard } from "./ProgressCard";
import type { WeekSummary } from "./progress-model";
import { useEntryReady } from "./use-entry-ready";
import styles from "./progress.module.css";

// "Son 7 gün" kartı (P2/P3 "Haftalık rapor"): tamamlanan görev, tamamlama oranı, en verimli gün ve günlük çubuklar.
export function WeekCard({ week, className }: { week: WeekSummary; className?: string }) {
  const titleId = useId();
  const ready = useEntryReady();

  return (
    <ProgressCard aria-labelledby={titleId} className={cn(styles.week, "lm-rise", styles.rise3, className)}>
      <h2 id={titleId} className="lm-h2">
        Son 7 gün
      </h2>

      <ul className={styles.stats}>
        <li className={cn("glass-tint", styles.stat)}>
          <p className={styles.statValue}>{week.completed}</p>
          <p className={styles.statLabel}>görev</p>
        </li>
        <li className={cn("glass-tint", styles.stat)}>
          {week.completionRate === null ? (
            <>
              <p aria-hidden="true" className={styles.statValue}>
                –
              </p>
              <p className={styles.statLabel}>
                tamamlanma<span className="sr-only">: planlanan görev yok</span>
              </p>
            </>
          ) : (
            <>
              <p className={styles.statValue}>%{week.completionRate}</p>
              <p className={styles.statLabel}>tamamlanma</p>
            </>
          )}
        </li>
        <li className={cn("glass-tint", styles.stat)}>
          <p aria-hidden="true" className={styles.statValue}>
            {week.best ? week.best.short : "–"}
          </p>
          <p className={styles.statLabel}>
            en verimli<span className="sr-only">: {week.best ? week.best.long : "henüz yok"}</span>
          </p>
        </li>
      </ul>

      <ol className={styles.bars} aria-label="Günlere göre tamamlanan görevler">
        {week.days.map((day, index) => (
          <li key={day.date} className={styles.bar}>
            <span aria-hidden="true" className={styles.barValue}>
              {day.completed}
            </span>
            <span aria-hidden="true" className={cn("glass-tint", styles.barTrack)}>
              <span
                className={styles.barFill}
                data-today={day.isToday}
                style={{
                  height: `${ready ? Math.round((day.completed / week.scaleMax) * 100) : 0}%`,
                  transitionDelay: `${index * 60}ms`,
                }}
              />
            </span>
            <span aria-hidden="true" className={styles.barLabel} data-today={day.isToday}>
              {day.short}
            </span>
            <span className="sr-only">
              {day.isToday ? `Bugün, ${day.label}` : day.label}: {day.completed} görev tamamlandı
            </span>
          </li>
        ))}
      </ol>
    </ProgressCard>
  );
}
