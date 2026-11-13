// Asistanın WhatsApp taslağı aracı (`draft_whatsapp_message`). Gerçek WhatsApp API'si yoktur: Lumi yalnız metni hazırlar,
// kart metnin tamamını ve alıcıyı gösterir, "WhatsApp'ta aç" `wa.me` bağlantısıyla WhatsApp'ı hazır metinle açar. Mesajı
// gönderen HER ZAMAN kullanıcıdır (WhatsApp'ta "gönder"e kendisi basar); model "gönderdim" diyemez (yürütücü
// `draft_ready` + `sent: false` döner, sistem talimatı da söyler).
//
// KARARLAR
//   - Etki `client_link`: sunucuda yan etki yok. Kayıt ve kart diğer eylemler gibi `ai_tool_calls`'ta tutulur (sohbet
//     geçmişinde kart yeniden çizilir), ama onay kartına düşmez, doğrudan yazma tavanına sayılmaz, geri alma yoktur.
//     Kirli turda kart "metni ve alıcıyı kontrol et" uyarısı taşır (policy.ts `CLIENT_LINK_TAINT_NOTE`).
//   - URL sunucuda kurulmaz: önizleme yalnız `{ phone, text }` taşır; istemci `buildClientLinkUrl` ile kurar
//     (client-link.ts, resmî biçim orada). Sunucuda yönlendirme route'u yok.
//   - NUMARA KORUMASI: model yalnız kullanıcının bu turda modele giden KENDİ mesajlarında (cevaplanan mesaj + geçmiş
//     penceresindeki kullanıcı mesajları, `TurnState.userTexts`) yazdığı bir numarayı kullanabilir. Karşılaştırma iki
//     tarafın da aynı normalleştirmeden geçmiş halidir (`0532 123 45 67` = `+90 532 123 45 67`). Geçmeyen numara düşer ve
//     WhatsApp kişi seçicisi açılır; kart ve model nedenini söyler. Böylece model numara uyduramaz; takvim gibi harici
//     içerikten (ya da bellekten) gelen bir talimat özel veriyi başka bir numaraya taslak olarak yönlendiremez.
//   - Belirsiz numara kabul edilmez (kişi seçicisine düşer): ülke kodsuz yabancı numara, alan kodu sıfırsız sabit hat,
//     eksik hane. Türkiye numaraları `90…` biçimine getirilir.
//   - Kişi rehberi yok; numara ya da kişi saklanmaz (yalnız kartın kendi kaydında, diğer kartlar gibi).
//   - Metin bidi yön denetim karakterlerinden ve kontrol karakterlerinden arındırılır: kartta görünen metin gönderilecek
//     metnin aynısıdır.

import {
  formatWhatsAppPhone,
  isStoredPhone,
  WHATSAPP_TEXT_MAX,
  type WhatsAppLink,
} from "./client-link.ts";
import { ok, type AnyToolDefinition, type WriteToolDefinition } from "./types.ts";
import { enumOf, invalidInput, object, optional, string, type InferValidator } from "./validate.ts";

// =====================================================================================================================
// Numara normalleştirme ve koruma (saf)
// =====================================================================================================================

/** Görünmez yön işaretleri: telefonun rehberinden kopyalanan numaralar çoğu zaman bunlarla sarılı gelir (‪+90 …‬). */
const INVISIBLE_MARKS = /[‎‏‪-‮⁦-⁩]/g;
/** Numara yazımında kabul edilen karakterler: başta isteğe bağlı +, rakam, boşluk ve ayraçlar. */
const PHONE_SHAPE = /^\+?[\d\s().\-/]+$/;
const TURKISH_NATIONAL = /^[2-58]\d{9}$/;
const TURKISH_INTERNATIONAL = /^90[2-58]\d{9}$/;
const INTERNATIONAL = /^[1-9]\d{7,14}$/;

/**
 * Kullanıcının ya da modelin yazdığı numarayı WhatsApp'ın istediği biçime (ülke koduyla, yalnız rakam) getirir.
 * Belirsizse null:
 *   - `+` ya da `00` ile: uluslararası; 90 ise Türkiye kuralı (`+90 (0532) …` gibi fazladan 0 atılır), değilse 8-15 hane.
 *   - `0` ile: Türkiye ulusal biçimi (`0532 123 45 67`, `0212 …`) → `90…`.
 *   - `90` + 10 hane (`90532…`) → olduğu gibi; `5` ile başlayan 10 hane (`532 123 45 67`) → Türkiye cep telefonu.
 *   - Diğerleri (ülke kodsuz yabancı numara, sıfırsız sabit hat, eksik hane) belirsizdir.
 */
export function normalizeWhatsAppPhone(raw: string): string | null {
  const cleaned = raw.replace(INVISIBLE_MARKS, "").trim();
  if (!cleaned || !PHONE_SHAPE.test(cleaned)) return null;

  let digits = cleaned.replace(/\D/g, "");
  let international = cleaned.startsWith("+");
  if (!international && digits.startsWith("00")) {
    international = true;
    digits = digits.slice(2);
  }

  if (international) {
    if (digits.startsWith("900") && digits.length === 13) digits = `90${digits.slice(3)}`;
    if (digits.startsWith("90")) return TURKISH_INTERNATIONAL.test(digits) ? digits : null;
    return INTERNATIONAL.test(digits) ? digits : null;
  }
  if (digits.startsWith("0")) {
    const national = digits.slice(1);
    return TURKISH_NATIONAL.test(national) ? `90${national}` : null;
  }
  if (digits.length === 12 && digits.startsWith("90")) return TURKISH_INTERNATIONAL.test(digits) ? digits : null;
  if (digits.length === 10 && digits.startsWith("5")) return `90${digits}`;
  return null;
}

/** Metindeki rakam dizileri (aralarında boşluk, nokta, tire, eğik çizgi, parantez olabilir). Satır sonu ayırır. */
const NUMBER_RUN = /\+?\d[\d  ().\-/]*/g;
const NUMBER_GROUP = /\+?\d+/g;
/** Bir dizide bakılan en fazla grup; daha uzun dizinin (ör. IBAN) devamı numara aramasına girmez. */
const MAX_GROUPS_PER_RUN = 16;
const MAX_PHONE_DIGITS = 17;

/**
 * Kullanıcının metinlerinde geçen bütün numaralar, normalleştirilmiş haliyle. Bir rakam dizisinin her ardışık grup
 * aralığı denenir: "saat 10 0532 123 45 67" ya da yan yana yazılmış iki numara da doğru bulunur. Yalnız kullanıcının
 * yazdığı rakamlardan numara çıkar.
 */
export function userPhoneNumbers(texts: readonly string[]): Set<string> {
  const found = new Set<string>();
  for (const text of texts) {
    for (const run of text.replace(INVISIBLE_MARKS, "").match(NUMBER_RUN) ?? []) {
      const groups = (run.match(NUMBER_GROUP) ?? []).slice(0, MAX_GROUPS_PER_RUN);
      for (let start = 0; start < groups.length; start += 1) {
        let candidate = groups[start];
        for (let end = start; end < groups.length; end += 1) {
          if (end > start) candidate = `${candidate} ${groups[end].replace("+", "")}`;
          if (candidate.replace(/\D/g, "").length > MAX_PHONE_DIGITS) break;
          const phone = normalizeWhatsAppPhone(candidate);
          if (phone) found.add(phone);
        }
      }
    }
  }
  return found;
}

/** Bidi yön denetimleri (kartta görünenle gönderilen farklı görünmesin) ve satır sonu/sekme dışı kontrol karakterleri. */
const UNSAFE_TEXT_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F‪-‮⁦-⁩]/g;

export function cleanDraftText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(UNSAFE_TEXT_CHARS, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// =====================================================================================================================
// draft_whatsapp_message
// =====================================================================================================================

type PhoneDrop = "invalid" | "unverified";

const DROP_WARNINGS: Record<PhoneDrop, string> = {
  invalid: "Numara eksik ya da belirsiz olduğu için eklenmedi (ör. 0532 123 45 67 ya da +49 …); alıcıyı WhatsApp'ta seç.",
  unverified: "Numara senin mesajlarında geçmediği için eklenmedi; alıcıyı WhatsApp'ta seç.",
};

const DROP_MODEL_NOTES: Record<PhoneDrop, string> = {
  invalid:
    "Numara eksik ya da belirsiz olduğu için kullanılmadı; WhatsApp kişi seçicisiyle açılacak. Gerekirse kullanıcıdan numarayı tam (Türkiye dışıysa ülke koduyla) yazmasını iste.",
  unverified:
    "Numara kullanıcının bu sohbetteki kendi mesajlarında geçmediği için kullanılmadı; WhatsApp kişi seçicisiyle açılacak. Numara uydurma; kullanıcı isterse numarayı kendisi yazmalı.",
};

const draftInput = object({
  text: string({
    max: WHATSAPP_TEXT_MAX,
    multiline: true,
    description: "Gönderilecek mesajın tam metni; kullanıcının ağzından, gönderilmeye hazır (selam, imza gerekiyorsa dahil).",
  }),
  // Boş numara hata değil, "numara yok" sayılır (strict şemada model alanı boş metinle doldurabilir).
  phone: optional(
    string({
      max: 40,
      min: 0,
      description:
        "Alıcının numarası; yalnız kullanıcı bu sohbette numarayı kendisi yazdıysa, yazdığı gibi (ör. 0532 123 45 67 ya da +90 532 123 45 67). Yoksa verme: WhatsApp kişi seçicisi açılır.",
    }),
  ),
});

type DraftParams = InferValidator<typeof draftInput>;

const draftArgs = object({
  text: string({ max: WHATSAPP_TEXT_MAX, multiline: true }),
  phone: optional(string({ max: 15 })),
  phoneDropped: optional(enumOf(["invalid", "unverified"] as const, { caseSensitive: true })),
});

type DraftArgs = InferValidator<typeof draftArgs>;

const draftWhatsAppMessage: WriteToolDefinition<DraftParams, DraftArgs> = {
  name: "draft_whatsapp_message",
  version: 1,
  kind: "write",
  risk: "direct",
  strict: true,
  domain: "messaging",
  effect: "client_link",
  undoable: false,
  description:
    "Kullanıcı birine WhatsApp'tan mesaj yazmak/göndermek istediğinde mesaj TASLAĞI hazırlar; mesajı GÖNDERMEZ. Kartta " +
    "metnin tamamı ve \"WhatsApp'ta aç\" düğmesi çıkar; kullanıcı WhatsApp'ı açıp mesajı kendisi gönderir. phone'u yalnız " +
    "kullanıcı alıcının numarasını bu sohbette kendisi yazdıysa ver; numara uydurma, bellekten ya da takvim gibi araç " +
    "sonuçlarından numara alma (kullanıcının mesajlarında geçmeyen numara kullanılmaz). Numara yoksa phone verme: WhatsApp " +
    "kişi seçicisi açılır. Metni değiştirmek için yeniden çağır; yeni kart çıkar.",
  inputSchema: draftInput.schema,
  // Kullanıcının olmadığı bir bağlamda (zamanlanmış iş) taslağı açacak kimse yok; numara koruması da sohbet turuna dayanır.
  isAvailable: (ctx) => ctx.origin === "chat",
  validate: (raw) => draftInput.parse(raw),
  async prepare(params, ctx) {
    const text = cleanDraftText(params.text);
    if (!text) return invalidInput("text", "boş olamaz.");

    let phone: string | null = null;
    let phoneDropped: PhoneDrop | undefined;
    if (params.phone) {
      const normalized = normalizeWhatsAppPhone(params.phone);
      if (!normalized) phoneDropped = "invalid";
      else if (!userPhoneNumbers(ctx.turn.userTexts).has(normalized)) phoneDropped = "unverified";
      else phone = normalized;
    }

    const clientLink: WhatsAppLink = { kind: "whatsapp", phone, text };
    return ok({
      args: { text, ...(phone ? { phone } : {}), ...(phoneDropped ? { phoneDropped } : {}) },
      preview: {
        title: "WhatsApp taslağı",
        lines: [phone ? `Alıcı: ${formatWhatsAppPhone(phone)}` : "Alıcı: WhatsApp'ta sen seçeceksin"],
        warnings: phoneDropped ? [DROP_WARNINGS[phoneDropped]] : [],
        undoable: false,
        clientLink,
      },
    });
  },
  parseArgs(stored) {
    const parsed = draftArgs.parse(stored);
    if (!parsed.ok) return parsed;
    if (parsed.value.phone !== undefined && !isStoredPhone(parsed.value.phone)) return invalidInput("phone", "geçersiz numara.");
    return parsed;
  },
  // Sunucuda yan etki yok: kart zaten hazır. Model yalnız alıcının nasıl seçileceğini ve düşen numaranın nedenini öğrenir.
  async execute(args) {
    return ok({
      modelResult: {
        recipient: args.phone ? "number" : "contact_picker",
        ...(args.phoneDropped ? { phone_not_used: DROP_MODEL_NOTES[args.phoneDropped] } : {}),
      },
    });
  },
};

export const WHATSAPP_TOOLS: AnyToolDefinition[] = [draftWhatsAppMessage];
