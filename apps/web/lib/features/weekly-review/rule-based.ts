import { formatInteger, formatKg } from "../nutrition/view-model.ts";
import type { WeeklyReviewObservation, WeeklyReviewTopic, WeeklyStats } from "./stats.ts";

// Kural tabanlı haftalık değerlendirme: Lumi'ye ulaşılamadığında (hak dolu, çevrimdışı, sağlayıcı hatası, yapılandırma
// yok) ya da saklı metin eskidiğinde gösterilir. Aynı sayılardan (stats.ts) en çok 3 gözlem ve tek öneri seçer; her hafta
// aynı metin çıkmasın diye adaylar verinin kendisine göre ağırlıklanır. Dil yargısızdır: hedefin üstü/altı bir durum
// olarak söylenir, "başarısız", suçlama ve ünlem yoktur. Veri azsa önce bu söylenir.

type Candidate = WeeklyReviewObservation & { weight: number };

/** Sayıdan sonra gelen iyelik + bulunma eki, okunuşa göre: 2 → "sinde" ("7 günün 2'sinde"), 6 → "sında", 3 → "ünde". */
export function numberLocativeSuffix(value: number) {
  const n = Math.abs(Math.trunc(value));
  const byDigit = ["", "inde", "sinde", "ünde", "ünde", "inde", "sında", "sinde", "inde", "unda"];
  const byTens = ["", "unda", "sinde", "unda", "ında", "sinde", "ında", "inde", "inde", "ında"];
  if (n === 0) return "ında";
  if (n % 10 !== 0) return byDigit[n % 10];
  if (n % 100 === 0) return n % 1000 === 0 ? "inde" : "ünde";
  return byTens[(n % 100) / 10];
}

/** "7 günün 5'inde" */
function daysOf(total: number, part: number) {
  return `${total} günün ${part}'${numberLocativeSuffix(part)}`;
}

function litres(ml: number) {
  return formatKg(ml / 1000).replace(/,0$/, "");
}

function taskCandidates(stats: WeeklyStats): Candidate[] {
  const { tasks } = stats;
  const out: Candidate[] = [];
  if (tasks.coverage === "none") {
    if (stats.hasAnyData) out.push({ topic: "tasks", text: "Bu hafta görev planlanmamış.", weight: 20 });
    return out;
  }
  if (tasks.coverage === "low") {
    out.push({ topic: "tasks", text: `Bu hafta ${tasks.planned} görev planlandı; görev tarafında yorum için veri az.`, weight: 60 });
    return out;
  }
  const previousRate = tasks.previous && tasks.previous.planned >= 3 ? tasks.previous.rate : null;
  if (previousRate !== null && tasks.rate !== null && Math.abs(tasks.rate - previousRate) >= 10) {
    out.push({
      topic: "tasks",
      text: `Tamamlama oranın geçen hafta %${previousRate}, bu hafta %${tasks.rate}.`,
      weight: 70 + Math.min(20, Math.abs(tasks.rate - previousRate) / 2),
    });
  }
  if (tasks.streakDays >= 3) {
    out.push({
      topic: "tasks",
      text: stats.inProgress ? `Şu an ${tasks.streakDays} günlük serin var.` : `Hafta ${tasks.streakDays} günlük seriyle bitti.`,
      weight: 55 + Math.min(10, tasks.streakDays),
    });
  }
  // bestDay yalnız açık ara önde bir gün varken dolu (stats.ts > pickBestDay); eşitlikte gözlem ve öneri bir gün söylemez.
  if (tasks.bestDay) {
    out.push({ topic: "tasks", text: `En çok görevi ${tasks.bestDay.name} günü bitirdin: ${tasks.bestDay.completed} görev.`, weight: 50 });
  }
  out.push({ topic: "tasks", text: `${daysOf(7, tasks.activeDays)} görev tamamladın.`, weight: 40 });
  return out;
}

function nutritionCandidates(stats: WeeklyStats): Candidate[] {
  const { nutrition } = stats;
  const out: Candidate[] = [];
  if (nutrition.coverage === "none") {
    if (nutrition.hasProfile && stats.hasAnyData) out.push({ topic: "nutrition", text: "Bu hafta öğün kaydı yok.", weight: 30 });
    return out;
  }
  if (nutrition.coverage === "low") {
    // Dürüstlük önce: az kayıtla ortalama yanıltıcı olabilir; eğilim çıkarılmaz.
    out.push({
      topic: "nutrition",
      text: `Öğün kaydı ${daysOf(nutrition.countedDays, nutrition.averagedDays)} var; kalori ortalaması yalnız bu günlere dayanıyor.`,
      weight: 100,
    });
    return out;
  }
  if (nutrition.weekendDiff !== null && Math.abs(nutrition.weekendDiff) >= 300) {
    out.push({
      topic: "nutrition",
      text: `Hafta sonu kalori ortalaman hafta içinden ${formatInteger(Math.abs(nutrition.weekendDiff))} kcal daha ${nutrition.weekendDiff > 0 ? "yüksek" : "düşük"}.`,
      weight: 75,
    });
  }
  if (nutrition.averageKcal !== null && nutrition.position !== null && nutrition.avgDiff !== null) {
    out.push(
      nutrition.position === "near"
        ? { topic: "nutrition", text: `Kalori ortalaman hedefe yakın: ${formatInteger(nutrition.averageKcal)} kcal.`, weight: 40 }
        : {
            topic: "nutrition",
            text: `Kalori ortalaman hedefin ${formatInteger(Math.abs(nutrition.avgDiff))} kcal ${nutrition.position === "below" ? "altında" : "üstünde"}.`,
            weight: 60,
          },
    );
  } else if (nutrition.averageKcal !== null) {
    out.push({ topic: "nutrition", text: `Günlük kalori ortalaman ${formatInteger(nutrition.averageKcal)} kcal.`, weight: 25 });
  }
  if (nutrition.proteinTargetG !== null && nutrition.averageProteinG !== null && nutrition.proteinTargetDays !== null && nutrition.averagedDays >= 3) {
    const reached = nutrition.proteinTargetDays;
    out.push(
      reached === 0
        ? {
            topic: "nutrition",
            text: `Protein ortalaman ${nutrition.averageProteinG} g, hedefin ${nutrition.proteinTargetG} g.`,
            weight: 65,
          }
        : {
            topic: "nutrition",
            text: `Protein hedefine ${daysOf(nutrition.averagedDays, reached)} ulaştın; ortalama ${nutrition.averageProteinG} g.`,
            weight: reached * 2 <= nutrition.averagedDays ? 65 : 35,
          },
    );
  }
  return out;
}

function waterCandidates(stats: WeeklyStats): Candidate[] {
  const { water } = stats;
  if (water.coverage !== "ok" || water.targetMl === null || water.targetDays === null || water.averageMl === null) return [];
  if (water.targetDays === 0) {
    return [{ topic: "water", text: `Su ortalaman ${litres(water.averageMl)} litre, hedefin ${litres(water.targetMl)} litre.`, weight: 50 }];
  }
  return [
    {
      topic: "water",
      text: `Su hedefine ${daysOf(water.loggedDays, water.targetDays)} ulaştın.`,
      weight: water.targetDays * 2 <= water.loggedDays ? 50 : 30,
    },
  ];
}

function weightCandidates(stats: WeeklyStats): Candidate[] {
  const { weight } = stats;
  if (weight.diffKg === null) return [];
  if (weight.diffKg === 0) return [{ topic: "weight", text: "Haftalık ortalama kilon geçen haftayla aynı.", weight: 35 }];
  return [
    {
      topic: "weight",
      text: `Haftalık ortalama kilon geçen haftaya göre ${formatKg(Math.abs(weight.diffKg))} kg ${weight.diffKg < 0 ? "azaldı" : "arttı"}.`,
      weight: 50,
    },
  ];
}

/** En çok 3 gözlem: her konudan en ağırı, sonra ağırlık sırası. */
export function ruleBasedObservations(stats: WeeklyStats): WeeklyReviewObservation[] {
  if (!stats.hasAnyData) return [{ topic: "general", text: "Bu hafta görev ya da öğün kaydı görünmüyor." }];
  const best = new Map<WeeklyReviewTopic, Candidate>();
  for (const candidate of [...taskCandidates(stats), ...nutritionCandidates(stats), ...waterCandidates(stats), ...weightCandidates(stats)]) {
    const current = best.get(candidate.topic);
    if (!current || candidate.weight > current.weight) best.set(candidate.topic, candidate);
  }
  return [...best.values()]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3)
    .map(({ topic, text }) => ({ topic, text }));
}

/** Tek öneri: verisi en zayıf ya da en kolay iyileşecek alan; hiçbiri değilse ritmi koruma. */
export function ruleBasedSuggestion(stats: WeeklyStats): string {
  const { tasks, nutrition, water } = stats;
  if (!stats.hasAnyData || tasks.coverage === "none") {
    return "Gelecek hafta her güne tek bir küçük görev koyarak başla.";
  }
  if (nutrition.hasProfile && nutrition.coverage !== "ok") {
    return "Gelecek hafta öğünlerini her gün kaydetmeyi dene; ortalama o zaman gerçek tabloyu gösterir.";
  }
  if (tasks.rate !== null && tasks.rate < 60 && tasks.planned >= 7) {
    const perDay = Math.max(1, Math.round((tasks.planned / 7) * 0.75));
    return `Gelecek hafta güne en çok ${perDay} görev koymayı dene; daha az ama net bir liste bitirmeyi kolaylaştırır.`;
  }
  if (nutrition.proteinTargetDays !== null && nutrition.averagedDays >= 3 && nutrition.proteinTargetDays * 2 <= nutrition.averagedDays) {
    return "Protein için kahvaltıya yumurta, yoğurt ya da peynir eklemeyi dene.";
  }
  if (nutrition.weekendDiff !== null && nutrition.weekendDiff >= 300) {
    return "Hafta sonu için bir öğünü önceden planlamayı dene.";
  }
  if (water.coverage === "ok" && water.targetDays !== null && water.targetDays * 2 <= water.loggedDays) {
    return "Suyu güne yaymak için sabah ve öğleden sonra birer bardak ekle.";
  }
  if (tasks.bestDay) {
    return `Zor işleri ${tasks.bestDay.name} gününe koymayı dene; bu hafta en verimli günün oydu.`;
  }
  return "Bu ritmi koru; gelecek hafta için tek bir küçük hedef seç.";
}

export function buildRuleBasedReview(stats: WeeklyStats) {
  return { observations: ruleBasedObservations(stats), suggestion: ruleBasedSuggestion(stats) };
}
