"use client";

import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import { Button, LiquidTube, useLmReducedMotion } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { ProgressCard } from "./ProgressCard";
import { daySummary, type WeekSummary } from "./progress-model";
import { useEntryReady } from "./use-entry-ready";
import styles from "./progress.module.css";

// "Son 7 gün" kartı: tamamlanan görev, tamamlama oranı, en verimli gün (ince çizgiyle ayrılmış üç sütun; en verimli gün
// yalnız açık ara önde bir gün varken, yoksa iki sütun kartı eşit böler, sağda boş sütun kalmaz) ve günlük çubuklar. Çubuklar cam tüptür (Beslenme'deki haftalık grafikle aynı dil): içindeki sıvı o gün tamamlanan görevler;
// bugünün ve açık günün sıvısı dolu mor, diğerleri soluk mor. Hiç görev tamamlanmadıysa sayılar yerine tek satır durum
// ve görev ekleme eylemi yazılır (oran ve en verimli gün o zaman tanımsızdır; "–" yer tutucusu gösterilmez) ve tüpler
// kısa, boş durur. Gün sayısı yalnız görev tamamlanan günde, tüpün üstünde yazılır.
// Çubuklar düğmedir: dokunma, tıklama ya da Enter/Boşluk o günün kısa özetini çubukların altında açar/kapatır (açılır
// bölüm, aria-expanded); Esc kapatır. Özet Plan'da o güne gider.
/** Tüpteki sıvı yüzdesi. En yoğun gün tüpün %90'ına çıkar (üstte cam görünür kalır); tek görevlik gün de görünür bir
 *  damla bırakır (yuvarlak dipte kaybolmasın). */
function liquidPercent(completed: number, scaleMax: number) {
  if (completed <= 0 || scaleMax <= 0) return 0;
  return Math.max(16, Math.min(90, (completed / scaleMax) * 90));
}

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
    <ProgressCard
      aria-labelledby={titleId}
      data-empty={week.completed === 0 || undefined}
      className={cn(styles.week, "lm-rise", styles.rise3, className)}
    >
      <h2 id={titleId} className="lm-h2">
        Son 7 gün
      </h2>

      {week.completed > 0 && week.completionRate !== null ? (
        <ul className={styles.stats} data-columns={week.best ? 3 : 2}>
          <li className={styles.stat}>
            <p className={styles.statValue}>{week.completed}</p>
            <p className={styles.statLabel}>görev</p>
          </li>
          <li className={styles.stat}>
            <p className={styles.statValue}>%{week.completionRate}</p>
            <p className={styles.statLabel}>tamamlanma</p>
          </li>
          {/* Yalnız açık ara önde bir gün varken (eşitlikte ya da az veriyle yok); yokken iki sütun eşit yayılır. */}
          {week.best ? (
            <li className={styles.stat}>
              <p aria-hidden="true" className={styles.statValue}>
                {week.best.short}
              </p>
              <p className={styles.statLabel}>
                en verimli<span className="sr-only">: {week.best.long}</span>
              </p>
            </li>
          ) : null}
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
        <ol
          className={styles.bars}
          data-empty={week.completed === 0 || undefined}
          aria-label="Günlere göre tamamlanan görevler"
        >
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
                  {/* Çizim alanı: üstte o günün sayısı, altında cam tüp (sıvı = tamamlanan / haftanın en yoğun günü). */}
                  <span aria-hidden="true" className={styles.barPlot}>
                    <span className={styles.barValue}>{day.completed > 0 ? day.completed : null}</span>
                    <LiquidTube
                      value={ready ? liquidPercent(day.completed, week.scaleMax) : 0}
                      tone={day.isToday || open ? "pri" : "soft"}
                      shine
                      className={styles.barTube}
                      style={{ "--tube-delay": `${index * 60}ms` } as CSSProperties}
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
                  {/* Her parçanın başında ayraç; satır başındaki kırpılır (alt satıra inen parça "·" ile başlamaz). İlk
                      parçanınki hiç görünmez, ekran okuyucudan da gizli. */}
                  <span className={styles.daySummaryParts}>
                    {summary.detail.map((part, index) => (
                      <span key={part} className={styles.daySummaryPart}>
                        <span aria-hidden={index === 0 || undefined} className={styles.daySummarySep}>
                          ·
                        </span>
                        {part}
                      </span>
                    ))}
                  </span>
                </p>
              </div>
              <Link href={summary.planHref} className={styles.daySummaryLink}>
                Plan&apos;da aç
                <SolarIcon name="alt-arrow-right" size={15} className="opacity-60" />
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </ProgressCard>
  );
}
