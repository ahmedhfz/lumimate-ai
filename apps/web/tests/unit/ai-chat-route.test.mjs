import assert from "node:assert/strict";
import test from "node:test";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// Lumi sohbet route'ları gerçek haliyle çalışır; Supabase, Sentry, bağlam üreticileri ve Anthropic istemcisi sahtedir
// (ağa, veritabanına ve sağlayıcıya gidilmez). Sözleşme doğrulanır: kota ne zaman tüketilir, mesajlar ne zaman kaydedilir,
// ne loglanır, akış (SSE) hangi olayları hangi sırayla verir, hata kodları ve "Tekrar dene" / "Yeniden yanıtla" kipleri.
registerRouteHooks({
  "@/lib/supabase/server": SUPABASE_SERVER_STUB,
  "@sentry/nextjs": `export function withScope(fn) { fn({ setTag() {}, setContext() {} }); }
    export function captureException(error) { (globalThis.__sentry ??= []).push(error.message); }`,
  "@/lib/ai/today-assistant": `export * from "__real__";
    export function createClaudeClient() { return globalThis.__claude; }`,
  "@/lib/ai/context-builder": `export async function buildUserAIContext() {
      return { unavailableSections: [], contextMeta: { hasEnoughSignal: true } };
    }`,
  "@/lib/ai/memory-builder": `export async function buildUserMemoryContext() { return { memories: [], unavailable: false }; }`,
});

const chatRoute = await import("../../app/api/ai/chat/route.ts");
const threadsRoute = await import("../../app/api/ai/chat/threads/route.ts");
const usageRoute = await import("../../app/api/ai/usage/route.ts");
const { createSseParser } = await import("../../lib/ai/chat-sse.ts");
const { default: Anthropic } = await import("@anthropic-ai/sdk");

const USER = { id: "user-1" };
const THREAD_ID = "11111111-1111-4111-8111-111111111111";
const THREAD_ROW = {
  id: THREAD_ID,
  title: "Yeni sohbet",
  thread_date: "2026-11-02",
  created_at: "2026-11-02T08:00:00.000Z",
  updated_at: "2026-11-02T08:00:00.000Z",
};

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function claudeMessage(text, overrides = {}) {
  return {
    id: "msg_1",
    model: "claude-sonnet-5-5",
    stop_reason: "end_turn",
    stop_details: null,
    content: [
      { type: "thinking", thinking: "" },
      { type: "text", text },
    ],
    usage: { input_tokens: 100, output_tokens: 20 },
    ...overrides,
  };
}

/**
 * Sahte Claude akışı: bağlantıdan sonra metin parçalarını sırayla yayar, sonra finalMessage'ı çözer (ya da reddeder).
 * `gate` verilirse parçalar o söz çözülene kadar bekler (istemci ayrılma testi için).
 */
function claude({ deltas = [], message, connectError, streamError, gate } = {}) {
  const requests = [];
  globalThis.__claude = {
    beta: {
      messages: {
        stream(params) {
          requests.push(params);
          const listeners = new Map();
          let resolveFinal;
          let rejectFinal;
          const final = new Promise((resolve, reject) => {
            resolveFinal = resolve;
            rejectFinal = reject;
          });
          final.catch(() => undefined);
          const stream = {
            on(event, listener) {
              listeners.set(event, [...(listeners.get(event) ?? []), listener]);
              return stream;
            },
            async withResponse() {
              if (connectError) throw connectError;
              return { data: stream, response: new Response(null), request_id: "req_1" };
            },
            finalMessage: () => final,
            abort() {},
          };
          setTimeout(async () => {
            if (connectError) {
              rejectFinal(connectError);
              return;
            }
            if (gate) await gate;
            for (const delta of deltas) {
              await tick();
              for (const listener of listeners.get("text") ?? []) listener(delta, "");
            }
            await tick();
            if (streamError) rejectFinal(streamError);
            else resolveFinal(message ?? claudeMessage(deltas.join("")));
          }, 0);
          return stream;
        },
      },
    },
  };
  return requests;
}

const allowedUsage = (requestCount = 1, limit = 5) => () => ({
  data: { allowed: true, role: "user", limit, requestCount },
  error: null,
});
const deniedUsage = () => ({ data: { allowed: false, role: "user", limit: 5, requestCount: 5 }, error: null });

/**
 * ai_messages: insert'ler kaydedilir (asistan insert'i id döner); select'ler `history` (yeniden eskiye) üzerinden
 * filtrelenir: role=user + limit 1 (son kullanıcı mesajı), lt(created_at) (öncesi) ya da düz son N satır.
 */
function chatSupabase({
  user = USER,
  usage = allowedUsage(),
  history = [],
  thread = THREAD_ROW,
  assistantInsertError = null,
  historyError = null,
  replyLogs = [],
  memories = [],
} = {}) {
  return fakeSupabase({
    user,
    rpc: { consume_ai_daily_usage: usage },
    tables: {
      ai_threads: (chain) => {
        if (chain.ops.some(([op]) => op === "insert")) return { data: { ...THREAD_ROW, id: "22222222-2222-4222-8222-222222222222" }, error: null };
        return { data: thread, error: null };
      },
      ai_messages: (chain) => {
        const insert = chain.ops.find(([op]) => op === "insert");
        if (insert) {
          if (insert[1].role === "assistant") {
            return assistantInsertError ? { data: null, error: assistantInsertError } : { data: { id: "assistant-row-1" }, error: null };
          }
          return { data: null, error: null };
        }
        if (historyError) return { data: null, error: historyError };
        const eqs = chain.ops.filter(([op]) => op === "eq");
        const roleFilter = eqs.find(([, column]) => column === "role")?.[2];
        const lt = chain.ops.find(([op]) => op === "lt")?.[2];
        let rows = history;
        if (roleFilter) rows = rows.filter((row) => row.role === roleFilter);
        if (lt) rows = rows.filter((row) => row.created_at < lt);
        const limit = chain.ops.find(([op]) => op === "limit")?.[1];
        return { data: limit ? rows.slice(0, limit) : rows, error: null };
      },
      // Yazma (insert) log kaydı; okuma (select) cevapsız son mesajdan sonraki loglar (isReplyInFlight).
      ai_logs: (chain) => (chain.ops.some(([op]) => op === "insert") ? { data: null, error: null } : { data: replyLogs, error: null }),
      user_memories: (chain) =>
        chain.ops.some(([op]) => op === "insert")
          ? { data: { id: "mem-1", type: "communication_style", content: "x", importance: 5 }, error: null }
          : { data: memories, error: null },
    },
  });
}

/** Şu andan `secondsAgo` önce (cevabı hâlâ üretiliyor olabilecek kadar yeni). */
const recent = (secondsAgo = 5) => new Date(Date.now() - secondsAgo * 1000).toISOString();

function post(body, { stream = true } = {}) {
  return chatRoute.POST(
    new Request("http://localhost/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(stream ? { Accept: "text/event-stream" } : {}) },
      body: JSON.stringify(body),
    }),
  );
}

async function readEvents(response) {
  const events = [];
  const parser = createSseParser((event) => events.push(event));
  parser.push(await response.text());
  parser.flush();
  return events;
}

const rpcNames = (calls) => calls.filter((call) => call.kind === "rpc").map((call) => call.name);
const inserts = (calls, table) =>
  calls.filter((call) => call.table === table).flatMap((call) => call.ops.filter(([op]) => op === "insert").map(([, row]) => row));
const logs = (calls) => inserts(calls, "ai_logs");

test.beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  globalThis.__sentry = [];
});

test("chat: oturum yoksa 401, boş mesaj 400; kota ve sağlayıcıya gidilmez", async () => {
  let calls = chatSupabase({ user: null });
  let requests = claude({ deltas: ["Selam"] });
  let response = await post({ message: "Merhaba" });
  assert.equal(response.status, 401);
  assert.deepEqual(rpcNames(calls), []);
  assert.equal(requests.length, 0);

  calls = chatSupabase();
  requests = claude({ deltas: ["Selam"] });
  response = await post({ message: "   " });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "Mesaj boş olamaz." });
  assert.deepEqual(rpcNames(calls), []);
  assert.equal(requests.length, 0);
});

test("chat: akış start → delta → done sırasıyla gelir; mesajlar ve log bir kez yazılır, kota bir kez tüketilir", async () => {
  const calls = chatSupabase({ usage: allowedUsage(3, 5) });
  const requests = claude({ deltas: ["Önce ", "raporu ", "bitir."] });
  const response = await post({ message: "Bugün ne yapayım?", threadId: THREAD_ID });

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/event-stream/);
  const events = await readEvents(response);

  assert.deepEqual(events.map((event) => event.event), ["start", "delta", "delta", "delta", "done"]);
  const [start] = events;
  assert.equal(start.data.threadId, THREAD_ID);
  assert.equal(start.data.thread.title, "ne yapayım");
  assert.equal(start.data.usage.limit, 5);
  assert.equal(start.data.usage.used, 3);
  assert.equal(start.data.usage.remaining, 2);
  assert.ok(Date.parse(start.data.usage.resetsAt) > Date.now());
  assert.equal(events.filter((event) => event.event === "delta").map((event) => event.data.text).join(""), "Önce raporu bitir.");
  const done = events.at(-1).data;
  assert.equal(done.reply, "Önce raporu bitir.");
  assert.equal(done.messageId, "assistant-row-1");

  assert.deepEqual(rpcNames(calls), ["consume_ai_daily_usage"]);
  const messages = inserts(calls, "ai_messages");
  assert.deepEqual(messages.map((row) => row.role), ["user", "assistant"]);
  assert.equal(messages[1].content, "Önce raporu bitir.");
  assert.equal(messages[1].metadata.regenerated, undefined);
  const [log] = logs(calls);
  assert.equal(log.route_type, "normal_chat");
  assert.equal(log.success, true);
  assert.equal(log.message_id, "assistant-row-1");
  assert.equal(log.total_tokens, 120);
  // Thinking istemciye gitmez; istek akışla gider ve geçmiş kırpma sözleşmesi korunur.
  assert.equal(requests.length, 1);
  assert.equal(requests[0].max_tokens, 16000);
});

test("chat: Accept SSE değilse eski JSON sözleşmesi; cevap ve kalan hak döner", async () => {
  const calls = chatSupabase();
  claude({ deltas: ["Selam!"] });
  const response = await post({ message: "Selam" }, { stream: false });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.reply, "Selam!");
  assert.equal(body.usage.remaining, 4);
  assert.equal(body.threadId, "22222222-2222-4222-8222-222222222222");
  assert.equal(inserts(calls, "ai_messages").length, 2);
});

test("chat: günlük limit doluysa 429 + kalan hak 0; mesaj kaydedilmez, sağlayıcı çağrılmaz", async () => {
  const calls = chatSupabase({ usage: deniedUsage });
  const requests = claude({ deltas: ["x"] });
  const response = await post({ message: "Bugün ne yapayım?", threadId: THREAD_ID });

  assert.equal(response.status, 429);
  const body = await response.json();
  assert.equal(body.usage.remaining, 0);
  assert.equal(body.usage.limit, 5);
  assert.equal(requests.length, 0);
  assert.equal(inserts(calls, "ai_messages").length, 0);
  assert.equal(logs(calls)[0].error_type, "ai_daily_limit_reached");
});

test("chat: sağlayıcıya bağlanılamazsa akışta start → error 502, JSON'da 502 + sohbet; kullanıcı mesajı kayıtlı kalır", async () => {
  let calls = chatSupabase();
  claude({ connectError: new Anthropic.APIConnectionError({ message: "down" }) });
  const events = await readEvents(await post({ message: "Bugün ne yapayım?", threadId: THREAD_ID }));

  // Akış kullanıcı mesajı kaydedilir kaydedilmez açılır: istemci isteğin kabul edildiğini hemen öğrenir.
  assert.deepEqual(events.map((event) => event.event), ["start", "error"]);
  assert.deepEqual(events[1].data, { error: "Lumi'den cevap alınamadı. Biraz sonra tekrar dene.", status: 502 });
  assert.deepEqual(inserts(calls, "ai_messages").map((row) => row.role), ["user"]);
  const [log] = logs(calls);
  assert.equal(log.route_type, "provider_error");
  assert.equal(log.error_type, "provider_fetch_failed");
  assert.deepEqual(globalThis.__sentry, ["provider_fetch_failed"]);

  calls = chatSupabase();
  claude({ connectError: new Anthropic.APIConnectionError({ message: "down" }) });
  const response = await post({ message: "Bugün ne yapayım?", threadId: THREAD_ID }, { stream: false });
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.error, "Lumi'den cevap alınamadı. Biraz sonra tekrar dene.");
  // Sohbet açıldıktan sonraki hata sohbeti de taşır ("Tekrar dene" aynı sohbete gider).
  assert.equal(body.threadId, THREAD_ID);
  assert.equal(body.thread.id, THREAD_ID);
});

test("chat: API anahtarı yoksa akışta error 500 olayı, JSON'da 500; sağlayıcı çağrılmaz", async () => {
  delete process.env.ANTHROPIC_API_KEY;
  let calls = chatSupabase();
  let requests = claude({ deltas: ["x"] });
  const events = await readEvents(await post({ message: "Soru", threadId: THREAD_ID }));
  assert.deepEqual(events.map((event) => event.event), ["start", "error"]);
  assert.equal(events[1].data.status, 500);
  assert.equal(requests.length, 0);
  assert.equal(logs(calls)[0].error_type, "missing_provider_config");

  calls = chatSupabase();
  requests = claude({ deltas: ["x"] });
  const response = await post({ message: "Soru", threadId: THREAD_ID }, { stream: false });
  assert.equal(response.status, 500);
  assert.equal(requests.length, 0);
});

test("chat: yeni sohbette limit doluysa sohbet kaydı açılmadan 429 döner", async () => {
  const calls = chatSupabase({ usage: deniedUsage });
  const requests = claude({ deltas: ["x"] });
  const response = await post({ message: "Merhaba" });

  assert.equal(response.status, 429);
  assert.equal(inserts(calls, "ai_threads").length, 0);
  assert.equal(inserts(calls, "ai_messages").length, 0);
  assert.equal(requests.length, 0);
});

test("chat: akış ortasında hata ve sonda red error olayıyla biter; asistan cevabı kaydedilmez", async () => {
  let calls = chatSupabase();
  claude({ deltas: ["Yarım"], streamError: new Anthropic.APIConnectionError({ message: "reset" }) });
  let events = await readEvents(await post({ message: "Soru", threadId: THREAD_ID }));
  assert.deepEqual(events.map((event) => event.event), ["start", "delta", "error"]);
  assert.deepEqual(events.at(-1).data, { error: "Lumi'den cevap alınamadı. Biraz sonra tekrar dene.", status: 502 });
  assert.deepEqual(inserts(calls, "ai_messages").map((row) => row.role), ["user"]);
  assert.equal(logs(calls)[0].route_type, "provider_error");

  calls = chatSupabase();
  claude({
    deltas: ["Kısmi"],
    message: claudeMessage("Kısmi", { stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber" } }),
  });
  events = await readEvents(await post({ message: "Soru", threadId: THREAD_ID }));
  assert.equal(events.at(-1).event, "error");
  assert.equal(events.at(-1).data.status, 422);
  assert.equal(events.at(-1).data.error.includes("cyber"), false);
  assert.deepEqual(inserts(calls, "ai_messages").map((row) => row.role), ["user"]);
  assert.equal(logs(calls)[0].error_type, "provider_refusal");
});

test("chat: asistan cevabı kaydedilemezse error 500 olayı ve validation_error logu", async () => {
  const calls = chatSupabase({ assistantInsertError: { message: "boom" } });
  claude({ deltas: ["Cevap"] });
  const events = await readEvents(await post({ message: "Soru", threadId: THREAD_ID }));

  assert.deepEqual(events.at(-1), { event: "error", data: { error: "Lumi'nin cevabı kaydedilemedi. Tekrar dene.", status: 500 } });
  assert.equal(logs(calls)[0].error_type, "assistant_message_insert_failed");
});

test("chat: istemci akıştan ayrılsa da cevap tamamlanır ve kaydedilir", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const calls = chatSupabase();
  claude({ deltas: ["Uzun ", "cevap"], gate });
  const response = await post({ message: "Soru", threadId: THREAD_ID });
  const reader = response.body.getReader();
  await reader.read(); // start olayı
  await reader.cancel();
  release();

  for (let attempt = 0; attempt < 50 && logs(calls).length === 0; attempt += 1) await tick();

  assert.deepEqual(inserts(calls, "ai_messages").map((row) => row.role), ["user", "assistant"]);
  assert.equal(inserts(calls, "ai_messages")[1].content, "Uzun cevap");
  assert.equal(logs(calls)[0].route_type, "normal_chat");
});

test("chat: 'Tekrar dene' kayıtlı ama cevapsız mesajı yeniden kaydetmez; son satır farklıysa yeni mesaj yazar", async () => {
  const unanswered = [
    { role: "user", content: "Planımı yap", created_at: "2026-11-02T08:05:00.000Z" },
    { role: "assistant", content: "Önceki cevap", created_at: "2026-11-02T08:01:00.000Z" },
    { role: "user", content: "İlk soru", created_at: "2026-11-02T08:00:00.000Z" },
  ];
  let calls = chatSupabase({ history: unanswered });
  let requests = claude({ deltas: ["Tamam"] });
  let events = await readEvents(await post({ message: "Planımı yap", threadId: THREAD_ID, mode: "retry" }));
  assert.equal(events.at(-1).event, "done");
  assert.deepEqual(inserts(calls, "ai_messages").map((row) => row.role), ["assistant"]);
  assert.deepEqual(rpcNames(calls), ["consume_ai_daily_usage"]);
  // Cevaplanan mesaj geçmişte iki kez yer almaz.
  const sentText = JSON.stringify(requests[0].messages);
  assert.equal(sentText.split("Planımı yap").length - 1, 1);

  calls = chatSupabase({ history: unanswered.slice(1) });
  requests = claude({ deltas: ["Tamam"] });
  events = await readEvents(await post({ message: "Planımı yap", threadId: THREAD_ID, mode: "retry" }));
  assert.equal(events.at(-1).event, "done");
  assert.deepEqual(inserts(calls, "ai_messages").map((row) => row.role), ["user", "assistant"]);
});

test("chat: 'Tekrar dene' cevabı bu arada kaydedilmiş mesajda kayıtlı cevabı döner; kota ve sağlayıcıya gidilmez", async () => {
  const answered = [
    { id: "a-1", role: "assistant", content: "Kaydedilmiş cevap", created_at: "2026-11-02T08:06:00.000Z" },
    { id: "u-1", role: "user", content: "Planımı yap", created_at: "2026-11-02T08:05:00.000Z" },
  ];
  const calls = chatSupabase({ history: answered });
  const requests = claude({ deltas: ["Yeni"] });
  const response = await post({ message: "Planımı yap", threadId: THREAD_ID, mode: "retry" });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.reply, "Kaydedilmiş cevap");
  assert.equal(body.messageId, "a-1");
  assert.equal(body.alreadyAnswered, true);
  assert.deepEqual(rpcNames(calls), []);
  assert.equal(inserts(calls, "ai_messages").length, 0);
  assert.equal(requests.length, 0);
});

test("chat: 'Yeniden yanıtla' son kullanıcı mesajını mesaj yazmadan yeniden yanıtlar; eski cevap modele gitmez", async () => {
  const history = [
    { role: "assistant", content: "ESKI_CEVAP", created_at: "2026-11-02T08:06:00.000Z" },
    { role: "user", content: "Planımı yap", created_at: "2026-11-02T08:05:00.000Z" },
    { role: "assistant", content: "Önceki cevap", created_at: "2026-11-02T08:01:00.000Z" },
    { role: "user", content: "İlk soru", created_at: "2026-11-02T08:00:00.000Z" },
  ];
  const calls = chatSupabase({ history });
  const requests = claude({ deltas: ["Yeni cevap"] });
  const events = await readEvents(await post({ threadId: THREAD_ID, mode: "regenerate", message: "Planımı yap" }));

  assert.equal(events.at(-1).event, "done");
  assert.equal(events.at(-1).data.reply, "Yeni cevap");
  const messages = inserts(calls, "ai_messages");
  assert.deepEqual(messages.map((row) => row.role), ["assistant"]);
  assert.equal(messages[0].metadata.regenerated, true);
  assert.deepEqual(rpcNames(calls), ["consume_ai_daily_usage"]);
  const sentText = JSON.stringify(requests[0].messages);
  assert.equal(sentText.includes("ESKI_CEVAP"), false);
  assert.equal(sentText.includes("Önceki cevap"), true);
  assert.match(sentText, /LATEST_USER_MESSAGE:\\nPlanımı yap/);
});

test("chat: 'Yeniden yanıtla' sohbetsiz 400, değişmiş sohbette 409, bellek komutunda 400; kota tüketilmez", async () => {
  let calls = chatSupabase();
  let response = await post({ mode: "regenerate" });
  assert.equal(response.status, 400);

  const history = [{ role: "user", content: "Bunu hatırla: kısa cevap seviyorum", created_at: "2026-11-02T08:05:00.000Z" }];
  calls = chatSupabase({ history });
  response = await post({ threadId: THREAD_ID, mode: "regenerate", message: "Başka bir mesaj" });
  assert.equal(response.status, 409);
  assert.deepEqual(rpcNames(calls), []);

  calls = chatSupabase({ history });
  response = await post({ threadId: THREAD_ID, mode: "regenerate" });
  assert.equal(response.status, 400);
  assert.deepEqual(rpcNames(calls), []);
});

test("chat: bellek komutu sağlayıcıya gitmez, kota tüketmez ve JSON döner", async () => {
  const calls = chatSupabase();
  const requests = claude({ deltas: ["x"] });
  const response = await post({ message: "Bunu hatırla: kısa cevapları seviyorum", threadId: THREAD_ID });

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /application\/json/);
  const body = await response.json();
  assert.equal(body.memoryReply, true);
  assert.equal(typeof body.reply, "string");
  assert.equal(requests.length, 0);
  assert.equal(rpcNames(calls).includes("consume_ai_daily_usage"), false);
});

test("chat: silinmiş sohbete yazmak 404 döner ve sağlayıcıya gidilmez", async () => {
  chatSupabase({ thread: null });
  const requests = claude({ deltas: ["x"] });
  const response = await post({ message: "Soru", threadId: THREAD_ID });

  assert.equal(response.status, 404);
  assert.equal(requests.length, 0);
});

test("chat GET: yeniden yanıtlanan eski cevap gizlenir, bellek cevabı işaretlenir", async () => {
  fakeSupabase({
    user: USER,
    tables: {
      ai_threads: (chain) => ({ data: chain.ops.some(([op]) => op === "maybeSingle") ? THREAD_ROW : [THREAD_ROW], error: null }),
      ai_messages: () => ({
        data: [
          { id: "m1", role: "user", content: "Bunu hatırla: kısa cevap", created_at: "1", metadata: {} },
          { id: "m2", role: "assistant", content: "Bunu hatırlayacağım.", created_at: "2", metadata: { memoryCommandStatus: "completed" } },
          { id: "m3", role: "user", content: "Plan", created_at: "3", metadata: {} },
          { id: "m4", role: "assistant", content: "Eski", created_at: "4", metadata: {} },
          { id: "m5", role: "assistant", content: "Yeni", created_at: "5", metadata: { regenerated: true } },
        ],
        error: null,
      }),
    },
  });
  const response = await chatRoute.GET(new Request(`http://localhost/api/ai/chat?threadId=${THREAD_ID}`));
  const body = await response.json();

  assert.deepEqual(body.messages.map((message) => message.id), ["m1", "m2", "m3", "m5"]);
  assert.equal(body.messages[1].memoryReply, true);
  assert.equal(body.messages[3].memoryReply, undefined);
});

test("threads: yeniden adlandırma ve silme sahiplik filtresiyle çalışır; geçersiz girdi 400, bulunamayan 404", async () => {
  let calls = fakeSupabase({
    user: USER,
    tables: { ai_threads: () => ({ data: { ...THREAD_ROW, title: "Haftalık plan" }, error: null }) },
  });
  let response = await threadsRoute.PATCH(
    new Request("http://localhost/api/ai/chat/threads", {
      method: "PATCH",
      body: JSON.stringify({ threadId: THREAD_ID, title: "  Haftalık\n plan  " }),
    }),
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).thread.title, "Haftalık plan");
  const update = calls.find((call) => call.table === "ai_threads");
  assert.deepEqual(update.ops.find(([op]) => op === "update"), ["update", { title: "Haftalık plan" }]);
  assert.deepEqual(
    update.ops.filter(([op]) => op === "eq"),
    [
      ["eq", "user_id", USER.id],
      ["eq", "id", THREAD_ID],
    ],
  );

  fakeSupabase({ user: USER });
  response = await threadsRoute.PATCH(
    new Request("http://localhost/api/ai/chat/threads", { method: "PATCH", body: JSON.stringify({ threadId: THREAD_ID, title: "  " }) }),
  );
  assert.equal(response.status, 400);

  fakeSupabase({ user: USER, tables: { ai_threads: () => ({ data: null, error: null }) } });
  response = await threadsRoute.PATCH(
    new Request("http://localhost/api/ai/chat/threads", { method: "PATCH", body: JSON.stringify({ threadId: THREAD_ID, title: "Ad" }) }),
  );
  assert.equal(response.status, 404);

  calls = fakeSupabase({ user: USER, tables: { ai_threads: () => ({ data: [{ id: THREAD_ID }], error: null }) } });
  response = await threadsRoute.DELETE(new Request(`http://localhost/api/ai/chat/threads?threadId=${THREAD_ID}`, { method: "DELETE" }));
  assert.equal(response.status, 200);
  const deletion = calls.find((call) => call.table === "ai_threads");
  assert.ok(deletion.ops.some(([op]) => op === "delete"));
  assert.ok(deletion.ops.some(([op, column, value]) => op === "eq" && column === "user_id" && value === USER.id));

  fakeSupabase({ user: USER, tables: { ai_threads: () => ({ data: [], error: null }) } });
  response = await threadsRoute.DELETE(new Request(`http://localhost/api/ai/chat/threads?threadId=${THREAD_ID}`, { method: "DELETE" }));
  assert.equal(response.status, 404);

  fakeSupabase({ user: null });
  response = await threadsRoute.DELETE(new Request(`http://localhost/api/ai/chat/threads?threadId=${THREAD_ID}`, { method: "DELETE" }));
  assert.equal(response.status, 401);
});

test("usage: kotayı tüketmeden okur; RPC yoksa tahmin üretmeden 500 döner", async () => {
  let calls = fakeSupabase({
    user: USER,
    rpc: { get_ai_usage: () => ({ data: { role: "tester", limit: 20, requestCount: 7 }, error: null }) },
  });
  let response = await usageRoute.GET();
  assert.equal(response.status, 200);
  const { usage } = await response.json();
  assert.deepEqual({ limit: usage.limit, used: usage.used, remaining: usage.remaining }, { limit: 20, used: 7, remaining: 13 });
  assert.equal(usage.role, undefined);
  assert.deepEqual(rpcNames(calls), ["get_ai_usage"]);

  fakeSupabase({ user: USER, rpc: { get_ai_usage: () => ({ data: null, error: { code: "PGRST202", message: "not found" } }) } });
  response = await usageRoute.GET();
  assert.equal(response.status, 500);

  fakeSupabase({ user: null });
  response = await usageRoute.GET();
  assert.equal(response.status, 401);
});

test("chat GET: işaretsiz art arda cevaplar gizlenmez; cevapsız son mesajın başarısız logu replyFailure döner", async () => {
  fakeSupabase({
    user: USER,
    tables: {
      ai_threads: (chain) => ({ data: chain.ops.some(([op]) => op === "maybeSingle") ? THREAD_ROW : [THREAD_ROW], error: null }),
      ai_messages: () => ({
        data: [
          { id: "m1", role: "user", content: "Soru 1", created_at: "2026-11-02T08:00:00.000Z", metadata: {} },
          { id: "m2", role: "user", content: "Soru 2", created_at: "2026-11-02T08:01:00.000Z", metadata: {} },
          { id: "m3", role: "assistant", content: "Cevap 1", created_at: "2026-11-02T08:02:00.000Z", metadata: {} },
          { id: "m4", role: "assistant", content: "Cevap 2", created_at: "2026-11-02T08:03:00.000Z", metadata: {} },
          { id: "m5", role: "user", content: "Soru 3", created_at: "2026-11-02T08:04:00.000Z", metadata: {} },
        ],
        error: null,
      }),
      ai_logs: (chain) => {
        assert.deepEqual(chain.ops.find(([op]) => op === "gte"), ["gte", "created_at", "2026-11-02T08:04:00.000Z"]);
        return { data: [{ success: false, error_type: "provider_refusal", created_at: "2026-11-02T08:04:05.000Z" }], error: null };
      },
    },
  });
  const response = await chatRoute.GET(new Request(`http://localhost/api/ai/chat?threadId=${THREAD_ID}`));
  const body = await response.json();

  assert.deepEqual(body.messages.map((message) => message.id), ["m1", "m2", "m3", "m4", "m5"]);
  assert.deepEqual(body.replyFailure, { retryable: false });
});

test("chat: maxDuration akış ve after() için 300 sn (Vercel Fluid üst sınırı)", () => {
  assert.equal(chatRoute.maxDuration, 300);
});

test("chat: durdurulan cevap sunucuda sürerken 'Tekrar dene' 409 reply_in_progress döner; kota, mesaj ve sağlayıcıya gidilmez", async () => {
  const history = [{ id: "u-1", role: "user", content: "Planımı yap", created_at: recent() }];
  const calls = chatSupabase({ history });
  const requests = claude({ deltas: ["x"] });
  const response = await post({ message: "Planımı yap", threadId: THREAD_ID, mode: "retry" });

  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.code, "reply_in_progress");
  assert.equal(body.threadId, THREAD_ID);
  assert.equal(body.thread.id, THREAD_ID);
  assert.deepEqual(rpcNames(calls), []);
  assert.equal(inserts(calls, "ai_messages").length, 0);
  assert.equal(requests.length, 0);
  // Cevapsız mesajdan sonraki loglar okunur (başarısız log yoksa cevap hâlâ üretiliyordur).
  const logRead = calls.find((call) => call.table === "ai_logs" && !call.ops.some(([op]) => op === "insert"));
  assert.deepEqual(logRead.ops.find(([op]) => op === "gte"), ["gte", "created_at", history[0].created_at]);
});

test("chat: önceki cevap sürerken yeni mesaj ve bellek komutu da 409 alır; sıra bozulmaz", async () => {
  const history = [{ id: "u-1", role: "user", content: "Planımı yap", created_at: recent() }];

  for (const message of ["Başka bir soru", "Bunu hatırla: kısa cevap seviyorum"]) {
    const calls = chatSupabase({ history });
    const requests = claude({ deltas: ["x"] });
    const response = await post({ message, threadId: THREAD_ID });
    assert.equal(response.status, 409, message);
    assert.equal((await response.json()).code, "reply_in_progress");
    assert.equal(inserts(calls, "ai_messages").length, 0);
    assert.equal(calls.some((call) => call.table === "user_memories"), false);
    assert.equal(requests.length, 0);
  }
});

test("chat: cevapsız yeni mesajın cevabı başarısız loglandıysa ya da mesaj eskiyse 'Tekrar dene' cevap üretir", async () => {
  let calls = chatSupabase({
    history: [{ id: "u-1", role: "user", content: "Planımı yap", created_at: recent() }],
    replyLogs: [{ success: false, error_type: "provider_fetch_failed", created_at: recent(2) }],
  });
  claude({ deltas: ["Tamam"] });
  let events = await readEvents(await post({ message: "Planımı yap", threadId: THREAD_ID, mode: "retry" }));
  assert.equal(events.at(-1).event, "done");
  assert.deepEqual(inserts(calls, "ai_messages").map((row) => row.role), ["assistant"]);

  calls = chatSupabase({ history: [{ id: "u-1", role: "user", content: "Planımı yap", created_at: recent(200) }] });
  claude({ deltas: ["Tamam"] });
  events = await readEvents(await post({ message: "Planımı yap", threadId: THREAD_ID, mode: "retry" }));
  assert.equal(events.at(-1).event, "done");
  assert.deepEqual(inserts(calls, "ai_messages").map((row) => row.role), ["assistant"]);
});

test("chat: durdurulan cevap sürerken 'Yeniden yanıtla' 409 döner; kota tüketilmez", async () => {
  const calls = chatSupabase({
    history: [
      { id: "u-2", role: "user", content: "Planımı yap", created_at: recent() },
      { id: "a-1", role: "assistant", content: "Önceki", created_at: "2026-01-01T08:01:00.000Z" },
      { id: "u-1", role: "user", content: "İlk", created_at: "2026-01-01T08:00:00.000Z" },
    ],
  });
  const requests = claude({ deltas: ["x"] });
  const response = await post({ threadId: THREAD_ID, mode: "regenerate", message: "Planımı yap" });

  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "reply_in_progress");
  assert.deepEqual(rpcNames(calls), []);
  assert.equal(requests.length, 0);
});

test("chat: yeni sohbette geçmiş okunamazsa 500 açılan sohbeti taşır ('Tekrar dene' ikinci sohbet açmaz)", async () => {
  const calls = chatSupabase({ historyError: { message: "boom" } });
  claude({ deltas: ["x"] });
  const response = await post({ message: "Merhaba" });

  assert.equal(response.status, 500);
  const body = await response.json();
  assert.equal(body.threadId, "22222222-2222-4222-8222-222222222222");
  assert.equal(body.thread.id, "22222222-2222-4222-8222-222222222222");
  assert.equal(logs(calls)[0].error_type, "history_read_failed");
});

test("chat: bellek komutunda 'Tekrar dene' kayıtlı cevabı döner, komut yeniden çalışmaz; cevapsızsa mesaj yeniden yazılmaz", async () => {
  const command = "Bunu hatırla: kısa cevap seviyorum";
  let calls = chatSupabase({
    history: [
      {
        id: "a-1",
        role: "assistant",
        content: "Bunu hatırlayacağım.",
        created_at: "2026-01-01T08:01:00.000Z",
        metadata: {
          memoryCommandStatus: "completed",
          memoryAction: { routeType: "memory_remember", status: "completed", content: "kısa cevap seviyorum" },
        },
      },
      { id: "u-1", role: "user", content: command, created_at: "2026-01-01T08:00:00.000Z" },
    ],
  });
  let response = await post({ message: command, threadId: THREAD_ID, mode: "retry" });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.alreadyAnswered, true);
  assert.equal(body.memoryReply, true);
  assert.equal(body.memoryAction.content, "kısa cevap seviyorum");
  assert.equal(inserts(calls, "ai_messages").length, 0);
  assert.equal(calls.some((call) => call.table === "user_memories"), false);

  // Bellek cevabı kaydedilemeden kalmışsa (başarısız log): kullanıcı mesajı yeniden yazılmaz, yalnız komut yanıtlanır.
  calls = chatSupabase({
    history: [{ id: "u-1", role: "user", content: command, created_at: recent() }],
    replyLogs: [{ success: false, error_type: "memory_assistant_message_insert_failed", created_at: recent(1) }],
  });
  response = await post({ message: command, threadId: THREAD_ID, mode: "retry" });
  assert.equal(response.status, 200);
  assert.deepEqual(inserts(calls, "ai_messages").map((row) => row.role), ["assistant"]);
  assert.equal(rpcNames(calls).includes("consume_ai_daily_usage"), false);
});
