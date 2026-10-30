import { isRecord, readNullableString } from "./common.ts";
import { LABEL_IMAGE_MEDIA_TYPES, type LabelImageMediaType } from "./label-parser.ts";
import { MAX_MEAL_TEXT_LENGTH } from "./limits.ts";

// POST /api/nutrition/parse gövdesinin doğrulaması. Hata mesajları kullanıcı içeriği taşımaz.

// Vercel fonksiyon gövde sınırı 4,5 MB'dır; base64 görsel ~4 MB (≈3 MB ham) ile JSON zarfı bu sınırın altında kalır.
export const MAX_NUTRITION_REQUEST_BYTES = 4_500_000;
export const MAX_LABEL_IMAGE_BASE64_LENGTH = 4_000_000;
export const MAX_PRODUCT_NAME_LENGTH = 120;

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

function validateMealRequest(body: Record<string, unknown>): NutritionRequestValidation {
  if (typeof body.text !== "string" || !body.text.trim()) {
    return invalid("empty_meal_text", "Öğün metni boş olamaz.");
  }

  const text = body.text.trim();

  if (text.length > MAX_MEAL_TEXT_LENGTH) {
    return invalid("meal_text_too_long", `Öğün metni en fazla ${MAX_MEAL_TEXT_LENGTH} karakter olabilir.`);
  }

  // Bugünkü kayıtlar ve kütüphane route'ta sunucudan okunur; gövdede gelen bağlam alanları yok sayılır.
  return { ok: true, request: { kind: "meal", text } };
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
