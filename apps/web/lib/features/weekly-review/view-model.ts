import { formatInteger, formatKg, formatSignedKg } from "../nutrition/view-model.ts";
import { isStoredReviewCurrent, type StoredWeeklyReview, type WeeklyReviewObservation, type WeeklyStats } from "./stats.ts";

// Haftalık değerlendirme panelinin saf görünüm modeli: sayı satırları ve metnin kaynağı (Lumi ya da kural tabanlı).
// Tarayıcıya dokunmaz; birim testleri tests/unit/weekly-review-model.test.mjs içindedir.

/** Satırın kabı: sıvı rengi `LiquidTone` anlamlarıyla aynı (mor görev/protein, yeşil kalori, amber hedefin ters yanı, mavi su). */
export type StatRowTone = "pri" | "ok" | "warn" | "help";

/** Değerin altındaki kısa parça; `tone` hedefe göre durumu renklendirir (Beslenme'nin hafta görünümüyle aynı kural). */
export type StatDetail = { text: string; tone?: "good" | "warn" };

export type StatRow = {
  key: "tasks" | "kcal" | "protein" | "water" | "weight";
  label: string;
  tone: StatRowTone | null;
  value: string;
  /** Kaptaki sıvı (0–100); oranı olmayan satırda null (kap çizilmez). */
  percent: number | null;
  /** Arayüz " · " ile birleştirir; dar ekranda parçalar bölünmeden alt satıra iner. */
  detail: StatDetail[];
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

function parts(...items: (StatDetail | string | null | false)[]): StatDetail[] {
  return items.filter((item): item is StatDetail | string => Boolean(item)).map((item) => (typeof item === "string" ? { text: item } : item));
}

function spokenDetail(detail: StatDetail[]) {
  return detail.length ? `. ${detail.map((part) => part.text).join(", ")}` : "";
}

function toneOf(tone: "good" | "warn" | "neutral"): StatDetail["tone"] {
  return tone === "neutral" ? undefined : tone;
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
      spoken: "Görevler: bu hafta görev planlanmadı",
    });
  } else {
    const detail = parts(tasks.bestDay && `En verimli ${tasks.bestDay.name}`, tasks.streakDays >= 2 && `${tasks.streakDays} günlük seri`);
    rows.push({
      key: "tasks",
      label: "Görevler",
      tone: "pri",
      value: `${tasks.completed} / ${tasks.planned}`,
      percent: ratio(tasks.completed, tasks.planned),
      detail,
      spoken: `Görevler: ${tasks.planned} görevden ${tasks.completed} tamamlandı, yüzde ${tasks.rate ?? 0}${spokenDetail(detail)}`,
    });
  }

  // Beslenme hedefi kurulmamış ve hiç kayıt yoksa beslenme satırları gösterilmez (özellik kullanılmıyor).
  if (nutrition.hasProfile || nutrition.loggedDays > 0) {
    // Kayıt istikrarı her zaman yazılır: ortalamanın kaç güne dayandığı görünsün (eksik gün ortalamaya girmez).
    const logged = `${nutrition.loggedDays}/7 gün kayıt${stats.inProgress ? " (ortalama bugün hariç)" : ""}`;
    if (nutrition.averageKcal === null) {
      rows.push({
        key: "kcal",
        label: "Kalori",
        tone: "ok",
        value: nutrition.loggedDays === 0 ? "Kayıt yok" : "Ortalama yok",
        percent: nutrition.kcalTarget !== null ? 0 : null,
        detail: nutrition.loggedDays === 0 ? [] : parts(logged),
        spoken: nutrition.loggedDays === 0 ? "Kalori: bu hafta öğün kaydı yok" : "Kalori: ortalama için bitmiş kayıtlı gün yok",
      });
    } else {
      const position =
        nutrition.position === "near"
          ? "Hedefe yakın"
          : nutrition.position !== null && nutrition.avgDiff !== null
            ? `Hedefin ${formatInteger(Math.abs(nutrition.avgDiff))} kcal ${nutrition.position === "below" ? "altında" : "üstünde"}`
            : null;
      // Az kayıtla (1-3 gün) konum renklendirilmez: eksik kayıt "hedefin altında" diye başarı gibi görünmesin.
      const detail = parts(
        nutrition.kcalTarget !== null && `Hedef ${formatInteger(nutrition.kcalTarget)}`,
        position !== null && { text: position, tone: nutrition.coverage === "ok" ? toneOf(nutrition.tone) : undefined },
        logged,
      );
      rows.push({
        key: "kcal",
        label: "Kalori",
        tone: nutrition.tone === "warn" ? "warn" : "ok",
        value: `${formatInteger(nutrition.averageKcal)} kcal`,
        percent: ratio(nutrition.averageKcal, nutrition.kcalTarget),
        detail,
        spoken: `Kalori: günlük ortalama ${formatInteger(nutrition.averageKcal)} kcal${spokenDetail(detail)}`,
      });
    }

    if (nutrition.proteinTargetG !== null && nutrition.averageProteinG !== null) {
      // Hedefe ulaşılan gün yoksa "0 gün" yazılmaz: kap ve hedef bunu zaten gösterir.
      const detail = parts(`Hedef ${nutrition.proteinTargetG} g`, Boolean(nutrition.proteinTargetDays) && `${nutrition.proteinTargetDays} gün hedefte`);
      rows.push({
        key: "protein",
        label: "Protein",
        tone: "pri",
        value: `${nutrition.averageProteinG} g`,
        percent: ratio(nutrition.averageProteinG, nutrition.proteinTargetG),
        detail,
        spoken: `Protein: günlük ortalama ${nutrition.averageProteinG} gram${spokenDetail(detail)}`,
      });
    }
  }

  if (water.loggedDays > 0 && water.averageMl !== null) {
    const detail = parts(
      water.targetMl !== null && `Hedef ${litres(water.targetMl)}`,
      water.targetDays ? `${water.targetDays} gün hedefte` : `${water.loggedDays} gün kayıt`,
    );
    rows.push({
      key: "water",
      label: "Su",
      tone: "help",
      value: litres(water.averageMl),
      percent: ratio(water.averageMl, water.targetMl),
      detail,
      spoken: `Su: günlük ortalama ${litres(water.averageMl).replace(" L", " litre")}${spokenDetail(detail)}`,
    });
  }

  if (weight.count > 0 && weight.averageKg !== null) {
    const detail =
      weight.diffKg !== null
        ? parts({ text: `Geçen haftaya göre ${formatSignedKg(weight.diffKg)} kg`, tone: toneOf(weight.tone) })
        : parts(`${weight.count} kayıt`);
    rows.push({
      key: "weight",
      label: "Kilo",
      tone: null,
      value: `${formatKg(weight.averageKg)} kg`,
      percent: null,
      detail,
      spoken: `Kilo: haftalık ortalama ${formatKg(weight.averageKg)} kilogram${spokenDetail(detail)}`,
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
