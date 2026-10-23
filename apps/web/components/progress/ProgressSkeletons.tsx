import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { ProgressCard } from "./ProgressCard";
import styles from "./progress.module.css";

// Yükleniyor yer tutucuları: kartların gerçek düzenini taklit eder (yükleme bitince sayfa zıplamasın).
// Ekran okuyucuya yalnız <main aria-busy> ve tek bir durum metni gider; bloklar aria-hidden.

function Block({ style, className }: { style: CSSProperties; className?: string }) {
  return <span aria-hidden="true" className={cn(styles.skel, className)} style={style} />;
}

export function StreakSkeleton({ className }: { className?: string }) {
  return (
    <ProgressCard as="div" aria-hidden="true" className={cn(styles.streak, className)}>
      <div className={styles.streakHead}>
        <Block className={styles.flame} style={{ borderRadius: 999, filter: "none" }} />
        <div className={styles.streakText} style={{ flex: 1 }}>
          <Block style={{ height: 28, width: "70%", maxWidth: 240 }} />
          <Block style={{ height: 14, width: "85%", maxWidth: 260, marginTop: 10 }} />
        </div>
      </div>
      <div className={styles.dots}>
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className={styles.dot}>
            <Block className={styles.dotMark} style={{ borderRadius: 999 }} />
            <Block style={{ width: 14, height: 10, borderRadius: 4 }} />
          </div>
        ))}
      </div>
    </ProgressCard>
  );
}

export function RankSkeleton({ className }: { className?: string }) {
  return (
    <ProgressCard as="div" aria-hidden="true" className={className}>
      <div className={styles.rankTop}>
        <Block style={{ width: 72, height: 26, borderRadius: 999 }} />
        <Block style={{ width: 110, height: 14 }} />
      </div>
      <Block className={styles.xpValue} style={{ width: 150, height: 36 }} />
      <Block className={styles.xpTrack} style={{ borderRadius: 999 }} />
      <div className={styles.rankEnds}>
        <Block style={{ width: 90, height: 12 }} />
        <Block style={{ width: 90, height: 12 }} />
      </div>
    </ProgressCard>
  );
}

export function WeekSkeleton({ className }: { className?: string }) {
  return (
    <ProgressCard as="div" aria-hidden="true" className={className}>
      <Block style={{ width: 96, height: 18 }} />
      <div className={styles.stats}>
        {[0, 1, 2].map((index) => (
          <div key={index} className={cn("glass-tint", styles.stat)}>
            <Block style={{ width: "60%", height: 20 }} />
            <Block style={{ width: "80%", height: 12, marginTop: 6 }} />
          </div>
        ))}
      </div>
      <div className={styles.bars}>
        {Array.from({ length: 7 }, (_, index) => (
          <div key={index} className={styles.bar}>
            <Block style={{ width: 10, height: 12, borderRadius: 4 }} />
            <span className={cn("glass-tint", styles.barTrack)} />
            <Block style={{ width: 22, height: 12, borderRadius: 4 }} />
          </div>
        ))}
      </div>
    </ProgressCard>
  );
}
