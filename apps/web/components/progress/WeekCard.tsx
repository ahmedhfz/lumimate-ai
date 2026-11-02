"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import { Button, useLmReducedMotion } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { ProgressCard } from "./ProgressCard";
import { daySummary, type WeekSummary } from "./progress-model";
import { useEntryReady } from "./use-entry-ready";
import styles from "./progress.module.css";

// "Son 7 gün" kartı (P2/P3 "Haftalık rapor"): tamamlanan görev, tamamlama oranı, en verimli gün ve günlük çubuklar.
// Hiç görev tamamlanmadıysa sayı kutuları yerine tek satır durum ve görev ekleme eylemi yazılır (oran ve en verimli gün o
// zaman tanımsızdır; "–" yer tutucusu gösterilmez). Çubuk sayısı yalnız görev tamamlanan günde yazılır.
// Çubuklar düğmedir: dokunma, tıklama ya da Enter/Boşluk o günün kısa özetini çubukların altında açar/kapatır (açılır
// bölüm, aria-expanded); Esc kapatır. Özet Plan'da o güne gider.
export function WeekCard({
  week,
  onAddTask,
  addTaskLabel = "Görev ekle",
  className,
}: {
  week: WeekSummary;
  /** Boş haftada görev ekleme panelini açar (yoksa düğme gösterilmez). */
  onAddTask?: () => void;
  addTaskLabel?: string;
  className?: string;
}) {
  const titleId = useId();
  const summaryId = useId();
  const ready = useEntryReady();
  const reduceMotion = useLmReducedMotion();
  const summaryRef = useRef<HTMLDivElement>(null);
  const [openDate, setOpenDate] = useState<string | null>(null);
  const openDay = openDate ? (week.days.find((day) => day.date === openDate) ?? null) : null;
  const summary = openDay ? daySummary(openDay) : null;

  const toggle = (date: string) => {
    const next = openDate === date ? null : date;
    setOpenDate(next);
    if (!next) return;
    // Kart ekranın altındaysa (mobilde alt nav'ın üstü) açılan özet görünür alana kayar; html scroll-padding nav payını verir.
    window.requestAnimationFrame(() =>
      summaryRef.current?.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" }),
    );
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || !openDay) return;
    // Esc yalnız özeti kapatır; odak açan çubukta kalır (özetteki bağlantıdaysa çubuğa döner).
    event.stopPropagation();
    const bar = event.currentTarget.querySelector<HTMLButtonElement>(`button[data-date="${openDay.date}"]`);
    setOpenDate(null);
    bar?.focus();
  };

  return (
    <ProgressCard aria-labelledby={titleId} className={cn(styles.week, "lm-rise", styles.rise3, className)}>
      <h2 id={titleId} className="lm-h2">
        Son 7 gün
      </h2>

      {week.completed > 0 && week.completionRate !== null && week.best ? (
        <ul className={styles.stats}>
          <li className={cn("glass-tint", styles.stat)}>
            <p className={styles.statValue}>{week.completed}</p>
            <p className={styles.statLabel}>görev</p>
          </li>
          <li className={cn("glass-tint", styles.stat)}>
            <p className={styles.statValue}>%{week.completionRate}</p>
            <p className={styles.statLabel}>tamamlanma</p>
          </li>
          <li className={cn("glass-tint", styles.stat)}>
            <p aria-hidden="true" className={styles.statValue}>
              {week.best.short}
            </p>
            <p className={styles.statLabel}>
              en verimli<span className="sr-only">: {week.best.long}</span>
            </p>
          </li>
        </ul>
      ) : (
        <div className={styles.weekEmptyRow}>
          <p className={styles.weekEmpty}>Tamamlanan görev yok.</p>
          {onAddTask ? (
            <Button variant="tint" aria-haspopup="dialog" className={styles.weekAdd} onClick={onAddTask}>
              <SolarIcon name="add" size={18} />
              {addTaskLabel}
            </Button>
          ) : null}
        </div>
      )}

      <div className={styles.barsWrap} onKeyDown={handleKeyDown}>
        <ol className={styles.bars} aria-label="Günlere göre tamamlanan görevler">
          {week.days.map((day, index) => {
            const open = openDate === day.date;
            return (
              <li key={day.date} className={styles.barItem}>
                <button
                  type="button"
                  className={styles.bar}
                  data-date={day.date}
                  data-open={open || undefined}
                  aria-expanded={open}
                  aria-controls={summaryId}
                  onClick={() => toggle(day.date)}
                >
                  <span aria-hidden="true" className={styles.barValue}>
                    {day.completed > 0 ? day.completed : null}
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
                </button>
              </li>
            );
          })}
        </ol>

        {/* Kap hep DOM'da durur (aria-controls hedefi ve canlı bölge; sonradan eklenen bölge çoğu ekran okuyucuda
            duyurulmaz), yalnız içeriği değişir. */}
        <div ref={summaryRef} id={summaryId} aria-live="polite" className={styles.daySummaryWrap}>
          {summary ? (
            <div key={openDate} className={cn("glass-tint animate-[lmFade_260ms_ease_both]", styles.daySummary)}>
              <div className={styles.daySummaryBody}>
                <p className={styles.daySummaryTitle}>{summary.title}</p>
                <p className={styles.daySummaryText}>
                  {summary.detail.map((part, index) => (
                    <span key={part} className={styles.daySummaryPart}>
                      {index > 0 ? `· ${part}` : part}
                    </span>
                  ))}
                </p>
              </div>
              <Link href={summary.planHref} className={styles.daySummaryLink}>
                Plan&apos;da aç
                <SolarIcon name="alt-arrow-right" size={16} />
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </ProgressCard>
  );
}
