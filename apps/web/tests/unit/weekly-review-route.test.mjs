import assert from "node:assert/strict";
import test from "node:test";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";
import { WEEK, fullWeek, rpcPayload } from "./helpers/weekly-review-fixtures.mjs";

// POST /api/ai/weekly-review gerçek haliyle çalışır; Supabase, Sentry ve Anthropic istemcisi sahtedir (ağa, veritabanına
// ve sağlayıcıya gidilmez; gerçek model çağrılmaz). Sıra ve yan etkiler doğrulanır: köken, oturum, hak ne zaman alınır,
// model ne zaman çağrılır, modele ne gider, ne saklanır ve ne loglanır; günlük AI hakkı hiç tüketilmez.
registerRouteHooks({
  "@/lib/supabase/server": SUPABASE_SERVER_STUB,
  "@sentry/nextjs": `export function withScope(fn) { fn({ setTag() {} }); }
    export function captureException(error) { (globalThis.__sentry ??= []).push(error.message); }`,
  "@/lib/ai/anthropic-client": `export * from "__real__";
    export function createClaudeClient() { return globalThis.__claude; }`,
});

const route = await import("../../app/api/ai/weekly-review/route.ts");
const stats = await import("../../lib/features/weekly-review/stats.ts");
const { default: Anthropic } = await import("@anthropic-ai/sdk");

const ORIGIN = "http://localhost";

const groundedReply = {
  observations: [
    { topic: "tasks", text: "Tamamlama oranın geçen hafta %50, bu hafta %75." },
    { topic: "nutrition", text: "Hafta sonu ortalaman hafta içinden 500 kcal daha yüksek." },
    { topic: "weight", text: "Haftalık ortalama kilon 0,6 kg azaldı." },
  ],
  suggestion: "Hafta sonu için bir öğünü önceden planla.",
};

function claude(reply, message = {}) {
  const requests = [];
  globalThis.__claude = {
    beta: {
      messages: {
        create: async (params) => {
          requests.push(params);
          if (reply instanceof Error) throw reply;
          return {
            id: "msg_1",
            model: "claude-haiku-5-5",
            stop_reason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(reply) }],
            usage: { input_tokens: 900, output_tokens: 180 },
            ...message,
          };
        },
      },
    },
  };
  return requests;
}

const claimed = (count = 1) => () => ({ data: { allowed: true, generation_count: count, generation_limit: 3 }, error: null });

function reviewSupabase({ user = { id: "user-1" }, payload = fullWeek(), claim = claimed(), save } = {}) {
  return fakeSupabase({
    user,
    rpc: {
      get_weekly_review: () => (payload instanceof Error ? { data: null, error: { code: "XX000", message: payload.message } } : { data: payload, error: null }),
      claim_weekly_review_generation: claim,
      save_weekly_review: save ?? (() => ({ data: "2026-11-16T08:00:00.000Z", error: null })),
    },
    tables: { ai_logs: () => ({ data: null, error: null }) },
  });
}

function post(body, headers = { Origin: ORIGIN }) {
  return route.POST(
    new Request(`${ORIGIN}/api/ai/weekly-review`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

const rpcNames = (calls) => calls.filter((call) => call.kind === "rpc").map((call) => call.name);
const rpcArgs = (calls, name) => calls.find((call) => call.kind === "rpc" && call.name === name)?.args;
const logs = (calls) => calls.filter((call) => call.table === "ai_logs").map((call) => call.ops.find(([op]) => op === "insert")[1]);

function currentHash(payload) {
  return stats.weeklyReviewInputHash(stats.buildWeeklyReviewInput(stats.buildWeeklyStats(stats.parseWeeklyReviewPayload(payload))));
}

test.beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  delete process.env.ANTHROPIC_MODEL;
  globalThis.__sentry = [];
});

test("rejects cross-origin and missing-origin requests before reading the session", async () => {
  const calls = reviewSupabase();
  const requests = claude(groundedReply);
  for (const headers of [{}, { Origin: "https://evil.example" }, { Origin: "null" }]) {
    const response = await post({ week: WEEK }, headers);
    assert.equal(response.status, 403);
  }
  assert.deepEqual(rpcNames(calls), []);
  assert.equal(requests.length, 0);
});

test("requires a session and a Monday week", async () => {
  let calls = reviewSupabase({ user: null });
  assert.equal((await post({ week: WEEK })).status, 401);
  assert.deepEqual(rpcNames(calls), []);

  calls = reviewSupabase();
  for (const body of [{ week: "2026-11-10" }, { week: "bozuk" }, { week: WEEK, extra: 1 }, { week: WEEK, regenerate: "yes" }, null]) {
    assert.equal((await post(body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual(rpcNames(calls), []);
});

test("unfinished week is refused without claiming or calling the model", async () => {
  const calls = reviewSupabase({ payload: rpcPayload({ weekStart: "2026-11-16", today: "2026-11-18", week: { 0: { tasks_total: 2, tasks_done: 1 } } }) });
  const requests = claude(groundedReply);
  const response = await post({ week: "2026-11-16" });
  assert.equal(response.status, 400);
  assert.deepEqual(rpcNames(calls), ["get_weekly_review"]);
  assert.equal(requests.length, 0);
});

test("current stored review is returned without a model call", async () => {
  const payload = fullWeek();
  payload.review = {
    generation_count: 1,
    observations: groundedReply.observations,
    suggestion: groundedReply.suggestion,
    input_hash: currentHash(payload),
    generated_at: "2026-11-16T07:00:00.000Z",
  };
  const calls = reviewSupabase({ payload });
  const requests = claude(groundedReply);
  const response = await post({ week: WEEK });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.review.suggestion, groundedReply.suggestion);
  assert.equal(body.review.generationCount, 1);
  assert.deepEqual(rpcNames(calls), ["get_weekly_review"]);
  assert.equal(requests.length, 0);
  assert.equal(logs(calls).length, 0);
});

test("generates from aggregates only: claim before the model, save after, log weekly_review, no daily quota", async () => {
  const payload = fullWeek();
  const calls = reviewSupabase({ payload });
  const requests = claude(groundedReply);
  const response = await post({ week: WEEK });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(rpcNames(calls), ["get_weekly_review", "claim_weekly_review_generation", "save_weekly_review"]);
  assert.equal(rpcNames(calls).includes("consume_ai_daily_usage"), false, "daily AI quota is not consumed");

  // Modele yalnız hesaplanmış sayılar gider.
  assert.equal(requests.length, 1);
  const request = requests[0];
  assert.equal(request.model, "claude-haiku-5-5");
  assert.equal(request.fallbacks, undefined);
  const content = request.messages[0].content[0].text;
  assert.match(content, /^WEEK_STATS:\n\{"v":1,/);
  assert.doesNotMatch(content, /2026-|user-1|title|meal_entries/);

  const saved = rpcArgs(calls, "save_weekly_review");
  assert.equal(saved.p_week_start, WEEK);
  assert.deepEqual(saved.p_observations, groundedReply.observations);
  assert.equal(saved.p_input_hash, currentHash(payload));
  assert.equal(saved.p_prompt_version, "weekly-review-v2");
  assert.equal(saved.p_model, "claude-haiku-5-5");

  assert.equal(body.review.inputHash, currentHash(payload));
  assert.equal(body.review.generationCount, 1);
  assert.equal(body.review.generationLimit, 3);
  assert.equal(body.review.saved, true);

  const [log] = logs(calls);
  assert.equal(log.route, "/api/ai/weekly-review");
  assert.equal(log.route_type, "weekly_review");
  assert.equal(log.success, true);
  assert.equal(log.input_tokens, 900);
  assert.equal(log.output_tokens, 180);
  assert.equal(log.has_enough_signal, true);
  assert.doesNotMatch(JSON.stringify(log), /kcal|Hafta sonu|planla/, "no review text or numbers in logs");
});

test("stale stored review (data changed) is rewritten; regenerate forces a fresh one", async () => {
  const payload = fullWeek();
  payload.review = {
    generation_count: 1,
    observations: groundedReply.observations,
    suggestion: groundedReply.suggestion,
    input_hash: "0123456789abcdef",
    generated_at: "2026-11-16T07:00:00.000Z",
  };
  let calls = reviewSupabase({ payload, claim: claimed(2) });
  let requests = claude(groundedReply);
  assert.equal((await post({ week: WEEK })).status, 200);
  assert.equal(requests.length, 1);
  assert.ok(rpcNames(calls).includes("claim_weekly_review_generation"));

  payload.review.input_hash = currentHash(payload);
  calls = reviewSupabase({ payload, claim: claimed(3) });
  requests = claude(groundedReply);
  const response = await post({ week: WEEK, regenerate: true });
  assert.equal(response.status, 200);
  assert.equal(requests.length, 1);
  assert.equal((await response.json()).review.generationCount, 3);
});

test("generation limit: 429 without a model call", async () => {
  const calls = reviewSupabase({ claim: () => ({ data: { allowed: false, generation_count: 3, generation_limit: 3 }, error: null }) });
  const requests = claude(groundedReply);
  const response = await post({ week: WEEK });
  const body = await response.json();

  assert.equal(response.status, 429);
  assert.equal(body.code, "limit");
  assert.equal(body.generationCount, 3);
  assert.equal(requests.length, 0);
  assert.equal(rpcNames(calls).includes("save_weekly_review"), false);
  assert.equal(logs(calls)[0].error_type, "weekly_review_limit_reached");
});

test("empty week and missing provider key never claim a generation", async () => {
  let calls = reviewSupabase({ payload: rpcPayload() });
  let requests = claude(groundedReply);
  let response = await post({ week: WEEK });
  assert.equal(response.status, 422);
  assert.equal((await response.json()).code, "no_data");
  assert.deepEqual(rpcNames(calls), ["get_weekly_review"]);
  assert.equal(requests.length, 0);

  delete process.env.ANTHROPIC_API_KEY;
  calls = reviewSupabase();
  requests = claude(groundedReply);
  response = await post({ week: WEEK });
  assert.equal(response.status, 503);
  assert.deepEqual(rpcNames(calls), ["get_weekly_review"]);
  assert.equal(logs(calls)[0].error_type, "missing_provider_config");
});

test("invented numbers: unsupported observations are dropped; nothing grounded means 502 and no save", async () => {
  let calls = reviewSupabase();
  claude({
    observations: [...groundedReply.observations.slice(0, 2), { topic: "water", text: "Su ortalaman 2,4 litre oldu." }],
    suggestion: groundedReply.suggestion,
  });
  let response = await post({ week: WEEK });
  assert.equal(response.status, 200);
  assert.equal(rpcArgs(calls, "save_weekly_review").p_observations.length, 2);

  calls = reviewSupabase();
  claude({ observations: [{ topic: "nutrition", text: "Bu hafta 2.450 kcal ortalamayla gittin." }], suggestion: "Dene." });
  response = await post({ week: WEEK });
  assert.equal(response.status, 502);
  assert.equal(rpcNames(calls).includes("save_weekly_review"), false);
  const [log] = logs(calls);
  assert.equal(log.success, false);
  assert.equal(log.error_type, "invalid_provider_output");
  assert.equal(log.input_tokens, 900, "tokens of the failed call are still logged");
});

test("provider failure and refusal fall back with 502 and are logged without content", async () => {
  let calls = reviewSupabase();
  claude(new Anthropic.APIConnectionError({ message: "socket hang up" }));
  let response = await post({ week: WEEK });
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "unavailable");
  assert.equal(logs(calls)[0].error_type, "provider_fetch_failed");
  assert.equal(globalThis.__sentry.length, 1);

  calls = reviewSupabase();
  claude(groundedReply, { stop_reason: "refusal", stop_details: { category: "general_harms" }, content: [] });
  response = await post({ week: WEEK });
  assert.equal(response.status, 502);
  assert.equal(logs(calls)[0].error_type, "provider_refusal");
});

test("read and save failures are handled: read fails before claiming, save failure still returns the text", async () => {
  let calls = reviewSupabase({ payload: new Error("boom") });
  let requests = claude(groundedReply);
  let response = await post({ week: WEEK });
  assert.equal(response.status, 500);
  assert.deepEqual(rpcNames(calls), ["get_weekly_review"]);
  assert.equal(requests.length, 0);

  calls = reviewSupabase({ save: () => ({ data: null, error: { code: "P0002", message: "not claimed" } }) });
  requests = claude(groundedReply);
  response = await post({ week: WEEK });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.review.saved, false);
  assert.equal(body.review.suggestion, groundedReply.suggestion);
});
