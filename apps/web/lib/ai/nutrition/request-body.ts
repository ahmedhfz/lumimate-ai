import {
  NUTRITION_MEALS,
  isRecord,
  readNullableNumber,
  readNullableString,
  readNumber,
  readString,
  type NutritionMeal,
} from "./common.ts";
import { LABEL_IMAGE_MEDIA_TYPES, type LabelImageMediaType } from "./label-parser.ts";
import {
  MAX_MEAL_TEXT_LENGTH,
  MEAL_ITEM_LIMITS,
  type NutritionLibraryFood,
  type NutritionTodayEntry,
} from "./meal-parser.ts";

// POST /api/nutrition/parse gövdesinin doğrulaması. Hata mesajları kullanıcı içeriği taşımaz.

// Vercel fonksiyon gövde sınırı 4,5 MB'dır; base64 görsel ~4 MB (≈3 MB ham) ile JSON zarfı bu sınırın altında kalır.
export const MAX_NUTRITION_REQUEST_BYTES = 4_500_000;
export const MAX_LABEL_IMAGE_BASE64_LENGTH = 4_000_000;
export const MAX_PRODUCT_NAME_LENGTH = 120;
export const MAX_LIBRARY_FOODS = 50;
export const MAX_TODAY_ENTRIES = 50;

const MAX_ALIASES = 20;
const MAX_SERVING_DESCRIPTION_LENGTH = 80;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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
      todaySummary: NutritionTodayEntry[];
      library: NutritionLibraryFood[];
    }
  | {
      kind: "label";
      image: { media_type: LabelImageMediaType; data: string };
      productName: string | null;
    };

export type NutritionRequestValidation =
  | { ok: true; request: NutritionParseRequest }
  | { ok: false; status: 400 | 413; errorType: string; message: string };

function invalid(errorType: string, message: string, status: 400 | 413 = 400): NutritionRequestValidation {
  return { ok: false, status, errorType, message };
}

function isMeal(value: unknown): value is NutritionMeal {
  return typeof value === "string" && (NUTRITION_MEALS as readonly string[]).includes(value);
}

function readTodaySummary(value: unknown): NutritionTodayEntry[] | null {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value) || value.length > MAX_TODAY_ENTRIES) {
    return null;
  }

  const entries: NutritionTodayEntry[] = [];

  for (const entry of value) {
    if (!isRecord(entry) || !isMeal(entry.meal)) {
      return null;
    }

    const name = readString(entry.name, "name", MEAL_ITEM_LIMITS.nameLength);
    const kcal = readNumber(entry.kcal, "kcal", { max: MEAL_ITEM_LIMITS.maxKcal });

    if (!name.ok || !kcal.ok) {
      return null;
    }

    entries.push({ meal: entry.meal, name: name.value, kcal: kcal.value });
  }

  return entries;
}

function readAliases(value: unknown): string[] | null {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value) || value.length > MAX_ALIASES) {
    return null;
  }

  const aliases: string[] = [];

  for (const alias of value) {
    const read = readString(alias, "alias", MEAL_ITEM_LIMITS.nameLength);

    if (!read.ok) {
      return null;
    }

    aliases.push(read.value);
  }

  return aliases;
}

function readLibrary(value: unknown): NutritionLibraryFood[] | null {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value) || value.length > MAX_LIBRARY_FOODS) {
    return null;
  }

  const foods: NutritionLibraryFood[] = [];

  for (const food of value) {
    if (!isRecord(food) || typeof food.id !== "string" || !UUID_PATTERN.test(food.id)) {
      return null;
    }

    const name = readString(food.name, "name", MEAL_ITEM_LIMITS.nameLength);
    const aliases = readAliases(food.aliases);
    const servingDescription = readNullableString(
      food.serving_description ?? null,
      "serving_description",
      MAX_SERVING_DESCRIPTION_LENGTH,
    );
    const servingGrams = readNullableNumber(food.serving_grams ?? null, "serving_grams", {
      max: MEAL_ITEM_LIMITS.maxGrams,
      exclusiveMin: true,
    });
    const kcal = readNumber(food.kcal, "kcal", { max: MEAL_ITEM_LIMITS.maxKcal });
    const protein = readNumber(food.protein_g ?? 0, "protein_g", { max: MEAL_ITEM_LIMITS.maxMacroGrams });
    const carbs = readNumber(food.carbs_g ?? 0, "carbs_g", { max: MEAL_ITEM_LIMITS.maxMacroGrams });
    const fat = readNumber(food.fat_g ?? 0, "fat_g", { max: MEAL_ITEM_LIMITS.maxMacroGrams });

    if (
      !name.ok ||
      !aliases ||
      !servingDescription.ok ||
      !servingGrams.ok ||
      !kcal.ok ||
      !protein.ok ||
      !carbs.ok ||
      !fat.ok
    ) {
      return null;
    }

    foods.push({
      id: food.id.toLowerCase(),
      name: name.value,
      aliases,
      serving_description: servingDescription.value,
      serving_grams: servingGrams.value,
      kcal: kcal.value,
      protein_g: protein.value,
      carbs_g: carbs.value,
      fat_g: fat.value,
    });
  }

  return foods;
}

function validateMealRequest(body: Record<string, unknown>): NutritionRequestValidation {
  if (typeof body.text !== "string" || !body.text.trim()) {
    return invalid("empty_meal_text", "Öğün metni boş olamaz.");
  }

  const text = body.text.trim();

  if (text.length > MAX_MEAL_TEXT_LENGTH) {
    return invalid("meal_text_too_long", `Öğün metni en fazla ${MAX_MEAL_TEXT_LENGTH} karakter olabilir.`);
  }

  const todaySummary = readTodaySummary(body.todaySummary);
  const library = readLibrary(body.library);

  if (!todaySummary || !library) {
    return invalid("invalid_nutrition_context", "Beslenme bağlamı geçersiz.");
  }

  return { ok: true, request: { kind: "meal", text, todaySummary, library } };
}

function validateLabelRequest(body: Record<string, unknown>): NutritionRequestValidation {
  const image = body.image;

  if (!isRecord(image) || typeof image.data !== "string" || !image.data) {
    return invalid("missing_label_image", "Etiket fotoğrafı gerekli.");
  }

  const mediaType = image.media_type;

  if (typeof mediaType !== "string" || !(LABEL_IMAGE_MEDIA_TYPES as readonly string[]).includes(mediaType)) {
    return invalid("unsupported_image_type", "Fotoğraf JPEG, PNG, WebP veya GIF olmalı.");
  }

  if (image.data.length > MAX_LABEL_IMAGE_BASE64_LENGTH) {
    return invalid("label_image_too_large", "Fotoğraf çok büyük. Daha küçük bir fotoğrafla tekrar dene.", 413);
  }

  const typedMediaType = mediaType as LabelImageMediaType;

  if (
    image.data.length % 4 !== 0 ||
    !BASE64_PATTERN.test(image.data) ||
    !hasImageSignature(image.data, typedMediaType)
  ) {
    return invalid("invalid_label_image", "Fotoğraf okunamadı.");
  }

  const productName = readNullableString(body.productName ?? null, "productName", MAX_PRODUCT_NAME_LENGTH);

  if (!productName.ok) {
    return invalid("invalid_product_name", `Ürün adı en fazla ${MAX_PRODUCT_NAME_LENGTH} karakter olabilir.`);
  }

  return {
    ok: true,
    request: {
      kind: "label",
      image: { media_type: typedMediaType, data: image.data },
      productName: productName.value,
    },
  };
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

  return invalid("invalid_parse_kind", "Geçersiz ayrıştırma türü.");
}
