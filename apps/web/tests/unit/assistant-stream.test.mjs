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
