"use client";

import { useId, type CSSProperties } from "react";
import type { TaskDateKey } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { ErrorNotice, IconButton, LiquidTube, Sheet } from "@/components/ui/glass";
import { useWeeklyReview, type WeeklyReviewView } from "@/lib/features/weekly-review/use-weekly-review";
import type { StatRow } from "@/lib/features/weekly-review/view-model";
import { reviewWeekLabel, reviewWeekNav, shiftReviewWeek } from "@/lib/features/weekly-review/week";
import { cn } from "@/lib/utils";
import { useEntryReady } from "./use-entry-ready";
import styles from "./weekly-review.module.css";

// Haftalık değerlendirme: İlerleme'deki giriş satırı ve açılan panel. Panel biten haftanın sayılarını (görev, kalori,
// protein, su, kilo) ve altında Lumi'nin 2-3 gözlemini + gelecek hafta için tek önerisini gösterir; Lumi'ye ulaşılamazsa
// aynı sayılardan kural tabanlı metin gelir (veri ve karar use-weekly-review.ts). Geçmiş 12 haftaya ‹ › ile gidilir.

/** Giriş: tam genişlik cam satır; panel açar. "Yeni": en yeni hafta bu cihazda henüz açılmadı. */
export function WeeklyReviewEntry({
  weekStart,
  todayKey,
  isNew,
  onOpen,
  className,
}: {
  weekStart: TaskDateKey;
  todayKey: TaskDateKey;
  isNew: boolean;
  onOpen: () => void;
  className?: string;
}) {
  const label = reviewWeekLabel(weekStart, todayKey);
  return (
    <button type="button" aria-haspopup="dialog" onClick={onOpen} className={cn("glass-card lm-hv", styles.entry, className)}>
      <span aria-hidden="true" className={styles.entryIcon}>
        <SolarIcon name="calendar" variant="duotone" size={22} />
      </span>
      <span className={styles.entryText}>
        {/* Satır içi akış: "Yeni" hapı son kelimeye bağlı (birlikte kırılır), dar ekranda satırın sağına itilmez. */}
        <span className={styles.entryTitle}>
          Haftalık{" "}
          <span className={styles.entryTitleTail}>
            değerlendirme
            {isNew ? <span className={styles.entryNew}>Yeni</span> : null}
          </span>
        </span>
        <span className={cn("block", styles.entryMeta)}>
          {label.relative} · {label.range}
        </span>
      </span>
      <SolarIcon name="alt-arrow-right" size={18} className={styles.entryChevron} />
    </button>
  );
}

export function WeeklyReviewSheet({
  open,
  onClose,
  weekStart,
  todayKey,
  onWeekChange,
}: {
  open: boolean;
  onClose: () => void;
  weekStart: TaskDateKey;
  todayKey: TaskDateKey;
  onWeekChange: (weekStart: TaskDateKey) => void;
}) {
  const view = useWeeklyReview(open ? weekStart : null);
  return (
    <Sheet open={open} onClose={onClose} title="Haftalık değerlendirme" size="lg">
      <WeeklyReviewBody view={view} weekStart={weekStart} todayKey={todayKey} onWeekChange={onWeekChange} />
    </Sheet>
  );
}

/** Panelin içeriği (veri `view`dan gelir; önizleme sahte veriyle de çizer). */
export function WeeklyReviewBody({
  view,
  weekStart,
  todayKey,
  onWeekChange,
}: {
  view: WeeklyReviewView;
  weekStart: TaskDateKey;
  todayKey: TaskDateKey;
  onWeekChange: (weekStart: TaskDateKey) => void;
}) {
  const label = reviewWeekLabel(weekStart, todayKey);
  const nav = reviewWeekNav(weekStart, todayKey);
  const observationsId = useId();

  return (
    <div className={styles.body}>
      <div role="group" aria-label="Hafta seçimi" className={styles.nav}>
        <p aria-live="polite" className={styles.navLabel}>
          <span aria-hidden="true" className={styles.navRange}>
            {label.range}
          </span>
          <span aria-hidden="true" className={styles.navRelative}>
            {label.relative}
          </span>
          <span className="sr-only">{label.spoken}</span>
        </p>
        <div className={styles.navArrows}>
          {/* Sınırdaki ok aria-disabled olur (disabled değil): odak düğmede kalır, body'ye düşmez. */}
          <IconButton
            variant="tint"
            label="Önceki hafta"
            aria-disabled={!nav.canGoBack || undefined}
            className={styles.navArrow}
            onClick={() => {
              if (nav.canGoBack) onWeekChange(shiftReviewWeek(weekStart, -1, todayKey));
            }}
          >
            <SolarIcon name="alt-arrow-left" size={20} />
          </IconButton>
          <IconButton
            variant="tint"
            label="Sonraki hafta"
            aria-disabled={!nav.canGoForward || undefined}
            className={styles.navArrow}
            onClick={() => {
              if (nav.canGoForward) onWeekChange(shiftReviewWeek(weekStart, 1, todayKey));
            }}
          >
            <SolarIcon name="alt-arrow-right" size={20} />
          </IconButton>
        </div>
      </div>

      {view.status === "loading" ? (
        <div className={styles.loading} aria-busy="true">
          <span className="sr-only" role="status">
            Hafta yükleniyor
          </span>
          <span aria-hidden="true" className={styles.loadingBlock} style={{ height: 196 }} />
          <span aria-hidden="true" className={styles.loadingBlock} style={{ height: 96 }} />
        </div>
      ) : view.status === "error" ? (
        <ErrorNotice surface="none" title="Haftanın verileri yüklenemedi." onRetry={view.retry} />
      ) : (
        <>
          <StatRows rows={view.rows} />

          <section aria-labelledby={observationsId} aria-busy={view.generating} className={styles.section}>
            <h3 id={observationsId} className={cn("lm-cap", styles.sectionHead)}>
              {view.narrative?.source === "ai" || view.generating ? (
                <>
                  <SolarIcon name="stars" variant="duotone" size={16} className={styles.sectionHeadIcon} />
                  Lumi&apos;nin gözlemleri
                </>
              ) : (
                "Gözlemler"
              )}
            </h3>
            {view.generating || !view.narrative ? (
              <>
                <div aria-hidden="true" className={styles.skelList}>
                  <span className={styles.skel} style={{ width: "92%" }} />
                  <span className={styles.skel} style={{ width: "78%" }} />
                  <span className={styles.skel} style={{ width: "86%" }} />
                </div>
                <p role="status" className={styles.pendingText}>
                  Lumi haftana bakıyor…
                </p>
              </>
            ) : (
              <ul className={styles.obsList}>
                {view.narrative.observations.map((observation) => (
                  <li key={observation.text} className={styles.obs}>
                    <span aria-hidden="true" className={styles.dot} data-topic={observation.topic} />
                    <p>{observation.text}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {view.narrative && !view.generating ? (
            <>
              <section aria-label="Gelecek hafta için öneri" className={cn("glass-tint", styles.suggestion)}>
                <span aria-hidden="true" className={styles.suggestionIcon}>
                  <SolarIcon name="lightbulb" size={18} />
                </span>
                <div className="min-w-0">
                  <h3 className="lm-cap">Gelecek hafta için</h3>
                  <p className={styles.suggestionText}>{view.narrative.suggestion}</p>
                </div>
              </section>

              {view.narrative.note || view.notice || view.canRegenerate ? (
                <div className={styles.footer}>
                  {view.narrative.note || view.notice ? (
                    <p className={styles.note} role="status">
                      <SolarIcon name="info-circle" size={14} className={styles.noteIcon} />
                      <span>{view.notice ?? view.narrative.note}</span>
                    </p>
                  ) : null}
                  {view.canRegenerate ? (
                    <button type="button" className={cn("lm-link", styles.regenerate)} onClick={view.regenerate}>
                      <SolarIcon name="refresh" size={15} />
                      {view.regenerateLabel}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </div>
  );
}

function StatRows({ rows }: { rows: StatRow[] }) {
  const ready = useEntryReady();
  return (
    <ul aria-label="Haftanın sayıları" className={cn("glass-tint", styles.rows)}>
      {rows.map((row, index) => (
        <li key={row.key} className={styles.row}>
          <span className="sr-only">{row.spoken}</span>
          <div aria-hidden="true">
            <div className={styles.rowHead}>
              <span className={styles.rowLabel}>{row.label}</span>
              <span className={cn("lm-num", styles.rowValue)}>{row.value}</span>
            </div>
            {row.percent !== null && row.tone ? (
              <LiquidTube
                value={ready ? row.percent : 0}
                tone={row.tone}
                orientation="horizontal"
                shine
                className={styles.rowTube}
                style={{ "--tube-delay": `${index * 60}ms` } as CSSProperties}
              />
            ) : null}
            {row.detail.length > 0 ? (
              <p className={styles.rowDetail}>
                {/* Her parçanın başında ayraç; satır başındaki (ilk parça ya da alt satıra inen parça) kırpılır. */}
                <span className={styles.rowParts}>
                  {row.detail.map((part) => (
                    <span key={part.text} className={styles.rowPart} data-tone={part.tone}>
                      <span className={styles.rowSep}>·</span>
                      {part.text}
                    </span>
                  ))}
                </span>
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
