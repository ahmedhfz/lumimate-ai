import assert from "node:assert/strict";
import test from "node:test";

import * as anthropicClient from "../../lib/ai/anthropic-client.ts";
import * as todayAssistant from "../../lib/ai/today-assistant.ts";
import {
  DEFAULT_NUTRITION_MODEL,
  describeNutritionFailure,
  getNutritionModel,
  resolveStructuredReply,
} from "../../lib/ai/nutrition/common.ts";
import {
  LABEL_PARSE_SCHEMA,
  buildLabelParseRequest,
  parseNutritionLabel,
  validateLabelParseOutput,
} from "../../lib/ai/nutrition/label-parser.ts";
import {
  MEAL_PARSE_SCHEMA,
  MEAL_PARSE_SYSTEM_PROMPT,
  buildMealParseRequest,
  parseMealText,
  validateMealParseOutput,
} from "../../lib/ai/nutrition/meal-parser.ts";
import {
  MAX_LABEL_IMAGE_BASE64_LENGTH,
  validateNutritionParseBody,
} from "../../lib/ai/nutrition/request-body.ts";

const LIBRARY_ID = "0b6f3c1e-8a4d-4f7e-9c2a-1d5e6f7a8b9c";
const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function mealItem(overrides = {}) {
  return {
    meal: "lunch",
    name: "Lahmacun",
    quantity: 2,
    unit: "adet",
    grams: 360.04,
    kcal: 540.4,
    protein_g: 22.04,
    carbs_g: 70.06,
    fat_g: 18.01,
    confidence: 0.854,
    library_food_id: null,
    ...overrides,
  };
}

function labelOutput(overrides = {}) {
  return {
    product_name: "Yulaf Ezmesi",
    serving_grams: 40,
    per_100g: { kcal: 372, protein_g: 13.5, carbs_g: 58.7, fat_g: 7 },
    per_serving: { kcal: null, protein_g: null, carbs_g: null, fat_g: null },
    notes: null,
    ...overrides,
  };
}

function providerMessage(overrides = {}) {
  return {
    id: "msg_test",
    model: "claude-opus-5-5",
    stop_reason: "end_turn",
    stop_details: null,
    content: [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "text", text: JSON.stringify({ items: [mealItem()], notes: null }) },
    ],
    usage: { input_tokens: 900, output_tokens: 300, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    ...overrides,
  };
}

function fakeClient(message) {
  const calls = [];

  return {
    calls,
    beta: {
      messages: {
        async create(params) {
          calls.push(params);
          return message;
        },
      },
    },
  };
}

function assertStrictSchema(schema, path = "root") {
  if (schema.anyOf) {
    schema.anyOf.forEach((option, index) => assertStrictSchema(option, `${path}.anyOf[${index}]`));
    return;
  }

  if (schema.type === "object") {
    assert.equal(schema.additionalProperties, false, `${path} additionalProperties`);
    assert.deepEqual([...schema.required].sort(), Object.keys(schema.properties).sort(), `${path} required`);
    Object.entries(schema.properties).forEach(([key, value]) => assertStrictSchema(value, `${path}.${key}`));
  }

  if (schema.type === "array") {
    assertStrictSchema(schema.items, `${path}[]`);
  }

  // Structured outputs sayı/metin kısıtlarını desteklemez; sınırlar uygulama validator'ındadır.
  for (const keyword of ["minimum", "maximum", "minLength", "maxLength", "maxItems"]) {
    assert.equal(keyword in schema, false, `${path} ${keyword}`);
  }
}

test("getNutritionModel varsayılan olarak Opus 5.5 kullanır ve env ile değişir", () => {
  assert.equal(DEFAULT_NUTRITION_MODEL, "claude-opus-5-5");
  assert.equal(getNutritionModel({}), "claude-opus-5-5");
  assert.equal(getNutritionModel({ ANTHROPIC_NUTRITION_MODEL: "   " }), "claude-opus-5-5");
  assert.equal(getNutritionModel({ ANTHROPIC_NUTRITION_MODEL: " claude-opus-5 " }), "claude-opus-5");
});

test("buildMealParseRequest Opus 5.5 kurallarına uyan structured output isteği kurar", () => {
  const request = buildMealParseRequest({
    model: "claude-opus-5-5",
    text: "öğlen 2 lahmacun 1 ayran",
    now: new Date("2026-10-19T09:30:00Z"),
  });

  assert.equal(request.model, "claude-opus-5-5");
  assert.ok(request.max_tokens >= 16000);
  assert.equal(request.system, MEAL_PARSE_SYSTEM_PROMPT);
  assert.deepEqual(request.output_config, {
    effort: "medium",
    format: { type: "json_schema", schema: MEAL_PARSE_SCHEMA },
  });
  assert.deepEqual(request.betas, ["server-side-fallback-2026-07-01"]);
  assert.equal(request.fallbacks, "default");

  // Thinking kapatılamaz, sampling ve zorlanmış tool_choice 400 döner, prefill yasak.
  for (const key of ["thinking", "temperature", "top_p", "top_k", "tool_choice", "tools", "stream"]) {
    assert.equal(key in request, false, key);
  }

  assert.equal(request.messages.length, 1);
  assert.equal(request.messages[0].role, "user");
});

test("meal ve label şemaları structured output kısıtlarına uyar", () => {
  assertStrictSchema(MEAL_PARSE_SCHEMA);
  assertStrictSchema(LABEL_PARSE_SCHEMA);
  assert.deepEqual(MEAL_PARSE_SCHEMA.properties.items.items.properties.meal.enum, ["breakfast", "lunch", "dinner", "snack"]);
});

test("saatten öğün tahmini kuralı system prompt'ta, İstanbul yerel saati bağlamda yer alır", () => {
  for (const rule of [
    "05:00–10:59 breakfast",
    "11:00–15:59 lunch",
    "16:00–17:59 snack",
    "18:00–22:59 dinner",
    "23:00–04:59 snack",
  ]) {
    assert.ok(MEAL_PARSE_SYSTEM_PROMPT.includes(rule), rule);
  }

  assert.match(MEAL_PARSE_SYSTEM_PROMPT, /Öğün belirtilmemişse LOCAL_TIME saatine göre seç/);
  assert.match(MEAL_PARSE_SYSTEM_PROMPT, /FOOD_LIBRARY'deki bir ad veya takma adla eşleşiyorsa o kaydın değerlerini öncelikli kullan/);

  const noon = buildMealParseRequest({ model: "m", text: "lahmacun", now: new Date("2026-10-19T09:30:00Z") });
  assert.match(noon.messages[0].content[0].text, /^LOCAL_TIME: 2026-10-19 Pazartesi 12:30$/m);

  // UTC 21:15 İstanbul'da ertesi gün 00:15'tir; tarih de yerel güne geçer.
  const midnight = buildMealParseRequest({ model: "m", text: "çay", now: new Date("2026-10-19T21:15:00Z") });
  assert.match(midnight.messages[0].content[0].text, /^LOCAL_TIME: 2026-10-20 Salı 00:15$/m);
});

test("buildMealParseRequest bağlamı ve kullanıcı metnini ayrı bloklarda gönderir", () => {
  const library = [
    {
      id: LIBRARY_ID,
      name: "Ev yoğurdu",
      aliases: ["yoğurt"],
      serving_description: "1 kase",
      serving_grams: 200,
      kcal: 120,
      protein_g: 7,
      carbs_g: 9,
      fat_g: 6,
    },
  ];
  const todaySummary = [{ meal: "breakfast", name: "Simit", kcal: 280 }];
  const [contextBlock, textBlock] = buildMealParseRequest({
    model: "m",
    text: "bir kase yoğurt",
    now: new Date("2026-10-19T09:30:00Z"),
    todaySummary,
    library,
  }).messages[0].content;

  assert.ok(contextBlock.text.includes(`TODAY_ENTRIES: ${JSON.stringify(todaySummary)}`));
  assert.ok(contextBlock.text.includes(`FOOD_LIBRARY: ${JSON.stringify(library)}`));
  assert.equal(contextBlock.text.includes("bir kase yoğurt"), false);
  assert.equal(textBlock.text, "MEAL_TEXT:\n<meal_text>\nbir kase yoğurt\n</meal_text>");
});

test("validateMealParseOutput geçerli çıktıyı DB hassasiyetine yuvarlar", () => {
  const result = validateMealParseOutput({ items: [mealItem({ unit: "  " })], notes: "  Porsiyon varsayıldı.  " });

  assert.equal(result.ok, true);
  assert.deepEqual(result.value, {
    items: [
      {
        meal: "lunch",
        name: "Lahmacun",
        quantity: 2,
        unit: null,
        grams: 360,
        kcal: 540,
        protein_g: 22,
        carbs_g: 70.1,
        fat_g: 18,
        confidence: 0.85,
        library_food_id: null,
      },
    ],
    notes: "Porsiyon varsayıldı.",
  });
  assert.deepEqual(validateMealParseOutput({ items: [], notes: "Yiyecek bulunamadı." }), {
    ok: true,
    value: { items: [], notes: "Yiyecek bulunamadı." },
  });
});

test("validateMealParseOutput geçersiz sayıları reddeder", () => {
  const cases = [
    [{ kcal: -1 }, "items[0].kcal:below_min"],
    [{ kcal: Number.POSITIVE_INFINITY }, "items[0].kcal:not_finite_number"],
    [{ kcal: Number.NaN }, "items[0].kcal:not_finite_number"],
    [{ kcal: "540" }, "items[0].kcal:not_finite_number"],
    [{ kcal: 10001 }, "items[0].kcal:above_max"],
    [{ protein_g: 1000.5 }, "items[0].protein_g:above_max"],
    [{ fat_g: -0.1 }, "items[0].fat_g:below_min"],
    [{ grams: 0 }, "items[0].grams:below_min"],
    [{ grams: 5001 }, "items[0].grams:above_max"],
    [{ quantity: 0 }, "items[0].quantity:below_min"],
    [{ confidence: 1.2 }, "items[0].confidence:above_max"],
  ];

  for (const [overrides, reason] of cases) {
    assert.deepEqual(validateMealParseOutput({ items: [mealItem(overrides)], notes: null }), { ok: false, reason });
  }
});

test("validateMealParseOutput fazla kalemi ve eksik alanları reddeder", () => {
  const thirty = Array.from({ length: 30 }, () => mealItem());
  assert.equal(validateMealParseOutput({ items: thirty, notes: null }).ok, true);
  assert.deepEqual(validateMealParseOutput({ items: [...thirty, mealItem()], notes: null }), {
    ok: false,
    reason: "items:too_many",
  });

  const withoutKcal = mealItem();
  delete withoutKcal.kcal;
  assert.deepEqual(validateMealParseOutput({ items: [withoutKcal], notes: null }), {
    ok: false,
    reason: "items[0].kcal:not_finite_number",
  });
  assert.deepEqual(validateMealParseOutput({ items: [mealItem({ meal: "brunch" })], notes: null }), {
    ok: false,
    reason: "items[0].meal:invalid",
  });
  assert.deepEqual(validateMealParseOutput({ items: [mealItem({ name: "   " })], notes: null }), {
    ok: false,
    reason: "items[0].name:empty",
  });
  assert.deepEqual(validateMealParseOutput({ items: [mealItem({ name: "x".repeat(121) })], notes: null }), {
    ok: false,
    reason: "items[0].name:too_long",
  });
  assert.deepEqual(validateMealParseOutput({ items: [mealItem({ unit: 5 })], notes: null }), {
    ok: false,
    reason: "items[0].unit:not_string",
  });
  assert.deepEqual(validateMealParseOutput({ items: [] }), { ok: false, reason: "notes:missing" });
  assert.deepEqual(validateMealParseOutput({ notes: null }), { ok: false, reason: "items:not_array" });
  assert.deepEqual(validateMealParseOutput([]), { ok: false, reason: "root:not_object" });
  assert.deepEqual(validateMealParseOutput({ items: ["Lahmacun"], notes: null }), {
    ok: false,
    reason: "items[0]:not_object",
  });
});

test("validateMealParseOutput yalnız bağlamdaki kütüphane id'sini korur ve notları kısaltır", () => {
  const result = validateMealParseOutput(
    {
      items: [mealItem({ library_food_id: LIBRARY_ID }), mealItem({ library_food_id: "uydurma-id" })],
      notes: "n".repeat(800),
    },
    new Set([LIBRARY_ID]),
  );

  assert.equal(result.ok, true);
  assert.equal(result.value.items[0].library_food_id, LIBRARY_ID);
  assert.equal(result.value.items[1].library_food_id, null);
  assert.equal(result.value.notes.length, 500);
});

test("resolveStructuredReply content okumadan önce refusal ve max_tokens'ı ele alır", () => {
  const validJson = [{ type: "text", text: JSON.stringify({ items: [], notes: null }) }];

  assert.deepEqual(
    resolveStructuredReply(
      { stop_reason: "refusal", stop_details: { type: "refusal", category: "bio", explanation: null }, content: validJson },
      validateMealParseOutput,
    ),
    { status: "refusal", category: "bio" },
  );
  assert.deepEqual(
    resolveStructuredReply({ stop_reason: "max_tokens", stop_details: null, content: validJson }, validateMealParseOutput),
    { status: "max_tokens" },
  );
  assert.deepEqual(
    resolveStructuredReply(
      { stop_reason: "end_turn", stop_details: null, content: [{ type: "thinking", thinking: "", signature: "s" }] },
      validateMealParseOutput,
    ),
    { status: "empty" },
  );
  assert.deepEqual(
    resolveStructuredReply({ stop_reason: "end_turn", stop_details: null, content: [{ type: "text", text: "{" }] }, validateMealParseOutput),
    { status: "invalid_output", reason: "json_parse_failed" },
  );
  assert.deepEqual(
    resolveStructuredReply({ stop_reason: "end_turn", stop_details: null, content: validJson }, validateMealParseOutput),
    { status: "ok", data: { items: [], notes: null } },
  );
});

test("describeNutritionFailure kategori sızdırmayan kullanıcı mesajı ve HTTP status döner", () => {
  const refusal = describeNutritionFailure({ status: "refusal", category: "bio" });

  assert.equal(refusal.httpStatus, 422);
  assert.equal(refusal.errorType, "provider_refusal");
  assert.equal(refusal.userMessage.includes("bio"), false);
  assert.match(refusal.errorMessage, /category: bio/);
  assert.equal(describeNutritionFailure({ status: "max_tokens" }).errorType, "provider_max_tokens");
  assert.equal(describeNutritionFailure({ status: "empty" }).httpStatus, 502);

  const invalid = describeNutritionFailure({ status: "invalid_output", reason: "items:too_many" });
  assert.equal(invalid.errorType, "invalid_provider_output");
  assert.equal(invalid.httpStatus, 502);
  assert.match(invalid.errorMessage, /items:too_many/);
});

test("parseMealText isteği gönderir, cevabı doğrular ve fallback token'larını toplar", async () => {
  const client = fakeClient(
    providerMessage({
      model: "claude-opus-5",
      usage: {
        input_tokens: 1000,
        output_tokens: 400,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        iterations: [
          { type: "message", input_tokens: 1000, output_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
          { type: "fallback_message", input_tokens: 1000, output_tokens: 400, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
        ],
      },
    }),
  );
  const outcome = await parseMealText(client, {
    model: "claude-opus-5-5",
    text: "öğlen 2 lahmacun",
    now: new Date("2026-10-19T09:30:00Z"),
  });

  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].model, "claude-opus-5-5");
  assert.equal(outcome.status, "ok");
  assert.equal(outcome.data.items[0].kcal, 540);
  assert.equal(outcome.model, "claude-opus-5");
  assert.equal(outcome.messageId, "msg_test");
  assert.deepEqual(outcome.tokenUsage, { inputTokens: 2000, outputTokens: 410, totalTokens: 2410 });
});

test("parseMealText refusal'da kısmi içeriği kullanmaz", async () => {
  const outcome = await parseMealText(
    fakeClient(providerMessage({ stop_reason: "refusal", stop_details: { type: "refusal", category: null, explanation: null } })),
    { model: "claude-opus-5-5", text: "x", now: new Date() },
  );

  assert.equal(outcome.status, "refusal");
  assert.equal("data" in outcome, false);
  assert.equal(outcome.tokenUsage.totalTokens, 1200);
});

test("buildLabelParseRequest görseli ve ürün adı ipucunu structured output ile gönderir", () => {
  const request = buildLabelParseRequest({
    model: "claude-opus-5-5",
    image: { media_type: "image/png", data: PNG_BASE64 },
    productName: "Yulaf",
  });
  const [imageBlock, textBlock] = request.messages[0].content;

  assert.deepEqual(imageBlock, { type: "image", source: { type: "base64", media_type: "image/png", data: PNG_BASE64 } });
  assert.match(textBlock.text, /<product_name>\nYulaf\n<\/product_name>/);
  assert.deepEqual(request.output_config, { effort: "medium", format: { type: "json_schema", schema: LABEL_PARSE_SCHEMA } });
  assert.equal(request.fallbacks, "default");
  assert.equal("thinking" in request, false);

  const withoutName = buildLabelParseRequest({ model: "m", image: { media_type: "image/png", data: PNG_BASE64 } });
  assert.equal(withoutName.messages[0].content[1].text.includes("PRODUCT_NAME_HINT"), false);
});

test("validateLabelParseOutput okunamayan alanları null bırakır ve sınırları uygular", () => {
  assert.deepEqual(validateLabelParseOutput(labelOutput({ serving_grams: 40.04 })), {
    ok: true,
    value: { ...labelOutput(), serving_grams: 40 },
  });

  const unreadable = labelOutput({
    product_name: null,
    serving_grams: null,
    per_100g: { kcal: null, protein_g: null, carbs_g: null, fat_g: null },
    notes: "Tablo okunamadı.",
  });
  assert.deepEqual(validateLabelParseOutput(unreadable), { ok: true, value: unreadable });

  assert.deepEqual(validateLabelParseOutput(labelOutput({ per_100g: { kcal: 950, protein_g: 1, carbs_g: 1, fat_g: 1 } })), {
    ok: false,
    reason: "per_100g.kcal:above_max",
  });
  assert.deepEqual(validateLabelParseOutput(labelOutput({ per_100g: { kcal: 300, protein_g: 101, carbs_g: 1, fat_g: 1 } })), {
    ok: false,
    reason: "per_100g.protein_g:above_max",
  });
  assert.deepEqual(validateLabelParseOutput(labelOutput({ serving_grams: -5 })), {
    ok: false,
    reason: "serving_grams:below_min",
  });
  assert.deepEqual(validateLabelParseOutput(labelOutput({ per_serving: null })), {
    ok: false,
    reason: "per_serving:not_object",
  });

  const withoutNotes = labelOutput();
  delete withoutNotes.notes;
  assert.deepEqual(validateLabelParseOutput(withoutNotes), { ok: false, reason: "notes:missing" });
});

test("parseNutritionLabel max_tokens cevabını başarılı saymaz", async () => {
  const outcome = await parseNutritionLabel(
    fakeClient(providerMessage({ stop_reason: "max_tokens", content: [{ type: "text", text: "{\"product_name\":" }] })),
    { model: "claude-opus-5-5", image: { media_type: "image/png", data: PNG_BASE64 } },
  );

  assert.equal(outcome.status, "max_tokens");
});

test("validateNutritionParseBody yanlış kind ve gövdeyi reddeder", () => {
  for (const body of [null, "metin", [], {}, { kind: "photo", text: "x" }, { text: "lahmacun" }]) {
    const result = validateNutritionParseBody(body);

    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  }

  assert.equal(validateNutritionParseBody({ kind: "photo" }).errorType, "invalid_parse_kind");
});

test("validateNutritionParseBody metin uzunluğunu ve bağlamı doğrular", () => {
  assert.deepEqual(validateNutritionParseBody({ kind: "meal", text: "  2 lahmacun  " }), {
    ok: true,
    request: { kind: "meal", text: "2 lahmacun", todaySummary: [], library: [] },
  });
  assert.equal(validateNutritionParseBody({ kind: "meal", text: "a".repeat(1000) }).ok, true);

  const tooLong = validateNutritionParseBody({ kind: "meal", text: "a".repeat(1001) });
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.errorType, "meal_text_too_long");
  assert.equal(validateNutritionParseBody({ kind: "meal", text: "   " }).errorType, "empty_meal_text");
  assert.equal(validateNutritionParseBody({ kind: "meal", text: 42 }).errorType, "empty_meal_text");

  const food = { id: LIBRARY_ID.toUpperCase(), name: "Ev yoğurdu", aliases: ["yoğurt"], serving_grams: 200, kcal: 120 };
  const valid = validateNutritionParseBody({
    kind: "meal",
    text: "yoğurt",
    todaySummary: [{ meal: "breakfast", name: "Simit", kcal: 280 }],
    library: [food],
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.request.library[0], {
    id: LIBRARY_ID,
    name: "Ev yoğurdu",
    aliases: ["yoğurt"],
    serving_description: null,
    serving_grams: 200,
    kcal: 120,
    protein_g: 0,
    carbs_g: 0,
    fat_g: 0,
  });

  for (const context of [
    { library: Array.from({ length: 51 }, () => food) },
    { library: [{ ...food, id: "not-a-uuid" }] },
    { library: [{ ...food, kcal: -5 }] },
    { library: [{ ...food, aliases: Array.from({ length: 21 }, () => "a") }] },
    { library: "liste" },
    { todaySummary: [{ meal: "brunch", name: "Simit", kcal: 280 }] },
    { todaySummary: [{ meal: "lunch", name: "Simit", kcal: Number.NaN }] },
    { todaySummary: Array.from({ length: 51 }, () => ({ meal: "lunch", name: "Simit", kcal: 1 })) },
  ]) {
    const result = validateNutritionParseBody({ kind: "meal", text: "yoğurt", ...context });

    assert.equal(result.ok, false);
    assert.equal(result.errorType, "invalid_nutrition_context");
  }
});

test("validateNutritionParseBody görsel türünü, boyutunu ve imzasını doğrular", () => {
  const image = { media_type: "image/png", data: PNG_BASE64 };

  assert.deepEqual(validateNutritionParseBody({ kind: "label", image, productName: " Yulaf " }), {
    ok: true,
    request: { kind: "label", image, productName: "Yulaf" },
  });
  assert.equal(validateNutritionParseBody({ kind: "label", image }).request.productName, null);

  const oversized = validateNutritionParseBody({
    kind: "label",
    image: { media_type: "image/png", data: "iVBORw0KGgo" + "A".repeat(MAX_LABEL_IMAGE_BASE64_LENGTH) },
  });
  assert.equal(oversized.ok, false);
  assert.equal(oversized.status, 413);
  assert.equal(oversized.errorType, "label_image_too_large");

  const cases = [
    [{ kind: "label" }, "missing_label_image"],
    [{ kind: "label", image: { media_type: "image/png", data: "" } }, "missing_label_image"],
    [{ kind: "label", image: { media_type: "image/heic", data: PNG_BASE64 } }, "unsupported_image_type"],
    [{ kind: "label", image: { media_type: "image/jpeg", data: PNG_BASE64 } }, "invalid_label_image"],
    [{ kind: "label", image: { media_type: "image/png", data: "data:image/png;base64,iVBO" } }, "invalid_label_image"],
    [{ kind: "label", image: { media_type: "image/png", data: "iVBORw0KGgo" } }, "invalid_label_image"],
    [{ kind: "label", image: { media_type: "image/png", data: "iVBORw0KGg&=" } }, "invalid_label_image"],
    [{ kind: "label", image, productName: "x".repeat(121) }, "invalid_product_name"],
  ];

  for (const [body, errorType] of cases) {
    const result = validateNutritionParseBody(body);

    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
    assert.equal(result.errorType, errorType);
  }
});

test("today-assistant ortak Anthropic yardımcılarını aynı referansla dışa aktarır", () => {
  assert.equal(todayAssistant.createClaudeClient, anthropicClient.createClaudeClient);
  assert.equal(todayAssistant.describeProviderError, anthropicClient.describeProviderError);
  assert.equal(todayAssistant.toTokenUsage, anthropicClient.toTokenUsage);
});
