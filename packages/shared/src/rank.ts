export type LumimateRankThreshold = {
  level: number;
  name: string;
  minXp: number;
};

export function selectRankForXp(thresholds: readonly LumimateRankThreshold[], totalXp: number) {
  return [...thresholds]
    .filter((rank) => rank.minXp <= totalXp)
    .sort((a, b) => b.minXp - a.minXp)[0] ?? null;
}

export function selectNextRankForXp(thresholds: readonly LumimateRankThreshold[], totalXp: number) {
  return [...thresholds]
    .filter((rank) => rank.minXp > totalXp)
    .sort((a, b) => a.minXp - b.minXp)[0] ?? null;
}
