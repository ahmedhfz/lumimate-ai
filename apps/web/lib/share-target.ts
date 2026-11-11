// Telefonun paylaş menüsünden (manifest `share_target`, GET) gelen `title`, `text` ve `url` alanlarından görev başlığı.
//
// Android'de `url` çoğu zaman boştur: bağlantı `text`in (bazen `title`ın) içinde gelir. İlk http(s) bağlantı bulunur ve
// başlığın sonuna olduğu gibi eklenir (kısaltılmaz, kaybolmaz). Kalan metin temizlenir (boşluk, görünmez karakter,
// bağlantının yanında kalan ":" "-" gibi ayraçlar), çok uzunsa sözcük sınırında kısaltılır. Başlık ve metin birbirinin
// tekrarıysa biri alınır; ikisi farklıysa "başlık: metin" olur. Hiçbir şey yoksa boş döner (panel boş açılır).

/** Bağlantı dışındaki metnin en çok uzunluğu (karakter). */
export const SHARED_TEXT_MAX = 120;

/** Ayrıştırmadan önce her alanın kırpıldığı uzunluk (aşırı uzun girdide iş sınırlı kalsın). */
const FIELD_MAX = 4000;

export type SharedFields = {
  title?: string | null;
  text?: string | null;
  url?: string | null;
};

const URL_PATTERN = /https?:\/\/[^\s<>"]+/iu;
const TRAILING_URL_PUNCTUATION = new Set([".", ",", ";", ":", "!", "?", "'", '"', "»", "”", "’", "…"]);
const EDGE_SEPARATORS = /^[\s\-–—|:·•,;]+|[\s\-–—|:·•,;]+$/gu;
// Yalnız tek parça alıntı soyulur ("“a” ve “b”" olduğu gibi kalır).
const WRAPPING_QUOTES = /^["“”„'‘’«»]([^"“”„'‘’«»]+)["“”'‘’«»]$/u;

function clean(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  return value
    .slice(0, FIELD_MAX)
    .replace(/\p{Cf}/gu, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();
}

function count(value: string, char: string) {
  return value.split(char).length - 1;
}

/** Cümle içindeki bağlantının sonuna yapışan noktalama ve eşi olmayan kapanış parantezi bağlantıdan sayılmaz. */
function trimUrlEnd(raw: string) {
  let url = raw;
  while (url.length > 0) {
    const last = url[url.length - 1];
    if (TRAILING_URL_PUNCTUATION.has(last)) {
      url = url.slice(0, -1);
      continue;
    }
    if ((last === ")" && count(url, "(") < count(url, ")")) || (last === "]" && count(url, "[") < count(url, "]"))) {
      url = url.slice(0, -1);
      continue;
    }
    break;
  }
  return url;
}

function findUrl(value: string): string | null {
  const match = value.match(URL_PATTERN);
  if (!match) return null;
  const candidate = trimUrlEnd(match[0]);
  try {
    const parsed = new URL(candidate);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname ? candidate : null;
  } catch {
    return null;
  }
}

/**
 * Bağlantı çıkınca kalan metni toparlar: boş parantez, kapanıştan önceki boşluk, uçtaki ayraç, sondaki tek nokta/virgül
 * (ardından bağlantı gelir) ve saran tırnak gider.
 */
function tidy(value: string) {
  const text = value
    .replace(/\(\s*\)|\[\s*\]|\{\s*\}/gu, "")
    .replace(/([([{])\s+/gu, "$1")
    .replace(/\s+([)\]}.,;:!?…])/gu, "$1")
    .replace(/\s+/gu, " ")
    .replace(EDGE_SEPARATORS, "")
    .replace(/(?<!\.)[.,;]$/u, "");
  const quoted = text.match(WRAPPING_QUOTES);
  const result = (quoted ? quoted[1] : text).trim();
  // Yalnız noktalama kaldıysa (ör. bağlantının ardındaki ")."), metin yoktur. Emoji ve simgeler metindir.
  return /[^\p{P}\p{Z}\s]/u.test(result) ? result : "";
}

/** Karşılaştırma için: büyük/küçük harf, noktalama ve boşluk farkı yok sayılır. */
function comparable(value: string) {
  return value
    .toLocaleLowerCase("tr-TR")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Kod noktası sayısıyla (emoji yarıdan bölünmez) sözcük sınırında kısaltır. */
function truncate(value: string, max: number) {
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  const cut = chars.slice(0, max - 1).join("");
  const space = cut.lastIndexOf(" ");
  const base = space >= cut.length * 0.6 ? cut.slice(0, space) : cut;
  return `${base.replace(/[\s.,;:!?\-–—]+$/u, "")}…`;
}

function combine(title: string, text: string) {
  if (!title) return text;
  if (!text) return title;
  const a = comparable(title);
  const b = comparable(text);
  if (a === b || b.includes(a)) return text;
  if (a.includes(b)) return title;
  return /[:.!?…]$/u.test(title) ? `${title} ${text}` : `${title}: ${text}`;
}

/** Paylaşılan içerikten görev başlığı: "metin bağlantı", yalnız metin, yalnız bağlantı ya da "". */
export function sharedTaskTitle(fields: SharedFields): string {
  const title = clean(fields.title);
  const text = clean(fields.text);
  const urlField = clean(fields.url);

  const link = findUrl(urlField) ?? findUrl(text) ?? findUrl(title);
  const withoutLink = (value: string) => tidy(link ? value.split(link).join(" ") : value);

  const label = truncate(combine(withoutLink(title), withoutLink(text)), SHARED_TEXT_MAX);
  if (label && link) return `${label} ${link}`;
  return label || link || "";
}
