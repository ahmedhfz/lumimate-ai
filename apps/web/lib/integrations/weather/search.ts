// Yer arama: Open-Meteo aramasının üstünde niteleyici geri dönüşü, tekilleştirme ve sıralama (yalnız sunucu).
//
// Open-Meteo sırası nüfus ağırlıklı önek eşleşmesidir: "Kemer" araması Rusya'daki Kemerovo'yu Antalya'daki Kemer'in
// önüne koyar. Burada adı tam (katlanmış) eşleşenler öne alınır; onların arasında tercih edilen ülke (kayıtlı şehrin
// ülkesi, yoksa Türkiye) ve nüfus belirler. Tam eşleşmeyenler sağlayıcının sırasında kalır.

import { searchPlaces, type PlaceCandidate, type WeatherRequestOptions } from "./open-meteo.ts";
import { countryName, foldPlaceName, formatPlaceLabel } from "./places.ts";

/** Kayıtlı şehir yokken tercih edilen ülke (uygulama Türkiye'de kullanılıyor; saat dilimi de Europe/Istanbul). */
export const DEFAULT_PREFERRED_COUNTRY = "TR";

export type FindPlacesOptions = WeatherRequestOptions & { preferredCountry?: string | null; count?: number };

/** "Kemer, Antalya" → ad "Kemer", niteleyici "Antalya". Virgül yoksa niteleyici null. */
export function splitPlaceQuery(query: string): { name: string; qualifier: string | null } {
  const index = query.indexOf(",");
  if (index === -1) return { name: query.trim(), qualifier: null };
  const qualifier = query.slice(index + 1).split(",")[0]?.trim() ?? "";
  return { name: query.slice(0, index).trim(), qualifier: qualifier || null };
}

/** Niteleyici adayın ili, ülke adı ya da ülke koduyla eşleşiyor mu. */
export function matchesQualifier(candidate: PlaceCandidate, qualifier: string): boolean {
  const folded = foldPlaceName(qualifier);
  if (!folded) return false;
  if (candidate.region && foldPlaceName(candidate.region) === folded) return true;
  const country = countryName(candidate.countryCode);
  if (country && foldPlaceName(country) === folded) return true;
  return candidate.countryCode !== null && qualifier.trim().toUpperCase() === candidate.countryCode;
}

/** Aynı etiketli (ad, il, ülke) adaylardan ilki kalır: listede iki "Kemer, Antalya" görünmez. */
export function dedupePlaces(candidates: readonly PlaceCandidate[]): PlaceCandidate[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = foldPlaceName(formatPlaceLabel(candidate));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Adı aranan adla tam eşleşenler önde (tercih edilen ülke, sonra nüfus); diğerleri sağlayıcı sırasında. Kararlı. */
export function rankPlaces(
  candidates: readonly PlaceCandidate[],
  name: string,
  preferredCountry: string | null = DEFAULT_PREFERRED_COUNTRY,
): PlaceCandidate[] {
  const target = foldPlaceName(name);
  return candidates
    .map((candidate, index) => ({ candidate, index, exact: foldPlaceName(candidate.name) === target }))
    .sort((left, right) => {
      if (left.exact !== right.exact) return left.exact ? -1 : 1;
      if (left.exact) {
        const leftPreferred = left.candidate.countryCode === preferredCountry;
        const rightPreferred = right.candidate.countryCode === preferredCountry;
        if (leftPreferred !== rightPreferred) return leftPreferred ? -1 : 1;
        if (left.candidate.population !== right.candidate.population) {
          return right.candidate.population - left.candidate.population;
        }
      }
      return left.index - right.index;
    })
    .map((item) => item.candidate);
}

/**
 * Yer arar (sıralamadan, tekilleştirilmiş). Niteleyicili arama ("Paris, FR") sonuç vermezse ad tek başına aranır ve
 * niteleyiciyle (il, ülke adı ya da kodu) süzülür. Sonuç yoksa boş dizi.
 */
export async function searchPlaceCandidates(
  query: string,
  options: WeatherRequestOptions & { count?: number } = {},
): Promise<PlaceCandidate[]> {
  const { name, qualifier } = splitPlaceQuery(query);
  let results = await searchPlaces(query, options);
  if (results.length === 0 && qualifier && name.length >= 2) {
    results = (await searchPlaces(name, options)).filter((candidate) => matchesQualifier(candidate, qualifier));
  }
  return dedupePlaces(results);
}

/** Yer arar ve sıralar (`searchPlaceCandidates` + `rankPlaces`). */
export async function findPlaces(query: string, options: FindPlacesOptions = {}): Promise<PlaceCandidate[]> {
  const { preferredCountry = DEFAULT_PREFERRED_COUNTRY, ...requestOptions } = options;
  const candidates = await searchPlaceCandidates(query, requestOptions);
  return rankPlaces(candidates, splitPlaceQuery(query).name, preferredCountry);
}

const ADMIN_SEAT = /^PPL(?:C|A\d?)$/;
/** Seçilenin nüfusunun en az bu kadarı olan aynı adlı yer "başka bir aday" sayılır. */
const COMPARABLE_POPULATION_SHARE = 0.1;

/**
 * Seçilenle aynı adı taşıyan, kayda değer başka yerler (en çok `limit`): model hangi yere baktığını söyleyip "Burdur'daki
 * Kemer'i mi kastettin?" diyebilsin. Aynı adlı her köy sayılmaz: nüfusu seçilenin %10'u kadar olanlar ya da (seçilenin
 * nüfusu bilinmiyorsa) idari merkezler.
 */
export function sameNameAlternatives(ranked: readonly PlaceCandidate[], limit = 3): PlaceCandidate[] {
  const [best, ...rest] = ranked;
  if (!best) return [];
  const name = foldPlaceName(best.name);
  const comparable = (candidate: PlaceCandidate) =>
    best.population > 0
      ? candidate.population >= best.population * COMPARABLE_POPULATION_SHARE
      : candidate.featureCode !== null && ADMIN_SEAT.test(candidate.featureCode);
  return rest.filter((candidate) => foldPlaceName(candidate.name) === name && comparable(candidate)).slice(0, limit);
}
