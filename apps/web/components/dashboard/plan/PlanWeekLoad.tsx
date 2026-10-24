"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { weekdayShort } from "@/components/tasks/task-visuals";
import { cn } from "@/lib/utils";
import { weekdayLong, type PlanDay } from "./plan-dates";
import styles from "./plan.module.css";

// Çubuk yüksekliği günde 7 göreve kadar orantılı (prototip: min(v, 7) / 7).
const FULL_AT = 7;

type PlanWeekLoadProps = {
  days: PlanDay[];
  selectedKey: string;
  todayKey: string;
  /** "Bu hafta" (bugünün haftası) ya da "Seçili hafta". */
  title: string;
  /** Veri yüklenemedi: sayılar yerine kısa çizgi. */
  unavailable?: boolean;
  style?: CSSProperties;
};

// "Bu hafta" kartı: günlere göre planlı görev sayısı. Bugünün çubuğu koyu, diğerleri açık degrade; ≥768'de sayı
// çubuğun üstünde ve seçili günün adı vurgulu (P3). Çubuklar ilk açılışta 0'dan yükselir.
export function PlanWeekLoad({ days, selectedKey, todayKey, title, unavailable = false, style }: PlanWeekLoadProps) {
  const [grown, setGrown] = useState(false);
  const known = days.every((day) => day.tasks !== null);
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
        <span className={styles.loadTotal}>{known ? (total ? `${total} görev planlı` : "Planlı görev yok") : unavailable ? "Yüklenemedi" : "Yükleniyor"}</span>
      </div>
      <ul aria-label="Günlere göre görev sayısı" className={styles.loadGrid}>
        {days.map((day, index) => {
          const count = day.tasks?.length ?? 0;
          const height = grown && day.tasks ? Math.round((Math.min(FULL_AT, count) / FULL_AT) * 100) : 0;
          return (
            <li key={day.key} className={styles.loadCol}>
              <span className="sr-only">
                {weekdayLong(day.key)}: {day.tasks ? `${count} görev` : unavailable ? "bilinmiyor" : "yükleniyor"}
              </span>
              <span aria-hidden="true" className={cn(styles.loadValue, count === 0 && styles.isZero)}>
                {day.tasks ? count : "–"}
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
