import assert from "node:assert/strict";
import test from "node:test";

// Yazma politikası (doğrudan / onay) ve tur bütçesi sayaçları.
const { createTurnState, decideWriteMode, modelRequestsLeft, tryBeginModelRequest, tryBeginToolCall } = await import(
  "../../lib/ai/tools/policy.ts"
);

const base = { risk: "direct", effect: "internal", requiresApproval: false, origin: "chat", tainted: false, directWrites: 0 };

test("politika tablosu: ilk eşleşen neden kazanır", () => {
  const cases = [
    [{}, { mode: "direct" }],
    [{ directWrites: 4 }, { mode: "direct" }],
    [{ directWrites: 5 }, { mode: "approval", reason: "direct_write_limit" }],
    [{ tainted: true }, { mode: "approval", reason: "untrusted_context" }],
    [{ requiresApproval: true }, { mode: "approval", reason: "call_risk" }],
    [{ risk: "approval" }, { mode: "approval", reason: "tool_risk" }],
    [{ effect: "external" }, { mode: "approval", reason: "external_effect" }],
    [{ effect: "client_link" }, { mode: "direct" }],
    [{ origin: "scheduled" }, { mode: "approval", reason: "scheduled_origin" }],
    [{ origin: "scheduled", effect: "external", tainted: true }, { mode: "approval", reason: "scheduled_origin" }],
    [{ risk: "approval", tainted: true }, { mode: "approval", reason: "tool_risk" }],
  ];

  for (const [override, expected] of cases) {
    assert.deepEqual(decideWriteMode({ ...base, ...override }), expected, JSON.stringify(override));
  }
});

test("model isteği bütçesi turda 4", () => {
  const turn = createTurnState();
  assert.equal(modelRequestsLeft(turn), 4);
  assert.deepEqual([1, 2, 3, 4, 5].map(() => tryBeginModelRequest(turn)), [true, true, true, true, false]);
  assert.equal(turn.modelRequests, 4);
  assert.equal(modelRequestsLeft(turn), 0);
});

test("araç çağrısı bütçesi turda 8", () => {
  const turn = createTurnState();
  const results = Array.from({ length: 9 }, () => tryBeginToolCall(turn));
  assert.deepEqual(results, [true, true, true, true, true, true, true, true, false]);
});

test("geçmişte harici içerik varsa tur kirli başlatılabilir; devralınan kirlilik 'bu turda okundu' sayılmaz", () => {
  assert.equal(createTurnState().tainted, false);
  assert.equal(createTurnState().externalRead, false);
  assert.equal(createTurnState({ tainted: true }).tainted, true);
  assert.equal(createTurnState({ tainted: true }).externalRead, false);
});
