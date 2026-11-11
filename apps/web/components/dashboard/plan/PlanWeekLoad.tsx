"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { weekdayShort } from "@/components/tasks/task-visuals";
import { cn } from "@/lib/utils";
import { weekdayLong, type PlanDay } from "./plan-dates";
import styles from "./plan.module.css";
import { PlanVial, dayLoad, loadScale } from "./PlanVial";

type PlanWeekLoadProps = {
  /** Yüklü hafta (sayfa özeti yalnız haftada görev varken gösterir). */
  days: PlanDay[];
  selectedKey: string;
  todayKey: string;
  /** "Bu hafta" (bugünün haftası) ya da "Seçili hafta". */
  title: string;
  style?: CSSProperties;
};

// "Bu hafta" (≥768): telefondaki hafta şişelerinin masaüstü karşılığı. Kart değil, zeminde durur. Yedi cam şişe; sıvı
// seviyesi günün görev yükü, dipteki koyu katman tamamlananlar. Sayı şişenin üstünde (görevsiz günde boş), seçili günün
// adı vurgulu, bugünün sıvısı dalgalı. Telefonda gizlidir: orada şeridin kendisi bu grafiktir, toplam dönem satırında.
export function PlanWeekLoad({ days, selectedKey, todayKey, title, style }: PlanWeekLoadProps) {
  const [ready, setReady] = useState(false);
  const total = days.reduce((sum, day) => sum + (day.tasks?.length ?? 0), 0);
  const done = days.reduce((sum, day) => sum + dayLoad(day.tasks).done, 0);
  const scale = loadScale(days);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <section aria-labelledby="plan-load-title" className={cn("lm-rise", styles.load)} style={style}>
      <div className={styles.loadHead}>
        <h2 id="plan-load-title" className="lm-h2">
          {title}
        </h2>
        <span className={styles.loadTotal}>{`${total} görev${done > 0 ? ` · ${done} tamamlandı` : ""}`}</span>
      </div>
      <ul aria-label="Günlere göre görev sayısı" className={styles.loadGrid}>
        {days.map((day, index) => {
          const load = dayLoad(day.tasks);
          return (
            // Sıraya göre anahtar: hafta değişince sıvı yeni seviyeye akar.
            <li key={index} className={styles.loadCol}>
              <span className="sr-only">
                {weekdayLong(day.key)}: {load.total ? `${load.total} görev, ${load.done} tamamlandı` : "görev yok"}
              </span>
              <span aria-hidden="true" className={styles.loadValue}>
                {load.total > 0 ? load.total : null}
              </span>
              <PlanVial load={load} scale={scale} ready={ready} wave={day.key === todayKey} className={styles.loadVial} />
              <span
                aria-hidden="true"
                className={cn(styles.loadWd, day.key === selectedKey && styles.isSelected, day.key === todayKey && styles.isToday)}
              >
                {weekdayShort(day.key)}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
