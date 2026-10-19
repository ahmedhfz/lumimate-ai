import type { MutationResult } from "@lumimate/shared";
import type { MealParseResult } from "@/lib/ai/nutrition/meal-parser";

// POST /api/nutrition/parse istemcisi. Route kayıt yapmaz; dönen kalemler onay kartında gösterilir.

type MealParseResponse = Partial<MealParseResult> & { kind?: string; error?: string };

export async function requestMealParse(text: string, signal?: AbortSignal): Promise<MutationResult<MealParseResult>> {
  try {
    const response = await fetch("/api/nutrition/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "meal", text }),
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
