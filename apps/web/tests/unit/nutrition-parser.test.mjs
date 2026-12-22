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
  NUTRITION_PLATE_PROMPT_VERSION,
  PLATE_PARSE_SYSTEM_PROMPT,
  buildPlateParseRequest,
  parsePlatePhoto,
} from "../../lib/ai/nutrition/plate-parser.ts";
import {
  MAX_LIBRARY_FOODS,
  MAX_PORTION_FOODS,
  MAX_TODAY_ENTRIES,
  toLibraryFoods,
  toPortionHistory,
  toTodaySummary,
} from "../../lib/ai/nutrition/context.ts";
import {
  MAX_LABEL_IMAGE_BASE64_LENGTH,
  MEAL_PARSE_PAST_DAYS,
  resolveMealParseDay,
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
    usda_query: null,
    ...overrides,
  };
}

function labelOutput(overrides = {}) {
  return {
    product_name: "Yulaf Ezmesi",
    serving_grams: 40,
    per_100_unit: "g",
    per_100: { kcal: 372, protein_g: 13.5, carbs_g: 58.7, fat_g: 7 },
    per_serving: { kcal: null, protein_g: null, carbs_g: null, fat_g: null },
    notes: null,
    ...overrides,
  };
}

function providerMessage(overrides = {}) {
  return {
    id: "msg_test",
    model: "claude-opus-5-6",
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

test("getNutritionModel varsayılan olarak Opus 5.6 kullanır ve env ile değişir", () => {
  assert.equal(DEFAULT_NUTRITION_MODEL, "claude-opus-5-6");
  assert.equal(getNutritionModel({}), "claude-opus-5-6");
  assert.equal(getNutritionModel({ ANTHROPIC_NUTRITION_MODEL: "   " }), "claude-opus-5-6");
  assert.equal(getNutritionModel({ ANTHROPIC_NUTRITION_MODEL: " claude-opus-5 " }), "claude-opus-5");
});

test("buildMealParseRequest Opus 5.6 kurallarına uyan structured output isteği kurar", () => {
  const request = buildMealParseRequest({
    model: "claude-opus-5-6",
    text: "öğlen 2 lahmacun 1 ayran",
    now: new Date("2026-10-19T09:30:00Z"),
  });

  assert.equal(request.model, "claude-opus-5-6");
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

  assert.match(MEAL_PARSE_SYSTEM_PROMPT, /Öğün belirtilmemişse ve TARGET_DAY bugünse LOCAL_TIME saatine göre seç/);
  assert.match(MEAL_PARSE_SYSTEM_PROMPT, /FOOD_LIBRARY'deki bir ad veya takma adla eşleşiyorsa o kaydın değerlerini öncelikli kullan/);

  const noon = buildMealParseRequest({ model: "m", text: "lahmacun", now: new Date("2026-10-19T09:30:00Z") });
  assert.match(noon.messages[0].content[0].text, /^LOCAL_TIME: 2026-10-19 Pazartesi 12:30$/m);

  // UTC 21:15 İstanbul'da ertesi gün 00:15'tir; tarih de yerel güne geçer.
  const midnight = buildMealParseRequest({ model: "m", text: "çay", now: new Date("2026-10-19T21:15:00Z") });
  assert.match(midnight.messages[0].content[0].text, /^LOCAL_TIME: 2026-10-20 Salı 00:15$/m);
});

test("geçmiş gün seçiliyken hedef gün bağlamda işaretli, öğün saatten değil yiyecekten seçilir", () => {
  const [contextBlock] = buildMealParseRequest({
    model: "m",
    text: "dün akşam lahmacun",
    now: new Date("2026-10-30T18:00:00Z"),
    day: "2026-10-29",
    dayEntries: [{ meal: "dinner", name: "Lahmacun", kcal: 300 }],
  }).messages[0].content;

  assert.match(contextBlock.text, /^LOCAL_TIME: 2026-10-30 Cuma 21:00$/m);
  assert.match(contextBlock.text, /^TARGET_DAY: 2026-10-29 Perşembe \(geçmiş gün\)$/m);
  assert.match(contextBlock.text, /^DAY_ENTRIES: \[\{"meal":"dinner","name":"Lahmacun","kcal":300\}\]$/m);
  assert.equal(contextBlock.text.includes("TODAY_ENTRIES"), false);

  assert.match(MEAL_PARSE_SYSTEM_PROMPT, /DAY_ENTRIES: TARGET_DAY gününde zaten kaydedilmiş kalemler/);
  assert.match(MEAL_PARSE_SYSTEM_PROMPT, /TARGET_DAY geçmiş günse saat bilinmez; LOCAL_TIME saatini kullanma/);
  assert.match(MEAL_PARSE_SYSTEM_PROMPT, /kayıtların TARGET_DAY gününe ekleneceğini belirt/);
  assert.equal(MEAL_PARSE_SYSTEM_PROMPT.includes("kayıtların bugüne ekleneceğini"), false);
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
  const dayEntries = [{ meal: "breakfast", name: "Simit", kcal: 280 }];
  const [contextBlock, textBlock] = buildMealParseRequest({
    model: "m",
    text: "bir kase yoğurt",
    now: new Date("2026-10-19T09:30:00Z"),
    dayEntries,
    library,
  }).messages[0].content;

  assert.ok(contextBlock.text.includes(`DAY_ENTRIES: ${JSON.stringify(dayEntries)}`));
  assert.match(contextBlock.text, /^TARGET_DAY: 2026-10-19 Pazartesi \(bugün\)$/m, "gün verilmezse hedef bugündür");
  assert.ok(contextBlock.text.includes(`FOOD_LIBRARY: ${JSON.stringify(library)}`));
  assert.ok(contextBlock.text.includes("USER_PORTIONS: []"), "geçmiş yoksa boş liste");
  assert.equal(contextBlock.text.includes("bir kase yoğurt"), false);

  const portions = [{ name: "Pirinç pilavı", grams: 180, unit: null }];
  const [withPortions] = buildMealParseRequest({ model: "m", text: "pilav", now: new Date("2026-10-19T09:30:00Z"), portions }).messages[0].content;
  assert.ok(withPortions.text.includes(`USER_PORTIONS: ${JSON.stringify(portions)}`));
  assert.match(MEAL_PARSE_SYSTEM_PROMPT, /Kullanıcının söylediği gram ya da ölçü her zaman önceliklidir/);
  assert.equal(textBlock.text, "MEAL_TEXT:\n<meal_text>\nbir kase yoğurt\n</meal_text>");
});

test("validateMealParseOutput geçerli çıktıyı DB hassasiyetine yuvarlar", () => {
  const result = validateMealParseOutput({
    items: [mealItem({ unit: "  ", usda_query: "  Pizza, Turkish style  " })],
    notes: "  Porsiyon varsayıldı.  ",
  });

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
        usda_query: "Pizza, Turkish style",
        added_fat_g: null,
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

test("validateMealParseOutput sınır dışı kalemi çıkarıp notta söyler, hepsi geçersizse reddeder", () => {
  const result = validateMealParseOutput({ items: [mealItem(), mealItem({ name: "Su", grams: 6000 })], notes: "Not." });
  assert.equal(result.ok, true);
  assert.equal(result.value.items.length, 1);
  assert.equal(result.value.notes, "Not. 1 kalem gerçek dışı miktar içerdiği için eklenmedi; istersen ayrıca yaz.");
  assert.deepEqual(validateMealParseOutput({ items: [mealItem({ grams: 6000 })], notes: null }), { ok: false, reason: "items[0].grams:above_max" });
});

test("validateMealParseOutput fazla kalemi ve eksik alanları reddeder", () => {
  const thirty = Array.from({ length: 30 }, () => mealItem());
  assert.equal(validateMealParseOutput({ items: thirty, notes: null }).ok, true);
  assert.deepEqual(validateMealParseOutput({ items: [...thirty, mealItem()], notes: null }), {
    ok: false,
    reason: "items:too_many",
  });

  for (const field of ["name", "quantity", "unit", "grams", "kcal", "protein_g", "confidence", "library_food_id", "usda_query"]) {
    const item = mealItem();
    delete item[field];
    assert.deepEqual(validateMealParseOutput({ items: [item], notes: null }), {
      ok: false,
      reason: `items[0].${field}:missing`,
    });
  }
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
  const longQuery = validateMealParseOutput({ items: [mealItem({ usda_query: "x".repeat(121) })], notes: null });
  assert.equal(longQuery.ok, true, "uzun usda_query kalemi düşürmez");
  assert.equal(longQuery.value.items[0].usda_query.length, 120);
  assert.deepEqual(validateMealParseOutput({ items: [] }), { ok: false, reason: "notes:missing" });
  assert.deepEqual(validateMealParseOutput({ notes: null }), { ok: false, reason: "items:not_array" });
  assert.deepEqual(validateMealParseOutput([]), { ok: false, reason: "root:not_object" });
  assert.deepEqual(validateMealParseOutput({ items: ["Lahmacun"], notes: null }), {
    ok: false,
    reason: "items[0]:not_object",
  });
});

test("validateMealParseOutput sınırı yuvarlanmış değere uygular", () => {
  // 0.004 adet / 0.04 g, DB hassasiyetinde (2 ve 1 ondalık) 0'a düşer ve ">0" kuralını bozar.
  assert.deepEqual(validateMealParseOutput({ items: [mealItem({ quantity: 0.004 })], notes: null }), {
    ok: false,
    reason: "items[0].quantity:below_min",
  });
  assert.deepEqual(validateMealParseOutput({ items: [mealItem({ grams: 0.04 })], notes: null }), {
    ok: false,
    reason: "items[0].grams:below_min",
  });

  const boundary = validateMealParseOutput({
    items: [mealItem({ quantity: 0.005, grams: 0.05, kcal: 10000.4, protein_g: 1000.04 })],
    notes: null,
  });
  assert.equal(boundary.ok, true);
  assert.equal(boundary.value.items[0].quantity, 0.01);
  assert.equal(boundary.value.items[0].grams, 0.1);
  assert.equal(boundary.value.items[0].kcal, 10000);
  assert.equal(boundary.value.items[0].protein_g, 1000);
});

test("validateMealParseOutput yalnız bağlamdaki kütüphane id'sini korur ve notları kısaltır", () => {
  const result = validateMealParseOutput(
    {
      items: [
        mealItem({ library_food_id: LIBRARY_ID }),
        mealItem({ library_food_id: "uydurma-id" }),
        mealItem({ library_food_id: "x".repeat(200) }),
      ],
      notes: "n".repeat(800),
    },
    new Set([LIBRARY_ID]),
  );

  assert.equal(result.ok, true);
  assert.equal(result.value.items[0].library_food_id, LIBRARY_ID);
  assert.equal(result.value.items[1].library_food_id, null);
  assert.equal(result.value.items[2].library_food_id, null);
  assert.equal(result.value.notes.length, 500);
});

test("resolveStructuredReply content okumadan önce refusal, max_tokens ve şema hatasını ele alır", () => {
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
    resolveStructuredReply({ stop_reason: "schema_enforcement_failed", stop_details: null, content: validJson }, validateMealParseOutput),
    { status: "schema_failed" },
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
  assert.equal(describeNutritionFailure({ status: "schema_failed" }).errorType, "provider_schema_failed");
  assert.equal(describeNutritionFailure({ status: "schema_failed" }).httpStatus, 502);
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
    model: "claude-opus-5-6",
    text: "öğlen 2 lahmacun",
    now: new Date("2026-10-19T09:30:00Z"),
  });

  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].model, "claude-opus-5-6");
  assert.equal(outcome.status, "ok");
  assert.equal(outcome.data.items[0].kcal, 540);
  assert.equal(outcome.model, "claude-opus-5");
  assert.equal(outcome.messageId, "msg_test");
  assert.deepEqual(outcome.tokenUsage, { inputTokens: 2000, outputTokens: 410, totalTokens: 2410 });
});

test("parseMealText refusal'da kısmi içeriği kullanmaz", async () => {
  const outcome = await parseMealText(
    fakeClient(providerMessage({ stop_reason: "refusal", stop_details: { type: "refusal", category: null, explanation: null } })),
    { model: "claude-opus-5-6", text: "x", now: new Date() },
  );

  assert.equal(outcome.status, "refusal");
  assert.equal("data" in outcome, false);
  assert.equal(outcome.tokenUsage.totalTokens, 1200);
});

test("buildLabelParseRequest görseli ve ürün adı ipucunu structured output ile gönderir", () => {
  const request = buildLabelParseRequest({
    model: "claude-opus-5-6",
    image: { media_type: "image/png", data: PNG_BASE64 },
    productName: "Yulaf",
  });
  const [imageBlock, textBlock] = request.messages[0].content;

  assert.deepEqual(imageBlock, { type: "image", source: { type: "base64", media_type: "image/png", data: PNG_BASE64 } });
  assert.match(textBlock.text, /<product_name>\nYulaf\n<\/product_name>/);
  assert.deepEqual(request.output_config, { effort: "medium", format: { type: "json_schema", schema: LABEL_PARSE_SCHEMA } });
  assert.deepEqual(request.betas, ["server-side-fallback-2026-07-01"]);
  assert.equal(request.fallbacks, "default");
  assert.ok(request.max_tokens >= 16000);

  for (const key of ["thinking", "temperature", "top_p", "top_k", "tool_choice", "tools", "stream"]) {
    assert.equal(key in request, false, key);
  }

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
    per_100_unit: null,
    per_100: { kcal: null, protein_g: null, carbs_g: null, fat_g: null },
    notes: "Tablo okunamadı.",
  });
  assert.deepEqual(validateLabelParseOutput(unreadable), { ok: true, value: unreadable });

  const cases = [
    [{ per_100: { kcal: 900, protein_g: 100, carbs_g: 0, fat_g: 100 } }, null],
    [{ per_100: { kcal: 901, protein_g: 1, carbs_g: 1, fat_g: 1 } }, "per_100.kcal:above_max"],
    [{ per_100: { kcal: 300, protein_g: 101, carbs_g: 1, fat_g: 1 } }, "per_100.protein_g:above_max"],
    [{ per_100: { kcal: 300, protein_g: 1, carbs_g: -1, fat_g: 1 } }, "per_100.carbs_g:below_min"],
    [{ per_100: { kcal: 300, protein_g: 1, carbs_g: 1, fat_g: Number.NaN } }, "per_100.fat_g:not_finite_number"],
    [{ per_100_unit: "oz" }, "per_100_unit:invalid"],
    [{ per_serving: { kcal: 10001, protein_g: null, carbs_g: null, fat_g: null } }, "per_serving.kcal:above_max"],
    [{ per_serving: { kcal: 200, protein_g: 1001, carbs_g: null, fat_g: null } }, "per_serving.protein_g:above_max"],
    [{ serving_grams: -5 }, "serving_grams:below_min"],
    [{ serving_grams: 0.04 }, "serving_grams:below_min"],
    [{ per_serving: null }, "per_serving:not_object"],
  ];

  for (const [overrides, reason] of cases) {
    const result = validateLabelParseOutput(labelOutput(overrides));
    assert.deepEqual(result.ok ? null : result.reason, reason, JSON.stringify(overrides));
  }

  // Birim okunamadıysa okuma düşmez: 100 g varsayılır ve notta söylenir; g sınırını aşan değer yok sayılır.
  const unitless = validateLabelParseOutput(labelOutput({ per_100_unit: null }));
  assert.equal(unitless.ok, true);
  assert.equal(unitless.value.per_100_unit, "g");
  assert.match(unitless.value.notes, /100 g varsayıldı/);
  const unitlessDense = validateLabelParseOutput(
    labelOutput({ per_100_unit: null, per_100: { kcal: 430, protein_g: 0.4, carbs_g: 115, fat_g: 0 } }),
  );
  assert.equal(unitlessDense.ok, true);
  assert.deepEqual(unitlessDense.value.per_100, { kcal: null, protein_g: null, carbs_g: null, fat_g: null });

  // Bal gibi yoğun sıvılarda 100 ml'de 100 g'ı aşan karbonhidrat doğru bir okumadır.
  const honey = validateLabelParseOutput(
    labelOutput({ per_100_unit: "ml", per_100: { kcal: 430, protein_g: 0.4, carbs_g: 115, fat_g: 0 } }),
  );
  assert.equal(honey.ok, true);
  assert.equal(honey.value.per_100_unit, "ml");
  assert.deepEqual(
    validateLabelParseOutput(labelOutput({ per_100_unit: "ml", per_100: { kcal: 1301, protein_g: 0, carbs_g: 0, fat_g: 0 } })),
    { ok: false, reason: "per_100.kcal:above_max" },
  );

  for (const key of ["notes", "per_100_unit", "product_name"]) {
    const output = labelOutput();
    delete output[key];
    assert.deepEqual(validateLabelParseOutput(output), { ok: false, reason: `${key}:missing` });
  }
});

test("parseNutritionLabel max_tokens cevabını başarılı saymaz", async () => {
  const outcome = await parseNutritionLabel(
    fakeClient(providerMessage({ stop_reason: "max_tokens", content: [{ type: "text", text: "{\"product_name\":" }] })),
    { model: "claude-opus-5-6", image: { media_type: "image/png", data: PNG_BASE64 } },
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

test("validateNutritionParseBody metin uzunluğunu doğrular, istemci bağlamını yok sayar", () => {
  assert.deepEqual(validateNutritionParseBody({ kind: "meal", text: "  2 lahmacun  " }), {
    ok: true,
    request: { kind: "meal", text: "2 lahmacun", day: null },
  });
  assert.equal(validateNutritionParseBody({ kind: "meal", text: "a".repeat(1000) }).ok, true);

  const tooLong = validateNutritionParseBody({ kind: "meal", text: "a".repeat(1001) });
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.errorType, "meal_text_too_long");
  assert.equal(validateNutritionParseBody({ kind: "meal", text: "   " }).errorType, "empty_meal_text");
  assert.equal(validateNutritionParseBody({ kind: "meal", text: 42 }).errorType, "empty_meal_text");

  // Bugünkü kayıtlar ve kütüphane artık sunucuda okunur; gövdedeki bağlam alanları isteğe taşınmaz.
  const withClientContext = validateNutritionParseBody({
    kind: "meal",
    text: "yoğurt",
    todaySummary: [{ meal: "breakfast", name: "Simit", kcal: 280 }],
    library: [{ id: LIBRARY_ID, name: "Ev yoğurdu", kcal: 120 }],
  });
  assert.deepEqual(withClientContext, { ok: true, request: { kind: "meal", text: "yoğurt", day: null } });
});

test("validateNutritionParseBody öğün gününü isteğe bağlı alır, geçersiz günü reddeder", () => {
  assert.deepEqual(validateNutritionParseBody({ kind: "meal", text: "çay", day: "2026-10-29" }).request, {
    kind: "meal",
    text: "çay",
    day: "2026-10-29",
  });
  assert.equal(validateNutritionParseBody({ kind: "meal", text: "çay", day: null }).request.day, null);

  for (const day of ["2026-02-30", "29.10.2026", "2026-1-5", 20261029, ""]) {
    const result = validateNutritionParseBody({ kind: "meal", text: "çay", day });
    assert.equal(result.ok, false, String(day));
    assert.equal(result.status, 400);
    assert.equal(result.errorType, "invalid_meal_day");
  }
});

test("resolveMealParseDay seçili günü bugün ile 30 gün öncesi arasına oturtur", () => {
  const today = "2026-10-30";

  assert.equal(resolveMealParseDay(null, today), today);
  assert.equal(resolveMealParseDay("2026-10-29", today), "2026-10-29");
  assert.equal(resolveMealParseDay("2026-09-30", today), "2026-09-30", "tam 30 gün önce kabul");
  assert.equal(resolveMealParseDay("2026-09-01", today), "2026-09-30", "daha eskisi sınıra oturur");
  assert.equal(resolveMealParseDay("2026-10-31", today), today, "ileri tarih bugüne düşer");
  assert.equal(resolveMealParseDay("2026-02-01", "2026-03-30"), "2026-02-28", "ay sonu ve şubat");
  assert.equal(resolveMealParseDay("2026-03-01", "2026-03-30"), "2026-03-01");
  assert.equal(MEAL_PARSE_PAST_DAYS, 30);
});

test("toPortionHistory kullanıcının kayıtlarından yiyecek başına tipik porsiyonu çıkarır", () => {
  const rows = [
    // Yeniden eskiye: ad son kayıttan alınır, Türkçe katlamayla gruplanır.
    { name: "Pirinç pilavı", grams: 180, quantity: 180, unit: "g" },
    { name: "pirinç Pilavı", grams: "150.0", quantity: null, unit: null },
    { name: "PİRİNÇ PİLAVI", grams: 213, quantity: 1, unit: "porsiyon" },
    // Adetli kayıtlar: 1 adetin gramı.
    { name: "Haşlanmış yumurta", grams: 150, quantity: 3, unit: "adet" },
    { name: "Haşlanmış yumurta", grams: 100, quantity: 2, unit: "tane" },
    // Yarısı adetli: toplam gram medyanı.
    { name: "Ekmek", grams: 50, quantity: 2, unit: "dilim" },
    { name: "Ekmek", grams: 100, quantity: 100, unit: "g" },
    // Tek kayıt alışkanlık değildir; gramsız ve sıfır gramlı kayıt sayılmaz.
    { name: "Ayran", grams: 200, quantity: 1, unit: "bardak" },
    { name: "Çorba", grams: null, quantity: 1, unit: "kase" },
    { name: "Çorba", grams: 0, quantity: 1, unit: "kase" },
    // 10 g altı 1 g'a yuvarlanır.
    { name: "Bal", grams: 7.4, quantity: 1, unit: "tatlı kaşığı" },
    { name: "Bal", grams: 7.4, quantity: 1, unit: "tatlı kaşığı" },
  ];

  assert.deepEqual(toPortionHistory(rows), [
    { name: "Pirinç pilavı", grams: 180, unit: null },
    { name: "Haşlanmış yumurta", grams: 50, unit: "adet" },
    { name: "Ekmek", grams: 75, unit: null },
    { name: "Bal", grams: 7, unit: "tatlı kaşığı" },
  ]);

  // En sık yenenler önce, en çok MAX_PORTION_FOODS yiyecek.
  const many = Array.from({ length: MAX_PORTION_FOODS + 5 }, (_, index) =>
    Array.from({ length: 2 + (index === 34 ? 3 : 0) }, () => ({ name: `Yemek ${index}`, grams: 100, quantity: 100, unit: "g" })),
  ).flat();
  const history = toPortionHistory(many);
  assert.equal(history.length, MAX_PORTION_FOODS);
  assert.equal(history[0].name, "Yemek 34");
});

test("toTodaySummary ve toLibraryFoods DB satırlarını sınırlı prompt bağlamına çevirir", () => {
  const entries = [
    { meal: "breakfast", name: "Simit", kcal: 280, id: "x", protein_g: 9 },
    { meal: "brunch", name: "Geçersiz öğün", kcal: 10 },
    ...Array.from({ length: 60 }, (_, index) => ({ meal: "lunch", name: `Kalem ${index}`, kcal: index })),
  ];
  const summary = toTodaySummary(entries);

  assert.equal(summary.length, MAX_TODAY_ENTRIES);
  assert.deepEqual(summary[0], { meal: "breakfast", name: "Simit", kcal: 280 });
  assert.ok(summary.every((entry) => entry.meal !== "brunch"));

  const rows = Array.from({ length: 55 }, (_, index) => ({
    id: index === 0 ? LIBRARY_ID.toUpperCase() : LIBRARY_ID,
    name: "Ev yoğurdu",
    aliases: index === 0 ? null : ["yoğurt"],
    serving_description: "1 kase",
    serving_grams: index === 0 ? null : "200.0",
    kcal: 120,
    protein_g: null,
    carbs_g: 8.5,
    fat_g: 6,
  }));
  const library = toLibraryFoods(rows);

  assert.equal(library.length, MAX_LIBRARY_FOODS);
  assert.deepEqual(library[0], {
    id: LIBRARY_ID,
    name: "Ev yoğurdu",
    aliases: [],
    serving_description: "1 kase",
    serving_grams: null,
    kcal: 120,
    protein_g: 0,
    carbs_g: 8.5,
    fat_g: 6,
  });
  assert.equal(library[1].serving_grams, 200);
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

  // Sınırın tam üstü 413, tam sınır kabul edilir.
  const atLimit = "iVBORw0KGgo" + "A".repeat(MAX_LABEL_IMAGE_BASE64_LENGTH - 11);
  assert.equal(validateNutritionParseBody({ kind: "label", image: { media_type: "image/png", data: atLimit } }).ok, true);
  assert.equal(
    validateNutritionParseBody({ kind: "label", image: { media_type: "image/png", data: atLimit + "AAAA" } }).status,
    413,
  );

  // Gerçek imzalar: JPEG FFD8FF, GIF89a, RIFF....WEBP.
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]).toString("base64");
  const gif = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00", "latin1").toString("base64");
  const webp = Buffer.from("RIFF\x24\x00\x00\x00WEBPVP8 ", "latin1").toString("base64");
  const wav = Buffer.from("RIFF\x24\x00\x00\x00WAVEfmt ", "latin1").toString("base64");

  assert.equal(validateNutritionParseBody({ kind: "label", image: { media_type: "image/jpeg", data: jpeg } }).ok, true);
  assert.equal(validateNutritionParseBody({ kind: "label", image: { media_type: "image/gif", data: gif } }).ok, true);
  assert.equal(validateNutritionParseBody({ kind: "label", image: { media_type: "image/webp", data: webp } }).ok, true);
  assert.equal(
    validateNutritionParseBody({ kind: "label", image: { media_type: "image/webp", data: wav } }).errorType,
    "invalid_label_image",
  );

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

test("validateNutritionParseBody tabak fotoğrafını etiketle aynı görsel kurallarıyla doğrular", () => {
  assert.deepEqual(validateNutritionParseBody({ kind: "plate", image: { media_type: "image/png", data: PNG_BASE64 } }), {
    ok: true,
    request: { kind: "plate", image: { media_type: "image/png", data: PNG_BASE64 } },
  });
  assert.equal(validateNutritionParseBody({ kind: "plate" }).errorType, "missing_plate_image");
  assert.equal(validateNutritionParseBody({ kind: "plate", image: { media_type: "image/bmp", data: PNG_BASE64 } }).errorType, "unsupported_image_type");
  assert.equal(validateNutritionParseBody({ kind: "plate", image: { media_type: "image/jpeg", data: PNG_BASE64 } }).errorType, "invalid_plate_image");
});

test("buildPlateParseRequest görseli ve yerel saati öğün şemasıyla gönderir", () => {
  const request = buildPlateParseRequest({
    model: "claude-opus-5-6",
    image: { media_type: "image/png", data: PNG_BASE64 },
    now: new Date("2026-10-19T09:30:00Z"),
  });

  assert.equal(request.system, PLATE_PARSE_SYSTEM_PROMPT);
  assert.deepEqual(request.output_config.format, { type: "json_schema", schema: MEAL_PARSE_SCHEMA });
  const [image, text] = request.messages[0].content;
  assert.deepEqual(image, { type: "image", source: { type: "base64", media_type: "image/png", data: PNG_BASE64 } });
  assert.match(text.text, /^LOCAL_TIME: 2026-10-19 Pazartesi 12:30/);
  assert.equal(text.text.includes("USER_PORTIONS"), false, "geçmiş yoksa blok yok");
  assert.match(PLATE_PARSE_SYSTEM_PROMPT, /tavuklu pilav → "Pirinç pilavı" ve "Tavuk göğsü, ızgara" ayrı kalem/);

  const portions = [{ name: "Haşlanmış yumurta", grams: 50, unit: "adet" }];
  const [, withPortions] = buildPlateParseRequest({
    model: "claude-opus-5-6",
    image: { media_type: "image/png", data: PNG_BASE64 },
    now: new Date("2026-10-19T09:30:00Z"),
    portions,
  }).messages[0].content;
  assert.ok(withPortions.text.includes(`USER_PORTIONS: ${JSON.stringify(portions)}`));
  assert.match(PLATE_PARSE_SYSTEM_PROMPT, /fotoğraftaki miktar belirgin farklı görünmüyorsa onun gramını temel al/);
  assert.equal(NUTRITION_PLATE_PROMPT_VERSION, "nutrition-plate-v3");
});

test("parsePlatePhoto kütüphane bağlamı olmadan doğrular, uydurma kütüphane id'sini düşürür", async () => {
  const client = fakeClient(
    providerMessage({
      content: [{ type: "text", text: JSON.stringify({ items: [mealItem({ library_food_id: LIBRARY_ID })], notes: null }) }],
    }),
  );
  const outcome = await parsePlatePhoto(client, { model: "claude-opus-5-6", image: { media_type: "image/png", data: PNG_BASE64 }, now: new Date() });

  assert.equal(outcome.status, "ok");
  assert.equal(outcome.data.items[0].library_food_id, null);
  assert.equal(client.calls.length, 1);
});

test("öğün ve tabak istemleri sayıdan önce adım adım hesap ister", () => {
  for (const prompt of [MEAL_PARSE_SYSTEM_PROMPT, PLATE_PARSE_SYSTEM_PROMPT]) {
    assert.match(prompt, /Sayıları yazmadan önce her kalemin hesabını düşünürken adım adım yap/);
  }
});

test("added_fat_g şemada zorunlu, iki istemde de aynı seçici kuralla anlatılır", () => {
  const item = MEAL_PARSE_SCHEMA.properties.items.items;
  assert.ok(item.required.includes("added_fat_g"));
  assert.deepEqual(item.properties.added_fat_g, { anyOf: [{ type: "number" }, { type: "null" }] });
  for (const prompt of [MEAL_PARSE_SYSTEM_PROMPT, PLATE_PARSE_SYSTEM_PROMPT]) {
    assert.match(prompt, /added_fat_g: kcal ve fat_g değerine kattığın pişirme yağı/);
    assert.match(prompt, /kızartma, kavurma, sote, zeytinyağlı/);
    assert.match(prompt, /Yağ ya da sos ayrı kalem olarak yazıldıysa/);
  }
  assert.match(MEAL_PARSE_SYSTEM_PROMPT, /Kalem FOOD_LIBRARY eşleşmesiyse de null/);
});

test("validateMealParseOutput added_fat_g'yi kalemin yağına kırpar; eksik ya da bozuk değer kalemi düşürmez", () => {
  const read = (overrides) => {
    const result = validateMealParseOutput({ items: [mealItem(overrides)], notes: null });
    assert.equal(result.ok, true);
    return result.value.items[0].added_fat_g;
  };

  assert.equal(read({ added_fat_g: 9.04 }), 9);
  assert.equal(read({ added_fat_g: 40 }), 18, "fat_g'den büyük olamaz");
  assert.equal(read({ added_fat_g: null }), null);
  assert.equal(read({}), null, "alanı taşımayan eski çıktı");
  assert.equal(read({ added_fat_g: "çok" }), null);
  assert.equal(read({ added_fat_g: -3 }), null);
  assert.equal(read({ added_fat_g: 0 }), null);
  assert.equal(read({ added_fat_g: 5000 }), null);
  assert.equal(read({ fat_g: 0, added_fat_g: 4 }), null, "yağsız kalemde soru yok");
});
