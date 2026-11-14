// İstemcinin kendisinin kurduğu bağlantılar (araç etkisi `client_link`). Sunucu kartta yalnız veriyi (alıcı numarası ve
// metin) taşır; URL tarayıcıda, kart çizilirken kurulur ve kullanıcı kendi dokunuşuyla açar. Sunucuda bu bağlantıya
// yönlendiren bir route yoktur; numara ve metin bizim sunucumuzdan URL olarak geçmez.
//
// İSTEMCİ DE İÇE AKTARIR: bu dosya hiçbir modül içe aktarmaz (action-view.ts ve kart bileşeni kullanır).
//
// WhatsApp "click to chat" (resmî belge: https://faq.whatsapp.com/5913398998672934):
//   - Numaralı: `https://wa.me/<numara>?text=<url-encoded metin>`. Numara uluslararası biçimde ve tam yazılır; sıfır,
//     parantez ve tire konmaz (belgedeki yanlış örnek `+001-(XXX)…`): yalnız rakamlar, ülke koduyla başlar.
//   - Numarasız: `https://wa.me/?text=<url-encoded metin>`. WhatsApp kişi listesini açar, kullanıcı alıcıyı seçer.
//   - Belge uzunluk sınırı vermez. Metin `WHATSAPP_TEXT_MAX` ile sınırlıdır: URL kodlamada her Türkçe harf 6 karaktere
//     çıkar ve çok uzun URL'ler bazı ara katmanlarda kesilebilir.

/** Taslak metninin üst sınırı (karakter). */
export const WHATSAPP_TEXT_MAX = 1000;

/** Saklanan numara: ülke koduyla başlayan, 0 ile başlamayan 8-15 rakam (E.164 en çok 15 rakam). */
const PHONE_DIGITS_PATTERN = /^[1-9]\d{7,14}$/;
/** Türkiye numarası: 90 + 10 haneli ulusal numara (2-4 sabit hat, 5 mobil, 8 özel hizmet). */
const TURKISH_PHONE_PATTERN = /^90[2-58]\d{9}$/;

export type WhatsAppLink = {
  kind: "whatsapp";
  /** Uluslararası biçimde yalnız rakam (`905321234567`); null: WhatsApp kişi seçicisi açılır. */
  phone: string | null;
  /** Gönderilecek metnin tamamı (satır sonları korunur). */
  text: string;
};

export type ClientLink = WhatsAppLink;

export function isStoredPhone(value: unknown): value is string {
  return typeof value === "string" && PHONE_DIGITS_PATTERN.test(value);
}

/** Sunucudan gelen (akış, geçmiş, DB önizlemesi) bağlantı verisi; bozuksa null (kart bağlantısız çizilir). */
export function parseClientLink(value: unknown): ClientLink | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const link = value as Record<string, unknown>;
  if (link.kind !== "whatsapp") return null;
  if (typeof link.text !== "string" || !link.text.trim() || link.text.length > WHATSAPP_TEXT_MAX) return null;
  const phone = link.phone === null || link.phone === undefined ? null : link.phone;
  if (phone !== null && !isStoredPhone(phone)) return null;
  return { kind: "whatsapp", phone, text: link.text };
}

/**
 * Bağlantının URL'i. Yalnız tarayıcıda (kart çizilirken) çağrılır; sunucu bu URL'i kurmaz, loglamaz, saklamaz.
 * Metin `encodeURIComponent` ile kodlanır (satır sonu %0A, emoji ve Türkçe harfler UTF-8).
 */
export function buildClientLinkUrl(link: ClientLink): string {
  const text = encodeURIComponent(link.text);
  return link.phone ? `https://wa.me/${link.phone}?text=${text}` : `https://wa.me/?text=${text}`;
}

/** Kartta gösterilen numara: Türkiye numarası `+90 532 123 45 67`, diğerleri `+<rakamlar>`. */
export function formatWhatsAppPhone(phone: string): string {
  if (TURKISH_PHONE_PATTERN.test(phone)) {
    const national = phone.slice(2);
    return `+90 ${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6, 8)} ${national.slice(8)}`;
  }
  return `+${phone}`;
}
