import type Anthropic from "@anthropic-ai/sdk";
import { SERVER_SIDE_FALLBACK_BETA } from "./anthropic-client.ts";
import { isRecord, type ValidationResult } from "./nutrition/common.ts";
import {
  WEEKLY_REVIEW_OBSERVATIONS_MAX,
  WEEKLY_REVIEW_TEXT_MAX,
  isWeeklyReviewTopic,
  WEEKLY_REVIEW_TOPICS,
  type WeeklyReviewObservation,
} from "../features/weekly-review/stats.ts";

// Haftalık değerlendirmenin model katmanı. Sayılar uygulamada hesaplanır (lib/features/weekly-review/stats.ts); model
// yalnız o hazır sayılardan 2-3 gözlem ve tek öneri yazar (structured output). Ham kayıt, görev başlığı ya da öğün adı
// modele gitmez. Metindeki her sayı girdide geçmek zorundadır: geçmeyen gözlem atılır, öneri geçersizse bütün cevap
// geçersizdir ve ekran kural tabanlı metne düşer.

/** v2: bestDay yalnız açık ara önde gün varken gelir; yoksa model "en verimli gün" demez. */
export const WEEKLY_REVIEW_PROMPT_VERSION = "weekly-review-v2";

/** Sohbetle aynı küçük model (`ANTHROPIC_MODEL`, varsayılan Haiku 5.5); haftada kullanıcı başına en çok 3 çağrı. */
export const DEFAULT_WEEKLY_REVIEW_MODEL = "claude-haiku-5-5";

export function getWeeklyReviewModel(env: Record<string, string | undefined> = process.env) {
  return env.ANTHROPIC_MODEL?.trim() || DEFAULT_WEEKLY_REVIEW_MODEL;
}

/**
 * Seçim ve kısıtlara uyum (sayı kuralı, ton) için `medium`: haftada bir, kısa çıktı; maliyet ihmal edilir (Haiku 5.5),
 * bekleme yalnız ilk açılışta. Thinking max_tokens'a dahildir.
 */
const WEEKLY_REVIEW_EFFORT = "medium" as const;
const WEEKLY_REVIEW_MAX_TOKENS = 8000;

export const WEEKLY_REVIEW_SYSTEM_PROMPT = `Sen LumiMate'in asistanı Lumi'sin ve kullanıcının haftalık değerlendirmesini yazıyorsun. Her zaman Türkçe yaz, kullanıcıya "sen" diye hitap et.

Girdi WEEK_STATS: uygulamanın kullanıcının bir haftası (Pazartesi-Pazar) için hesapladığı sayılar. Ham kayıt, görev adı ya da öğün adı yok; yalnız bu sayılarla çalış. Ekran bu sayıların çoğunu kullanıcıya zaten gösteriyor.

Alanlar:
- tasks: planned (planlanan görev), completed (tamamlanan), completionRatePercent, daysWithCompletedTask (en az bir görev tamamlanan gün), bestDay (açık ara en çok görev tamamlanan gün: en yakın günden en az 2 görev fazla; eşitlikte ya da az farkta bu alan yoktur), longestRunInWeekDays (hafta içindeki en uzun ardışık görev günü dizisi), streakDaysAtWeekEnd (haftanın sonunda süren seri), previousWeek (geçen hafta).
- nutrition: goal (lose: kilo vermek, maintain: korumak, gain: almak), loggedDays (öğün kaydı olan gün), averagedDays (ortalamaya giren gün), countedDays (hesaba giren gün), averageKcal (kayıtlı günlerin günlük ortalaması; kayıtsız gün sıfır sayılmaz), kcalTarget, position (near_target, below_target, above_target), differenceFromTargetKcal, fitsGoal (konum hedefin türüyle uyumlu mu), weekdayAverageKcal, weekendAverageKcal, weekendVsWeekday, averageProteinG, proteinTargetG, proteinTargetReachedDays, previousWeek.
- water: loggedDays (su kaydı olan gün), averageLitres, targetLitres, targetReachedDays.
- weight: entries (kilo kaydı), averageKg (haftalık ortalama), previousWeekAverageKg, change (direction: down, up, same; amountKg).
- coverage: none (veri yok), low (yorum için az), ok.
- week.endsToday true ise hafta bugün (Pazar) bitiyor: bugünkü öğünler ortalamaya girmedi, görevler bugüne kadar sayıldı.

Görev: 2-3 gözlem ve gelecek hafta için tek bir küçük öneri yaz.

Gözlemler:
- Her biri tek cümle, en çok 150 karakter.
- Ekrandaki düz sayıyı tekrar etmek yerine bir ilişki, değişim ya da örüntü söyle: geçen haftayla fark, hafta içi ile hafta sonu farkı, hedefe yakınlık, en verimli gün, seri, kayıt düzeni.
- bestDay yoksa en verimli günden söz etme; başka sayılardan bir gün seçme.
- Mümkünse farklı konulardan seç. coverage none olan konudan söz etme.
- coverage low olan konuda veri azlığını açıkça söyle; o konuda eğilim ya da sonuç çıkarma (ör. "Yalnız 2 günün öğün kaydı var; ortalama bu günlere dayanıyor.").
- Neden-sonuç uydurma. İki sayıyı yan yana koyabilirsin ama birini ötekinin sebebi gibi anlatma.
- Her gözleme konusunu ver: tasks, nutrition, water, weight; kayıt düzeni gibi genel konular general.

Öneri:
- Tek cümle, en çok 150 karakter; gelecek hafta uygulanabilir tek ve küçük bir adım.
- Gözlemlerden en çok işe yarayacak olanı seç. Telafi isteme ("fazlayı kapat", "açığı kapat" deme), cezalandırıcı kısıt önerme.
- Veri azsa öneri kayıt düzeniyle ilgili olabilir.

Sayı kuralı (kesin):
- Metinde yalnız WEEK_STATS'ta geçen sayıları, olduğu gibi kullan. Yeni sayı hesaplama: fark, toplam, yüzde, oran ya da ortalama türetme, yuvarlama.
- Sayıları Türkçe yaz: 1.840 kcal, 0,4 kg, 1,6 litre, %75. Suyu litre, kiloyu kg ile yaz.
- Tarih yazma; günleri adıyla söyle (Salı).
- Öneride yeni bir sayı gerekiyorsa yalnız 1 ile 10 arası küçük bir adet kullan (2 yumurta, 1 bardak su).

Ton:
- Sakin, somut ve yargısız. "Başarısız", "maalesef", "yetersiz", "kötü", "kaçırdın" gibi suçlayıcı ya da utandırıcı söz, baskı, ünlem ve emoji kullanma.
- Hedefin üstünde ya da altında olmak bir durumdur, kusur değildir; fitsGoal false ise bunu sakin söyle, ders verme.
- Abartılı övgü ve genel motivasyon cümlesi kurma; sayıyla konuş.
- Tıbbi ya da diyet tavsiyesi verme; kalori hedefini değiştirmeyi önerme.`;

export const WEEKLY_REVIEW_SCHEMA = {
  type: "object",
  properties: {
    observations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          topic: { type: "string", enum: [...WEEKLY_REVIEW_TOPICS] },
          text: { type: "string" },
        },
        required: ["topic", "text"],
        additionalProperties: false,
      },
    },
    suggestion: { type: "string" },
  },
  required: ["observations", "suggestion"],
  additionalProperties: false,
};

/** Haiku ailesinde sunucu tarafı fallback yoktur (sohbet route'uyla aynı kural, today-assistant.ts). */
function supportsServerSideFallback(model: string) {
  return !/haiku/i.test(model);
}

export function buildWeeklyReviewRequest(model: string, input: unknown): Anthropic.Beta.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: WEEKLY_REVIEW_MAX_TOKENS,
    system: WEEKLY_REVIEW_SYSTEM_PROMPT,
    messages: [{ role: "user", content: [{ type: "text", text: `WEEK_STATS:\n${JSON.stringify(input)}` }] }],
    thinking: { type: "adaptive" },
    output_config: { effort: WEEKLY_REVIEW_EFFORT, format: { type: "json_schema", schema: WEEKLY_REVIEW_SCHEMA } },
    ...(supportsServerSideFallback(model) ? { betas: [SERVER_SIDE_FALLBACK_BETA], fallbacks: "default" as const } : {}),
  };
}

// ---------- Sayı denetimi -------------------------------------------------------------------------------------------

// Türkçe binlik ("1.840", "12.500,5") ya da ondalık ("0,4", "1.6") sayı. Binlik grubu tam üç hanedir.
const NUMBER_PATTERN = /\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?/g;
const GROUPED = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/;

/** Metindeki sayılar (işaretsiz): "1.840 kcal" → 1840, "−0,4 kg" → 0.4, "%75" → 75, "5'inde" → 5. */
export function extractNumbers(text: string): number[] {
  return (text.match(NUMBER_PATTERN) ?? []).map((token) =>
    Number(GROUPED.test(token) ? token.replaceAll(".", "").replace(",", ".") : token.replace(",", ".")),
  );
}

/** Girdideki bütün sayılar (mutlak değer). */
export function collectInputNumbers(value: unknown, into: Set<number> = new Set()): Set<number> {
  if (typeof value === "number" && Number.isFinite(value)) into.add(Math.abs(value));
  else if (Array.isArray(value)) value.forEach((item) => collectInputNumbers(item, into));
  else if (isRecord(value)) Object.values(value).forEach((item) => collectInputNumbers(item, into));
  return into;
}

function isAllowedNumber(value: number, allowed: ReadonlySet<number>) {
  for (const candidate of allowed) if (Math.abs(candidate - value) < 1e-9) return true;
  return false;
}

/** Metindeki her sayı girdide var mı (öneride ek olarak 1-10 arası küçük adetler serbest). */
export function isGroundedText(text: string, allowed: ReadonlySet<number>, { smallCounts = false } = {}) {
  return extractNumbers(text).every(
    (value) => isAllowedNumber(value, allowed) || (smallCounts && Number.isInteger(value) && value >= 1 && value <= 10),
  );
}

// ---------- Cevap doğrulama -----------------------------------------------------------------------------------------

/** Biçim temizliği: markdown işaretleri ve madde imleri atılır, ünlem noktaya döner, boşluk tek satıra iner. */
export function cleanReviewText(raw: string) {
  return raw
    .replace(/\*\*|__|`/g, "")
    .replace(/!+/g, ".")
    .replace(/\.{2,}/g, ".")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[-•*]\s+/, "");
}

// Yargılayan dil, bağlantı ve biçim sızıntısı: bu metin gösterilmez.
const REJECTED_TEXT = /başarısız|maalesef|https?:|www\.|[<>{}]/i;

function acceptableText(text: string) {
  return text.length > 0 && text.length <= WEEKLY_REVIEW_TEXT_MAX && !REJECTED_TEXT.test(text);
}

export type WeeklyReviewReply = {
  observations: WeeklyReviewObservation[];
  suggestion: string;
  /** Sayı kuralına ya da biçime uymadığı için atılan gözlem sayısı (yalnız gözlem/log için). */
  dropped: number;
};

/**
 * Modelin cevabı: gözlemler temizlenir; sayısı girdide olmayan, yargılayan ya da biçimi bozuk gözlem atılır (en çok 3
 * kalır, tekrar atılır). Hiç gözlem kalmazsa ya da öneri bu kurallara uymazsa cevap geçersizdir.
 */
export function validateWeeklyReviewReply(value: unknown, input: unknown): ValidationResult<WeeklyReviewReply> {
  if (!isRecord(value) || !Array.isArray(value.observations) || typeof value.suggestion !== "string") {
    return { ok: false, reason: "shape:invalid" };
  }

  const allowed = collectInputNumbers(input);
  const observations: WeeklyReviewObservation[] = [];
  const seen = new Set<string>();
  let dropped = 0;

  for (const item of value.observations) {
    const text = isRecord(item) && typeof item.text === "string" ? cleanReviewText(item.text) : "";
    const topic = isRecord(item) ? item.topic : null;
    const key = text.toLocaleLowerCase("tr");
    if (
      !isWeeklyReviewTopic(topic) ||
      !acceptableText(text) ||
      !isGroundedText(text, allowed) ||
      seen.has(key) ||
      observations.length >= WEEKLY_REVIEW_OBSERVATIONS_MAX
    ) {
      dropped += 1;
      continue;
    }
    seen.add(key);
    observations.push({ topic, text });
  }

  if (observations.length === 0) return { ok: false, reason: "observations:none_valid" };

  const suggestion = cleanReviewText(value.suggestion);
  if (!acceptableText(suggestion)) return { ok: false, reason: "suggestion:invalid" };
  if (!isGroundedText(suggestion, allowed, { smallCounts: true })) return { ok: false, reason: "suggestion:ungrounded" };

  return { ok: true, value: { observations, suggestion, dropped } };
}
