import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { ProgressCard } from "./ProgressCard";
import styles from "./progress.module.css";

// Yükleniyor yer tutucuları: bölümlerin gerçek düzenini taklit eder (yükleme bitince sayfa zıplamasın).
// Ekran okuyucuya yalnız <main aria-busy> ve tek bir durum metni gider; bloklar aria-hidden.

function Block({ style, className }: { style: CSSProperties; className?: string }) {
  return <span aria-hidden="true" className={cn(styles.skel, className)} style={style} />;
}

export function StreakSkeleton({ className }: { className?: string }) {
  return (
    <ProgressCard bare as="div" aria-hidden="true" className={cn(styles.streak, className)}>
      <div className={styles.streakHead}>
        <Block className={styles.flame} style={{ borderRadius: 999, filter: "none", margin: "10px 0" }} />
        <div className={styles.streakText} style={{ flex: 1 }}>
          <Block style={{ height: 30, width: "70%", maxWidth: 240 }} />
          <Block style={{ height: 14, width: "85%", maxWidth: 260, marginTop: 10 }} />
        </div>
      </div>
      <div className={styles.dots}>
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className={styles.dot}>
            <Block className={styles.bead} style={{ borderRadius: 999, boxShadow: "none" }} />
            <Block style={{ width: 14, height: 10, borderRadius: 4 }} />
          </div>
        ))}
      </div>
    </ProgressCard>
  );
}

export function RankSkeleton({ className }: { className?: string }) {
  return (
    <ProgressCard bare as="div" aria-hidden="true" className={cn(styles.rank, className)}>
      <div className={styles.rankTop} style={{ alignItems: "center" }}>
        <Block className={styles.xpValue} style={{ width: 150, height: 38 }} />
        <Block style={{ width: 110, height: 14 }} />
      </div>
      <Block className={cn(styles.xpTrack, styles.xpTube)} style={{ borderRadius: 999 }} />
      <div className={styles.rankEnds}>
        <Block style={{ width: 48, height: 14, margin: "2px 0" }} />
        <Block style={{ width: 48, height: 14, margin: "2px 0" }} />
      </div>
    </ProgressCard>
  );
}

export function WeekSkeleton({ className }: { className?: string }) {
  return (
    <ProgressCard as="div" aria-hidden="true" className={cn(styles.week, className)}>
      <Block style={{ width: 96, height: 18 }} />
      <div className={styles.stats}>
        {[0, 1, 2].map((index) => (
          <div key={index} className={styles.stat}>
            <Block style={{ width: "60%", height: 20 }} />
            <Block style={{ width: "80%", height: 12, marginTop: 6 }} />
          </div>
        ))}
      </div>
      <div className={styles.bars}>
        {Array.from({ length: 7 }, (_, index) => (
          <div key={index} className={styles.bar}>
            <span className={styles.barPlot}>
              <span className={styles.barValue} />
              <Block className={styles.barTube} style={{ borderRadius: 999 }} />
            </span>
            <Block style={{ width: 22, height: 12, margin: "2px 0", borderRadius: 4, alignSelf: "center" }} />
          </div>
        ))}
      </div>
    </ProgressCard>
  );
}
