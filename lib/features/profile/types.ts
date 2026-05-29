export type DashboardProfile = {
  displayName: string;
  email: string;
  avatarUrl: string | null;
  initials: string;
  totalXp: number;
  currentRank: number;
  rankName: string;
  currentRankMinXp: number;
  nextRankMinXp: number | null;
};
