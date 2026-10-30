"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { weekdayShort } from "@/components/tasks/task-visuals";
import { cn } from "@/lib/utils";
import { weekdayLong, type PlanDay } from "./plan-dates";
import styles from "./plan.module.css";

// Çubuk yüksekliği günde 7 göreve kadar orantılı (prototip: min(v, 7) / 7).
const FULL_AT = 7;

type PlanWeekLoadProps = {
  /** Yüklü hafta (sayfa kartı yalnız haftada görev varken gösterir). */
  days: PlanDay[];
  selectedKey: string;
  todayKey: string;
  /** "Bu hafta" (bugünün haftası) ya da "Seçili hafta". */
  title: string;
  style?: CSSProperties;
};

// "Bu hafta" kartı: günlere göre planlı görev sayısı. Bugünün çubuğu koyu, diğerleri açık degrade; ≥768'de sayı
// çubuğun üstünde (görevsiz günde boş) ve seçili günün adı vurgulu (P3). Çubuklar ilk açılışta 0'dan yükselir.
export function PlanWeekLoad({ days, selectedKey, todayKey, title, style }: PlanWeekLoadProps) {
  const [grown, setGrown] = useState(false);
  const total = days.reduce((sum, day) => sum + (day.tasks?.length ?? 0), 0);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setGrown(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <section aria-labelledby="plan-load-title" className={cn("glass-card lm-rise", styles.load)} style={style}>
      <div className={styles.loadHead}>
        <h2 id="plan-load-title" className="lm-h2">
          {title}
        </h2>
        <span className={styles.loadTotal}>{`${total} görev`}</span>
      </div>
      <ul aria-label="Günlere göre görev sayısı" className={styles.loadGrid}>
        {days.map((day, index) => {
          const count = day.tasks?.length ?? 0;
          const height = grown ? Math.round((Math.min(FULL_AT, count) / FULL_AT) * 100) : 0;
          return (
            <li key={day.key} className={styles.loadCol}>
              <span className="sr-only">
                {weekdayLong(day.key)}: {count ? `${count} görev` : "görev yok"}
              </span>
              <span aria-hidden="true" className={styles.loadValue}>
                {count > 0 ? count : null}
              </span>
              <span aria-hidden="true" className={cn("glass-tint", styles.bar)}>
                <span
                  className={cn(styles.fill, day.key === todayKey && styles.isToday)}
                  style={{ height: `${height}%`, transitionDelay: `${index * 50}ms` }}
                />
              </span>
              <span aria-hidden="true" className={cn(styles.loadWd, day.key === selectedKey && styles.isSelected)}>
                {weekdayShort(day.key)}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
