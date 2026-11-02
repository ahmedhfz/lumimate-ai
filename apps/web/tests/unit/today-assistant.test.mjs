import assert from "node:assert/strict";
import test from "node:test";

import Anthropic from "@anthropic-ai/sdk";

import {
  MAX_USER_MESSAGE_LENGTH,
  buildTodayAssistantRequest,
  createClaudeClient,
  describeProviderError,
  describeReplyFailure,
  extractAssistantText,
  resolveAssistantReply,
  toClaudeMessages,
  toTokenUsage,
} from "../../lib/ai/today-assistant.ts";

const USER_CONTEXT = "CURRENT_USER_CONTEXT:\n{}\n\nUSER_MEMORY_CONTEXT:\n{}";

function row(role, content) {
  return { role, content, created_at: "2026-10-19T08:00:00.000Z" };
}

function textOf(message) {
  return message.content.map((block) => block.text);
}

test("toClaudeMessages user ile başlar ve roller dönüşümlü kalır", () => {
  const messages = toClaudeMessages(
    [
      row("assistant", "Pencere dışında kalan eski cevap"),
      row("user", "Bugün ne yapayım?"),
      row("assistant", "Önce raporu bitir."),
      row("system", "sistem satırı modele gitmez"),
      row("tool", "tool satırı modele gitmez"),
    ],
    "Sonra?",
    USER_CONTEXT,
  );

  assert.deepEqual(
    messages.map((message) => message.role),
    ["user", "assistant", "user"],
  );
  assert.deepEqual(textOf(messages[0]), ["Bugün ne yapayım?"]);
  assert.deepEqual(textOf(messages[1]), ["Önce raporu bitir."]);

  const serialized = JSON.stringify(messages);
  assert.equal(serialized.includes("Pencere dışında kalan eski cevap"), false);
  assert.equal(serialized.includes("sistem satırı"), false);
  assert.equal(serialized.includes("tool satırı"), false);
});

test("toClaudeMessages art arda user mesajlarını context ve son mesajla tek turda birleştirir", () => {
  const messages = toClaudeMessages(
    [row("user", "Cevapsız kalan önceki mesaj"), row("user", "   ")],
    "Selam, nasılsın?",
    USER_CONTEXT,
  );

  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, "user");

  const [previousText, contextText, latestText] = textOf(messages[0]);

  assert.equal(messages[0].content.length, 3);
  assert.equal(previousText, "Cevapsız kalan önceki mesaj");
  assert.equal(contextText, USER_CONTEXT);
  assert.match(latestText, /^LATEST_USER_MESSAGE:\nSelam, nasılsın\?\n\n/);
  assert.ok(messages[0].content.every((block) => block.type === "text"));
});

test("toClaudeMessages boş history'de context ve son mesajı tek user turu olarak gönderir", () => {
  const messages = toClaudeMessages([], "Bugün nasıl gidiyorum?", USER_CONTEXT);

  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, "user");
  assert.equal(messages[0].content[0].text, USER_CONTEXT);
  assert.match(messages[0].content[1].text, /Bugün nasıl gidiyorum\?/);
});

test("toClaudeMessages geçmiş satırlarını rol sınırıyla keser", () => {
  const messages = toClaudeMessages(
    [row("user", "u".repeat(50_000)), row("assistant", "a".repeat(50_000))],
    "Sonra?",
    USER_CONTEXT,
  );

  assert.deepEqual(
    messages.map((message) => message.role),
    ["user", "assistant", "user"],
  );
  assert.equal(messages[0].content[0].text.length, MAX_USER_MESSAGE_LENGTH);
  assert.equal(messages[1].content[0].text.length, 4000);
  assert.equal(messages[2].content[0].text, USER_CONTEXT);
});

test("toClaudeMessages geçmişi en yeniden geriye toplam bütçeyle doldurur", () => {
  const history = [];
  for (let index = 0; index < 10; index += 1) {
    history.push(row(index % 2 === 0 ? "user" : "assistant", `${index}:${"x".repeat(3990)}`));
  }

  const messages = toClaudeMessages(history, "Devam", USER_CONTEXT);
  const historyTexts = messages.flatMap(textOf).filter((text) => text !== USER_CONTEXT && !text.startsWith("LATEST_USER_MESSAGE"));
  const historyLength = historyTexts.reduce((total, text) => total + text.length, 0);

  // Bütçe 16000 karakter: en yeni satırlar korunur, en eskiler düşer; geçmiş yine user ile başlar.
  assert.ok(historyLength <= 16000);
  assert.ok(historyTexts.some((text) => text.startsWith("9:")));
  assert.equal(historyTexts.some((text) => text.startsWith("0:")), false);
  assert.equal(messages[0].role, "user");
});

test("toClaudeMessages kesimde emoji surrogate çiftini bölmez", () => {
  const content = `${"a".repeat(MAX_USER_MESSAGE_LENGTH - 1)}😀`;
  const [message] = toClaudeMessages([row("user", content)], "Sonra?", USER_CONTEXT);
  const text = message.content[0].text;

  assert.equal(text.length, MAX_USER_MESSAGE_LENGTH - 1);
  assert.equal(/[\uD800-\uDBFF]$/.test(text), false);
});

test("extractAssistantText thinking ve text dışı block'ları yok sayar", () => {
  const text = extractAssistantText([
    { type: "thinking", thinking: "gizli akıl yürütme", signature: "sig" },
    { type: "redacted_thinking", data: "opaque" },
    { type: "text", text: "  Önce en kritik görevi " },
    { type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-5" } },
    { type: "text", text: "bitir.  " },
  ]);

  assert.equal(text, "Önce en kritik görevi bitir.");
  assert.equal(extractAssistantText([{ type: "thinking", thinking: "", signature: "sig" }]), "");
});

test("resolveAssistantReply content okumadan önce refusal stop_reason'ını ele alır", () => {
  const refusal = resolveAssistantReply({
    stop_reason: "refusal",
    stop_details: { type: "refusal", category: "cyber", explanation: null },
    content: [{ type: "text", text: "Kısmi cevap kullanıcıya gitmemeli" }],
  });

  assert.deepEqual(refusal, { status: "refusal", category: "cyber" });
  assert.deepEqual(resolveAssistantReply({ stop_reason: "refusal", stop_details: null, content: [] }), {
    status: "refusal",
    category: null,
  });
});

test("resolveAssistantReply max_tokens kesilmiş cevabı başarılı saymaz", () => {
  const reply = resolveAssistantReply({
    stop_reason: "max_tokens",
    stop_details: null,
    content: [{ type: "text", text: "Yarım kalan pl" }],
  });

  assert.deepEqual(reply, { status: "max_tokens" });
});

test("resolveAssistantReply normal ve boş cevapları ayırır", () => {
  assert.deepEqual(
    resolveAssistantReply({
      stop_reason: "end_turn",
      stop_details: null,
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "text", text: "Tek küçük adım seç." },
      ],
    }),
    { status: "ok", text: "Tek küçük adım seç." },
  );
  assert.deepEqual(
    resolveAssistantReply({
      stop_reason: "end_turn",
      stop_details: null,
      content: [{ type: "thinking", thinking: "", signature: "sig" }],
    }),
    { status: "empty" },
  );
});

test("describeReplyFailure refusal ve max_tokens için güvenli Türkçe mesaj döner", () => {
  const refusal = describeReplyFailure({ status: "refusal", category: "bio" });
  const maxTokens = describeReplyFailure({ status: "max_tokens" });

  assert.equal(refusal.errorType, "provider_refusal");
  assert.equal(refusal.httpStatus, 422);
  assert.match(refusal.errorMessage, /category: bio/);
  assert.equal(refusal.userMessage.includes("bio"), false);
  assert.match(refusal.userMessage, /yanıt veremiyorum/);
  assert.match(refusal.userMessage, /yeni bir sohbette/);

  assert.equal(maxTokens.errorType, "provider_max_tokens");
  assert.equal(maxTokens.httpStatus, 502);
  assert.match(maxTokens.userMessage, /tamamlanamadı/);

  assert.equal(describeReplyFailure({ status: "refusal", category: null }).errorMessage.includes("unknown"), true);
});

test("toTokenUsage cache token'larını input'a, toplamı input + output'a dahil eder", () => {
  assert.deepEqual(
    toTokenUsage({
      input_tokens: 120,
      output_tokens: 80,
      cache_creation_input_tokens: 30,
      cache_read_input_tokens: 1500,
    }),
    { inputTokens: 1650, outputTokens: 80, totalTokens: 1730 },
  );
  assert.deepEqual(
    toTokenUsage({
      input_tokens: 10,
      output_tokens: 5,
      cache_creation_input_tokens: null,
      cache_read_input_tokens: null,
    }),
    { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
  );
});

test("toTokenUsage fallback olduğunda iterations'daki tüm denemeleri toplar", () => {
  assert.deepEqual(
    toTokenUsage({
      input_tokens: 50,
      output_tokens: 40,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      iterations: [
        {
          type: "message",
          model: "claude-opus-5-5",
          input_tokens: 900,
          output_tokens: 0,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 100,
          cache_creation: null,
        },
        {
          type: "fallback_message",
          model: "claude-opus-5",
          input_tokens: 50,
          output_tokens: 40,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
          cache_creation: null,
        },
        { type: "compaction", input_tokens: 999, output_tokens: 999 },
      ],
    }),
    { inputTokens: 1050, outputTokens: 40, totalTokens: 1090 },
  );
});

test("buildTodayAssistantRequest Opus 5.5 sözleşmesine uygun istek üretir", () => {
  const request = buildTodayAssistantRequest("claude-opus-5-5", toClaudeMessages([], "Selam", USER_CONTEXT));

  assert.equal(request.model, "claude-opus-5-5");
  assert.equal(request.max_tokens, 16000);
  assert.deepEqual(request.output_config, { effort: "low" });
  // "default" fallback formu yalnız -2026-07-01 beta header'ıyla geçerlidir; array formu -2026-06-01 ister.
  assert.deepEqual(request.betas, ["server-side-fallback-2026-07-01"]);
  assert.equal(request.fallbacks, "default");
  assert.equal(typeof request.system, "string");
  assert.match(request.system, /Her zaman Türkçe cevap ver/);
  assert.equal(request.messages[0].role, "user");
  assert.equal(request.messages.at(-1).role, "user");

  for (const key of ["thinking", "temperature", "top_p", "top_k", "tool_choice", "tools", "stream"]) {
    assert.equal(key in request, false, `${key} gönderilmemeli`);
  }
});

test("createClaudeClient timeout/retry sınırlar ve içerik loglamayı env'e karşı kapalı tutar", () => {
  const previousLog = process.env.ANTHROPIC_LOG;
  const previousContentMode = process.env.ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE;
  process.env.ANTHROPIC_LOG = "debug";
  process.env.ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE = "content";

  try {
    const client = createClaudeClient("test-key-not-real");

    assert.equal(client.timeout, 60_000);
    assert.equal(client.maxRetries, 1);
    assert.equal(client.logLevel, "warn");
    assert.equal(client.openTelemetry.traces.contentMode, "metadata_only");
  } finally {
    restoreEnv("ANTHROPIC_LOG", previousLog);
    restoreEnv("ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE", previousContentMode);
  }
});

test("describeProviderError typed SDK hatalarını raw payload sızdırmadan eşler", () => {
  const timeout = describeProviderError(new Anthropic.APIConnectionTimeoutError());

  assert.equal(timeout.errorType, "provider_fetch_failed");
  assert.equal(timeout.status, undefined);

  const rateLimit = describeProviderError(
    Anthropic.APIError.generate(
      429,
      { type: "error", error: { type: "rate_limit_error", message: "ham provider mesajı" } },
      undefined,
      new Headers({ "request-id": "req_test" }),
    ),
  );

  assert.equal(rateLimit.errorType, "provider_error");
  assert.equal(rateLimit.status, 429);
  assert.equal(rateLimit.errorMessage, "Provider returned 429 rate_limit_error.");
  assert.deepEqual(rateLimit.logDetails, { status: 429, type: "rate_limit_error", requestId: "req_test" });
  assert.equal(JSON.stringify(rateLimit).includes("ham provider mesajı"), false);

  const unknown = describeProviderError(new Error("beklenmeyen"));

  assert.equal(unknown.errorType, "provider_fetch_failed");
  assert.equal(unknown.errorMessage, "Provider request failed.");
});

function restoreEnv(key, value) {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

test("toClaudeMessages 'Yeniden yanıtla' ile geçersiz kalan eski cevabı modele göndermez", () => {
  const messages = toClaudeMessages(
    [
      row("user", "Plan yap"),
      row("assistant", "ESKI_CEVAP"),
      { ...row("assistant", "Yeni cevap"), metadata: { regenerated: true } },
      row("user", "Sonra?"),
      row("assistant", "Kısa mola ver."),
    ],
    "Teşekkürler",
    USER_CONTEXT,
  );
  const sent = JSON.stringify(messages);

  assert.equal(sent.includes("ESKI_CEVAP"), false);
  assert.equal(sent.includes("Yeni cevap"), true);
  assert.deepEqual(messages.map((message) => message.role), ["user", "assistant", "user", "assistant", "user"]);

  // İşaretsiz art arda cevaplar (ör. durdurulan cevap sonradan kaydedildi) ikisi de kalır.
  const both = JSON.stringify(
    toClaudeMessages([row("user", "Soru"), row("assistant", "CEVAP_A"), row("assistant", "CEVAP_B")], "Devam", USER_CONTEXT),
  );
  assert.equal(both.includes("CEVAP_A") && both.includes("CEVAP_B"), true);
});

test("describeReplyFailure boş cevapta Türkçe karakterli güvenli metin döner", () => {
  assert.equal(describeReplyFailure({ status: "empty" }).userMessage, "Lumi'den cevap alınamadı. Biraz sonra tekrar dene.");
});
