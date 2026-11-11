import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// rate-limit.ts @lumimate/shared'i (uzantısız iç içe aktarmalar) kullanır; çözümleme kancaları gerekir.
registerRouteHooks();

const { createSseParser, encodeSseEvent, SSE_KEEPALIVE } = await import("../../lib/ai/chat-sse.ts");
const { nextAIUsageResetAt, toAIUsageSummary } = await import("../../lib/ai/rate-limit.ts");

// Lumi sohbet akışının (SSE) sözleşmesi: sunucunun yazdığı olaylar istemcide aynen okunur; ağ parçası olayın ortasında
// bölünse de olay kaybolmaz.

test("SSE: olaylar parça sınırından bağımsız ve sırayla okunur; yorum ve bilinmeyen olay atlanır", () => {
  const stream =
    encodeSseEvent("start", { threadId: "t1", thread: { id: "t1", title: null, threadDate: "2026-11-02", createdAt: "", updatedAt: "" }, usage: null }) +
    SSE_KEEPALIVE +
    encodeSseEvent("delta", { text: "Satır 1\nSatır 2 \"tırnak\"" }) +
    "event: bilinmeyen\ndata: {}\n\n" +
    encodeSseEvent("done", { reply: "Tamam", threadId: "t1", thread: { id: "t1", title: null, threadDate: "2026-11-02", createdAt: "", updatedAt: "" }, messageId: "m1", usage: null });

  for (const size of [1, 3, 7, stream.length]) {
    const events = [];
    const parser = createSseParser((event) => events.push(event));
    for (let index = 0; index < stream.length; index += size) parser.push(stream.slice(index, index + size));
    parser.flush();
    assert.deepEqual(events.map((event) => event.event), ["start", "delta", "done"], `parça ${size}`);
    assert.equal(events[1].data.text, "Satır 1\nSatır 2 \"tırnak\"");
    assert.equal(events[2].data.messageId, "m1");
  }
});

test("SSE: CRLF satır sonu ve sonda boş satırı olmayan son olay da okunur; bozuk JSON atlanır", () => {
  const events = [];
  const parser = createSseParser((event) => events.push(event));
  parser.push("event: delta\r\ndata: {bozuk\r\n\r\n");
  parser.push('event: error\r\ndata: {"error":"Lumi\'den cevap alınamadı.","status":502}');
  parser.flush();
  assert.deepEqual(events, [{ event: "error", data: { error: "Lumi'den cevap alınamadı.", status: 502 } }]);
});

test("SSE: araç ve kart olayları okunur; istemci kartları id ile tekilleştirir, done.actions son durumu yazar", async () => {
  const { appliedDomains, mergeDomains, parseActionView, parseActionViews, parseChangedDomains, parseToolLabel, upsertActions, withMessageActions } =
    await import("../../components/assistant/action-model.ts");
  const thread = { id: "t1", title: null, threadDate: "2026-11-11", createdAt: "", updatedAt: "" };
  const card = (overrides) => ({
    id: "a1",
    tool: "create_task",
    domain: "tasks",
    risk: "direct",
    status: "running",
    title: "Görev ekle: Raporu bitir",
    lines: [],
    warnings: [],
    undoable: false,
    ...overrides,
  });
  const stream =
    encodeSseEvent("start", { threadId: "t1", thread, usage: null }) +
    encodeSseEvent("tool_start", { id: "tu1", label: "Görevlere bakıyor…" }) +
    encodeSseEvent("action", { action: card({}) }) +
    encodeSseEvent("action", { action: card({ status: "applied", undoable: true, undoExpiresAt: "2026-11-12T10:00:00.000Z" }) }) +
    encodeSseEvent("action", { action: card({ id: "w1", domain: "nutrition", status: "applied", title: "Su ekle: 250 ml" }) }) +
    encodeSseEvent("delta", { text: "Ekledim." }) +
    encodeSseEvent("done", {
      reply: "Ekledim.",
      threadId: "t1",
      thread,
      messageId: "m1",
      usage: null,
      actions: [card({ id: "w1", domain: "nutrition", status: "applied", title: "Su ekle: 250 ml", undoable: true })],
      changed: ["nutrition", "tasks"],
    });

  const events = [];
  const parser = createSseParser((event) => events.push(event));
  for (let index = 0; index < stream.length; index += 5) parser.push(stream.slice(index, index + 5));
  parser.flush();
  assert.deepEqual(
    events.map((event) => event.event),
    ["start", "tool_start", "action", "action", "action", "delta", "done"],
  );
  assert.equal(parseToolLabel(events[1].data.label), "Görevlere bakıyor…");

  // İstemcinin akış işleyişi (use-assistant-chat.ts): kart gelince cevap açılır, aynı id güncellenir, done birleşir.
  let messages = [{ id: "u1", role: "user", content: "Rapor görevini ve suyu ekle" }];
  let turnActions = [];
  for (const event of events) {
    if (event.event === "action") {
      const view = parseActionView(event.data.action);
      turnActions = upsertActions(turnActions, [view]);
      messages = withMessageActions(messages, "assistant-1", [view], { create: true });
    } else if (event.event === "done") {
      const doneActions = parseActionViews(event.data.actions) ?? [];
      messages = withMessageActions(messages, "assistant-1", doneActions);
      turnActions = upsertActions(turnActions, doneActions);
      assert.deepEqual(mergeDomains(parseChangedDomains(event.data.changed), appliedDomains(turnActions)), ["tasks", "nutrition"]);
    }
  }
  const reply = messages.at(-1);
  assert.equal(reply.id, "assistant-1");
  assert.deepEqual(
    reply.actions.map((view) => [view.id, view.status, view.undoable]),
    [
      ["a1", "applied", true],
      ["w1", "applied", true],
    ],
  );
});

test("kota özeti: kalan hak eksiye düşmez, sıfırlanma İstanbul gece yarısıdır", () => {
  const now = new Date("2026-11-02T20:59:00.000Z"); // İstanbul 23:59
  assert.equal(nextAIUsageResetAt(now), "2026-11-02T21:00:00.000Z");
  assert.equal(nextAIUsageResetAt(new Date("2026-11-02T21:00:00.000Z")), "2026-11-03T21:00:00.000Z");
  assert.deepEqual(toAIUsageSummary({ limit: 5, requestCount: 7 }, now), {
    limit: 5,
    used: 5,
    remaining: 0,
    resetsAt: "2026-11-02T21:00:00.000Z",
  });
});
