import type { MutationResult } from "@lumimate/shared";
import type { LabelImageMediaType, LabelParseResult } from "@/lib/ai/nutrition/label-parser";
import type { GroundedMealParseResult } from "@/lib/ai/nutrition/grounding";

// POST /api/nutrition/parse istemcisi. Route kayıt yapmaz; dönen kalemler onay kartında gösterilir.

type MealParseResponse = Partial<GroundedMealParseResult> & { kind?: string; error?: string };

/**
 * Kalemlerin değerleri sunucuda besin referansına bağlanmış döner (value_source, reference, alternatives).
 * `day` seçili gündür (YYYY-MM-DD): AI bağlamı o günün kayıtlarından okunur; sunucu bugüne göre sınırlar.
 */
export async function requestMealParse(
  text: string,
  day: string,
  signal?: AbortSignal,
): Promise<MutationResult<GroundedMealParseResult>> {
  try {
    const response = await fetch("/api/nutrition/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "meal", text, day }),
      signal,
    });
    const data = (await response.json().catch(() => ({}))) as MealParseResponse;

    if (!response.ok || data.kind !== "meal" || !Array.isArray(data.items)) {
      return { ok: false, error: data.error || "Öğün ayrıştırılamadı. Tekrar dene." };
    }

    return { ok: true, data: { items: data.items, notes: data.notes ?? null } };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return { ok: false, error: "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene." };
  }
}

/** Tabak fotoğrafı (kind "plate"): görseldeki yiyecekler ayrı kalem, gramlar tahmini; değerler referansa bağlı döner. */
export async function requestPlateParse(
  image: { media_type: LabelImageMediaType; data: string },
  signal?: AbortSignal,
): Promise<MutationResult<GroundedMealParseResult>> {
  try {
    const response = await fetch("/api/nutrition/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "plate", image }),
      signal,
    });
    const data = (await response.json().catch(() => ({}))) as MealParseResponse;

    if (!response.ok || data.kind !== "plate" || !Array.isArray(data.items)) {
      return { ok: false, error: data.error || "Fotoğraf ayrıştırılamadı. Tekrar dene." };
    }

    return { ok: true, data: { items: data.items, notes: data.notes ?? null } };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return { ok: false, error: "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene." };
  }
}

type LabelParseResponse = { kind?: string; label?: Partial<LabelParseResult>; error?: string };

/** Etiket fotoğrafı (kind "label"): besin değerleri tablosunu okur, kayıt yapmaz. Görsel base64, en fazla ~4 MB. */
export async function requestLabelParse(
  image: { media_type: LabelImageMediaType; data: string },
  signal?: AbortSignal,
): Promise<MutationResult<LabelParseResult>> {
  try {
    const response = await fetch("/api/nutrition/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "label", image }),
      signal,
    });
    const data = (await response.json().catch(() => ({}))) as LabelParseResponse;
    const label = data.label;

    if (!response.ok || data.kind !== "label" || !label || !label.per_100 || !label.per_serving) {
      return { ok: false, error: data.error || "Etiket okunamadı. Tekrar dene." };
    }

    return {
      ok: true,
      data: {
        product_name: label.product_name ?? null,
        serving_grams: label.serving_grams ?? null,
        per_100_unit: label.per_100_unit ?? null,
        per_100: label.per_100,
        per_serving: label.per_serving,
        notes: label.notes ?? null,
      },
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return { ok: false, error: "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene." };
  }
}
