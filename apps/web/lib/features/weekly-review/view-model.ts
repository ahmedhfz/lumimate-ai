import { formatInteger, formatKg, formatSignedKg } from "../nutrition/view-model.ts";
import { isStoredReviewCurrent, type StoredWeeklyReview, type WeeklyReviewObservation, type WeeklyStats } from "./stats.ts";

// Haftalık değerlendirme panelinin saf görünüm modeli: sayı satırları ve metnin kaynağı (Lumi ya da kural tabanlı).
// Tarayıcıya dokunmaz; birim testleri tests/unit/weekly-review-model.test.mjs içindedir.

/** Satırın kabı: sıvı rengi `LiquidTone` anlamlarıyla aynı (mor görev/protein, yeşil kalori, amber hedefin ters yanı, mavi su). */
export type StatRowTone = "pri" | "ok" | "warn" | "help";

export type StatRow = {
  key: "tasks" | "kcal" | "protein" | "water" | "weight";
  label: string;
  tone: StatRowTone | null;
  value: string;
  /** Kaptaki sıvı (0–100); oranı olmayan satırda null (kap çizilmez). */
  percent: number | null;
  /** Değerin altındaki kısa parçalar; arayüz " · " ile birleştirir, dar ekranda parçalar bölünmeden alt satıra iner. */
  detail: string[];
  /** Kilo farkının hedefe göre tonu (Beslenme'nin kilo kartıyla aynı kural). */
  detailTone: "good" | "warn" | null;
  /** Ekran okuyucu metni (kap ve kısaltmalar yerine). */
  spoken: string;
};

function ratio(value: number, target: number | null) {
  if (target === null || target <= 0) return null;
  // Hedefe oranlanan değer: hedefi aşan değer kabı ağzına kadar doldurmaz (sıvı yüzeyi görünür kalır), sıfır olmayan
  // değer görünür bir damla bırakır (DESIGN_SYSTEM.md > Seviye kuralı).
  if (value <= 0) return 0;
  return Math.max(6, Math.min(94, Math.round((value / target) * 94)));
}

function litres(ml: number) {
  return `${formatKg(ml / 1000).replace(/,0$/, "")} L`;
}

export function buildStatRows(stats: WeeklyStats): StatRow[] {
  const rows: StatRow[] = [];
  const { tasks, nutrition, water, weight } = stats;

  if (tasks.planned === 0) {
    rows.push({
      key: "tasks",
      label: "Görevler",
      tone: "pri",
      value: "Planlanmadı",
      percent: 0,
      detail: [],
      detailTone: null,
      spoken: "Görevler: bu hafta görev planlanmadı",
    });
  } else {
    const detail = [
      tasks.bestDay ? `En verimli ${tasks.bestDay.name}` : null,
      tasks.streakDays >= 2 ? `${tasks.streakDays} günlük seri` : null,
    ].filter((part): part is string => part !== null);
    rows.push({
      key: "tasks",
      label: "Görevler",
      tone: "pri",
      value: `${tasks.completed} / ${tasks.planned}`,
      percent: ratio(tasks.completed, tasks.planned),
      detail,
      detailTone: null,
      spoken: `Görevler: ${tasks.planned} görevden ${tasks.completed} tamamlandı, yüzde ${tasks.rate ?? 0}${detail.length ? `. ${detail.join(", ")}` : ""}`,
    });
  }

  // Beslenme hedefi kurulmamış ve hiç kayıt yoksa beslenme satırları gösterilmez (özellik kullanılmıyor).
  if (nutrition.hasProfile || nutrition.loggedDays > 0) {
    const logged = `${nutrition.loggedDays}/7 gün kayıt`;
    if (nutrition.averageKcal === null) {
      rows.push({
        key: "kcal",
        label: "Kalori",
        tone: "ok",
        value: nutrition.loggedDays === 0 ? "Kayıt yok" : "Ortalama yok",
        percent: nutrition.kcalTarget !== null ? 0 : null,
        detail: nutrition.loggedDays === 0 ? [] : [logged, "Bugün ortalamaya girmez"],
        detailTone: null,
        spoken: nutrition.loggedDays === 0 ? "Kalori: bu hafta öğün kaydı yok" : "Kalori: ortalama için bitmiş kayıtlı gün yok",
      });
    } else {
      const position =
        nutrition.position === "near"
          ? "hedefe yakın"
          : nutrition.position !== null && nutrition.avgDiff !== null
            ? `hedefin ${formatInteger(Math.abs(nutrition.avgDiff))} kcal ${nutrition.position === "below" ? "altında" : "üstünde"}`
            : null;
      const detail = [
        nutrition.kcalTarget !== null ? `Hedef ${formatInteger(nutrition.kcalTarget)}` : null,
        stats.inProgress ? `${logged} (ortalama bugün hariç)` : logged,
      ].filter((part): part is string => part !== null);
      rows.push({
        key: "kcal",
        label: "Kalori",
        tone: nutrition.tone === "warn" ? "warn" : "ok",
        value: `${formatInteger(nutrition.averageKcal)} kcal`,
        percent: ratio(nutrition.averageKcal, nutrition.kcalTarget),
        detail,
        detailTone: null,
        spoken: `Kalori: günlük ortalama ${formatInteger(nutrition.averageKcal)} kcal${position ? `, ${position}` : ""}. ${detail.join(", ")}`,
      });
    }

    if (nutrition.proteinTargetG !== null && nutrition.averageProteinG !== null) {
      const detail = [
        `Hedef ${nutrition.proteinTargetG} g`,
        nutrition.proteinTargetDays !== null ? `${nutrition.proteinTargetDays} gün hedefte` : null,
      ].filter((part): part is string => part !== null);
      rows.push({
        key: "protein",
        label: "Protein",
        tone: "pri",
        value: `${nutrition.averageProteinG} g`,
        percent: ratio(nutrition.averageProteinG, nutrition.proteinTargetG),
        detail,
        detailTone: null,
        spoken: `Protein: günlük ortalama ${nutrition.averageProteinG} gram. ${detail.join(", ")}`,
      });
    }
  }

  if (water.loggedDays > 0 && water.averageMl !== null) {
    const detail = [
      water.targetMl !== null ? `Hedef ${litres(water.targetMl)}` : null,
      water.targetDays !== null ? `${water.targetDays} gün hedefte` : `${water.loggedDays} gün kayıt`,
    ].filter((part): part is string => part !== null);
    rows.push({
      key: "water",
      label: "Su",
      tone: "help",
      value: litres(water.averageMl),
      percent: ratio(water.averageMl, water.targetMl),
      detail,
      detailTone: null,
      spoken: `Su: günlük ortalama ${litres(water.averageMl).replace(" L", " litre")}. ${detail.join(", ")}`,
    });
  }

  if (weight.count > 0 && weight.averageKg !== null) {
    const detail = weight.diffKg !== null ? [`Geçen haftaya göre ${formatSignedKg(weight.diffKg)} kg`] : [`${weight.count} kayıt`];
    rows.push({
      key: "weight",
      label: "Kilo",
      tone: null,
      value: `${formatKg(weight.averageKg)} kg`,
      percent: null,
      detail,
      detailTone: weight.tone === "neutral" ? null : weight.tone,
      spoken: `Kilo: haftalık ortalama ${formatKg(weight.averageKg)} kilogram. ${detail.join(", ")}`,
    });
  }

  return rows;
}

// ---------- Metnin kaynağı ------------------------------------------------------------------------------------------

/** Kural tabanlı metnin nedeni (panelde tek satır not); `null`: söylenecek bir şey yok (boş hafta). */
export type RuleReason = "unavailable" | "limit" | "offline";

export type NarrativeDecision = { action: "stored" } | { action: "generate" } | { action: "rule"; reason: RuleReason | null };

/**
 * Metin nereden gelir:
 * - Saklı Lumi metni bu sayılardan üretildiyse (parmak izi aynı) o.
 * - Hafta boşsa kural tabanlı (model çağrılmaz).
 * - Üretim hakkı dolduysa, çevrimdışıysa ya da bu oturumda bu sayılar için bir kez denenip olmadıysa kural tabanlı.
 * - Aksi halde Lumi yazar (ilk açılış ya da veri değişti).
 */
export function decideNarrative({
  stats,
  review,
  generationLimit,
  inputHash,
  online,
  failure,
}: {
  stats: WeeklyStats;
  review: StoredWeeklyReview | null;
  generationLimit: number;
  inputHash: string;
  online: boolean;
  /** Bu oturumda bu sayılar için yapılmış ve olmamış denemenin nedeni. */
  failure: RuleReason | null;
}): NarrativeDecision {
  if (isStoredReviewCurrent(review, inputHash)) return { action: "stored" };
  if (!stats.hasAnyData) return { action: "rule", reason: null };
  if ((review?.generationCount ?? 0) >= generationLimit) return { action: "rule", reason: "limit" };
  if (failure) return { action: "rule", reason: failure };
  if (!online) return { action: "rule", reason: "offline" };
  return { action: "generate" };
}

export const RULE_REASON_NOTES: Record<RuleReason, string> = {
  unavailable: "Lumi'ye şu an ulaşılamadı; gözlemler sayılardan çıkarıldı.",
  limit: "Bu hafta için Lumi'nin yazma hakkı doldu; gözlemler sayılardan çıkarıldı.",
  offline: "Çevrimdışısın; gözlemler sayılardan çıkarıldı.",
};

export type ReviewNarrative = {
  source: "ai" | "rule";
  observations: WeeklyReviewObservation[];
  suggestion: string;
  note: string | null;
};
