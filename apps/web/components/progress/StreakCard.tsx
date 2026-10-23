"use client";

import { useId, useMemo, type Ref } from "react";
import { SolarIcon } from "@/components/icons/solar";
import type { StreakAnalytics } from "@/lib/features/analytics/types";
import { cn } from "@/lib/utils";
import { ProgressCard } from "./ProgressCard";
import { buildStreakDots, streakCopy } from "./progress-model";
import styles from "./progress.module.css";
import flameImage from "./streak-flame.png";

// Seri kartı (P2/P3 "Seri"): alev, seri başlığı, rekor ve son 10 günün çizelgesi.
// Alev prototipin 3D alev görseli (320 px PNG, 46 KB). Eski SVG alev (606 KB, maske ve filtreli gömülü raster) ölçümde
// önbellekten bile 4–12 sn'de çözülüyordu; kart bu sürede alevsiz görünüyordu.
/** Kart analitik gelince takılır; ekran görseli sayfa açılırken önden yükler (preload) ki alev kartla birlikte görünsün. */
export const streakFlameSrc = flameImage.src;

export function StreakCard({
  streak,
  className,
  headingRef,
}: {
  streak: StreakAnalytics;
  className?: string;
  /** Yeniden denemeden sonra odak buraya taşınır (tabIndex -1; Tab sırasına girmez). */
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const titleId = useId();
  const dots = useMemo(() => buildStreakDots(streak.days), [streak.days]);
  const copy = streakCopy(streak.currentStreak, streak.bestStreak, dots);

  return (
    <ProgressCard aria-labelledby={titleId} className={cn(styles.streak, "lm-rise", styles.rise1, className)}>
      <div className={styles.streakHead}>
        <img
          src={streakFlameSrc}
          alt=""
          width={92}
          height={92}
          decoding="async"
          className={styles.flame}
          data-active={copy.active}
        />
        <div className={styles.streakText}>
          <p aria-hidden="true" className={cn("lm-cap", styles.streakCap)}>
            Seri
          </p>
          <h2 id={titleId} ref={headingRef} tabIndex={-1} className={cn(styles.streakTitle, styles.focusTarget)}>
            {copy.title}
          </h2>
          <p className="lm-sub">{copy.detail}</p>
        </div>
      </div>

      <ol className={styles.dots} aria-label="Son 10 gün">
        {dots.map((dot) => (
          <li key={dot.date} className={styles.dot}>
            <span aria-hidden="true" className={styles.dotMark} data-state={dot.state} data-today={dot.isToday}>
              {dot.state === "done" ? <SolarIcon name="check" variant="bold" size={14} /> : null}
            </span>
            <span aria-hidden="true" className={styles.dotLabel} data-today={dot.isToday}>
              {dot.tiny}
            </span>
            <span className="sr-only">{dot.label}</span>
          </li>
        ))}
      </ol>
    </ProgressCard>
  );
}
