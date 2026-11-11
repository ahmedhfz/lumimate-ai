"use client";

import { useId, type Ref } from "react";
import type { DashboardProfile } from "@/lib/features/profile/types";
import { LiquidTube } from "@/components/ui/glass";
import { useAnimatedNumber } from "@/lib/use-animated-number";
import { cn } from "@/lib/utils";
import { ProgressCard } from "./ProgressCard";
import { buildRankView, formatNumber, nextRankLabel, rankDative } from "./progress-model";
import { useEntryReady } from "./use-entry-ready";
import styles from "./progress.module.css";

// Rank ve XP (kart değil, zeminde özet): toplam XP, sonraki rank'e kalan ve rank aralığını gösteren yatay cam tüp.
// XP tüpün içindeki sıvıdır: sol uç şimdiki rank, sağ uç sıradaki rank (tüp dolunca rank atlanır). En yüksek rank'te
// tüp doludur ve sağ uçta etiket yoktur.
// Aralık eşikleri ("Rank 1 · 0 / Rank 2 · 100") kalan XP'yi tekrar ettiği, görev ödülü de görev tamamlanınca "+N XP"
// olarak göründüğü için burada yazılmaz.
export function RankCard({
  profile,
  className,
  headingRef,
}: {
  profile: DashboardProfile;
  className?: string;
  /** Yeniden denemeden sonra odak buraya taşınır (tabIndex -1; Tab sırasına girmez). */
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const headingId = useId();
  const ready = useEntryReady();
  const view = buildRankView(profile);
  const shownXp = Math.round(useAnimatedNumber(ready ? view.totalXp : 0, { duration: 1300 }));
  const nextLabel = nextRankLabel(view.nextRankName, view.remainingXp);
  const progressText = view.nextRankName
    ? `${formatNumber(view.totalXp)} XP; ${rankDative(view.nextRankName)} ${formatNumber(view.remainingXp ?? 0)} XP kaldı`
    : `${formatNumber(view.totalXp)} XP; en yüksek rank`;

  return (
    <ProgressCard bare aria-labelledby={headingId} className={cn(styles.rank, "lm-rise", styles.rise2, className)}>
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className={cn("sr-only", styles.focusTarget)}>
        XP ve rank
      </h2>
      <div className={styles.rankTop}>
        <p className={cn("lm-num", styles.xpValue)}>
          <span aria-hidden="true">{formatNumber(shownXp)}</span>
          <span className="sr-only">{formatNumber(view.totalXp)}</span> <span className={styles.xpUnit}>XP</span>
        </p>
        <span className={styles.rankNext}>{nextLabel}</span>
      </div>

      <div
        role="progressbar"
        aria-label={view.nextRankName ? `${view.nextRankName} ilerlemesi` : "Rank ilerlemesi"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={view.percent}
        aria-valuetext={progressText}
        className={styles.xpTrack}
      >
        <LiquidTube orientation="horizontal" value={ready ? view.percent : 0} tone="pri" shine className={styles.xpTube} />
      </div>

      <div className={styles.rankEnds}>
        <span className={styles.rankNow}>{view.rankName}</span>
        {/* Sıradaki rank üstte "Rank 7'ye 60 XP" olarak okunur; buradaki etiket tüpün ucunu işaretleyen süstür. */}
        {view.nextRankName ? <span aria-hidden="true">{view.nextRankName}</span> : null}
      </div>
    </ProgressCard>
  );
}
