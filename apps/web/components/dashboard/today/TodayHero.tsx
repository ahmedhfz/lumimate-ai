"use client";

import { cn } from "@/lib/utils";
import { ProgressOrb } from "./ProgressOrb";
import { StatStrip, type TodayStatsData } from "./TodayStats";

type TodayHeroProps = {
  ratio: number;
  /** Hedef yüzde (tam sayı); küredeki etiket 0'dan buna sayar. */
  percent: number;
  doneCount: number;
  taskCount: number;
  /** Giriş animasyonu: false iken sayaç ve sıvı 0'da bekler. */
  ready: boolean;
  /** Görev listesinin durumu: yüklenirken ya da hata varken yüzde gösterilmez (yanıltıcı %0 yok). */
  status: "ready" | "loading" | "error";
  /** Tamamlama anında kürede halka atımı. */
  pulse: boolean;
  stats: TodayStatsData;
  /** İstatistik sayaçları 0'dan başlar; true olunca hedefe sayar. */
  countReady: boolean;
  className?: string;
};

/**
 * Günün özeti: cam küre (imza görsel) ve altında üç istatistik (seri, XP/rank, kalan kcal). Kart değildir: küre ve
 * rakamlar doğrudan zeminde durur. Telefonda sayfanın tepesi, ≥768'de sağ kolonun başı.
 */
export function TodayHero({
  ratio,
  percent,
  doneCount,
  taskCount,
  ready,
  status,
  pulse,
  stats,
  countReady,
  className,
}: TodayHeroProps) {
  return (
    <section aria-label="Günün ilerlemesi" className={cn("flex flex-col items-center", className)}>
      <div className="lm-rise w-[224px]" style={{ animationDelay: "60ms" }}>
        <ProgressOrb
          ratio={ratio}
          percent={percent}
          doneCount={doneCount}
          taskCount={taskCount}
          ready={ready}
          status={status}
          pulse={pulse}
          glassy
        />
      </div>
      <StatStrip stats={stats} countReady={countReady} />
    </section>
  );
}
