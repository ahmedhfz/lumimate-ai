import data from "./foods.json" with { type: "json" };
import { buildReferenceIndex, type ReferenceIndex, type ReferenceRow } from "./search.ts";

// Referans veri yalnız sunucuda yüklenir (route handler'lar); istemci paketine girmez.
// foods.json `scripts/food-reference/build.mjs` ile üretilir, elle düzenlenmez.

export const REFERENCE_SOURCE: string = data.source;

let cached: ReferenceIndex | null = null;

export function getReferenceIndex() {
  cached ??= buildReferenceIndex(data.foods as unknown as ReferenceRow[]);
  return cached;
}
