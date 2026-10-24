import type { DashboardProfile } from "@/lib/features/profile/types";

export type ProfileRow = {
  display_name?: string | null;
  avatar_url?: string | null;
  total_xp?: number | null;
  current_rank_id?: string | null;
};

export type RankRow = {
  id: string;
  name: string;
  level: number;
  min_xp: number;
};

export const fallbackProfile: DashboardProfile = {
  displayName: "Kullanıcı",
  email: "",
  avatarUrl: null,
  initials: "K",
  totalXp: 0,
  currentRank: 1,
  rankName: "Rank 1",
  currentRankMinXp: 0,
  nextRankMinXp: 100,
  nextRankName: "Rank 2",
  incomplete: true,
};

export function getInitials(name: string, email: string) {
  const source = name && name !== "Kullanıcı" ? name : email.split("@")[0] || "K";
  return source
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase("tr-TR"))
    .join("") || "K";
}

export function getAuthDisplayName(metadata: Record<string, unknown> | undefined) {
  const candidates = [
    metadata?.display_name,
    metadata?.full_name,
    metadata?.name,
  ];

  return candidates.find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim();
}

export function mapDashboardProfile(input: {
  profile: ProfileRow | null;
  ranks: RankRow[];
  authDisplayName?: string;
  email: string;
}): DashboardProfile {
  const totalXp = Number(input.profile?.total_xp ?? 0);
  const currentRank =
    input.ranks.filter((rank) => rank.min_xp <= totalXp).sort((a, b) => b.min_xp - a.min_xp)[0] ?? input.ranks[0];
  const nextRank = input.ranks.find((rank) => rank.min_xp > totalXp) ?? null;
  const displayName = input.profile?.display_name || input.authDisplayName || input.email.split("@")[0] || "Kullanıcı";

  return {
    displayName,
    email: input.email,
    avatarUrl: input.profile?.avatar_url ?? null,
    initials: getInitials(displayName, input.email),
    totalXp,
    currentRank: currentRank?.level ?? 1,
    rankName: currentRank?.name ?? "Rank 1",
    currentRankMinXp: currentRank?.min_xp ?? 0,
    nextRankMinXp: nextRank?.min_xp ?? null,
    nextRankName: nextRank?.name ?? null,
  };
}
