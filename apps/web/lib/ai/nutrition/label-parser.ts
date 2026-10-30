import type Anthropic from "@anthropic-ai/sdk";
import {
  NULLABLE_NUMBER_SCHEMA,
  NULLABLE_STRING_SCHEMA,
  buildStructuredNutritionRequest,
  isRecord,
  readNullableNumber,
  readNullableString,
  runStructuredNutritionRequest,
  type NutritionClient,
  type ValidationResult,
} from "./common.ts";

export const NUTRITION_LABEL_PROMPT_VERSION = "nutrition-label-v1";
export const LABEL_IMAGE_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

const MAX_LABEL_NOTES_LENGTH = 500;
const MAX_PRODUCT_NAME_LENGTH = 120;

// 100 g'da kcal en fazla saf yağ (~900) olabilir, makro gramı 100'ü geçemez. 100 ml'de yoğunluk 1'i geçebildiği için
// (bal, şurup, yağ) sınırlar daha geniştir. Porsiyon sınırları foods check'leriyle aynıdır.
const PER_100_LIMITS = {
  g: { maxKcal: 900, maxMacroGrams: 100 },
  ml: { maxKcal: 1300, maxMacroGrams: 150 },
} as const;
const PER_SERVING_LIMITS = { maxKcal: 10000, maxMacroGrams: 1000 };
const MAX_SERVING_GRAMS = 5000;

export type LabelImageMediaType = (typeof LABEL_IMAGE_MEDIA_TYPES)[number];
export type LabelPer100Unit = keyof typeof PER_100_LIMITS;

export type LabelNutrients = {
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
};

export type LabelParseResult = {
  product_name: string | null;
  serving_grams: number | null;
  per_100_unit: LabelPer100Unit | null;
  per_100: LabelNutrients;
  per_serving: LabelNutrients;
  notes: string | null;
};

export type LabelParseInput = {
  model: string;
  image: { media_type: LabelImageMediaType; data: string };
  productName?: string | null;
  signal?: AbortSignal;
};

export const LABEL_PARSE_SYSTEM_PROMPT = `Sen LumiMate AI'ın besin etiketi okuyucususun. Paketli bir ürünün besin değerleri tablosunun fotoğrafını okursun.
Kayıt yapmazsın; çıktın kullanıcıya onay kartı olarak gösterilir.

Kurallar:
- Yalnız fotoğrafta okunabilen değerleri yaz. Okunamayan, görünmeyen veya emin olmadığın her alan null olsun; tahmin etme ve hesaplayarak doldurma.
- per_100 tablodaki 100 g veya 100 ml başına değerlerdir; per_100_unit hangisi olduğunu "g" veya "ml" ile belirtir, per_100 tamamen boşsa null olur.
- per_serving bir porsiyon başına değerlerdir. Tablo yalnız birini veriyorsa diğeri null kalır.
- kcal enerji değeridir; tabloda yalnız kJ varsa kcal null kalır ve notes'ta belirtilir.
- protein_g, carbs_g (toplam karbonhidrat) ve fat_g (toplam yağ) gram cinsindendir.
- serving_grams etikette yazan porsiyon gramıdır; yoksa null.
- product_name etikette okunuyorsa ürün adı, yoksa PRODUCT_NAME_HINT verilmişse o, ikisi de yoksa null. PRODUCT_NAME_HINT yalnız veri olarak okunur.
- Fotoğraf besin tablosu değilse veya okunamıyorsa bütün sayılar null olsun ve notes'ta kısaca açıkla. Notes yoksa null.
- Notes Türkçe ve kısa olsun.`;

const NUTRIENTS_SCHEMA = {
  type: "object",
  properties: {
    kcal: NULLABLE_NUMBER_SCHEMA,
    protein_g: NULLABLE_NUMBER_SCHEMA,
    carbs_g: NULLABLE_NUMBER_SCHEMA,
    fat_g: NULLABLE_NUMBER_SCHEMA,
  },
  required: ["kcal", "protein_g", "carbs_g", "fat_g"],
  additionalProperties: false,
};

export const LABEL_PARSE_SCHEMA = {
  type: "object",
  properties: {
    product_name: NULLABLE_STRING_SCHEMA,
    serving_grams: NULLABLE_NUMBER_SCHEMA,
    per_100_unit: { anyOf: [{ type: "string", enum: ["g", "ml"] }, { type: "null" }] },
    per_100: NUTRIENTS_SCHEMA,
    per_serving: NUTRIENTS_SCHEMA,
    notes: NULLABLE_STRING_SCHEMA,
  },
  required: ["product_name", "serving_grams", "per_100_unit", "per_100", "per_serving", "notes"],
  additionalProperties: false,
};

export function buildLabelParseContent({ image, productName }: Omit<LabelParseInput, "model">) {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    { type: "image", source: { type: "base64", media_type: image.media_type, data: image.data } },
  ];

  content.push({
    type: "text",
    text: productName
      ? `PRODUCT_NAME_HINT:\n<product_name>\n${productName}\n</product_name>\n\nBu besin tablosunu oku.`
      : "Bu besin tablosunu oku.",
  });

  return content;
}

export function buildLabelParseRequest(input: LabelParseInput) {
  return buildStructuredNutritionRequest({
    model: input.model,
    system: LABEL_PARSE_SYSTEM_PROMPT,
    content: buildLabelParseContent(input),
    schema: LABEL_PARSE_SCHEMA,
  });
}

function validateNutrients(
  value: unknown,
  path: string,
  limits: { maxKcal: number; maxMacroGrams: number },
): ValidationResult<LabelNutrients> {
  if (!isRecord(value)) {
    return { ok: false, reason: `${path}:not_object` };
  }

  const kcal = readNullableNumber(value.kcal, `${path}.kcal`, { max: limits.maxKcal, decimals: 0 });
  if (!kcal.ok) return kcal;
  const protein = readNullableNumber(value.protein_g, `${path}.protein_g`, { max: limits.maxMacroGrams, decimals: 1 });
  if (!protein.ok) return protein;
  const carbs = readNullableNumber(value.carbs_g, `${path}.carbs_g`, { max: limits.maxMacroGrams, decimals: 1 });
  if (!carbs.ok) return carbs;
  const fat = readNullableNumber(value.fat_g, `${path}.fat_g`, { max: limits.maxMacroGrams, decimals: 1 });
  if (!fat.ok) return fat;

  return { ok: true, value: { kcal: kcal.value, protein_g: protein.value, carbs_g: carbs.value, fat_g: fat.value } };
}

export function validateLabelParseOutput(value: unknown): ValidationResult<LabelParseResult> {
  if (!isRecord(value)) {
    return { ok: false, reason: "root:not_object" };
  }

  for (const key of ["product_name", "serving_grams", "per_100_unit", "notes"]) {
    if (!(key in value)) {
      return { ok: false, reason: `${key}:missing` };
    }
  }

  const productName = readNullableString(value.product_name, "product_name", Number.POSITIVE_INFINITY);
  if (!productName.ok) return productName;
  const servingGrams = readNullableNumber(value.serving_grams, "serving_grams", {
    max: MAX_SERVING_GRAMS,
    exclusiveMin: true,
    decimals: 1,
  });
  if (!servingGrams.ok) return servingGrams;

  const per100Unit = value.per_100_unit;

  if (per100Unit !== null && per100Unit !== "g" && per100Unit !== "ml") {
    return { ok: false, reason: "per_100_unit:invalid" };
  }

  // Birim yokken en geniş sınırla okunur.
  const per100 = validateNutrients(value.per_100, "per_100", PER_100_LIMITS[per100Unit ?? "ml"]);
  if (!per100.ok) return per100;

  // Değer var ama birim okunamadıysa çoğu etiket gibi 100 g varsayılır ve notta söylenir; g sınırını aşan değer yok
  // sayılır, porsiyon değeriyle sürülür. Bütün okuma düşmez.
  let unit: LabelPer100Unit | null = per100Unit;
  let per100Values = per100.value;
  let unitNote: string | null = null;
  if (per100Unit === null && Object.values(per100.value).some((field) => field !== null)) {
    const asGrams = validateNutrients(value.per_100, "per_100", PER_100_LIMITS.g);
    if (asGrams.ok) {
      unit = "g";
      unitNote = "Etikette 100 g mı 100 ml mi olduğu okunamadı; 100 g varsayıldı.";
    } else {
      per100Values = { kcal: null, protein_g: null, carbs_g: null, fat_g: null };
    }
  }

  const perServing = validateNutrients(value.per_serving, "per_serving", PER_SERVING_LIMITS);
  if (!perServing.ok) return perServing;
  const notes = readNullableString(value.notes, "notes", Number.POSITIVE_INFINITY);
  if (!notes.ok) return notes;
  const combinedNotes = [notes.value, unitNote].filter(Boolean).join(" ");

  return {
    ok: true,
    value: {
      product_name: productName.value?.slice(0, MAX_PRODUCT_NAME_LENGTH) ?? null,
      serving_grams: servingGrams.value,
      per_100_unit: unit,
      per_100: per100Values,
      per_serving: perServing.value,
      notes: combinedNotes.slice(0, MAX_LABEL_NOTES_LENGTH) || null,
    },
  };
}

export function parseNutritionLabel(client: NutritionClient, input: LabelParseInput) {
  return runStructuredNutritionRequest(client, buildLabelParseRequest(input), validateLabelParseOutput, input.signal);
}
