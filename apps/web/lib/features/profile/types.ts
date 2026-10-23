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
  /** Sonraki rank'in adı (ranks tablosu); en yüksek rank'te null. */
  nextRankName?: string | null;
  /**
   * profiles ya da ranks okunamadı (ya da ranks boş geldi): XP ve rank alanları varsayılandır (gerçek değil). Ad ve
   * e-posta yine kullanılabilir;
   * XP/rank gösteren ekranlar bu durumda değer yerine "yüklenemedi" göstermeli.
   */
  incomplete?: boolean;
};
