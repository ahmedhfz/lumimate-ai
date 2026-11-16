import { foldText, per100, searchReference, type ReferenceIndex, type ReferencePortion } from "./search.ts";

// "Ne yedin?" kutusunun araması: kişisel kütüphane (foods) önce, sonra besin referansı. Saf fonksiyon; route
// kütüphane satırlarını oturum sahibinin verisinden okur ve buraya verir.

export const MAX_SEARCH_QUERY_LENGTH = 60;
export const MAX_LIBRARY_RESULTS = 5;
export const MAX_REFERENCE_RESULTS = 8;

export type LibrarySearchRow = {
  id: string;
  name: string;
  aliases: string[] | null;
  serving_description: string | null;
  serving_grams: number | string | null;
  kcal: number | string;
  protein_g: number | string | null;
  carbs_g: number | string | null;
  fat_g: number | string | null;
  /** Tarif satırı (`source = 'recipe'`) ve porsiyon birimi ("kepçe"); yalnız pişmiş ağırlığı verilen tarifte birim yok. */
  source?: string | null;
  recipe_unit?: string | null;
};

export type LibraryHit = {
  id: string;
  name: string;
  serving_description: string | null;
  serving_grams: number | null;
  /** Bir porsiyonun değerleri (kütüphane porsiyon bazlı saklar). */
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  /** Ev yemeği tarifi: taslağa kendi birimiyle ("1 kepçe") ya da gramla (yalnız pişmiş ağırlık verildiyse) eklenir. */
  recipe?: boolean;
  recipe_unit?: string | null;
};

export type ReferenceHit = {
  id: string;
  name: string;
  per100: { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
  portions: ReferencePortion[];
};

export type FoodSearchResult = { library: LibraryHit[]; reference: ReferenceHit[] };

const toNumber = (value: number | string | null, fallback = 0) => {
  const number = typeof value === "number" ? value : Number(value);
  return value !== null && Number.isFinite(number) ? number : fallback;
};

/** Boş ya da çok uzun sorgu null döner; route 400 verir. */
export function normalizeSearchQuery(raw: string | null) {
  const query = (raw ?? "").replace(/\s+/g, " ").trim();
  return query && query.length <= MAX_SEARCH_QUERY_LENGTH && foldText(query) ? query : null;
}

/** `preferRaw`: tarif malzemesi araması; referansta çiğ hâl öne geçer (searchReference). */
export function searchFoods(
  query: string,
  libraryRows: readonly LibrarySearchRow[],
  index: ReferenceIndex,
  { preferRaw = false }: { preferRaw?: boolean } = {},
): FoodSearchResult {
  const queryTokens = foldText(query).split(" ").filter(Boolean);
  const library = libraryRows
    .filter((row) => {
      const words = [row.name, ...(row.aliases ?? [])].flatMap((text) => foldText(text).split(" "));
      return queryTokens.every((token) => words.some((word) => word.startsWith(token)));
    })
    .slice(0, MAX_LIBRARY_RESULTS)
    .map((row) => ({
      id: row.id,
      name: row.name,
      serving_description: row.serving_description,
      serving_grams: row.serving_grams === null ? null : toNumber(row.serving_grams),
      kcal: toNumber(row.kcal),
      protein_g: toNumber(row.protein_g),
      carbs_g: toNumber(row.carbs_g),
      fat_g: toNumber(row.fat_g),
      ...(row.source === "recipe" ? { recipe: true, recipe_unit: row.recipe_unit ?? null } : {}),
    }));

  const reference = searchReference(index, query, MAX_REFERENCE_RESULTS, { preferRaw }).map((food) => ({
    id: food.id,
    name: food.tr ?? food.en,
    per100: per100(food),
    portions: food.portions,
  }));

  return { library, reference };
}
