// Hava durumu konumu: yer adı metninin temizliği, karşılaştırma için katlama, etiket ve koordinat yuvarlama. Sunucu da
// istemci de içe aktarır (bağımlılık yok; Node ve tarayıcının `Intl`'i).
//
// GÜVENLİK: Yer adları Open-Meteo geocoding'den (GeoNames, kitle kaynaklı) gelir; harici metindir. DB'ye, istemciye ve
// modele yalnız `cleanPlaceText` görünümüyle gider: harf, boşluk, tire, kesme işareti ve nokta; en çok 48 karakter ve 6
// kelime. Uymayan ad düzeltilmez, reddedilir (null): ayıklanmış ya da kırpılmış bir ad yanlış yeri gösterir ve uzun metin
// talimat taşıyabilir. Ülke adı sağlayıcıdan alınmaz; ISO kodundan `Intl.DisplayNames` ile üretilir (bizim metnimiz).
// Bu sayede hava aracının sonucu turu kirletmez (`lib/ai/tools/weather.ts`).

export const PLACE_TEXT_MAX_LENGTH = 48;
export const PLACE_TEXT_MAX_WORDS = 6;

/** Kayıtlı konum ve arama sonucu: yalnız temizlenmiş metin ve 2 ondalığa (≈1 km, şehir düzeyi) yuvarlanmış koordinat. */
export type WeatherPlace = {
  /** Open-Meteo / GeoNames yer kimliği (pozitif tam sayı). */
  id: number;
  name: string;
  /** Birinci düzey idari bölge (Türkiye'de il); yoksa ya da temizlikten geçmediyse null. */
  region: string | null;
  /** ISO-3166-1 alpha-2 (büyük harf); yoksa null. */
  countryCode: string | null;
  latitude: number;
  longitude: number;
};

// Harfle başlar, harf ya da noktayla biter; arada harf, birleşik işaret, boşluk, nokta, kesme işareti ve tire.
const PLACE_TEXT_PATTERN = /^[\p{L}\p{M}](?:[\p{L}\p{M} .'-]*[\p{L}\p{M}.])?$/u;
const APOSTROPHES = /[‘’ʼ`´]/g;

/**
 * Harici yer adının güvenli görünümü; kurala uymayan, boş ya da uzun metin için null. Boşluklar tekleşir, tipografik
 * kesme işaretleri `'` olur. Sonuç kendisine yeniden verilirse aynen döner (idempotent).
 */
export function cleanPlaceText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // Satır sonu, sekme ve görünmez biçim karakterleri (sıfır genişlikli boşluk, yön denetimi) olan ad reddedilir.
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) return null;
  const text = value.normalize("NFC").replace(APOSTROPHES, "'").replace(/\s+/g, " ").trim();
  if (!text || text.length > PLACE_TEXT_MAX_LENGTH) return null;
  if (!PLACE_TEXT_PATTERN.test(text)) return null;
  if (text.split(" ").length > PLACE_TEXT_MAX_WORDS) return null;
  return text;
}

/**
 * Karşılaştırma anahtarı: büyük/küçük harf, aksan ve Türkçe noktalı/noktasız i farkı yok sayılır ("Istanbul" =
 * "İstanbul" = "istanbul"). Gösterilmez.
 */
export function foldPlaceName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/ı/g, "i")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** ISO-3166-1 alpha-2 biçimi; özel kullanım kodları (AA, QM-QZ, XA-XZ, ZZ "bilinmeyen bölge") hariç, XK (Kosova) dahil. */
export function isCountryCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z]{2}$/.test(value) && !/^(?:AA|Q[M-Z]|X[A-JL-Z]|ZZ)$/.test(value);
}

let regionNames: Intl.DisplayNames | null | undefined;

/** ISO koduna Türkçe ülke adı ("TR" → "Türkiye"); bilinmeyen kodda null. Metin sağlayıcıdan değil `Intl`'den gelir. */
export function countryName(code: string | null | undefined): string | null {
  if (!isCountryCode(code)) return null;
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(["tr"], { type: "region", fallback: "none" });
    } catch {
      regionNames = null;
    }
  }
  try {
    const name = regionNames?.of(code);
    return typeof name === "string" && name.trim() ? name.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Gösterim etiketi: "Kemer, Antalya, Türkiye". Bölge adla aynıysa yazılmaz ("İzmir, Türkiye"); ülke bilinmiyorsa
 * düşer.
 */
export function formatPlaceLabel(place: Pick<WeatherPlace, "name" | "region" | "countryCode">): string {
  const parts = [place.name];
  if (place.region && foldPlaceName(place.region) !== foldPlaceName(place.name)) parts.push(place.region);
  const country = countryName(place.countryCode);
  if (country) parts.push(country);
  return parts.join(", ");
}

/** Şehir düzeyi koordinat: 2 ondalık (≈1,1 km). Önbellek anahtarı da bundan kurulur (aynı şehir aynı istek). */
export function roundCoordinate(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function isLatitude(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isLongitude(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -180 && value <= 180;
}

export function isPlaceId(value: unknown): value is number {
  // Open-Meteo kimliği Int32'dir (daha büyüğünü 400 ile reddeder).
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 2_147_483_647;
}

export const PLACE_QUERY_MIN_LENGTH = 2;
export const PLACE_QUERY_MAX_LENGTH = 60;

/**
 * Kullanıcının ya da modelin yazdığı arama metni: kontrol karakteri yok, boşluklar tek, 2-60 karakter. Sona eklenmiş
 * Türkçe hâl eki atılır ("İzmir'de" → "İzmir", "Kemer'e" → "Kemer"); "L'Aquila" gibi adlar korunur. Geçersizse null.
 */
export function normalizePlaceQuery(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (/[\u0000-\u001F\u007F]/.test(value.replace(/[\t\n\r]/g, " "))) return null;
  const text = value
    .normalize("NFC")
    .replace(APOSTROPHES, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(\p{L})'\p{Ll}{1,5}(?=$|,)/gu, "$1")
    .replace(/\s*,\s*/g, ", ")
    .trim();
  if (text.length < PLACE_QUERY_MIN_LENGTH || text.length > PLACE_QUERY_MAX_LENGTH) return null;
  if (!/\p{L}/u.test(text)) return null;
  return text;
}
