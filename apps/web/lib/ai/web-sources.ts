// Web araması kaynakları: Lumi cevabının altındaki "Kaynaklar" listesi (Anthropic, web araması çıktısı kullanıcıya
// gösterildiğinde kaynağın gösterilmesini şart koşar). Sunucu (döngü, route) ve istemci aynı doğrulamayı kullanır:
// yalnız http(s), kullanıcı adı/parola taşımayan URL, tek satır kısa başlık. Kaynaklar `ai_messages.metadata.webSources`
// içinde saklanır; geçmişten okunurken yeniden doğrulanır (satır güvenilmez kabul edilir).
//
// Saf modül: istemci de içe aktarır, sunucu bağımlılığı yoktur.

export type WebSource = {
  /** Normalleştirilmiş http(s) adresi. */
  url: string;
  /** Sayfa başlığı (tek satır, en fazla 120 karakter); yoksa alan adı. */
  title: string;
  /** Gösterilecek alan adı (`www.` olmadan; uluslararası alan adları punycode kalır). */
  domain: string;
};

/** Bir cevapta saklanan ve gösterilen en fazla kaynak. */
export const MAX_WEB_SOURCES = 8;
/** Cevap hiç alıntı içermiyorsa (model sonuçları alıntısız kullandı) gösterilen ilk arama sonucu sayısı. */
export const MAX_UNCITED_WEB_SOURCES = 3;

const MAX_URL_LENGTH = 2048;
const MAX_TITLE_LENGTH = 120;
/** Denetim, sıfır genişlikli ve yön değiştiren karakterler (başlıkta görünmez ya da metni ters çevirebilir). */
const INVISIBLE_OR_CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g;

function truncate(text: string, maxLength: number) {
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength);
  // Yarım kalan surrogate çifti (emoji) geçersiz UTF-16 bırakmasın.
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/** Tekilleştirme anahtarı: parça (#...) hariç adres. */
export function webSourceKey(url: string) {
  const hash = url.indexOf("#");
  return hash === -1 ? url : url.slice(0, hash);
}

/** Güvenli kaynak ya da null (http(s) değil, kimlik bilgili, çok uzun ya da çözülemeyen adres). */
export function toWebSource(url: unknown, title: unknown): WebSource | null {
  if (typeof url !== "string" || !url || url.length > MAX_URL_LENGTH) return null;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password || !parsed.hostname) return null;

  const domain = parsed.hostname.replace(/^www\./i, "");
  const cleanTitle =
    typeof title === "string"
      ? title
          .replace(INVISIBLE_OR_CONTROL, " ")
          .replace(/\s+/g, " ")
          .trim()
      : "";

  return { url: parsed.href, title: truncate(cleanTitle || domain, MAX_TITLE_LENGTH), domain };
}

/** Saklanan/gelen kaynak listesi: geçersizler atılır, tekilleşir, en fazla `MAX_WEB_SOURCES`. Boşsa undefined. */
export function parseWebSources(value: unknown): WebSource[] | undefined {
  if (!Array.isArray(value)) return undefined;

  const seen = new Set<string>();
  const sources: WebSource[] = [];

  for (const item of value) {
    if (sources.length >= MAX_WEB_SOURCES) break;
    if (typeof item !== "object" || item === null) continue;
    const source = toWebSource((item as { url?: unknown }).url, (item as { title?: unknown }).title);
    if (!source) continue;
    const key = webSourceKey(source.url);
    if (seen.has(key)) continue;
    seen.add(key);
    sources.push(source);
  }

  return sources.length > 0 ? sources : undefined;
}
