import { Info } from "lucide-react";
import { assets } from "@/lib/assets";
import { cn } from "@/lib/utils";
import { Progress } from "@/components/ui/Progress";
import { AssetImage } from "@/components/ui/AssetImage";

const currentRank = 7;
const visibleRanks = [1, 2, 3, 4, 5, 6, currentRank, 8, 9, 10, 20];

function RankBadge({ rank, active = false }: { rank: number; active?: boolean }) {
  return (
    <AssetImage
      src={assets.rank(rank)}
      alt={`Rank ${rank}`}
      className={cn(
        "h-7 w-7 overflow-visible rounded-none bg-transparent",
        active && "h-9 w-9",
      )}
      imageClassName="p-0 drop-shadow-[0_8px_16px_rgba(70,43,142,0.16)]"
      fallback={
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
      }
    />
  );
}

export function RankLadder() {
  return (
    <section className="px-1">
      <div className="mb-2 flex items-center gap-2 px-2 text-xs font-bold uppercase tracking-[0.02em] text-[#59607C]">
        RANK SİSTEMİ
        <Info size={14} className="text-[#9BA0BC]" />
      </div>

      <div className="space-y-0.5">
        {visibleRanks.map((rank) => {
          const active = rank === currentRank;
          const showDots = rank === 20;

          return (
            <div key={rank}>
              {showDots && (
                <div className="ml-[13px] flex h-6 flex-col items-center justify-center gap-1">
                  <span className="h-1 w-1 rounded-full bg-[#D6CCE9]" />
                  <span className="h-1 w-1 rounded-full bg-[#D6CCE9]" />
                  <span className="h-1 w-1 rounded-full bg-[#F1C35A]" />
                </div>
              )}
              <div
                className={cn(
                  "grid min-h-7 grid-cols-[40px_1fr] items-center rounded-2xl px-1 py-0.5 text-sm font-semibold text-[#59607C]",
                  active && "bg-lilac/80 px-1.5 py-1 text-primary",
                )}
              >
                <RankBadge rank={rank} active={active} />
                {active ? (
                  <div className="rounded-xl bg-white/45 px-2.5 py-1.5">
                    <div className="mb-1 text-[11px] font-medium text-muted">
                      Rank 7 · %68
                    </div>
                    <Progress value={68} />
                  </div>
                ) : (
                  <span />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
