"use client";

import { useId, type Ref } from "react";
import type { DashboardProfile } from "@/lib/features/profile/types";
import { useAnimatedNumber } from "@/lib/use-animated-number";
import { cn } from "@/lib/utils";
import { ProgressCard } from "./ProgressCard";
import { buildRankView, formatNumber, nextRankLabel, rankDative, XP_REWARDS } from "./progress-model";
import { useEntryReady } from "./use-entry-ready";
import styles from "./progress.module.css";

// Rank ve XP kartı (P2/P3 "XP ve rank"): rank rozeti, sonraki rank'e kalan, toplam XP, rank aralığı çubuğu,
// görev ödülleri (önceliğe göre 10/20/30).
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
    <ProgressCard aria-labelledby={headingId} className={cn("lm-rise", styles.rise2, className)}>
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className={cn("sr-only", styles.focusTarget)}>
        XP ve rank
      </h2>
      <div className={styles.rankTop}>
        <span className={styles.rankBadge}>{view.rankName}</span>
        <span className={styles.rankNext}>{nextLabel}</span>
      </div>

      <p className={styles.xpValue}>
        <span aria-hidden="true">{formatNumber(shownXp)}</span>
        <span className="sr-only">{formatNumber(view.totalXp)}</span> <span className={styles.xpUnit}>XP</span>
      </p>

      <div
        role="progressbar"
        aria-label={view.nextRankName ? `${view.nextRankName} ilerlemesi` : "Rank ilerlemesi"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={view.percent}
        aria-valuetext={progressText}
        className={cn("glass-tint", styles.xpTrack)}
      >
        <span className={styles.xpFill} style={{ width: `${ready ? view.percent : 0}%` }} />
      </div>

      <div className={styles.rankEnds}>
        <span>
          {view.rankName} · {formatNumber(view.currentMinXp)}
        </span>
        {view.nextRankName && view.nextMinXp !== null ? (
          <span>
            {view.nextRankName} · {formatNumber(view.nextMinXp)}
          </span>
        ) : null}
      </div>

      <p className={styles.reward}>
        Görev ödülü:{" "}
        {XP_REWARDS.map((reward, index) => (
          <span key={reward.label} className={styles.rewardItem}>
            {index > 0 ? (
              <>
                <span aria-hidden="true"> · </span>
                <span className="sr-only">, </span>
              </>
            ) : null}
            {reward.label} <strong>{reward.xp}</strong>
          </span>
        ))}{" "}
        XP
      </p>
    </ProgressCard>
  );
}
