"use client";

import { assets } from "@/lib/assets";
import { cn } from "@/lib/utils";
import { useAnimatedNumber } from "@/lib/use-animated-number";
import { useDashboardProfile } from "@/lib/use-dashboard-data";
import { Progress } from "@/components/ui/Progress";
import { AssetImage } from "@/components/ui/AssetImage";

function RankFallbackBadge({ rank, active = false }: { rank: number; active?: boolean }) {
  return (
    <div
      className={cn(
        "grid h-full w-full place-items-center rounded-lg text-[11px] font-semibold",
        active
          ? "bg-primary-soft text-white"
          : rank >= 20
            ? "bg-gradient-to-br from-[#FFD66B] to-[#A66BFF] text-white"
            : rank >= 8
              ? "bg-gradient-to-br from-[#F9D6A8] to-[#C7A7FF] text-white"
              : "bg-gradient-to-br from-[#F1F2F8] to-[#CAD0E4] text-[#64708F]",
      )}
    >
      {rank}
    </div>
  );
}

function RankBadge({ rank, active = false }: { rank: number; active?: boolean }) {
  const badgeClassName = cn("h-10 w-10 overflow-visible rounded-none bg-transparent", active && "h-11 w-11");

  if (!active) {
    return (
      <div className={badgeClassName}>
        <RankFallbackBadge rank={rank} />
      </div>
    );
  }

  return (
    <AssetImage
      src={assets.rank(rank)}
      alt={`Rank ${rank}`}
      className={badgeClassName}
      imageClassName="p-0 drop-shadow-[0_8px_16px_rgba(70,43,142,0.16)]"
      fallback={<RankFallbackBadge rank={rank} active />}
    />
  );
}

export function RankLadder() {
  const profile = useDashboardProfile();
  const currentRank = profile?.currentRank ?? 1;
  const currentMinXp = profile?.currentRankMinXp ?? 0;
  const nextMinXp = profile?.nextRankMinXp ?? 100;
  const totalXp = profile?.totalXp ?? 0;
  const progress = profile?.nextRankMinXp
    ? Math.min(100, Math.round(((totalXp - currentMinXp) / Math.max(nextMinXp - currentMinXp, 1)) * 100))
    : 100;
  const xpRemaining = profile?.nextRankMinXp ? Math.max(nextMinXp - totalXp, 0) : 0;
  const displayedProgress = Math.round(useAnimatedNumber(progress, { duration: 920 }));
  const displayedXpRemaining = Math.round(useAnimatedNumber(xpRemaining, { duration: 920 }));
  const highlightedRanks = Array.from({ length: 4 }, (_, index) => currentRank + index);

  return (
    <section className="rounded-[22px] border border-border/80 bg-white/86 p-3.5 shadow-soft">
      <div className="text-[11px] font-extrabold uppercase tracking-[0.03em] text-[#3F3A57]">
        RANK SİSTEMİ
      </div>

      <div className="mt-3 flex items-start justify-between gap-2">
        {highlightedRanks.map((rank) => {
          const active = rank === currentRank;

          return (
            <div key={rank} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={active ? `Aktif rank ${rank}` : `Rank ${rank}`}>
              <RankBadge rank={rank} active={active} />
              <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", active ? "bg-primary" : "bg-transparent")} />
            </div>
          );
        })}
      </div>

      <div className="mt-2.5 flex items-baseline gap-1.5 text-sm font-bold text-ink">
        <span>Rank {currentRank}</span>
        <span className="text-[#817A99] transition-colors duration-500">· %{displayedProgress}</span>
      </div>
      <Progress value={progress} className="mt-2 h-2.5" trackClassName="bg-[#E7E2EF]" barClassName="duration-1000 ease-out" />
      <p className="mt-1.5 text-xs font-semibold text-[#756F8C]">
        {profile?.nextRankMinXp ? `${displayedXpRemaining} XP kaldı` : "En yüksek rank"}
      </p>
    </section>
  );
}
