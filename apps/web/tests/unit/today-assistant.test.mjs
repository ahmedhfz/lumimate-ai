import assert from "node:assert/strict";
import test from "node:test";

import {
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
