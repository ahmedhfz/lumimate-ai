"use client";

import { useId, useMemo, type CSSProperties, type Ref } from "react";
import type { StreakAnalytics } from "@/lib/features/analytics/types";
import { LiquidTube } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { ProgressCard } from "./ProgressCard";
import { buildStreakDots, streakCopy } from "./progress-model";
import { useEntryReady } from "./use-entry-ready";
import styles from "./progress.module.css";
import emberImage from "./streak-ember.webp";
import flameImage from "./streak-flame.png";

// Seri (ekranın imza öğesi): cam kandilin üstünde yanan alev, seri başlığı, tek satır ayrıntı (rekor ya da bugünkü
// adım) ve son 10 günün cam boncuk zinciri. Kart değildir; doğrudan zeminde durur.
// Alev prototipin 3D alev görseli (320 px PNG, 46 KB). Seri yokken yerinde aynı kaidede sönük bir köz durur (320 px
// WebP, ~5 KB): kaidesi alevinkiyle aynı yere hizalıdır, geçişte kaide kıpırdamaz. Eski SVG alev (606 KB, maske ve
// filtreli gömülü raster) ölçümde önbellekten bile 4–12 sn'de çözülüyordu.
// Seri görevlerden hesaplanır; rengi görevin rengidir (mor). Kandilin haznesindeki mor sıvı serinin yakıtıdır: seviye =
// seri / rekor (rekoru yakalayınca hazne dolar, seri yokken boş). Boncuklar: görev tamamlanan gün sıvı dolu, kaçan gün
// boş cam, bugün ince halkayla işaretli. Art arda iki dolu günün arasındaki çubuktan sıvı akar: seri kesintisiz bir
// zincir olarak okunur, kaçan gün zinciri koparır.
// Kaplar süstür (aria-hidden); seri ve rekor başlıkta, günlerin durumu ekran okuyucu metninde yazar.
/** Bölüm analitik gelince takılır; ekran görseli sayfa açılırken önden yükler (preload) ki alev başlıkla birlikte görünsün. */
export const streakFlameSrc = flameImage.src;
/** Seri yokken alevin yerindeki köz (önden yüklenmez: seri çoğu açılışta sürer). */
export const streakEmberSrc = emberImage.src;

/** Seri sürerken haznede en az bu kadar yakıt görünür (1 günlük seri, uzun rekorun yanında boş hazne gibi durmasın). */
const MIN_FUEL = 22;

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
  const ready = useEntryReady();
  const dots = useMemo(() => buildStreakDots(streak.days), [streak.days]);
  const copy = streakCopy(streak.currentStreak, streak.bestStreak, dots);
  const record = Math.max(streak.bestStreak, streak.currentStreak, 1);
  const fuel = streak.currentStreak > 0 ? Math.max(MIN_FUEL, Math.round((streak.currentStreak / record) * 100)) : 0;

  return (
    <ProgressCard bare aria-labelledby={titleId} className={cn(styles.streak, "lm-rise", styles.rise1, className)}>
      <div className={styles.streakHead}>
        <span aria-hidden="true" className={styles.lamp}>
          <img
            src={copy.active ? streakFlameSrc : streakEmberSrc}
            alt=""
            width={96}
            height={96}
            decoding="async"
            className={styles.flame}
            data-active={copy.active}
          />
          {/* Seri yokken dalga çizilmez (boş haznenin dibinde mor bir çizgi kalmasın). */}
          <LiquidTube value={ready ? fuel : 0} tone="pri" wave={fuel > 0} shine className={styles.lampJar} />
        </span>
        <div className={styles.streakText}>
          <h2 id={titleId} ref={headingRef} tabIndex={-1} className={cn(styles.streakTitle, styles.focusTarget)}>
            {copy.title}
          </h2>
          {copy.detail ? <p className="lm-sub">{copy.detail}</p> : null}
        </div>
      </div>

      <ol className={styles.dots} aria-label="Son 10 gün">
        {dots.map((dot, index) => {
          const done = dot.state === "done";
          const linked = done && dots[index + 1]?.state === "done";
          return (
            <li
              key={dot.date}
              className={styles.dot}
              data-today={dot.isToday}
              style={{ "--bead-delay": `${index * 45}ms` } as CSSProperties}
            >
              {/* Bir sonraki dolu boncuğa akan sıvı: renk boncuklarla aynı sıvı sınıfından (.lm-liquid). */}
              {linked ? <span aria-hidden="true" className={cn("lm-liquid", styles.dotLink)} /> : null}
              <LiquidTube value={ready && done ? 100 : 0} tone="pri" className={styles.bead} />
              <span aria-hidden="true" className={styles.dotLabel} data-today={dot.isToday}>
                {dot.tiny}
              </span>
              <span className="sr-only">{dot.label}</span>
            </li>
          );
        })}
      </ol>
    </ProgressCard>
  );
}
