// İlerleme ekranının saf görünüm modeli: analitik (get_task_dashboard_analytics) ve profilden kartların
// metnini ve sayılarını türetir. Tip importları ve saf rank-label dışında bağımlılık yok; birim testleri
// (tests/unit/progress-model.test.mjs) dosyayı doğrudan Node ile çalıştırır.
import type { DailyTaskStat, StreakAnalytics } from "@/lib/features/analytics/types";
import type { DashboardProfile } from "@/lib/features/profile/types";
import type { Suggestion } from "@/lib/dashboard-data";
// Göreli yol ve .ts uzantısı: birim testi bu dosyayı Node ile doğrudan çalıştırır ("@/" çözülmez).
import { rankDative } from "../../lib/features/profile/rank-label.ts";

export { nextRankLabel, numberDativeSuffix, rankDative } from "../../lib/features/profile/rank-label.ts";

const DAY_MS = 86_400_000;

// getUTCDay sırası (0 = Pazar). Kısaltmalar prototiple aynı (seri: "Pz Pt Sa…", çubuklar: "Paz Pzt Sal…").
const WEEKDAY_TINY = ["Pz", "Pt", "Sa", "Ça", "Pe", "Cu", "Ct"];
const WEEKDAY_SHORT = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
const WEEKDAY_LONG = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
// "Zor işleri perşembelere koy" gibi çoğul yönelme hâli.
const WEEKDAY_PLURAL_DATIVE = ["pazarlara", "pazartesilere", "salılara", "çarşambalara", "perşembelere", "cumalara", "cumartesilere"];
const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

const numberFormat = new Intl.NumberFormat("tr-TR");

export function formatNumber(value: number) {
  return numberFormat.format(value);
}

function keyToUtc(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function utcToKey(ms: number) {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function shiftDateKey(key: string, days: number) {
  return utcToKey(keyToUtc(key) + days * DAY_MS);
}

function weekdayIndex(key: string) {
  return new Date(keyToUtc(key)).getUTCDay();
}

/** "21 Ekim Salı" (ekran okuyucu etiketleri için). */
export function longDayLabel(key: string) {
  const date = new Date(keyToUtc(key));
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${WEEKDAY_LONG[date.getUTCDay()]}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Seri

export type StreakDotState = "done" | "missed" | "pending";

export type StreakDot = {
  date: string;
  state: StreakDotState;
  isToday: boolean;
  /** Görünür kısaltma ("Pz"). */
  tiny: string;
  /** Ekran okuyucu metni ("21 Ekim Salı: tamamlandı"). */
  label: string;
};

export function buildStreakDots(days: StreakAnalytics["days"]): StreakDot[] {
  return days.map((day) => {
    const state: StreakDotState = day.state === "done" ? "done" : day.today ? "pending" : "missed";
    const status =
      state === "done" ? "görev tamamlandı" : state === "pending" ? "bugün, henüz tamamlanan görev yok" : "tamamlanan görev yok";
    return {
      date: day.date,
      state,
      isToday: day.today,
      tiny: WEEKDAY_TINY[weekdayIndex(day.date)],
      label: `${longDayLabel(day.date)}: ${status}`,
    };
  });
}

export type StreakCopy = { title: string; detail: string; active: boolean };

// Seri bugünden geriye sayılır (RPC): bugün tamamlanan görev yoksa seri 0'dır; dün tamamlandıysa bugün
// bir görevle sürer. Metin bu kuralı açıkça söyler, sayı uydurmaz.
export function streakCopy(currentStreak: number, bestStreak: number, dots: StreakDot[]): StreakCopy {
  if (currentStreak > 0) {
    // Bölünmez boşluk: dar ekranda satır "yarın 13 / olsun" diye kırılmasın, ifade bütün olarak alta insin.
    const tomorrow = `yarın ${currentStreak + 1} olsun`;
    const record =
      bestStreak > currentStreak
        ? `Rekorun ${bestStreak} gün`
        : currentStreak === 1
          ? "Seri başladı"
          : "Bu senin rekorun";
    return { title: `${currentStreak} günlük seri`, detail: `${record} · ${tomorrow}`, active: true };
  }

  // Başlıklar durum bildirir; "Seriyi başlat" önerisi (buildSuggestions) İçgörüler'de ayrıca görünebildiği için
  // aynı cümle burada tekrar edilmez.
  const yesterdayDone = dots.length >= 2 && dots[dots.length - 2].state === "done";
  const record = bestStreak > 0 ? `Rekorun ${bestStreak} gün · ` : "";
  if (yesterdayDone) {
    return { title: "Seri seni bekliyor", detail: `${record}bugün bir görev bitir, seri sürsün`, active: false };
  }
  if (bestStreak > 0) {
    return { title: "Yeni seri zamanı", detail: `${record}bugün bir görev bitir, yeni seri başlasın`, active: false };
  }
  return { title: "Henüz seri yok", detail: "Bugün bir görev bitir, ilk serin başlasın", active: false };
}

// ---------------------------------------------------------------------------------------------------------------
// Rank ve XP

export type RankView = {
  rankName: string;
  /** En yüksek rank'te null. */
  nextRankName: string | null;
  totalXp: number;
  currentMinXp: number;
  nextMinXp: number | null;
  /** Sonraki rank'e kalan XP; en yüksek rank'te null. */
  remainingXp: number | null;
  /** Mevcut rank aralığındaki ilerleme, 0–100. */
  percent: number;
};

export function buildRankView(profile: DashboardProfile): RankView {
  const nextMinXp = profile.nextRankMinXp;
  if (nextMinXp === null) {
    return {
      rankName: profile.rankName,
      nextRankName: null,
      totalXp: profile.totalXp,
      currentMinXp: profile.currentRankMinXp,
      nextMinXp: null,
      remainingXp: null,
      percent: 100,
    };
  }

  const span = Math.max(nextMinXp - profile.currentRankMinXp, 1);
  const percent = Math.min(100, Math.max(0, Math.round(((profile.totalXp - profile.currentRankMinXp) / span) * 100)));
  return {
    rankName: profile.rankName,
    nextRankName: profile.nextRankName ?? `Rank ${profile.currentRank + 1}`,
    totalXp: profile.totalXp,
    currentMinXp: profile.currentRankMinXp,
    nextMinXp,
    remainingXp: Math.max(nextMinXp - profile.totalXp, 0),
    percent,
  };
}

/** Görev ödülü (create/update_task_with_label): Acil 30, Yüksek 20, Orta ve Düşük 10 XP. */
export const XP_REWARDS = [
  { label: "Düşük–Orta", xp: 10 },
  { label: "Yüksek", xp: 20 },
  { label: "Acil", xp: 30 },
] as const;

// ---------------------------------------------------------------------------------------------------------------
// Son 7 gün

export type WeekDay = {
  date: string;
  completed: number;
  total: number;
  xp: number;
  isToday: boolean;
  /** "Çar" */
  short: string;
  /** "Çarşamba" */
  long: string;
  /** "15 Ekim Çarşamba" */
  label: string;
};

export type WeekSummary = {
  days: WeekDay[];
  completed: number;
  total: number;
  xp: number;
  /** Planlanan görev yoksa null. */
  completionRate: number | null;
  /** En çok görev tamamlanan gün (eşitlikte en eskisi); hiç tamamlanan yoksa null. */
  best: WeekDay | null;
  /**
   * Çubuk ölçeği: haftanın en yüksek günü, en az 3. En yoğun gün izi doldurur, diğerleri ona göre okunur (sabit 7
   * ölçeğinde günde 1–3 görevlik bir hafta izin alt kısmında kalıyor, izler boş görünüyordu). Taban 3: tek görevlik gün
   * dolu çubuk gibi görünmez. Sayılar her çubuğun üstünde yazılı.
   */
  scaleMax: number;
};

/** Bugün dahil son 7 gün (RPC'nin 14 günlük penceresi bu aralığı her zaman kapsar). */
export function summarizeLastSevenDays(stats: DailyTaskStat[], todayKey: string): WeekSummary {
  const byDate = new Map(stats.map((stat) => [stat.date as string, stat]));
  const days: WeekDay[] = Array.from({ length: 7 }, (_, index) => {
    const date = shiftDateKey(todayKey, index - 6);
    const stat = byDate.get(date);
    const weekday = weekdayIndex(date);
    return {
      date,
      completed: stat?.completedCount ?? 0,
      total: stat?.totalCount ?? 0,
      xp: stat?.xp ?? 0,
      isToday: date === todayKey,
      short: WEEKDAY_SHORT[weekday],
      long: WEEKDAY_LONG[weekday],
      label: longDayLabel(date),
    };
  });

  const completed = days.reduce((sum, day) => sum + day.completed, 0);
  const total = days.reduce((sum, day) => sum + day.total, 0);
  const xp = days.reduce((sum, day) => sum + day.xp, 0);
  const best = days.reduce<WeekDay | null>((winner, day) => (day.completed > (winner?.completed ?? 0) ? day : winner), null);

  return {
    days,
    completed,
    total,
    xp,
    completionRate: total > 0 ? Math.round((completed / total) * 100) : null,
    best,
    scaleMax: Math.max(3, ...days.map((day) => day.completed)),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// İçgörüler: son 7 günün verisi (kartla aynı pencere) + kural tabanlı öneriler (buildSuggestions)

export type InsightPart = { text: string; strong?: boolean };
export type InsightRow = { key: string; parts: InsightPart[] };

export type InsightOptions = {
  /**
   * Seri kartı ekranda: "Seriyi başlat" önerisi (bugün tamamlanan görev yok) seri kartının "bugün bir görev bitir"
   * çağrısını tekrar eder, süzülür. Seri kartı yokken (analitik yüklenemedi) öneri kalır.
   */
  streakShown?: boolean;
};

// Satırlar yalnız kartların zaten söylemediği bilgiyi verir: "Son 7 günde tamamlanan görev yok" gibi bir satır Son 7 gün
// kartının sıfırlarını tekrar ederdi; hiç satır yoksa kart kendi boş durum metnini gösterir.
export function buildInsightRows(
  week: WeekSummary | null,
  rank: RankView | null,
  suggestions: Suggestion[],
  options: InsightOptions = {},
): InsightRow[] {
  const rows: InsightRow[] = [];

  if (week) {
    // "En verimli gün" tek bir aktif günle anlamsız; en az iki günde görev tamamlanmış olmalı.
    const activeDays = week.days.filter((day) => day.completed > 0).length;
    if (week.best && activeDays >= 2) {
      rows.push({
        key: "best-day",
        parts: [
          { text: "En verimli günün " },
          { text: week.best.long, strong: true },
          {
            text: `: ${week.best.completed} görev tamamladın. Zor işleri ${WEEKDAY_PLURAL_DATIVE[weekdayIndex(week.best.date)]} koymayı dene.`,
          },
        ],
      });
    }

    if (week.completionRate !== null && week.completed > 0) {
      rows.push({
        key: "rhythm",
        parts: [
          { text: "Son 7 günde tamamlama oranın " },
          { text: `%${week.completionRate}`, strong: true },
          {
            text:
              week.completionRate >= 70
                ? ". Ritmin güçlü, böyle devam."
                : ". Güne daha az ama net görev koymak oranı yükseltir.",
          },
        ],
      });
    }

    if (week.xp > 0) {
      const parts: InsightPart[] = [{ text: "Son 7 günde " }, { text: `${formatNumber(week.xp)} XP`, strong: true }, { text: " kazandın." }];
      // Tahmin yalnız anlamlı bir ufukta (≤ 60 gün) söylenir.
      const days = rank?.remainingXp ? Math.max(1, Math.ceil(rank.remainingXp / (week.xp / 7))) : null;
      if (rank?.nextRankName && days !== null && days <= 60) {
        parts.push(
          { text: " Bu tempoyla " },
          { text: rankDative(rank.nextRankName), strong: true },
          { text: ` yaklaşık ${days} günde ulaşırsın.` },
        );
      }
      rows.push({ key: "xp-pace", parts });
    }
  }

  for (const suggestion of suggestions) {
    if (options.streakShown && suggestion.id === "start-streak") continue;
    rows.push({
      key: `suggestion-${suggestion.id}`,
      parts: [{ text: `${suggestion.title}.`, strong: true }, { text: ` ${suggestion.description}` }],
    });
  }

  return rows;
}
