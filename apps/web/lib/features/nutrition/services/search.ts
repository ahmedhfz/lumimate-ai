import type { MutationResult } from "@lumimate/shared";
import type { FoodSearchResult } from "@/lib/nutrition-reference/food-search";
import type { BarcodeProduct } from "@/lib/nutrition-reference/open-food-facts";

// GET /api/nutrition/search ve /api/nutrition/barcode istemcileri: kişisel kütüphane, besin referansı ve Open Food
// Facts. AI çağırmaz.

/** `preferRaw`: tarif malzemesi araması (çiğ hâl öne geçer). */
export async function requestFoodSearch(
  query: string,
  signal?: AbortSignal,
  { preferRaw = false }: { preferRaw?: boolean } = {},
): Promise<MutationResult<FoodSearchResult>> {
  try {
    const response = await fetch(`/api/nutrition/search?q=${encodeURIComponent(query)}${preferRaw ? "&raw=1" : ""}`, { signal });
    const data = (await response.json().catch(() => ({}))) as Partial<FoodSearchResult> & { error?: string };

    if (!response.ok || !Array.isArray(data.library) || !Array.isArray(data.reference)) {
      return { ok: false, error: data.error || "Arama yapılamadı. Tekrar dene." };
    }

    return { ok: true, data: { library: data.library, reference: data.reference } };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return { ok: false, error: "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene." };
  }
}

export type BarcodeLookup =
  | { status: "found"; product: BarcodeProduct }
  | { status: "not_found" }
  | { status: "incomplete"; name: string | null };

export async function requestBarcodeLookup(code: string, signal?: AbortSignal): Promise<MutationResult<BarcodeLookup>> {
  try {
    const response = await fetch(`/api/nutrition/barcode?code=${encodeURIComponent(code)}`, { signal });
    const data = (await response.json().catch(() => ({}))) as { status?: string; product?: BarcodeProduct; name?: unknown; error?: string };

    if (!response.ok) return { ok: false, error: data.error || "Ürün bilgisi alınamadı. Tekrar dene." };
    if (data.status === "found" && data.product) return { ok: true, data: { status: "found", product: data.product } };
    if (data.status === "incomplete") return { ok: true, data: { status: "incomplete", name: typeof data.name === "string" ? data.name : null } };
    return { ok: true, data: { status: "not_found" } };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return { ok: false, error: "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene." };
  }
}
