import { isRecord, readNullableString } from "./common.ts";
import { LABEL_IMAGE_MEDIA_TYPES, type LabelImageMediaType } from "./label-parser.ts";
import { MAX_MEAL_TEXT_LENGTH } from "./limits.ts";

// POST /api/nutrition/parse gövdesinin doğrulaması. Hata mesajları kullanıcı içeriği taşımaz.

// Vercel fonksiyon gövde sınırı 4,5 MB'dır; base64 görsel ~4 MB (≈3 MB ham) ile JSON zarfı bu sınırın altında kalır.
export const MAX_NUTRITION_REQUEST_BYTES = 4_500_000;
export const MAX_LABEL_IMAGE_BASE64_LENGTH = 4_000_000;
export const MAX_PRODUCT_NAME_LENGTH = 120;
/** Öğün ayrıştırmasının hedef günü en çok bu kadar geri gidebilir (Beslenme gün seçicisinin sınırıyla aynı). */
export const MEAL_PARSE_PAST_DAYS = 30;
const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
// Bildirilen media_type ile dosya imzası uyuşmazsa sağlayıcı 400 döner; kota yanmadan erken ve anlaşılır hata verilir.
const IMAGE_SIGNATURES: Record<LabelImageMediaType, (header: string) => boolean> = {
  "image/jpeg": (header) => header.startsWith("\xFF\xD8\xFF"),
  "image/png": (header) => header.startsWith("\x89PNG\r\n\x1A\n"),
  "image/gif": (header) => header.startsWith("GIF87a") || header.startsWith("GIF89a"),
  // WebP bir RIFF kabıdır; yalnız "RIFF" değil 8–11. baytlardaki "WEBP" de kontrol edilir.
  "image/webp": (header) => header.startsWith("RIFF") && header.slice(8, 12) === "WEBP",
};

function hasImageSignature(data: string, mediaType: LabelImageMediaType) {
  // İlk 16 base64 karakteri 12 bayttır; atob baytları latin1 karakterleri olarak döner.
  return IMAGE_SIGNATURES[mediaType](atob(data.slice(0, 16)));
}

export type NutritionParseRequest =
  | {
      kind: "meal";
      text: string;
      /** İstemcinin seçili günü (YYYY-MM-DD); yoksa null. Route bugüne göre `resolveMealParseDay` ile sınırlar. */
      day: string | null;
    }
  | {
      kind: "label";
      image: { media_type: LabelImageMediaType; data: string };
      productName: string | null;
    }
  | {
      kind: "plate";
      image: { media_type: LabelImageMediaType; data: string };
    };

export type NutritionRequestValidation =
  | { ok: true; request: NutritionParseRequest }
  | { ok: false; status: 400 | 413; errorType: string; message: string };

function invalid(errorType: string, message: string, status: 400 | 413 = 400): NutritionRequestValidation {
  return { ok: false, status, errorType, message };
}

function dayKeyToUtc(dayKey: string) {
  if (!DAY_KEY_PATTERN.test(dayKey)) return null;
  const [year, month, day] = dayKey.split("-").map(Number);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? time : null;
}

function utcToDayKey(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

/**
 * Ayrıştırma bağlamının günü: istemcinin seçili günü bugüne göre sınırlanır. Gün yoksa ya da ileriyse bugün,
 * 30 günden eskiyse 30 gün öncesi (istemcideki `clampNutritionDay` ile aynı kural).
 */
export function resolveMealParseDay(day: string | null, todayKey: string) {
  const today = dayKeyToUtc(todayKey);
  const requested = day === null ? null : dayKeyToUtc(day);

  if (today === null) throw new Error("Geçersiz bugün tarihi.");
  if (requested === null || requested >= today) return todayKey;

  return utcToDayKey(Math.max(requested, today - MEAL_PARSE_PAST_DAYS * DAY_MS));
}

function validateMealRequest(body: Record<string, unknown>): NutritionRequestValidation {
  if (typeof body.text !== "string" || !body.text.trim()) {
    return invalid("empty_meal_text", "Öğün metni boş olamaz.");
  }

  const text = body.text.trim();

  if (text.length > MAX_MEAL_TEXT_LENGTH) {
    return invalid("meal_text_too_long", `Öğün metni en fazla ${MAX_MEAL_TEXT_LENGTH} karakter olabilir.`);
  }

  // Gün isteğe bağlıdır (yoksa bugün); gönderildiyse geçerli bir takvim günü olmalı.
  const day = body.day ?? null;

  if (day !== null && (typeof day !== "string" || dayKeyToUtc(day) === null)) {
    return invalid("invalid_meal_day", "Öğün günü geçersiz.");
  }

  // Seçili günün kayıtları ve kütüphane route'ta sunucudan okunur; gövdede gelen bağlam alanları yok sayılır.
  return { ok: true, request: { kind: "meal", text, day } };
}

type ImageRead = { ok: true; image: { media_type: LabelImageMediaType; data: string } } | { ok: false; failure: NutritionRequestValidation };

// Etiket ve tabak fotoğrafının ortak görsel doğrulaması (tür, boyut, base64 ve dosya imzası). Hata tipleri türün
// adını taşır (`missing_label_image`, `missing_plate_image`); ai_logs'ta tabak hatası etiket hatası gibi görünmez.
function readImage(body: Record<string, unknown>, kind: "label" | "plate", missingMessage: string): ImageRead {
  const image = body.image;

  if (!isRecord(image) || typeof image.data !== "string" || !image.data) {
    return { ok: false, failure: invalid(`missing_${kind}_image`, missingMessage) };
  }

  const mediaType = image.media_type;

  if (typeof mediaType !== "string" || !(LABEL_IMAGE_MEDIA_TYPES as readonly string[]).includes(mediaType)) {
    return { ok: false, failure: invalid("unsupported_image_type", "Fotoğraf JPEG, PNG, WebP veya GIF olmalı.") };
  }

  if (image.data.length > MAX_LABEL_IMAGE_BASE64_LENGTH) {
    return { ok: false, failure: invalid(`${kind}_image_too_large`, "Fotoğraf çok büyük. Daha küçük bir fotoğrafla tekrar dene.", 413) };
  }

  const typedMediaType = mediaType as LabelImageMediaType;

  if (
    image.data.length % 4 !== 0 ||
    !BASE64_PATTERN.test(image.data) ||
    !hasImageSignature(image.data, typedMediaType)
  ) {
    return { ok: false, failure: invalid(`invalid_${kind}_image`, "Fotoğraf okunamadı.") };
  }

  return { ok: true, image: { media_type: typedMediaType, data: image.data } };
}

function validateLabelRequest(body: Record<string, unknown>): NutritionRequestValidation {
  const image = readImage(body, "label", "Etiket fotoğrafı gerekli.");

  if (!image.ok) {
    return image.failure;
  }

  const productName = readNullableString(body.productName ?? null, "productName", MAX_PRODUCT_NAME_LENGTH);

  if (!productName.ok) {
    return invalid("invalid_product_name", `Ürün adı en fazla ${MAX_PRODUCT_NAME_LENGTH} karakter olabilir.`);
  }

  return {
    ok: true,
    request: { kind: "label", image: image.image, productName: productName.value },
  };
}

function validatePlateRequest(body: Record<string, unknown>): NutritionRequestValidation {
  const image = readImage(body, "plate", "Tabak fotoğrafı gerekli.");
  return image.ok ? { ok: true, request: { kind: "plate", image: image.image } } : image.failure;
}

export function validateNutritionParseBody(body: unknown): NutritionRequestValidation {
  if (!isRecord(body)) {
    return invalid("invalid_request_body", "İstek gövdesi geçersiz.");
  }

  if (body.kind === "meal") {
    return validateMealRequest(body);
  }

  if (body.kind === "label") {
    return validateLabelRequest(body);
  }

  if (body.kind === "plate") {
    return validatePlateRequest(body);
  }

  return invalid("invalid_parse_kind", "Geçersiz ayrıştırma türü.");
}
