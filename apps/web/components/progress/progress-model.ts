// İlerleme ekranının saf görünüm modeli: analitik (get_task_dashboard_analytics) ve profilden kartların
// metnini ve sayılarını türetir. Tip importları ve saf yardımcılar (rank-label, göreli gün, en verimli gün) dışında
// bağımlılık yok; birim testleri
// (tests/unit/progress-model.test.mjs) dosyayı doğrudan Node ile çalıştırır.
import type { DailyTaskStat, StreakAnalytics } from "@/lib/features/analytics/types";
import type { DashboardProfile } from "@/lib/features/profile/types";
import type { Suggestion } from "@/lib/dashboard-data";
// Göreli yol ve .ts uzantısı: birim testi bu dosyayı Node ile doğrudan çalıştırır ("@/" çözülmez).
import { pickBestDay } from "../../lib/features/analytics/best-day.ts";
import { withRelativeDay } from "../../lib/features/date/relative-day.ts";
import { rankDative } from "../../lib/features/profile/rank-label.ts";

export { nextRankLabel, numberDativeSuffix, rankDative } from "../../lib/features/profile/rank-label.ts";

const DAY_MS = 86_400_000;

// Gezinme hedefleri (lib/navigation.ts dashboardNavItems ile aynı yollar; bu dosya Node'da doğrudan çalıştığı için "@/"
// içe aktarılmaz).
const TODAY_HREF = "/dashboard/today";
const PLAN_HREF = "/dashboard/plan";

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
// bir görevle sürer. Alt satır tek bilgi taşır (rekor ya da yapılacak tek adım); boşsa gösterilmez.
export function streakCopy(currentStreak: number, bestStreak: number, dots: StreakDot[]): StreakCopy {
  if (currentStreak > 0) {
    // Tek günlük seride "Seri başladı" başlığı tekrar ederdi; alt satır yok.
    const detail =
      bestStreak > currentStreak ? `Rekorun ${bestStreak} gün` : currentStreak > 1 ? "Bu senin rekorun" : "";
    return { title: `${currentStreak} günlük seri`, detail, active: true };
  }

  // Başlıklar durum bildirir; "Seriyi başlat" önerisi (buildSuggestions) İçgörüler'de süzülür (seri kartı aynı durumu
  // zaten söyler).
  const yesterdayDone = dots.length >= 2 && dots[dots.length - 2].state === "done";
  if (yesterdayDone) {
    return { title: "Seri seni bekliyor", detail: "Bugün bir görev bitir, seri sürsün", active: false };
  }
  if (bestStreak > 0) {
    return { title: "Yeni seri zamanı", detail: `Rekorun ${bestStreak} gün`, active: false };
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
  /**
   * En verimli gün: en çok görev tamamlanan gün, yalnız açık ara öndeyse (pickBestDay, lib/features/analytics/best-day.ts;
   * haftalık değerlendirmeyle aynı kural). Eşitlikte, tek aktif günde ya da bir görevlik farkta null: kart ve İçgörüler o
   * zaman bir gün iddia etmez.
   */
  best: WeekDay | null;
  /**
   * Çubuk ölçeği: haftanın en yüksek günü, en az 3. En yoğun gün izi doldurur, diğerleri ona göre okunur (sabit 7
   * ölçeğinde günde 1–3 görevlik bir hafta izin alt kısmında kalıyor, izler boş görünüyordu). Taban 3: tek görevlik gün
   * dolu çubuk gibi görünmez. Sayı, görev tamamlanan günlerde çubuğun üstünde yazılı.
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
  return {
    days,
    completed,
    total,
    xp,
    completionRate: total > 0 ? Math.round((completed / total) * 100) : null,
    best: pickBestDay(days, (day) => day.completed),
    scaleMax: Math.max(3, ...days.map((day) => day.completed)),
  };
}

/**
 * Çubuğa dokununca açılan gün özeti: başlık "Bugün · 21 Ekim Salı" (Plan ve Gün Akışı'yla aynı yazım), ayrıntı
 * ["3 / 5 görev tamamlandı", "40 XP"] (arayüz " · " ile birleştirir; dar ekranda parçalar bölünmeden alt satıra iner),
 * Plan'da o gün.
 */
export type DaySummary = { title: string; detail: string[]; planHref: string };

export function daySummary(day: WeekDay): DaySummary {
  // Tamamlanan görev planlanandan fazla görünmesin (RPC sayıları aynı günün alt kümesi; yine de savunmacı).
  const total = Math.max(day.total, day.completed);
  const tasks = total === 0 ? "Planlanan görev yok" : `${day.completed} / ${total} görev tamamlandı`;
  return {
    title: day.isToday ? withRelativeDay("Bugün", day.label) : day.label,
    detail: day.xp > 0 ? [tasks, `${formatNumber(day.xp)} XP`] : [tasks],
    planHref: `${PLAN_HREF}?date=${day.date}`,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// İçgörüler: son 7 günün verisi (kartla aynı pencere) + kural tabanlı öneriler (buildSuggestions)

export type InsightPart = { text: string; strong?: boolean };
/** Her içgörünün tek eylemi gezinmedir (öneriler read-only; veri değiştirmez). */
export type InsightAction = { label: string; href: string };
export type InsightRow = { key: string; parts: InsightPart[]; action: InsightAction };

const goToday: InsightAction = { label: "Bugün'e git", href: TODAY_HREF };
const goPlan: InsightAction = { label: "Plana git", href: PLAN_HREF };

// Öneri → eylem: bugünün listesiyle ilgili olanlar Bugün'e, planı (gün dağılımı, mola bloğu) ilgilendirenler Plan'a.
const suggestionActions: Record<Suggestion["id"], InsightAction> = {
  "simplify-today": goToday,
  "start-streak": goToday,
  "energy-break": goPlan,
  "keep-rhythm": goToday,
};

export type InsightOptions = {
  /**
   * Seri kartı ekranda: "Seriyi başlat" önerisi (bugün tamamlanan görev yok) seri kartının söylediği durumu
   * ("Yeni seri zamanı", "Seri seni bekliyor") tekrar eder, süzülür. Seri kartı yokken (analitik yüklenemedi) öneri kalır.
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
    // Öneri yalnız açık ara önde bir gün varken (week.best: eşitlikte, tek aktif günde, az farkta null).
    if (week.best) {
      rows.push({
        key: "best-day",
        parts: [
          { text: "En verimli günün " },
          { text: week.best.long, strong: true },
          { text: `. Zor işleri ${WEEKDAY_PLURAL_DATIVE[weekdayIndex(week.best.date)]} koymayı dene.` },
        ],
        action: goPlan,
      });
    }

    if (week.completionRate !== null && week.completed > 0) {
      const strong = week.completionRate >= 70;
      rows.push({
        key: "rhythm",
        parts: [
          { text: "Son 7 günde tamamlama oranın " },
          { text: `%${week.completionRate}`, strong: true },
          { text: strong ? ". Ritmin güçlü." : ". Güne daha az ama net görev koymayı dene." },
        ],
        // Güçlü ritimde sıradaki iş Bugün'de; zayıfta öneri günlere daha az görev koymak (Plan).
        action: strong ? goToday : goPlan,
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
      rows.push({ key: "xp-pace", parts, action: goToday });
    }
  }

  for (const suggestion of suggestions) {
    if (options.streakShown && suggestion.id === "start-streak") continue;
    rows.push({
      key: `suggestion-${suggestion.id}`,
      parts: [{ text: `${suggestion.title}.`, strong: true }, { text: ` ${suggestion.description}` }],
      action: suggestionActions[suggestion.id] ?? goToday,
    });
  }

  return rows;
}
