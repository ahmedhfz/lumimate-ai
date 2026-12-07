// Lumi bellek belgesi: sabit başlıklı bölümler + madde satırları (düz metin Markdown). Saf modül; istemci de içe aktarır
// (Ayarlar'daki görünüm ve düzenleyici). Sunucuya özel hiçbir şey içe aktarmaz.
//
//   ## İletişim
//   - Kısa ve direkt cevap istiyor.
//
//   ## Tercihler
//   - Sabahları odaklı iş yapmayı seviyor.
//
// Bölüm listesi sabittir (revizyon yeni başlık açamaz); boş bölüm yazılmaz. Satırların bölüm içindeki sırası korunur,
// bölümler her zaman bu sırayla yazılır. Belge en çok MEMORY_HARD_LIMIT karakterdir (eski kayıtların taşınması tek
// istisna; DB 16000'e kadar kabul eder ve belge yalnız kısalabilir).

export const MEMORY_SECTIONS = [
  "İletişim",
  "Hakkımda",
  "Tercihler",
  "Hedefler",
  "Rutinler",
  "Kaçınılacaklar",
  "Beslenme",
  "Sağlık",
  "Kişiler",
] as const;

export type MemorySection = (typeof MEMORY_SECTIONS)[number];

/** Başlıksız yazılan satırların düştüğü bölüm (Ayarlar'da düz metin düzenleme). */
export const DEFAULT_MEMORY_SECTION: MemorySection = "Hakkımda";

/** Yumuşak sınır: belge bunun %80'ini geçince revizyon birleştirip kısaltabilir. */
export const MEMORY_SOFT_LIMIT = 4000;
/** Sert sınır: bunu aşan revizyon ya da düzenleme reddedilir (zaten aşmış belge yalnız kısalabilir). */
export const MEMORY_HARD_LIMIT = 6000;
/** Belgedeki tek satırın üst sınırı (eski kayıtlar 300 karaktere kadardı). Revizyonun yazdığı satır en çok 200. */
export const MEMORY_LINE_MAX = 300;
export const MEMORY_REVISION_LINE_MAX = 200;
/** Ayarlar ve geçmiş için tutulan sürüm sayısı (DB de aynı sayıyı uygular). */
export const MEMORY_KEPT_VERSIONS = 30;

export type MemoryLine = { section: MemorySection; text: string };

/** Eski satır satır belleğin türleri (public.user_memories.type) → belge bölümü. */
export const LEGACY_TYPE_SECTIONS: Record<string, MemorySection> = {
  communication_style: "İletişim",
  preference: "Tercihler",
  long_term_goal: "Hedefler",
  behavior_pattern: "Rutinler",
  constraint: "Kaçınılacaklar",
};

export function isMemorySection(value: unknown): value is MemorySection {
  return typeof value === "string" && (MEMORY_SECTIONS as readonly string[]).includes(value);
}

/** Görünmez yön işaretleri ve kontrol karakterleri (satır içinde; satır sonu ayrıca işlenir). */
const UNSAFE_INLINE = /[\u0000-\u001F\u007F‎‏‪-‮⁦-⁩]/g;
const BULLET = /^(?:[-*•–—]|\d+[.)])\s*/;

/** Tek satırı temizler: kontrol karakterleri ve madde imi atılır, boşluk tekleşir. */
export function cleanMemoryLine(text: string): string {
  return text.normalize("NFC").replace(UNSAFE_INLINE, " ").replace(/\s+/g, " ").trim().replace(BULLET, "").trim();
}

function sectionFromHeader(raw: string): MemorySection | null {
  const name = raw.replace(/[:：]+$/, "").trim().toLocaleLowerCase("tr-TR");
  return MEMORY_SECTIONS.find((section) => section.toLocaleLowerCase("tr-TR") === name) ?? null;
}

export type ParsedMemoryDocument = { ok: true; lines: MemoryLine[] } | { ok: false; error: string };

/**
 * Düz metni satırlara ayırır (Ayarlar'daki düzenleme ve DB'deki belge). `## Başlık` sabit listeden olmalı (büyük-küçük
 * harf ve sondaki ":" önemsiz); başlıksız satırlar "Hakkımda"ya düşer; boş satırlar atlanır. Aynı başlık iki kez
 * yazılırsa satırları birleşir. Dönen satırlar bölüm sırasındadır (biçimlenmiş belgeyle aynı numaralama).
 */
export function parseMemoryDocument(text: string, { lenient = false }: { lenient?: boolean } = {}): ParsedMemoryDocument {
  const bySection = new Map<MemorySection, string[]>();
  let current: MemorySection | null = null;

  for (const rawLine of text.replace(/\r\n?/g, "\n").split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const header = trimmed.match(/^#{1,6}\s*(.+)$/);
    if (header) {
      const section = sectionFromHeader(cleanMemoryLine(header[1] ?? ""));
      if (!section && !lenient) {
        return {
          ok: false,
          error: `"${cleanMemoryLine(header[1] ?? "").slice(0, 40)}" başlığı kullanılamaz. Başlıklar: ${MEMORY_SECTIONS.join(", ")}.`,
        };
      }
      current = section ?? DEFAULT_MEMORY_SECTION;
      continue;
    }

    const line = cleanMemoryLine(trimmed);
    if (!line) continue;
    if (line.length > MEMORY_LINE_MAX && !lenient) {
      return { ok: false, error: `Bir satır en çok ${MEMORY_LINE_MAX} karakter olabilir.` };
    }
    const section = current ?? DEFAULT_MEMORY_SECTION;
    bySection.set(section, [...(bySection.get(section) ?? []), line]);
  }

  return {
    ok: true,
    lines: MEMORY_SECTIONS.flatMap((section) => (bySection.get(section) ?? []).map((text) => ({ section, text }))),
  };
}

/**
 * DB'deki belge: sunucu her zaman kanonik biçimde yazar, ama kullanıcı RPC'yi Data API'den doğrudan da çağırabilir.
 * Okumada hata verilmez: bilinmeyen başlığın satırları "Hakkımda"ya düşer, uzun satır olduğu gibi kalır.
 */
export function parseStoredMemory(content: string): MemoryLine[] {
  const parsed = parseMemoryDocument(content, { lenient: true });
  return parsed.ok ? parsed.lines : [];
}

/** Satırları bölüm sırasıyla gruplar (boş bölüm yok); bölüm içindeki sıra korunur. */
export function groupMemoryLines(lines: readonly MemoryLine[]): { section: MemorySection; lines: string[] }[] {
  return MEMORY_SECTIONS.flatMap((section) => {
    const items = lines.filter((line) => line.section === section).map((line) => line.text);
    return items.length > 0 ? [{ section, lines: items }] : [];
  });
}

/** Satırları kanonik sıraya dizer (bölüm sırası, bölüm içinde ilk görülme sırası). */
export function orderMemoryLines(lines: readonly MemoryLine[]): MemoryLine[] {
  return groupMemoryLines(lines).flatMap((group) => group.lines.map((text) => ({ section: group.section, text })));
}

/** Belgenin kanonik metni: bölümler sabit sırada, aralarında boş satır. Boş belge boş metindir. */
export function formatMemoryDocument(lines: readonly MemoryLine[]): string {
  return groupMemoryLines(lines)
    .map((group) => [`## ${group.section}`, ...group.lines.map((text) => `- ${text}`)].join("\n"))
    .join("\n\n");
}

/**
 * Karşılaştırma biçimi: tr-TR küçük harf, Türkçe harfler ASCII'ye katlanmış ("SEVIYOR" = "seviyor", "kisa" = "kısa"),
 * harf/rakam dışı tek boşluk.
 */
export function foldForMatch(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ç/g, "c")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/[âà]/g, "a")
    .replace(/[îì]/g, "i")
    .replace(/[ûù]/g, "u")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Satırların aynılık anahtarı: büyük-küçük harf, Türkçe harf, noktalama ve boşluk farkı yok sayılır. */
export function memoryLineKey(text: string): string {
  return foldForMatch(text);
}

export type MemoryChange = {
  kind: "add" | "replace" | "delete";
  section: MemorySection;
  /** Değişen ya da silinen satırın eski metni (eklemede null). */
  before: string | null;
  /** Yeni metin (silmede null). */
  after: string | null;
};

/**
 * İki belge arasındaki fark (sürüm geçmişi ve geri yükleme için): eskide olup yenide olmayan satırlar silindi, yenide
 * olup eskide olmayanlar eklendi sayılır (aynı satırın çokluğu da sayılır). Değiştirme ayrıca algılanmaz.
 */
export function diffMemoryLines(before: readonly MemoryLine[], after: readonly MemoryLine[], limit = 20): MemoryChange[] {
  const key = (line: MemoryLine) => `${line.section}\n${memoryLineKey(line.text)}`;
  const remaining = new Map<string, number>();
  for (const line of after) remaining.set(key(line), (remaining.get(key(line)) ?? 0) + 1);

  const changes: MemoryChange[] = [];
  const kept = new Map<string, number>();
  for (const line of before) {
    const count = remaining.get(key(line)) ?? 0;
    if (count > 0) {
      remaining.set(key(line), count - 1);
      kept.set(key(line), (kept.get(key(line)) ?? 0) + 1);
    } else {
      changes.push({ kind: "delete", section: line.section, before: line.text, after: null });
    }
  }
  for (const line of after) {
    const count = kept.get(key(line)) ?? 0;
    if (count > 0) kept.set(key(line), count - 1);
    else changes.push({ kind: "add", section: line.section, before: null, after: line.text });
  }
  return changes.slice(0, limit);
}

/** DB'de saklanan değişiklik listesini (revizyon `ops`) savunmacı okur. */
export function parseMemoryChanges(value: unknown): MemoryChange[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): MemoryChange[] => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const kind = record.kind;
    if ((kind !== "add" && kind !== "replace" && kind !== "delete") || !isMemorySection(record.section)) return [];
    const before = typeof record.before === "string" ? record.before : null;
    const after = typeof record.after === "string" ? record.after : null;
    if (before === null && after === null) return [];
    return [{ kind, section: record.section, before, after }];
  });
}
