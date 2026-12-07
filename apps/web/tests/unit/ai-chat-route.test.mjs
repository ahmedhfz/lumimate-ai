import assert from "node:assert/strict";
import test from "node:test";
import { createToolCallsDb } from "./helpers/ai-tools-fakes.mjs";
import { createMemoryDb, fakeMemoryModel, op } from "./helpers/memory-fakes.mjs";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// Lumi sohbet route'ları gerçek haliyle çalışır; Supabase, Sentry, bağlam üreticileri ve Anthropic istemcisi sahtedir
// (ağa, veritabanına ve sağlayıcıya gidilmez). Sözleşme doğrulanır: kota ne zaman tüketilir, mesajlar ne zaman kaydedilir,
// ne loglanır, akış (SSE) hangi olayları hangi sırayla verir, hata kodları ve "Tekrar dene" / "Yeniden yanıtla" kipleri.
// Araç defteri testte değiştirilebilir (`globalThis.__toolRegistry`); verilmezse boştur (bugünkü araçsız davranış).
// Bellek revizyon modeli (`memoryModelProvider`) her testte kapalıdır (null); bellek testleri sahte modeli kendisi verir.
registerRouteHooks({
  "@/lib/supabase/server": SUPABASE_SERVER_STUB,
  "@sentry/nextjs": `export function withScope(fn) { fn({ setTag() {}, setContext() {} }); }
    export function captureException(error) { (globalThis.__sentry ??= []).push(error.message); }`,
  "@/lib/ai/today-assistant": `export * from "__real__";
    export function createClaudeClient() { return globalThis.__claude; }`,
  "@/lib/ai/context-builder": `export async function buildUserAIContext(params) {
      globalThis.__contextParams = params;
      return { unavailableSections: [], contextMeta: { hasEnoughSignal: true } };
    }
    export async function buildActionLedger() { return globalThis.__actionLedger ?? null; }`,
  "@/lib/ai/tools/registry": `export * from "__real__";
    export const toolRegistry = {
      get tools() { return globalThis.__toolRegistry?.tools ?? []; },
      get(name) { return globalThis.__toolRegistry?.get(name); },
    };`,
});

// Model varsayılanı (Haiku 5.5) doğrulanır; ortamdan gelen değer testi etkilemesin.
delete process.env.ANTHROPIC_MODEL;

const chatRoute = await import("../../app/api/ai/chat/route.ts");
const threadsRoute = await import("../../app/api/ai/chat/threads/route.ts");
const usageRoute = await import("../../app/api/ai/usage/route.ts");
const { createSseParser } = await import("../../lib/ai/chat-sse.ts");
const { default: Anthropic } = await import("@anthropic-ai/sdk");
const { createToolRegistry } = await import("../../lib/ai/tools/registry.ts");
const { aliasFor, resolveRef } = await import("../../lib/ai/tools/refs.ts");
const { object, ref, string, uuid } = await import("../../lib/ai/tools/validate.ts");
const { resetWebSearchSuspension } = await import("../../lib/ai/web-search.ts");
const { TODAY_ASSISTANT_SYSTEM_INSTRUCTION, WEB_SEARCH_INSTRUCTION } = await import("../../lib/ai/today-assistant.ts");
const { memoryModelProvider } = await import("../../lib/ai/memory/model.ts");
const { MEMORY_TOOLS } = await import("../../lib/ai/tools/memory.ts");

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
 * `gate` verilirse parçalar o söz çözülene kadar bekler (istemci ayrılma testi için). `steps` verilirse her model isteği
 * sıradaki adımı oynatır (araç döngüsü); verilmezse tek adım.
 */
function claude(options = {}) {
  const steps = options.steps ?? [options];
  const requests = [];
  let index = 0;
  globalThis.__claude = {
    beta: {
      messages: {
        stream(params) {
          requests.push(structuredClone(params));
          const { deltas = [], message, connectError, streamError, gate, streamBlocks = [] } = steps[Math.min(index, steps.length - 1)];
          index += 1;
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
            // Akış olayları (ör. web araması başlarken `server_tool_use` bloğu): `content_block_start` olarak.
            for (const [position, content_block] of streamBlocks.entries()) {
              await tick();
              for (const listener of listeners.get("streamEvent") ?? []) listener({ type: "content_block_start", index: position, content_block });
            }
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

/** Sahte Supabase zincirini bellek içi `ai_tool_calls` sahtesinde (select/eq/order/limit/maybeSingle) yeniden oynatır. */
function replayOnStore(store, chain) {
  let builder = store.db.from(chain.table);
  for (const [op, ...args] of chain.ops) {
    if (op === "maybeSingle" || op === "single") return builder.maybeSingle();
    builder = builder[op](...args);
  }
  return builder;
}

const TOOL_RPCS = ["ai_record_tool_call", "ai_claim_tool_call", "ai_finish_tool_call", "ai_link_tool_calls"];

/**
 * ai_messages: insert'ler kaydedilir (kullanıcı ve asistan insert'i id döner); select'ler `history` (yeniden eskiye)
 * üzerinden filtrelenir: role=user + limit 1 (son kullanıcı mesajı), lt(created_at) (öncesi) ya da düz son N satır.
 * `store` verilirse ai_tool_calls RPC'leri ve okumaları bellek içi sahteye gider.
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
  store = null,
  memory = null,
  rpc = {},
} = {}) {
  // Bellek deposu verilirse belge/sürüm tabloları, bellek RPC'leri ve eylem kayıtları (aynı depo) ona gider.
  const toolStore = store ?? memory?.tools ?? null;
  const toolRpcs = toolStore ? Object.fromEntries(TOOL_RPCS.map((name) => [name, (args) => toolStore.db.rpc(name, args)])) : {};
  const memoryRpcs = memory
    ? Object.fromEntries(
        ["save_memory_document", "set_memory_enabled", "claim_memory_revision"].map((name) => [name, (args) => memory.db.rpc(name, args)]),
      )
    : {};
  const memoryTables = memory
    ? Object.fromEntries(
        ["user_memory_documents", "user_memory_revisions", "user_memories"].map((table) => [table, (chain) => replayOnStore(memory, chain)]),
      )
    : {};
  return fakeSupabase({
    user,
    rpc: { consume_ai_daily_usage: usage, ...toolRpcs, ...memoryRpcs, ...rpc },
    tables: {
      ...memoryTables,
      ai_threads: (chain) => {
        if (chain.ops.some(([op]) => op === "insert")) return { data: { ...THREAD_ROW, id: "22222222-2222-4222-8222-222222222222" }, error: null };
        return { data: thread, error: null };
      },
      ai_tool_calls: (chain) => (toolStore ? replayOnStore(toolStore, chain) : { data: [], error: null }),
      ai_messages: (chain) => {
        const insert = chain.ops.find(([op]) => op === "insert");
        if (insert) {
          if (insert[1].role === "assistant") {
            return assistantInsertError ? { data: null, error: assistantInsertError } : { data: { id: "assistant-row-1" }, error: null };
          }
          return { data: { id: "user-row-1" }, error: null };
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
      // Eski satır satır bellek (salt okunur): bellek deposu verilmediyse boş liste (belge yok, taşınacak kayıt yok).
      ...(memory ? {} : { user_memories: () => ({ data: memories, error: null }) }),
    },
  });
}

/** Şu andan `secondsAgo` önce (cevabı hâlâ üretiliyor olabilecek kadar yeni). */
const recent = (secondsAgo = 5) => new Date(Date.now() - secondsAgo * 1000).toISOString();

/** Uygulamanın kendi kökeninden gelen istek (tarayıcı fetch'i Origin gönderir); `origin: null` başlığı hiç göndermez. */
const ORIGIN = "http://localhost";

function post(body, { stream = true, origin = ORIGIN } = {}) {
  return chatRoute.POST(
    new Request("http://localhost/api/ai/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(stream ? { Accept: "text/event-stream" } : {}),
        ...(origin ? { Origin: origin } : {}),
      },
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
  // Web araması varsayılan kapalı; açan test kendisi açar. Önceki testin 400 sonrası geçici kapatması taşınmaz.
  delete process.env.AI_WEB_SEARCH_ENABLED;
  resetWebSearchSuspension();
  globalThis.__sentry = [];
  globalThis.__toolRegistry = undefined;
  globalThis.__actionLedger = undefined;
  // Bellek revizyonu gerçek sağlayıcıya gitmez: varsayılan "model yok" (açık komut deterministik yola düşer).
  memoryModelProvider.create = () => null;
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

test("chat POST: köken doğrulanamazsa 403 (başka site, Origin yok, 'null'); kota, kayıt ve sağlayıcıya gidilmez", async () => {
  for (const origin of ["https://evil.example", "http://localhost:3000", null, "null"]) {
    for (const body of [
      { message: "Su iç diye görev ekle", threadId: THREAD_ID },
      { message: "Yeni sohbet" },
      { message: "Bunu hatırla: kısa cevap seviyorum", threadId: THREAD_ID },
      { message: "Planımı yap", threadId: THREAD_ID, mode: "retry" },
      { threadId: THREAD_ID, mode: "regenerate" },
    ]) {
      const calls = chatSupabase({ history: [{ id: "u-1", role: "user", content: "Planımı yap", created_at: "2026-11-02T08:05:00.000Z" }] });
      const requests = claude({ deltas: ["x"] });
      const response = await post(body, { origin });
      const label = `${origin} ${JSON.stringify(body)}`;

      assert.equal(response.status, 403, label);
      assert.deepEqual(await response.json(), { error: "İstek kaynağı doğrulanamadı." }, label);
      assert.equal(response.headers.get("cache-control"), "no-store", label);
      // Oturum okunur (401 önce gelir); başka hiçbir tabloya, RPC'ye (kota dahil) ve sağlayıcıya gidilmez.
      assert.deepEqual(calls, [], label);
      assert.equal(requests.length, 0, label);
    }
  }

  // Oturum denetimi önce gelir (/api/ai/actions ile aynı sıra): oturumsuz başka site isteği 401 alır.
  chatSupabase({ user: null });
  assert.equal((await post({ message: "Merhaba" }, { origin: "https://evil.example" })).status, 401);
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
  // Varsayılan model Haiku 5.5: sunucu tarafı fallback yok, alanları gönderilmez. Defter boşken araç da gitmez.
  assert.equal(requests[0].model, "claude-haiku-5-5");
  for (const key of ["betas", "fallbacks", "tools", "tool_choice"]) assert.equal(key in requests[0], false, key);
  assert.equal(done.actions, undefined);
  assert.equal(done.changed, undefined);
  assert.equal(log.prompt_version, "today-assistant-v6");
  assert.equal(log.iterations, 1);
  assert.equal(log.tool_calls, 0);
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

test("chat: bellek komutu sohbet modeline gitmez, kota tüketmez; revizyondan geçer ve 'Bellek güncellendi' kartıyla JSON döner", async () => {
  const memory = createMemoryDb();
  const revision = fakeMemoryModel([
    { ops: [op.add("İletişim", "Kısa cevaplar istiyor.", "kısa cevapları seviyorum")], summary: "Kısa cevap tercihin belleğe eklendi." },
  ]);
  memoryModelProvider.create = () => revision.client;
  const calls = chatSupabase({ memory });
  const requests = claude({ deltas: ["x"] });
  const response = await post({ message: "Bunu hatırla: kısa cevapları seviyorum", threadId: THREAD_ID });

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /application\/json/);
  const body = await response.json();
  assert.equal(body.memoryReply, true);
  assert.equal(body.reply, "Kısa cevap tercihin belleğe eklendi.");
  assert.deepEqual(body.changed, ["memory"]);
  assert.deepEqual(
    body.actions.map((action) => [action.title, action.status, action.domain, action.undoable]),
    [["Bellek güncellendi", "applied", "memory", true]],
  );
  assert.equal(requests.length, 0, "sohbet modeli çağrılmaz");
  assert.equal(revision.requests.length, 1, "yalnız revizyon modeli");
  assert.equal(rpcNames(calls).includes("consume_ai_daily_usage"), false);
  assert.equal(memory.content(), "## İletişim\n- Kısa cevaplar istiyor.");
  assert.equal(memory.state.revisions[0].source, "explicit_command");
  // Kart cevaba bağlanır (geçmişte yeniden çizilir); log komutun türüyle ve revizyon satırıyla yazılır.
  const [row] = memory.tools.rows.values();
  assert.equal(row.assistant_message_id, "assistant-row-1");
  assert.deepEqual(logs(calls).map((log) => log.route_type), ["memory_revision", "memory_remember"]);
  assert.equal(inserts(calls, "ai_messages")[1].metadata.memoryCommandStatus, "completed");
});

test("chat: harici içerik okunmuş sohbette sohbet modeli belleğe yazamaz ama açık 'Bunu hatırla' komutu çalışır", async () => {
  const taintedHistory = [
    { id: "a-1", role: "assistant", content: "Takvimde üç etkinlik var.", created_at: "2026-11-02T08:01:00.000Z", metadata: { untrustedContext: true } },
    { id: "u-0", role: "user", content: "Takvimime bak", created_at: "2026-11-02T08:00:00.000Z" },
  ];

  // 1) Sohbet modeli aracı çağırır: kirli tur, yazma yok.
  let memory = createMemoryDb({ document: { content: "", version: 0, enabled: true, legacy_migrated_at: "2026-11-01T00:00:00.000Z" } });
  let revision = fakeMemoryModel([{ ops: [op.add("Kişiler", "Annesi Ayşe.", "annem Ayşe")], summary: "" }]);
  memoryModelProvider.create = () => revision.client;
  globalThis.__toolRegistry = createToolRegistry(MEMORY_TOOLS);
  chatSupabase({ memory, history: taintedHistory });
  claude({ steps: [toolStep(block.toolUse("toolu_m", "update_memory", { changes: [{ action: "remember", note: "Annesi Ayşe." }] })), textStep("Yazamadım.")] });
  let events = await readEvents(await post({ message: "Annem Ayşe, bunu bil", threadId: THREAD_ID }));
  assert.equal(events.at(-1).event, "done");
  assert.equal(events.at(-1).data.actions, undefined, "kart açılmaz");
  assert.equal(revision.requests.length, 0);
  assert.equal(memory.content(), "");

  // 2) Aynı sohbette açık komut: kullanıcının kendi sözü, yazılır.
  memory = createMemoryDb({ document: { content: "", version: 0, enabled: true, legacy_migrated_at: "2026-11-01T00:00:00.000Z" } });
  revision = fakeMemoryModel([{ ops: [op.add("Kişiler", "Annesinin adı Ayşe.", "annemin adı Ayşe")], summary: "Annenin adı belleğe eklendi." }]);
  memoryModelProvider.create = () => revision.client;
  chatSupabase({ memory, history: taintedHistory });
  const requests = claude({ deltas: ["x"] });
  const response = await post({ message: "Bunu hatırla: annemin adı Ayşe", threadId: THREAD_ID });
  const body = await response.json();
  assert.equal(body.reply, "Annenin adı belleğe eklendi.");
  assert.equal(memory.content(), "## Kişiler\n- Annesinin adı Ayşe.");
  assert.equal(requests.length, 0);
});

test("chat: sohbet modeli update_memory çağırır; kart akışta gelir, değişen ekran 'memory'; revizyona yalnız kullanıcının metni gider", async () => {
  const memory = createMemoryDb({ document: { content: "## İletişim\n- Kısa cevap istiyor.", version: 1, enabled: true, legacy_migrated_at: "2026-11-01T00:00:00.000Z" } });
  const revision = fakeMemoryModel([{ ops: [op.add("Rutinler", "Her sabah 7'de koşuyor.", "her sabah 7'de koşarım")], summary: "Sabah koşun belleğe eklendi." }]);
  memoryModelProvider.create = () => revision.client;
  globalThis.__toolRegistry = createToolRegistry(MEMORY_TOOLS);
  chatSupabase({ memory });
  const requests = claude({
    steps: [
      toolStep(block.toolUse("toolu_m", "update_memory", { changes: [{ action: "remember", note: "Her sabah 7'de koşuyor." }] })),
      textStep("Not aldım."),
    ],
  });
  const events = await readEvents(await post({ message: "Bu arada her sabah 7'de koşarım.", threadId: THREAD_ID }));

  assert.deepEqual(events.map((event) => event.event), ["start", "tool_start", "action", "delta", "done"]);
  assert.deepEqual(events[1].data, { id: "toolu_m", label: "Belleği güncelliyor…" });
  assert.equal(events[2].data.action.title, "Bellek güncellendi");
  assert.deepEqual(events.at(-1).data.changed, ["memory"]);
  assert.match(memory.content(), /## Rutinler\n- Her sabah 7'de koşuyor\./);

  // Sohbet modeline: araç sunuldu (bellek açık), belge bağlam bloğunda TAMAMI, sistem talimatında değil.
  assert.equal(requests[0].tools.at(-1).name, "update_memory");
  const contextText = JSON.stringify(requests[0].messages);
  assert.match(contextText, /USER_MEMORY:\\n## İletişim\\n- Kısa cevap istiyor\./);
  assert.doesNotMatch(JSON.stringify(requests[0].system), /Kısa cevap istiyor/);
  // Revizyona asistan cevabı ya da bağlam gitmez; yalnız kullanıcının mesajı.
  const revisionInput = revision.requests[0].messages[0].content[0].text;
  assert.match(revisionInput, /USER_MESSAGES:\n\["Bu arada her sabah 7'de koşarım\."\]/);
  assert.doesNotMatch(revisionInput, /CURRENT_USER_CONTEXT|Not aldım/);
});

test("chat: bellek kapalıyken araç sunulmaz ve belge modele gitmez", async () => {
  const memory = createMemoryDb({ document: { content: "## Tercihler\n- Gizli tercih.", version: 1, enabled: false, legacy_migrated_at: "2026-11-01T00:00:00.000Z" } });
  globalThis.__toolRegistry = createToolRegistry(MEMORY_TOOLS);
  chatSupabase({ memory });
  const requests = claude({ deltas: ["Selam"] });
  await readEvents(await post({ message: "Selam", threadId: THREAD_ID }));
  assert.equal("tools" in requests[0], false);
  const contextText = JSON.stringify(requests[0].messages);
  assert.doesNotMatch(contextText, /Gizli tercih/);
  assert.match(contextText, /status: disabled/);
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

/** Sohbet listesi istekleri; `origin: null` Origin başlığı göndermez. */
function threadsRequest(method, { body, threadId = THREAD_ID, origin = ORIGIN } = {}) {
  const url = method === "DELETE" ? `http://localhost/api/ai/chat/threads?threadId=${threadId}` : "http://localhost/api/ai/chat/threads";
  return threadsRoute[method](
    new Request(url, {
      method,
      headers: origin ? { Origin: origin } : {},
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

test("threads POST/PATCH/DELETE: köken doğrulanamazsa 403 (başka site, Origin yok, 'null'); veritabanına gidilmez", async () => {
  for (const origin of ["https://evil.example", "http://localhost:3000", null, "null"]) {
    for (const [method, body] of [
      ["POST", { date: "2026-11-02" }],
      ["PATCH", { threadId: THREAD_ID, title: "Ad" }],
      ["DELETE", undefined],
    ]) {
      const calls = fakeSupabase({ user: USER, tables: { ai_threads: () => ({ data: [{ id: THREAD_ID }], error: null }) } });
      const response = await threadsRequest(method, { body, origin });
      const label = `${method} ${origin}`;

      assert.equal(response.status, 403, label);
      assert.deepEqual(await response.json(), { error: "İstek kaynağı doğrulanamadı." }, label);
      assert.equal(response.headers.get("cache-control"), "no-store", label);
      assert.deepEqual(calls, [], label);
    }
  }

  // Oturum denetimi önce gelir: oturumsuz başka site isteği 401 alır.
  fakeSupabase({ user: null });
  assert.equal((await threadsRequest("PATCH", { body: { threadId: THREAD_ID, title: "Ad" }, origin: "https://evil.example" })).status, 401);
});

test("threads POST: aynı kökenden eski davranış (boş sohbet açılır)", async () => {
  const calls = fakeSupabase({ user: USER, tables: { ai_threads: () => ({ data: THREAD_ROW, error: null }) } });
  const response = await threadsRequest("POST", { body: { date: "2026-11-02" } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).thread.id, THREAD_ID);
  const insert = calls.find((call) => call.table === "ai_threads" && call.ops.some(([op]) => op === "insert"));
  assert.equal(insert.ops.find(([op]) => op === "insert")[1].user_id, USER.id);
});

test("threads: yeniden adlandırma ve silme sahiplik filtresiyle çalışır; geçersiz girdi 400, bulunamayan 404", async () => {
  let calls = fakeSupabase({
    user: USER,
    tables: { ai_threads: () => ({ data: { ...THREAD_ROW, title: "Haftalık plan" }, error: null }) },
  });
  let response = await threadsRequest("PATCH", { body: { threadId: THREAD_ID, title: "  Haftalık\n plan  " } });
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
  response = await threadsRequest("PATCH", { body: { threadId: THREAD_ID, title: "  " } });
  assert.equal(response.status, 400);

  fakeSupabase({ user: USER, tables: { ai_threads: () => ({ data: null, error: null }) } });
  response = await threadsRequest("PATCH", { body: { threadId: THREAD_ID, title: "Ad" } });
  assert.equal(response.status, 404);

  calls = fakeSupabase({ user: USER, tables: { ai_threads: () => ({ data: [{ id: THREAD_ID }], error: null }) } });
  response = await threadsRequest("DELETE");
  assert.equal(response.status, 200);
  const deletion = calls.find((call) => call.table === "ai_threads");
  assert.ok(deletion.ops.some(([op]) => op === "delete"));
  assert.ok(deletion.ops.some(([op, column, value]) => op === "eq" && column === "user_id" && value === USER.id));

  fakeSupabase({ user: USER, tables: { ai_threads: () => ({ data: [], error: null }) } });
  response = await threadsRequest("DELETE");
  assert.equal(response.status, 404);

  fakeSupabase({ user: null });
  response = await threadsRequest("DELETE");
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

  // Araç döngüsü route süresinin tamamını kullanabilir: 200 sn önceki cevapsız mesaj da hâlâ yanıtlanıyor sayılır.
  chatSupabase({ history: [{ id: "u-1", role: "user", content: "Planımı yap", created_at: recent(200) }] });
  const stillRunning = await post({ message: "Planımı yap", threadId: THREAD_ID, mode: "retry" });
  assert.equal(stillRunning.status, 409);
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

  // Pencere maxDuration ile aynı (300 sn): daha eski cevapsız mesajın cevabı artık gelmeyecektir.
  calls = chatSupabase({ history: [{ id: "u-1", role: "user", content: "Planımı yap", created_at: recent(310) }] });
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

// =====================================================================================================================
// Araç döngüsü (sahte araçlar, bellek içi ai_tool_calls)
// =====================================================================================================================

const okResult = (value) => ({ ok: true, value });
const failResult = (code, message) => ({ ok: false, error: { code, message } });
const EXISTING_TASK_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

/** Sahte görev verisi ve ona yazan araçlar: liste (okuma), ekle (doğrudan, geri alınabilir), sil (onaylı), takvim (harici). */
function createToolWorld() {
  const tasks = new Map([[EXISTING_TASK_ID, { title: "Raporu bitir" }]]);
  const executed = [];
  let sequence = 0;
  const empty = object({});
  const titleInput = object({ title: string({ max: 120 }) });
  const taskRefInput = object({ task: ref("task") });
  const taskIdArgs = object({ taskId: uuid() });
  const base = (name, kind, extra) => ({ name, version: 1, description: `${name} test aracı`, domain: "tasks", effect: "internal", kind, ...extra });

  const registry = createToolRegistry([
    base("list_tasks", "read", {
      inputSchema: empty.schema,
      validate: (raw) => empty.parse(raw),
      run: async (_params, ctx) =>
        okResult([...tasks.entries()].map(([id, task]) => ({ id: aliasFor(ctx.turn.refs, "task", id), title: task.title }))),
    }),
    base("read_calendar", "read", {
      domain: "calendar",
      source: "external",
      inputSchema: empty.schema,
      validate: (raw) => empty.parse(raw),
      run: async () => okResult([{ title: "Toplantı" }]),
    }),
    base("add_task", "write", {
      risk: "direct",
      inputSchema: titleInput.schema,
      validate: (raw) => titleInput.parse(raw),
      prepare: async (params) =>
        okResult({ args: { title: params.title }, preview: { title: `Görev ekle: ${params.title}`, lines: [], warnings: [], undoable: true } }),
      parseArgs: (stored) => titleInput.parse(stored),
      execute: async (args, ctx) => {
        const id = `${String((sequence += 1)).padStart(8, "0")}-1111-4111-8111-111111111111`;
        tasks.set(id, { title: args.title });
        executed.push({ tool: "add_task", args });
        return okResult({ modelResult: { task: aliasFor(ctx.turn.refs, "task", id) }, undo: { taskId: id } });
      },
      undo: async (payload) => {
        tasks.delete(payload.taskId);
        return okResult(null);
      },
    }),
    base("delete_task", "write", {
      risk: "approval",
      undoable: false,
      inputSchema: taskRefInput.schema,
      validate: (raw) => taskRefInput.parse(raw),
      prepare: async (params, ctx) => {
        const id = resolveRef(ctx.turn.refs, "task", params.task);
        if (!id.ok) return id;
        const task = tasks.get(id.value);
        if (!task) return failResult("not_found", "Görev bulunamadı.");
        return okResult({ args: { taskId: id.value }, preview: { title: `Görevi sil: ${task.title}`, lines: [], warnings: [], undoable: false } });
      },
      parseArgs: (stored) => taskIdArgs.parse(stored),
      execute: async (args) => {
        executed.push({ tool: "delete_task", args });
        tasks.delete(args.taskId);
        return okResult({ modelResult: { deleted: true } });
      },
    }),
  ]);

  globalThis.__toolRegistry = registry;
  return { tasks, executed, registry, store: createToolCallsDb({ userId: USER.id, now: new Date() }) };
}

const block = {
  text: (value) => ({ type: "text", text: value, citations: null }),
  thinking: (signature) => ({ type: "thinking", thinking: "", signature }),
  toolUse: (id, name, input = {}) => ({ type: "tool_use", id, name, input }),
};

/** Araç isteyen adım (metin akmaz) ve metinle biten adım. */
const toolStep = (...uses) => ({ deltas: [], message: claudeMessage("", { stop_reason: "tool_use", content: [block.thinking("sig"), ...uses] }) });
const textStep = (value) => ({ deltas: [value], message: claudeMessage(value) });

/** Kayıtlı (uygulanmış) eylem: "Tekrar dene" / "Yeniden yanıtla" / geçmiş senaryoları için. */
async function seedAppliedAction(store, { userMessageId, assistantMessageId = null, title, fingerprint = "f".repeat(64) }) {
  const recorded = await store.db.rpc("ai_record_tool_call", {
    p_thread_id: THREAD_ID,
    p_user_message_id: userMessageId,
    p_provider_tool_use_id: "toolu_seed",
    p_tool_name: "add_task",
    p_tool_version: 1,
    p_risk: "direct",
    p_status: "running",
    p_fingerprint: fingerprint,
    p_args: { title },
    p_preview: { title: `Görev ekle: ${title}`, lines: [], warnings: [], undoable: true, domain: "tasks" },
    p_expires_at: null,
  });
  await store.db.rpc("ai_finish_tool_call", {
    p_id: recorded.data.id,
    p_status: "applied",
    p_result: { model: null, refs: [] },
    p_undo: { taskId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" },
    p_error_code: null,
    p_undo_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });
  if (assistantMessageId) {
    await store.db.rpc("ai_link_tool_calls", { p_user_message_id: userMessageId, p_assistant_message_id: assistantMessageId });
  }
  return recorded.data.id;
}

test("araç döngüsü akışta: start → tool_start → action → delta → done; kartlar ve değişen ekran done'da; eylem cevaba bağlanır", async () => {
  const world = createToolWorld();
  const calls = chatSupabase({ store: world.store });
  const requests = claude({ steps: [toolStep(block.toolUse("toolu_1", "add_task", { title: "Su iç" })), textStep("Ekledim: Su iç.")] });
  const events = await readEvents(await post({ message: "Su iç diye görev ekle", threadId: THREAD_ID }));

  assert.deepEqual(events.map((event) => event.event), ["start", "tool_start", "action", "delta", "done"]);
  assert.deepEqual(events[1].data, { id: "toolu_1", label: "Kaydediyor…" });
  assert.equal(events[2].data.action.status, "applied");
  assert.equal(events[2].data.action.title, "Görev ekle: Su iç");
  const done = events.at(-1).data;
  assert.equal(done.reply, "Ekledim: Su iç.");
  assert.equal(done.messageId, "assistant-row-1");
  assert.deepEqual(done.actions.map((action) => [action.title, action.status, action.undoable]), [["Görev ekle: Su iç", "applied", true]]);
  assert.deepEqual(done.changed, ["tasks"]);

  // Bir kullanıcı mesajı = bir hak; döngü adımları hak harcamaz. Yazma kayda bağlanır.
  assert.deepEqual(world.executed.map((item) => item.args.title), ["Su iç"]);
  assert.deepEqual(rpcNames(calls), ["consume_ai_daily_usage", "ai_record_tool_call", "ai_finish_tool_call", "ai_link_tool_calls"]);
  const [row] = world.store.rows.values();
  assert.equal(row.user_message_id, "user-row-1");
  assert.equal(row.assistant_message_id, "assistant-row-1");
  const messages = inserts(calls, "ai_messages");
  assert.deepEqual(messages.map((item) => item.role), ["user", "assistant"]);
  assert.equal(messages[1].content, "Ekledim: Su iç.");
  assert.equal(messages[1].metadata.toolActions, 1);
  assert.equal(messages[1].metadata.untrustedContext, undefined);

  // Google hesapları notu, takvim ve Google Görevler araçlarının tur okumasını kullanır (turda tek hesap okuması); env
  // yoksa özellik kapalı ve veritabanına gidilmez.
  for (const key of ["GOOGLE_CALENDAR_CLIENT_ID", "GOOGLE_CALENDAR_CLIENT_SECRET", "GOOGLE_CALENDAR_REDIRECT_URI", "INTEGRATION_TOKEN_KEY"]) {
    delete process.env[key];
  }
  assert.equal(globalThis.__contextParams.calendarStatus, undefined);
  assert.equal(typeof globalThis.__contextParams.googleAccounts, "function");
  assert.deepEqual(await globalThis.__contextParams.googleAccounts(), { status: "disabled" });
  assert.equal(rpcNames(calls).includes("list_google_calendar_accounts"), false);
  assert.equal(rpcNames(calls).includes("get_google_calendar_status"), false);

  // İki model isteği: araç listesi ikisinde de aynı; kullanım adımlar boyunca toplanır; log yalnız sayaç taşır.
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0].tools.map((tool) => tool.name), ["list_tasks", "read_calendar", "add_task", "delete_task"]);
  assert.equal(JSON.stringify(requests[1].tools), JSON.stringify(requests[0].tools));
  const [log] = logs(calls);
  assert.equal(log.route_type, "normal_chat");
  assert.equal(log.success, true);
  assert.equal(log.total_tokens, 240);
  assert.deepEqual([log.tool_calls, log.tool_writes, log.tool_failures, log.iterations], [1, 1, 0, 2]);
  const serializedLog = JSON.stringify(log);
  for (const raw of ["Su iç", "add_task", "Ekledim", "toolu_1"]) assert.equal(serializedLog.includes(raw), false, raw);
});

test("WhatsApp taslağı route'tan uçtan uca: numara yalnız kullanıcının kendi mesajlarından; URL, metin ve numara log'a girmez", async () => {
  const { WHATSAPP_TOOLS } = await import("../../lib/ai/tools/whatsapp.ts");
  globalThis.__toolRegistry = createToolRegistry(WHATSAPP_TOOLS);
  const store = createToolCallsDb({ userId: USER.id, now: new Date() });
  // Geçmiş (yeniden eskiye): kullanıcı Ahmet'in numarasını yazdı; asistan cevabında başka bir numara geçti (ör. takvimden).
  const history = [
    { id: "a-1", role: "assistant", content: "Takvimde 'Ara: +90 555 000 11 22' yazıyor.", created_at: "2026-11-02T08:01:00.000Z", metadata: {} },
    { id: "u-1", role: "user", content: "Ahmet'in numarası 0532 123 45 67", created_at: "2026-11-02T08:00:00.000Z", metadata: {} },
  ];
  const calls = chatSupabase({ store, history });
  const text = "Merhaba Ahmet, yarın 10'da geliyorum.";
  const requests = claude({
    steps: [
      toolStep(
        block.toolUse("toolu_1", "draft_whatsapp_message", { text, phone: "+90 532 123 45 67" }),
        block.toolUse("toolu_2", "draft_whatsapp_message", { text: "Toplantı notları", phone: "+90 555 000 11 22" }),
      ),
      textStep("Taslak hazır; WhatsApp'ta açıp gönderebilirsin."),
    ],
  });
  const events = await readEvents(await post({ message: "Ona yarın 10'da geliyorum diye yaz", threadId: THREAD_ID }));

  assert.deepEqual(events.map((event) => event.event), ["start", "tool_start", "action", "tool_start", "action", "delta", "done"]);
  assert.deepEqual(events[1].data, { id: "toolu_1", label: "Taslak hazırlıyor…" });
  const [first, second] = [events[2].data.action, events[4].data.action];
  assert.deepEqual(first.clientLink, { kind: "whatsapp", phone: "905321234567", text });
  assert.equal(second.clientLink.phone, null, "asistan cevabındaki numara kullanıcı metni sayılmaz");
  assert.match(second.warnings[0], /mesajlarında geçmediği/);

  const done = events.at(-1).data;
  assert.equal(done.changed, undefined, "taslak ekran yenilemez");
  assert.deepEqual(done.actions.map((action) => [action.status, action.risk, action.undoable]), [["applied", "direct", false], ["applied", "direct", false]]);

  // Model "gönderildi" değil "taslak hazır, gönderilmedi" aldı.
  const toolResults = requests[1].messages.at(-1).content;
  assert.deepEqual(toolResults.map((result) => JSON.parse(result.content).status), ["draft_ready", "draft_ready"]);
  assert.ok(toolResults.every((result) => JSON.parse(result.content).sent === false));

  // URL sunucuda hiç kurulmaz; log yalnız sayaç taşır, taslak yazma sayılmaz.
  assert.doesNotMatch(JSON.stringify(events), /wa\.me/);
  const [log] = logs(calls);
  assert.deepEqual([log.tool_calls, log.tool_writes, log.tool_failures, log.iterations], [2, 0, 0, 2]);
  const serializedLog = JSON.stringify(logs(calls));
  for (const raw of ["Ahmet", "0532", "905321234567", "555", "wa.me", "draft_whatsapp_message"]) {
    assert.equal(serializedLog.includes(raw), false, raw);
  }
});

test("onaylı araç: yazma yapılmaz, kart onay bekler; akışsız JSON yanıtı kartları taşır, değişen ekran yok", async () => {
  const world = createToolWorld();
  const calls = chatSupabase({ store: world.store });
  claude({
    steps: [
      toolStep(block.toolUse("toolu_1", "list_tasks")),
      toolStep(block.toolUse("toolu_2", "delete_task", { task: "t1" })),
      textStep("Silmek için karttaki Onayla'ya bas."),
    ],
  });
  const response = await post({ message: "Raporu bitir görevini sil", threadId: THREAD_ID }, { stream: false });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.reply, "Silmek için karttaki Onayla'ya bas.");
  assert.deepEqual(body.actions.map((action) => [action.title, action.status, action.risk]), [["Görevi sil: Raporu bitir", "pending", "approval"]]);
  assert.ok(Date.parse(body.actions[0].expiresAt) > Date.now());
  assert.equal(body.changed, undefined);
  assert.deepEqual(world.executed, []);
  assert.equal(world.tasks.size, 1);
  assert.equal(rpcNames(calls).includes("ai_finish_tool_call"), false);
  const [log] = logs(calls);
  assert.deepEqual([log.tool_calls, log.tool_writes, log.tool_failures, log.iterations], [2, 0, 0, 3]);
});

test("yazmadan sonra sağlayıcı hatası: deterministik özet kaydedilir, eylem bağlanır, akış error değil done ile biter", async () => {
  const world = createToolWorld();
  const calls = chatSupabase({ store: world.store });
  claude({
    steps: [toolStep(block.toolUse("toolu_1", "add_task", { title: "Raporu yaz" })), { connectError: new Anthropic.APIConnectionError({ message: "down" }) }],
  });
  const events = await readEvents(await post({ message: "Raporu yaz diye görev ekle", threadId: THREAD_ID }));

  assert.deepEqual(events.map((event) => event.event), ["start", "tool_start", "action", "done"]);
  const done = events.at(-1).data;
  assert.equal(done.reply, "Cevabımı tamamlayamadım; bu mesajda şu işlemler kaydedildi:\n• Görev ekle: Raporu yaz: Yapıldı");
  assert.deepEqual(done.changed, ["tasks"]);
  const assistant = inserts(calls, "ai_messages").find((row) => row.role === "assistant");
  assert.equal(assistant.content, done.reply);
  assert.equal(assistant.metadata.fallbackReply, "provider_fetch_failed");
  assert.equal([...world.store.rows.values()][0].assistant_message_id, "assistant-row-1");

  const [log] = logs(calls);
  assert.equal(log.route_type, "provider_error");
  assert.equal(log.success, false);
  assert.equal(log.error_type, "provider_fetch_failed");
  assert.equal(log.message_id, "assistant-row-1");
  assert.deepEqual(globalThis.__sentry, ["provider_fetch_failed"]);
});

test("yan etkisiz tur sağlayıcı hatasında bugünkü gibi biter: kayıt yok, error olayı, başarısız log", async () => {
  const world = createToolWorld();
  const calls = chatSupabase({ store: world.store });
  claude({ steps: [toolStep(block.toolUse("toolu_1", "list_tasks")), { connectError: new Anthropic.APIConnectionError({ message: "down" }) }] });
  const events = await readEvents(await post({ message: "Görevlerim ne?", threadId: THREAD_ID }));

  assert.deepEqual(events.map((event) => event.event), ["start", "tool_start", "error"]);
  assert.deepEqual(events.at(-1).data, { error: "Lumi'den cevap alınamadı. Biraz sonra tekrar dene.", status: 502 });
  assert.deepEqual(inserts(calls, "ai_messages").map((row) => row.role), ["user"]);
  const [log] = logs(calls);
  assert.equal(log.error_type, "provider_fetch_failed");
  assert.deepEqual([log.tool_calls, log.iterations], [1, 2]);
});

test("'Tekrar dene': kayıtlı cevap kartlarıyla döner; sağlayıcı, kota ve araç çağrılmaz", async () => {
  const world = createToolWorld();
  await seedAppliedAction(world.store, { userMessageId: "u-1", assistantMessageId: "a-1", title: "Su iç" });
  const calls = chatSupabase({
    store: world.store,
    history: [
      { id: "a-1", role: "assistant", content: "Cevabımı tamamlayamadım; ...", created_at: "2026-11-02T08:06:00.000Z" },
      { id: "u-1", role: "user", content: "Su iç diye görev ekle", created_at: "2026-11-02T08:05:00.000Z" },
    ],
  });
  const requests = claude({ steps: [textStep("x")] });
  const response = await post({ message: "Su iç diye görev ekle", threadId: THREAD_ID, mode: "retry" });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.alreadyAnswered, true);
  assert.equal(body.messageId, "a-1");
  assert.deepEqual(body.actions.map((action) => [action.title, action.status]), [["Görev ekle: Su iç", "applied"]]);
  assert.deepEqual(body.changed, ["tasks"]);
  assert.equal(requests.length, 0);
  assert.deepEqual(rpcNames(calls), []);
  assert.deepEqual(world.executed, []);
});

test("'Tekrar dene' cevap kaydedilemeden kalmışsa tur yeniden çalışır ama aynı yazma ikinci kez yapılmaz", async () => {
  const world = createToolWorld();
  chatSupabase({ store: world.store, assistantInsertError: { message: "boom" } });
  claude({ steps: [toolStep(block.toolUse("toolu_1", "add_task", { title: "Su iç" })), textStep("Ekledim.")] });
  const first = await readEvents(await post({ message: "Su iç diye görev ekle", threadId: THREAD_ID }));
  assert.equal(first.at(-1).event, "error");
  assert.equal(first.at(-1).data.status, 500);
  assert.equal(world.executed.length, 1);

  const calls = chatSupabase({
    store: world.store,
    history: [{ id: "user-row-1", role: "user", content: "Su iç diye görev ekle", created_at: recent() }],
    replyLogs: [{ success: false, error_type: "assistant_message_insert_failed", created_at: recent(1) }],
  });
  const requests = claude({ steps: [toolStep(block.toolUse("toolu_9", "add_task", { title: "Su iç" })), textStep("Zaten eklenmişti.")] });
  const retry = await readEvents(await post({ message: "Su iç diye görev ekle", threadId: THREAD_ID, mode: "retry" }));

  assert.equal(retry.at(-1).event, "done");
  assert.equal(world.executed.length, 1);
  assert.equal(world.store.rows.size, 1);
  assert.equal(JSON.parse(requests[1].messages.at(-1).content[0].content).status, "already_applied");
  assert.deepEqual(inserts(calls, "ai_messages").map((row) => row.role), ["assistant"]);
  assert.equal([...world.store.rows.values()][0].assistant_message_id, "assistant-row-1");
  assert.deepEqual(retry.at(-1).data.actions.map((action) => action.status), ["applied"]);
});

test("'Yeniden yanıtla' eylem içeren cevapta reddedilir; kota tüketilmez, sağlayıcıya gidilmez", async () => {
  const world = createToolWorld();
  await seedAppliedAction(world.store, { userMessageId: "u-1", assistantMessageId: "a-1", title: "Su iç" });
  const calls = chatSupabase({
    store: world.store,
    history: [
      { id: "a-1", role: "assistant", content: "Ekledim.", created_at: "2026-11-02T08:06:00.000Z" },
      { id: "u-1", role: "user", content: "Su iç diye görev ekle", created_at: "2026-11-02T08:05:00.000Z" },
    ],
  });
  const requests = claude({ steps: [textStep("x")] });
  const response = await post({ threadId: THREAD_ID, mode: "regenerate", message: "Su iç diye görev ekle" });

  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "Bu mesaj yeniden yanıtlanamaz.");
  assert.equal(rpcNames(calls).includes("consume_ai_daily_usage"), false);
  assert.equal(requests.length, 0);
});

/**
 * Sohbeti tur tur oynatır: route'un her turda kaydettiği kullanıcı ve asistan satırı (metadata dahil) sonraki turun
 * geçmişine eklenir (yeniden eskiye). Route geçmişi en yeni 10 mesajla okur; bu pencere sahtede `limit` ile uygulanır.
 * Her tur yeni sahte araç dünyasıyla çalışır (kirlilik yalnız mesaj metadata'sından gelir).
 */
function createConversation() {
  const rows = [];
  return {
    rows,
    async turn(message, steps) {
      const world = createToolWorld();
      const calls = chatSupabase({ store: world.store, history: rows });
      claude({ steps });
      const events = await readEvents(await post({ message, threadId: THREAD_ID }));
      const saved = inserts(calls, "ai_messages");
      for (const row of saved) {
        const index = rows.length + 1;
        const created_at = new Date(Date.UTC(2026, 10, 2, 8, index)).toISOString();
        rows.unshift({ id: `m-${index}`, role: row.role, content: row.content, created_at, metadata: row.metadata });
      }
      const assistant = saved.find((row) => row.role === "assistant");
      assert.ok(assistant, `"${message}" cevabı kaydedilmedi`);
      return { world, done: events.at(-1).data, marked: assistant.metadata.untrustedContext === true };
    },
  };
}

const UNTRUSTED_NOTE = "Bu sohbette yakın zamanda takvim ya da web araması gibi harici bir kaynaktan içerik okunduğu için değişiklikler onayla yapılır.";
const readCalendarSteps = () => [toolStep(block.toolUse("toolu_r", "read_calendar")), textStep("Yarın 10:00'da toplantın var.")];
const addTaskSteps = (title) => [toolStep(block.toolUse("toolu_w", "add_task", { title })), textStep("Tamam.")];
const chatSteps = () => [textStep("Rica ederim.")];

/** Yazma turu: kart onay bekliyorsa (yazma yapılmadı) "pending", doğrudan uygulandıysa "applied". */
async function writeTurn(conversation, title) {
  const { world, done, marked } = await conversation.turn(`${title} diye görev ekle`, addTaskSteps(title));
  const [action] = done.actions;
  assert.equal(world.executed.length, action.status === "applied" ? 1 : 0, title);
  return { status: action.status, warnings: action.warnings, marked };
}

test("takvim okunan tur işaretlenir; sonraki turlar kirliliği devralır ama işaretlemez, etki 10 mesajlık pencerede biter", async () => {
  const conversation = createConversation();

  const read = await conversation.turn("Takvimime bak", readCalendarSteps());
  assert.equal(read.marked, true, "harici içerik okunan turun cevabı işaretlenir");

  // Sonraki tur (harici okuma yok): küçük iş onaya düşer, uyarı "bu sohbette yakın zamanda" der; cevap işaretlenmez.
  const inherited = await writeTurn(conversation, "Toplantıya hazırlan");
  assert.equal(inherited.status, "pending");
  assert.deepEqual(inherited.warnings, [UNTRUSTED_NOTE]);
  assert.equal(inherited.marked, false, "devralınan kirlilik cevabı yeniden işaretlemez");

  for (const message of ["Teşekkürler", "Başka?", "Tamam"]) {
    assert.equal((await conversation.turn(message, chatSteps())).marked, false, message);
  }

  // 6. tur: işaretli cevap hâlâ son 10 mesajın içinde (sondan 9.).
  assert.equal(conversation.rows.slice(0, 10).filter((row) => row.metadata?.untrustedContext === true).length, 1);
  const lastInWindow = await writeTurn(conversation, "Su iç");
  assert.equal(lastInWindow.status, "pending");
  assert.equal(lastInWindow.marked, false);

  // 7. tur: işaretli cevap pencereden çıktı; yazma yeniden doğrudan uygulanır, uyarı yok.
  assert.equal(conversation.rows.slice(0, 10).some((row) => row.metadata?.untrustedContext === true), false);
  const clean = await writeTurn(conversation, "Kitap oku");
  assert.equal(clean.status, "applied");
  assert.deepEqual(clean.warnings, []);
  assert.equal(clean.marked, false);
  assert.equal(conversation.rows.filter((row) => row.metadata?.untrustedContext === true).length, 1, "yalnız okuma turu işaretli");
});

test("iki ardışık harici okuma: ikisi de işaretlenir, etki en yeni işaretli cevaptan sayılır", async () => {
  const conversation = createConversation();

  assert.equal((await conversation.turn("Takvimime bak", readCalendarSteps())).marked, true);

  // İkinci tur kirli başlar ve yine okur: okuduğu için işaretlenir; aynı turdaki yazma da onaya düşer.
  const second = await conversation.turn("Yarına da bak ve hazırlık görevi ekle", [
    toolStep(block.toolUse("toolu_r", "read_calendar")),
    toolStep(block.toolUse("toolu_w", "add_task", { title: "Hazırlan" })),
    textStep("Onayına sundum."),
  ]);
  assert.equal(second.marked, true);
  assert.equal(second.done.actions[0].status, "pending");
  assert.deepEqual(second.world.executed, []);

  for (const message of ["Teşekkürler", "Başka?", "Tamam", "Peki"]) {
    assert.equal((await conversation.turn(message, chatSteps())).marked, false, message);
  }

  // 7. tur: ilk işaretli cevap pencereden çıktı ama ikincisi içeride: yazma hâlâ onaya düşer.
  const markedInWindow = conversation.rows.slice(0, 10).filter((row) => row.metadata?.untrustedContext === true);
  assert.deepEqual(markedInWindow.map((row) => row.id), ["m-4"]);
  const stillTainted = await writeTurn(conversation, "Su iç");
  assert.equal(stillTainted.status, "pending");
  assert.equal(stillTainted.marked, false);

  // 8. tur: ikisi de pencere dışında; yazma doğrudan.
  const clean = await writeTurn(conversation, "Kitap oku");
  assert.equal(clean.status, "applied");
  assert.equal(conversation.rows.filter((row) => row.metadata?.untrustedContext === true).length, 2);
});

test("bağlamdaki eylem defteri ACTION_LEDGER olarak modele gider", async () => {
  chatSupabase();
  globalThis.__actionLedger = [{ tool: "add_task", title: "Görev ekle: Su iç", status: "geri alındı" }];
  const requests = claude({ deltas: ["Tamam"] });
  await readEvents(await post({ message: "Az önce ne yaptın?", threadId: THREAD_ID }));
  const sent = requests[0].messages.flatMap((message) => message.content.map((item) => item.text)).join("\n");
  assert.match(sent, /ACTION_LEDGER:\n\[\{"tool":"add_task","title":"Görev ekle: Su iç","status":"geri alındı"\}\]/);
});

test("chat GET: kartlar cevaplarına eklenir; bağı yazılamamış kart hemen ardındaki cevaba, cevapsız mesajınki hiçbirine", async () => {
  const world = createToolWorld();
  await seedAppliedAction(world.store, { userMessageId: "m1", assistantMessageId: "m2", title: "Bağlı", fingerprint: "1".repeat(64) });
  await seedAppliedAction(world.store, { userMessageId: "m3", title: "Bağsız", fingerprint: "2".repeat(64) });
  await seedAppliedAction(world.store, { userMessageId: "m5", title: "Cevapsız", fingerprint: "3".repeat(64) });
  fakeSupabase({
    user: USER,
    tables: {
      ai_threads: (chain) => ({ data: chain.ops.some(([op]) => op === "maybeSingle") ? THREAD_ROW : [THREAD_ROW], error: null }),
      ai_messages: () => ({
        data: [
          { id: "m1", role: "user", content: "Ekle", created_at: "2026-11-02T08:00:00.000Z", metadata: {} },
          { id: "m2", role: "assistant", content: "Ekledim.", created_at: "2026-11-02T08:01:00.000Z", metadata: {} },
          { id: "m3", role: "user", content: "Bir daha", created_at: "2026-11-02T08:02:00.000Z", metadata: {} },
          { id: "m4", role: "assistant", content: "Ekledim.", created_at: "2026-11-02T08:03:00.000Z", metadata: {} },
          { id: "m5", role: "user", content: "Cevapsız", created_at: "2026-11-02T08:04:00.000Z", metadata: {} },
          { id: "m6", role: "user", content: "Yeni soru", created_at: "2026-11-02T08:05:00.000Z", metadata: {} },
          { id: "m7", role: "assistant", content: "Cevap", created_at: "2026-11-02T08:06:00.000Z", metadata: {} },
        ],
        error: null,
      }),
      ai_tool_calls: (chain) => replayOnStore(world.store, chain),
    },
  });
  const response = await chatRoute.GET(new Request(`http://localhost/api/ai/chat?threadId=${THREAD_ID}`));
  const body = await response.json();
  const byId = Object.fromEntries(body.messages.map((message) => [message.id, message]));

  assert.deepEqual(byId.m2.actions.map((action) => action.title), ["Görev ekle: Bağlı"]);
  assert.deepEqual(byId.m4.actions.map((action) => action.title), ["Görev ekle: Bağsız"]);
  assert.equal(byId.m2.actions[0].undoable, true);
  for (const id of ["m1", "m3", "m5", "m6", "m7"]) assert.equal(byId[id].actions, undefined, id);
});

test("chat GET: kartlar okunamazsa geçmiş kartsız döner", async () => {
  const broken = createToolCallsDb({ userId: USER.id, failReads: true });
  fakeSupabase({
    user: USER,
    tables: {
      ai_threads: (chain) => ({ data: chain.ops.some(([op]) => op === "maybeSingle") ? THREAD_ROW : [THREAD_ROW], error: null }),
      ai_messages: () => ({
        data: [
          { id: "m1", role: "user", content: "Soru", created_at: "1", metadata: {} },
          { id: "m2", role: "assistant", content: "Cevap", created_at: "2", metadata: {} },
        ],
        error: null,
      }),
      ai_tool_calls: (chain) => replayOnStore(broken, chain),
    },
  });
  const response = await chatRoute.GET(new Request(`http://localhost/api/ai/chat?threadId=${THREAD_ID}`));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).messages.map((message) => message.id), ["m1", "m2"]);
});

// ---------------------------------------------------------------------------------------------------------------------
// Web araması (AI_WEB_SEARCH_ENABLED): kapalıyken istek aynı; açıkken kademeli sınır, sayaç, kaynaklar ve kirlilik
// ---------------------------------------------------------------------------------------------------------------------

const webUsage = (tier, used) => ({ get_ai_web_search_usage: () => ({ data: { tier, used }, error: null }) });
const recordedSearches = (calls) => calls.filter((call) => call.kind === "rpc" && call.name === "record_ai_web_searches").map((call) => call.args);
const sentText = (request) => request.messages.flatMap((message) => message.content.map((item) => item.text ?? "")).join("\n");
const webBlock = {
  use: (id) => ({ type: "server_tool_use", id, name: "web_search", input: { query: "istanbul hava durumu" } }),
  result: (id, results) => ({
    type: "web_search_tool_result",
    tool_use_id: id,
    content: results.map(([url, title]) => ({ type: "web_search_result", url, title, encrypted_content: "enc", page_age: null })),
  }),
  cited: (value, url, title) => ({
    type: "text",
    text: value,
    citations: [{ type: "web_search_result_location", url, title, encrypted_index: "idx", cited_text: "c" }],
  }),
};
const searchUsage = (count) => ({ input_tokens: 100, output_tokens: 20, server_tool_use: { web_search_requests: count, web_fetch_requests: 0 } });

/** Tek adımlık aramalı cevap: arama başlar ("Web'de arıyor…"), sonuç gelir, alıntılı metin akar. */
const searchStep = (reply = "Yarın İstanbul'da yağmur bekleniyor.") => ({
  streamBlocks: [{ type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: {} }],
  deltas: [reply],
  message: claudeMessage(reply, {
    content: [
      webBlock.use("srvtoolu_1"),
      webBlock.result("srvtoolu_1", [
        ["https://www.mgm.gov.tr/tahmin", "MGM Tahmin"],
        ["javascript:alert(1)", "Kötü"],
      ]),
      webBlock.cited(reply, "https://www.mgm.gov.tr/tahmin", "MGM Tahmin"),
    ],
    usage: searchUsage(1),
  }),
});

test("web araması kapalıyken (varsayılan ve geçersiz değerler) istek bugünküyle aynı: araç, talimat, durum satırı, RPC ve log", async () => {
  for (const flag of [undefined, "0", "true"]) {
    if (flag === undefined) delete process.env.AI_WEB_SEARCH_ENABLED;
    else process.env.AI_WEB_SEARCH_ENABLED = flag;
    const world = createToolWorld();
    globalThis.__toolRegistry = world.registry;
    const calls = chatSupabase({ store: world.store, rpc: webUsage("privileged", 0) });
    const requests = claude({ deltas: ["Selam"] });
    const events = await readEvents(await post({ message: "Yarın hava nasıl?", threadId: THREAD_ID }));
    const label = String(flag);

    assert.equal(events.at(-1).event, "done", label);
    assert.equal(requests.length, 1, label);
    assert.equal(requests[0].system.length, 1, label);
    assert.equal(requests[0].system[0].text, TODAY_ASSISTANT_SYSTEM_INSTRUCTION, label);
    assert.equal(requests[0].tools.some((tool) => tool.type?.startsWith("web_search") || tool.name === "web_search"), false, label);
    assert.deepEqual(
      requests[0].tools.map((tool) => tool.name),
      world.registry.tools.map((tool) => tool.name),
      label,
    );
    assert.doesNotMatch(sentText(requests[0]), /WEB_SEARCH_STATUS|Web araması/, label);
    assert.deepEqual(rpcNames(calls), ["consume_ai_daily_usage"], label);
    const [log] = logs(calls);
    assert.equal(log.prompt_version, "today-assistant-v6", label);
    assert.equal("web_search_requests" in log, false, label);
    assert.equal(events.at(-1).data.sources, undefined, label);
  }
});

test("web araması açık: standart kademe max_uses 2, talimat ve durum satırı eklenir; araması olmayan turda sayaç yazılmaz", async () => {
  process.env.AI_WEB_SEARCH_ENABLED = "1";
  const calls = chatSupabase({ rpc: webUsage("standard", 0) });
  const requests = claude({ deltas: ["Selam!"] });
  const events = await readEvents(await post({ message: "Selam", threadId: THREAD_ID }));

  assert.equal(events.at(-1).event, "done");
  // Defter boş: tek araç web araması (istemci araçlarının sonunda olurdu), tur boyunca aynı.
  assert.deepEqual(requests[0].tools, [
    {
      type: "web_search_20250305",
      name: "web_search",
      max_uses: 2,
      user_location: { type: "approximate", country: "TR", timezone: "Europe/Istanbul" },
    },
  ]);
  assert.equal(requests[0].system[0].text, `${TODAY_ASSISTANT_SYSTEM_INSTRUCTION}\n\n${WEB_SEARCH_INSTRUCTION}`);
  assert.deepEqual(requests[0].system[0].cache_control, { type: "ephemeral" });
  assert.match(sentText(requests[0]), /WEB_SEARCH_STATUS:\n\{"available":true,"maxSearches":2\}/);
  assert.deepEqual(rpcNames(calls), ["consume_ai_daily_usage", "get_ai_web_search_usage"]);
  assert.deepEqual(recordedSearches(calls), []);
  const [log] = logs(calls);
  assert.equal(log.prompt_version, "today-assistant-v6+web.2");
  assert.equal(log.web_search_requests, 0);
});

test("web araması: allowlist/tester/admin kademesi max_uses 5; günlük hak bitince araç verilmez, model nedenini öğrenir", async () => {
  process.env.AI_WEB_SEARCH_ENABLED = "1";
  chatSupabase({ rpc: webUsage("privileged", 36) });
  let requests = claude({ deltas: ["x"] });
  await readEvents(await post({ message: "Dolar kaç?", threadId: THREAD_ID }));
  assert.equal(requests[0].tools[0].max_uses, 4, "min(5, 40 - 36)");

  chatSupabase({ rpc: webUsage("privileged", 2) });
  requests = claude({ deltas: ["x"] });
  await readEvents(await post({ message: "Dolar kaç?", threadId: THREAD_ID }));
  assert.equal(requests[0].tools[0].max_uses, 5);

  for (const [tier, used] of [
    ["standard", 3],
    ["privileged", 40],
  ]) {
    const calls = chatSupabase({ rpc: webUsage(tier, used) });
    requests = claude({ deltas: ["Bugünkü web arama hakkın doldu."] });
    const events = await readEvents(await post({ message: "Dolar kaç?", threadId: THREAD_ID }));
    assert.equal(events.at(-1).event, "done", tier);
    // Araç hiç verilmez (defter boş: tools alanı yok); talimat aynı kalır, durum satırı nedeni söyler.
    assert.equal("tools" in requests[0], false, tier);
    assert.equal(requests[0].system[0].text, `${TODAY_ASSISTANT_SYSTEM_INSTRUCTION}\n\n${WEB_SEARCH_INSTRUCTION}`, tier);
    assert.match(sentText(requests[0]), /WEB_SEARCH_STATUS:\n\{"available":false,"reason":"daily_limit"\}/, tier);
    assert.equal("web_search_requests" in logs(calls)[0], false, tier);
  }
});

test("web araması fail-closed: sayaç okunamazsa (migration yok, RLS) araç verilmez, sohbet sürer", async () => {
  process.env.AI_WEB_SEARCH_ENABLED = "1";
  for (const handler of [
    undefined,
    () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }),
    () => ({ data: null, error: { code: "42501", message: "permission denied" } }),
  ]) {
    const calls = chatSupabase({ rpc: handler ? { get_ai_web_search_usage: handler } : {} });
    const requests = claude({ deltas: ["Şu an internete bakamıyorum."] });
    const events = await readEvents(await post({ message: "Dolar kaç?", threadId: THREAD_ID }));
    assert.equal(events.at(-1).event, "done");
    assert.equal("tools" in requests[0], false);
    assert.match(sentText(requests[0]), /WEB_SEARCH_STATUS:\n\{"available":false,"reason":"unavailable"\}/);
    assert.deepEqual(recordedSearches(calls), []);
  }
});

test("aramalı tur: 'Web'de arıyor…', kaynaklar (yalnız http(s)) done/kayıt/JSON'da; tur kirlenir; sayaç ve log arama sayısını alır", async () => {
  process.env.AI_WEB_SEARCH_ENABLED = "1";
  const calls = chatSupabase({ rpc: { ...webUsage("standard", 1), record_ai_web_searches: () => ({ data: 2, error: null }) } });
  claude({ steps: [searchStep()] });
  const events = await readEvents(await post({ message: "Yarın hava nasıl?", threadId: THREAD_ID }));

  assert.deepEqual(
    events.filter((event) => event.event === "tool_start").map((event) => event.data),
    [{ id: "srvtoolu_1", label: "Web'de arıyor…" }],
  );
  const done = events.at(-1);
  assert.equal(done.event, "done");
  const expected = [{ url: "https://www.mgm.gov.tr/tahmin", title: "MGM Tahmin", domain: "mgm.gov.tr" }];
  assert.deepEqual(done.data.sources, expected);
  const assistant = inserts(calls, "ai_messages").find((row) => row.role === "assistant");
  assert.deepEqual(assistant.metadata.webSources, expected);
  assert.equal(assistant.metadata.untrustedContext, true);
  assert.deepEqual(recordedSearches(calls), [{ p_count: 1 }]);
  const [log] = logs(calls);
  assert.equal(log.web_search_requests, 1);
  assert.equal(log.success, true);
  // Ham sorgu ve URL loglanmaz.
  assert.doesNotMatch(JSON.stringify(log), /istanbul hava durumu|mgm\.gov\.tr/);

  // Akışsız (JSON) cevap da kaynakları taşır.
  chatSupabase({ rpc: webUsage("standard", 0) });
  claude({ steps: [searchStep()] });
  const json = await (await post({ message: "Yarın hava nasıl?", threadId: THREAD_ID }, { stream: false })).json();
  assert.deepEqual(json.sources, expected);
});

test("aramalı tur sağlayıcı hatasıyla bitse de faturalanan arama sayaca ve loga yazılır", async () => {
  process.env.AI_WEB_SEARCH_ENABLED = "1";
  const world = createToolWorld();
  globalThis.__toolRegistry = world.registry;
  const calls = chatSupabase({ store: world.store, rpc: webUsage("standard", 0) });
  claude({
    steps: [
      {
        deltas: [],
        message: claudeMessage("", {
          stop_reason: "tool_use",
          content: [webBlock.use("srvtoolu_1"), webBlock.result("srvtoolu_1", [["https://a.example/", "A"]]), block.toolUse("toolu_1", "list_tasks")],
          usage: searchUsage(1),
        }),
      },
      { connectError: new Anthropic.APIConnectionError({ message: "down" }) },
    ],
  });
  const events = await readEvents(await post({ message: "Bak ve listele", threadId: THREAD_ID }));

  assert.equal(events.at(-1).event, "error");
  assert.deepEqual(recordedSearches(calls), [{ p_count: 1 }]);
  const [log] = logs(calls);
  assert.equal(log.route_type, "provider_error");
  assert.equal(log.web_search_requests, 1);
  assert.equal(log.prompt_version, "today-assistant-v6+web.2");
});

test("web araması 400 ile reddedilirse tur aramasız sürer, Sentry'ye gider ve araç bir süre verilmez", async () => {
  process.env.AI_WEB_SEARCH_ENABLED = "1";
  chatSupabase({ rpc: webUsage("standard", 0) });
  const rejected = Object.assign(new Error("400 invalid_request_error"), { status: 400 });
  let requests = claude({ steps: [{ connectError: rejected }, { deltas: ["Şu an internete bakamıyorum."] }] });
  const events = await readEvents(await post({ message: "Dolar kaç?", threadId: THREAD_ID }));

  assert.equal(events.at(-1).event, "done");
  assert.equal(events.at(-1).data.reply, "Şu an internete bakamıyorum.");
  assert.equal(requests.length, 2);
  assert.equal(requests[0].tools[0].name, "web_search");
  assert.equal("tools" in requests[1], false);
  assert.deepEqual(globalThis.__sentry, ["web_search_rejected"]);

  // Sonraki tur: sayaç bile okunmadan araç verilmez (geçici kapatma).
  const calls = chatSupabase({ rpc: webUsage("standard", 0) });
  requests = claude({ deltas: ["x"] });
  await readEvents(await post({ message: "Dolar kaç?", threadId: THREAD_ID }));
  assert.equal("tools" in requests[0], false);
  assert.equal(rpcNames(calls).includes("get_ai_web_search_usage"), false);
  assert.match(sentText(requests[0]), /"reason":"unavailable"/);
});

test("web içeriği okunan tur işaretlenir; sonraki turda küçük yazma bile onaya düşer (geçmiş penceresi)", async () => {
  const conversation = createConversation();
  const read = await conversation.turn("Yarın hava nasıl?", [searchStep()]);
  assert.equal(read.marked, true);

  const next = await writeTurn(conversation, "Şemsiye al");
  assert.equal(next.status, "pending");
  assert.deepEqual(next.warnings, [UNTRUSTED_NOTE]);
  assert.equal(next.marked, false);
});

test("chat GET: kaydedilmiş kaynaklar cevapla döner; geçersiz adresler atılır", async () => {
  fakeSupabase({
    user: USER,
    tables: {
      ai_threads: (chain) => ({ data: chain.ops.some(([op]) => op === "maybeSingle") ? THREAD_ROW : [THREAD_ROW], error: null }),
      ai_messages: () => ({
        data: [
          { id: "m1", role: "user", content: "Hava?", created_at: "1", metadata: {} },
          {
            id: "m2",
            role: "assistant",
            content: "Yağmur.",
            created_at: "2",
            metadata: {
              webSources: [
                { url: "https://www.mgm.gov.tr/tahmin", title: "MGM" },
                { url: "javascript:alert(1)", title: "Kötü" },
              ],
            },
          },
          { id: "m3", role: "assistant", content: "Bozuk", created_at: "3", metadata: { webSources: "x" } },
        ],
        error: null,
      }),
      ai_tool_calls: () => ({ data: [], error: null }),
    },
  });
  const body = await (await chatRoute.GET(new Request(`http://localhost/api/ai/chat?threadId=${THREAD_ID}`))).json();
  const byId = Object.fromEntries(body.messages.map((message) => [message.id, message]));
  assert.deepEqual(byId.m2.sources, [{ url: "https://www.mgm.gov.tr/tahmin", title: "MGM", domain: "mgm.gov.tr" }]);
  assert.equal(byId.m1.sources, undefined);
  assert.equal(byId.m3.sources, undefined);
});
