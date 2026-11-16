// WMO hava durumu kodu (Open-Meteo `weather_code`, WMO 4677 alt kümesi) → kısa Türkçe açıklama. Metin bizimdir;
// sağlayıcının açıklaması kullanılmaz. Bilinmeyen kod için null (sonuçta alan yazılmaz).
//
// Kodlar kabaca şiddete göre artar (0 açık … 99 dolulu fırtına); 3 saatlik blokta en büyük kod bloğun durumu sayılır
// (Open-Meteo'nun günlük kodu da günün en şiddetli durumudur).

const WEATHER_CODE_TEXT: Readonly<Record<number, string>> = {
  0: "açık",
  1: "çoğunlukla açık",
  2: "parçalı bulutlu",
  3: "kapalı",
  45: "sisli",
  48: "kırağı bırakan sis",
  51: "hafif çisenti",
  53: "çisenti",
  55: "yoğun çisenti",
  56: "hafif dondurucu çisenti",
  57: "yoğun dondurucu çisenti",
  61: "hafif yağmur",
  63: "yağmur",
  65: "kuvvetli yağmur",
  66: "hafif dondurucu yağmur",
  67: "kuvvetli dondurucu yağmur",
  71: "hafif kar",
  73: "kar",
  75: "yoğun kar",
  77: "kar taneleri",
  80: "hafif sağanak",
  81: "sağanak",
  82: "şiddetli sağanak",
  85: "hafif kar sağanağı",
  86: "yoğun kar sağanağı",
  95: "gök gürültülü sağanak",
  96: "gök gürültülü sağanak, hafif dolu",
  99: "gök gürültülü sağanak, kuvvetli dolu",
};

export function describeWeatherCode(code: number | null | undefined): string | null {
  if (typeof code !== "number" || !Number.isInteger(code)) return null;
  return Object.hasOwn(WEATHER_CODE_TEXT, code) ? WEATHER_CODE_TEXT[code] : null;
}

/** Kodlardan en şiddetlisi (en büyüğü); geçerli kod yoksa null. */
export function mostSevereWeatherCode(codes: readonly (number | null)[]): number | null {
  let worst: number | null = null;
  for (const code of codes) {
    if (describeWeatherCode(code) === null) continue;
    if (worst === null || (code as number) > worst) worst = code as number;
  }
  return worst;
}
