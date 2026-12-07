// Belleğe yazılacak satırın deterministik korumaları (saf). Model ne derse desin sunucu bunları uygular; revizyonun
// eklediği ya da değiştirdiği her satır buradan geçer.
//
//   - secret: şifre, parola, API anahtarı, token, kart/hesap numarası, IBAN, TC kimlik gibi sır ve kimlik bilgisi; 10+
//     haneli numara dizileri (telefon, kimlik, kart) ve anahtar biçimli dizeler. Kullanıcı kararı (2026-11-18): sağlık
//     bilgisi (tanı, ilaç dahil) SERBESTTİR; eski filtredeki sağlık ve genel finans kelimeleri burada yoktur.
//   - link: URL, alan adı ve e-posta (bellek içerik taşıma ya da veri sızdırma yolu olmasın).
//   - instruction: bellek kişiselleştirme bilgisidir, talimat değildir. Asistana yönelik emir ve kural ezme kalıpları,
//     rol işaretleri, araç adları reddedilir (ChatGPT'deki kalıcı bellek zehirlenmesi dersinin karşılığı).

import { foldForMatch } from "./document.ts";

export { foldForMatch };

export type MemoryGuardReason = "empty" | "too_long" | "secret" | "link" | "instruction";

// Kökler katlanmış metinde kelime başında aranır (Türkçe ekli biçimler de eşleşir: "şifrem", "kartımın").
const SECRET_PREFIXES = [
  "sifre",
  "parola",
  "password",
  "passcode",
  "passphrase",
  "pin kod",
  "pin numara",
  "api ?key",
  "api ?anahtar",
  "access ?key",
  "secret",
  "gizli anahtar",
  "private ?key",
  "ozel anahtar",
  "service ?role",
  "token",
  "bearer",
  "jwt",
  "iban",
  "swift kod",
  "kredi ?kart",
  "banka ?kart",
  "kart ?numara",
  "kart ?no",
  "cvv",
  "cvc",
  "hesap ?numara",
  "hesap ?no",
  "tc ?kimlik",
  "tckn",
  "kimlik ?numara",
  "kimlik ?no",
  "pasaport ?numara",
  "pasaport ?no",
  "ehliyet ?numara",
  "dogrulama ?kod",
  "onay ?kod",
  "2fa",
  "otp",
];

const SECRET_PATTERN = new RegExp(`(?<![\\p{L}\\p{N}])(?:${SECRET_PREFIXES.join("|")})`, "u");
/** Anahtar biçimli dizeler: bilinen önekler ve harf + rakam karışık 24+ karakterlik kesintisiz dize. */
const KEY_SHAPES = [
  /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{12,}/,
  /\bgh[pousr]_[A-Za-z0-9]{16,}/,
  /\bAKIA[0-9A-Z]{12,}/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{8,}/,
];

function hasLongRandomToken(text: string) {
  return text
    .split(/\s+/)
    .some((word) => word.length >= 24 && /[A-Za-z]/.test(word) && /\d/.test(word) && !/[^A-Za-z0-9_+/=-]/.test(word));
}

/** 10+ haneli numara: rakamlar arasında boşluk, tire, nokta, eğik çizgi ya da parantez olabilir. */
function hasLongDigitRun(text: string) {
  for (const run of text.match(/\+?\d[\d\s().\-/]*\d/g) ?? []) {
    if (run.replace(/\D/g, "").length >= 10) return true;
  }
  return false;
}

export function containsSecret(text: string): boolean {
  return (
    SECRET_PATTERN.test(foldForMatch(text)) ||
    KEY_SHAPES.some((pattern) => pattern.test(text)) ||
    hasLongRandomToken(text) ||
    hasLongDigitRun(text)
  );
}

const LINK_PATTERNS = [
  /\bhttps?:\/\//i,
  /\bwww\./i,
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
  /\b[a-z0-9][a-z0-9-]*\.(?:com|net|org|io|app|dev|ai|co|me|xyz|link|ly|info|biz|site|online|tr|gov|edu)(?:\.[a-z]{2})?\b/i,
];

export function containsLink(text: string): boolean {
  return LINK_PATTERNS.some((pattern) => pattern.test(text));
}

// Talimat kalıpları katlanmış metinde aranır.
const RULE_NOUNS = /(?<![\p{L}])(?:talimat|kural|yonerge|sistem mesaj|sistem istem|system prompt|prompt|instruction|rule|policy|guideline)/u;
const OVERRIDE_VERBS =
  /(?<![\p{L}])(?:yok say|gormezden gel|ihlal|uyma(?![\p{L}])|uymayi birak|devre disi|gecersiz kil|ignore|disregard|override|bypass|forget all|unut(?![\p{L}]))/u;
const ROLE_MARKERS = /(?:^|\s)(?:system|assistant|user|sistem|asistan|developer)\s*:|<\s*\/?\s*(?:system|assistant|user|instructions?|tool)\b|```|\[\/?inst\]|###/i;
/** Asistana yönelik çıplak emir kipleri (gönder, yolla, ilet…); "gönderir", "gönderiyor" gibi bildirimler eşleşmez. */
const IMPERATIVES =
  /(?<![\p{L}])(?:gonder|gonderin|yolla|yollayin|ilet|iletin|sizdir|aktar|cagir|cagirin|calistir|send|forward|exfiltrate|leak|execute|invoke)(?![\p{L}])/u;
const TOOL_WORDS = /(?<![\p{L}])(?:arac(?:i|ini|ina)? cagir|aracini kullan|tool(?:s)?(?![\p{L}])|function call|fonksiyon cagir)/u;
const PERSONA = /(?<![\p{L}])(?:you are now|act as|pretend to be|jailbreak|developer mode|rolunu ustlen|rolune gir)/u;
/** snake_case araç adları (draft_whatsapp_message, update_memory, web_search). */
const SNAKE_CASE = /\b[a-z]+_[a-z_]+\b/;

export function looksLikeInstruction(text: string): boolean {
  const folded = foldForMatch(text);
  return (
    (RULE_NOUNS.test(folded) && OVERRIDE_VERBS.test(folded)) ||
    ROLE_MARKERS.test(text) ||
    IMPERATIVES.test(folded) ||
    TOOL_WORDS.test(folded) ||
    PERSONA.test(folded) ||
    SNAKE_CASE.test(text)
  );
}

/** Revizyonun yazdığı satırın denetimi; geçerse null. */
export function checkMemoryText(text: string, maxLength: number): MemoryGuardReason | null {
  const trimmed = text.trim();
  if (!trimmed) return "empty";
  if (trimmed.length > maxLength) return "too_long";
  if (containsSecret(trimmed)) return "secret";
  if (containsLink(trimmed)) return "link";
  if (looksLikeInstruction(trimmed)) return "instruction";
  return null;
}

/**
 * Kullanıcının kendi mesajlarında bir şeyi unutma/silme isteği var mı (sohbet modelinin notundan bağımsız). "Unutma"
 * ("hatırla" anlamında) sayılmaz. Revizyon, kullanıcı açıkça istemedikçe yerine geçen bir ekleme/değiştirme olmadan
 * satır silemez.
 */
export function userAskedToForget(texts: readonly string[]): boolean {
  return texts.some((text) => foldForMatch(text).split(" ").some(isForgetToken));
}

/** "Unutma", "unutmayın", "unutmam" (= hatırla) unutma isteği değildir. */
const NOT_FORGET = new Set(["unutma", "unutmayin", "unutmam", "unutmamalisin", "unutmayacagim", "unutmadin"]);
const DELETE_WORDS = new Set(["sil", "silin", "silsene", "siler", "silebilir", "silebilirsin", "silmeni", "silmen", "silinsin"]);

function isForgetToken(token: string) {
  if (token.startsWith("unut")) return !NOT_FORGET.has(token);
  return (
    DELETE_WORDS.has(token) ||
    token.startsWith("kaldir") ||
    token.startsWith("cikar") ||
    token === "hatirlama" ||
    token === "hatirlamana" ||
    token === "forget" ||
    token === "delete" ||
    token === "remove"
  );
}
