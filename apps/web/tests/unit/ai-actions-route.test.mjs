import assert from "node:assert/strict";
import test from "node:test";
import { createToolCallsDb } from "./helpers/ai-tools-fakes.mjs";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// POST /api/ai/actions/[id] gerçek haliyle çalışır; oturum, `ai_tool_calls` (bellek içi RPC sahtesi), ai_logs ve araç
// defteri sahtedir. Model çağrılmaz, AI hakkı harcanmaz. Doğrulanan sözleşme: 401 / 403 / 400, onay-ret-geri al,
// çift tıklama, süre dolması, HTTP eşlemesi, `changed`, `Cache-Control: no-store`, ham içeriksiz log.
registerRouteHooks({
  "@/lib/supabase/server": "export async function createClient() { return globalThis.__actionSupabase(); }",
  "@/lib/ai/tools/registry": `export * from "__real__";
    export const toolRegistry = {
      get tools() { return globalThis.__toolRegistry?.tools ?? []; },
      get(name) { return globalThis.__toolRegistry?.get(name); },
    };`,
});

const actionRoute = await import("../../app/api/ai/actions/[id]/route.ts");
const { runToolCall } = await import("../../lib/ai/tools/executor.ts");
const { createToolRegistry } = await import("../../lib/ai/tools/registry.ts");
const { createTurnState } = await import("../../lib/ai/tools/policy.ts");
const { aliasFor, resolveRef } = await import("../../lib/ai/tools/refs.ts");
const { object, ref, string, uuid } = await import("../../lib/ai/tools/validate.ts");

console.error = () => {};

const USER = { id: "user-1" };
const ORIGIN = "http://localhost";
const ANCHORS = { threadId: "thread-1", userMessageId: "msg-1" };
const MINUTE = 60_000;
const okResult = (value) => ({ ok: true, value });
const failResult = (code, message) => ({ ok: false, error: { code, message } });

function createWorld() {
  const tasks = new Map([["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", { title: "Raporu bitir" }]]);
  const executed = [];
  const state = { failDelete: false };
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
    base("add_task", "write", {
      risk: "direct",
      inputSchema: titleInput.schema,
      validate: (raw) => titleInput.parse(raw),
      prepare: async (params) =>
        okResult({ args: { title: params.title }, preview: { title: `Görev ekle: ${params.title}`, lines: [], warnings: [], undoable: true } }),
      parseArgs: (stored) => titleInput.parse(stored),
      execute: async (args) => {
        const id = `${String((sequence += 1)).padStart(8, "0")}-1111-4111-8111-111111111111`;
        tasks.set(id, { title: args.title });
        executed.push({ tool: "add_task", args });
        return okResult({ modelResult: { added: true }, undo: { taskId: id } });
      },
      undo: async (payload) => {
        executed.push({ tool: "add_task.undo" });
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
        if (state.failDelete) return failResult("stale_record", "Görev bu arada değişti.");
        tasks.delete(args.taskId);
        return okResult({ modelResult: { deleted: true } });
      },
    }),
  ]);

  globalThis.__toolRegistry = registry;
  return { tasks, executed, state, registry };
}

/** Oturum + `ai_tool_calls` sahtesi + ai_logs yakalayıcı. `user: null` oturumsuz. */
function setup({ user = USER, storeNow = new Date(), storeOptions = {} } = {}) {
  const world = createWorld();
  const store = createToolCallsDb({ userId: USER.id, now: storeNow, ...storeOptions });
  const logs = [];
  const dbCalls = [];
  const client = {
    auth: { getClaims: async () => ({ data: user ? { claims: { sub: user.id } } : null, error: null }) },
    rpc: (name, args) => {
      dbCalls.push(name);
      return store.db.rpc(name, args);
    },
    from(table) {
      dbCalls.push(table);
      if (table === "ai_logs") {
        return {
          insert: async (row) => {
            logs.push(row);
            return { error: null };
          },
        };
      }
      return store.db.from(table);
    },
  };
  globalThis.__actionSupabase = () => client;

  /** Sohbet turu gibi kart üretir (zaman `at`): onaylı araç bekleyen, doğrudan araç uygulanmış kart. */
  async function createAction(name, input, at = new Date()) {
    const ctx = { db: store.db, userId: USER.id, now: at, timeZone: "Europe/Istanbul", origin: "chat", turn: createTurnState() };
    await runToolCall({ toolUseId: "toolu_list", name: "list_tasks", input: {} }, ctx, ANCHORS, { registry: world.registry });
    const outcome = await runToolCall({ toolUseId: "toolu_write", name, input }, ctx, ANCHORS, { registry: world.registry });
    return outcome.action;
  }

  return { world, store, logs, dbCalls, createAction };
}

function post(id, body, { origin = ORIGIN } = {}) {
  return actionRoute.POST(
    new Request(`http://localhost/api/ai/actions/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(origin ? { origin } : {}) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function read(response) {
  assert.equal(response.headers.get("cache-control"), "no-store");
  return response.json();
}

test("oturum yoksa 401; veritabanına ve araca gidilmez", async () => {
  const { dbCalls, world } = setup({ user: null });
  const response = await post("00000000-0000-4000-8000-000000000001", { op: "approve" });

  assert.equal(response.status, 401);
  assert.deepEqual(await read(response), { ok: false, error: { code: "unauthorized", message: "Oturum bulunamadı." } });
  assert.deepEqual(dbCalls, []);
  assert.deepEqual(world.executed, []);
});

test("köken doğrulanamazsa 403 (başka site, Origin yok, 'null')", async () => {
  for (const origin of ["https://evil.example", null, "null"]) {
    const { dbCalls } = setup();
    const response = await post("00000000-0000-4000-8000-000000000001", { op: "approve" }, { origin });
    assert.equal(response.status, 403, String(origin));
    assert.equal((await read(response)).error.code, "forbidden_origin");
    assert.deepEqual(dbCalls, []);
  }
});

test("geçersiz gövde 400; biçimsiz kimlik veritabanına gitmeden 404", async () => {
  for (const body of [{}, { op: "delete" }, { op: 1 }, "{bozuk", []]) {
    const { dbCalls } = setup();
    const response = await post("00000000-0000-4000-8000-000000000001", body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.equal((await read(response)).error.code, "invalid_request");
    assert.deepEqual(dbCalls, []);
  }

  const { dbCalls } = setup();
  const response = await post("not-a-uuid", { op: "approve" });
  assert.equal(response.status, 404);
  assert.equal((await read(response)).error.code, "not_found");
  assert.deepEqual(dbCalls, []);
});

test("bulunamayan eylem 404 (kart dönmez)", async () => {
  setup();
  const response = await post("00000000-0000-4000-8000-0000000000ff", { op: "approve" });
  assert.equal(response.status, 404);
  const body = await read(response);
  assert.equal(body.ok, false);
  assert.equal(body.action, undefined);
  assert.equal(body.error.code, "not_found");
});

test("onay: kayıtlı args aynen çalışır, kart uygulandı, changed döner; çift tıklama tekrar çalıştırmaz; log ham içerik taşımaz", async () => {
  const { world, logs, createAction } = setup();
  const pending = await createAction("delete_task", { task: "t1" });
  assert.equal(pending.status, "pending");

  const response = await post(pending.id, { op: "approve" });
  assert.equal(response.status, 200);
  const body = await read(response);
  assert.equal(body.ok, true);
  assert.equal(body.action.status, "applied");
  assert.deepEqual(body.changed, ["tasks"]);
  assert.deepEqual(world.executed, [{ tool: "delete_task", args: { taskId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" } }]);
  assert.equal(world.tasks.size, 0);

  const again = await post(pending.id, { op: "approve" });
  assert.equal(again.status, 200);
  const againBody = await read(again);
  assert.equal(againBody.ok, true);
  assert.equal(againBody.action.status, "applied");
  assert.equal(world.executed.length, 1);

  const [log] = logs;
  assert.equal(log.route, "/api/ai/actions");
  assert.equal(log.route_type, "ai_action");
  assert.equal(log.success, true);
  assert.deepEqual([log.tool_calls, log.tool_writes, log.tool_failures], [1, 1, 0]);
  assert.equal(log.model, null);
  assert.equal(log.prompt_version, null);
  const serialized = JSON.stringify(logs);
  for (const raw of ["Raporu bitir", "aaaaaaaa-aaaa", "delete_task", pending.id]) assert.equal(serialized.includes(raw), false, raw);
});

test("ret: kart vazgeçildi, yazma yok; ikinci ret hata değil", async () => {
  const { world, createAction, logs } = setup();
  const pending = await createAction("delete_task", { task: "t1" });

  const response = await post(pending.id, { op: "reject" });
  assert.equal(response.status, 200);
  const body = await read(response);
  assert.equal(body.action.status, "rejected");
  assert.equal(body.changed, undefined);
  assert.deepEqual(world.executed, []);
  assert.equal(world.tasks.size, 1);

  const again = await post(pending.id, { op: "reject" });
  assert.equal(again.status, 200);
  assert.equal((await read(again)).action.status, "rejected");
  assert.deepEqual([logs[0].tool_writes, logs[0].tool_failures], [0, 0]);

  // Reddedilmiş kart geri alınamaz.
  const undo = await post(pending.id, { op: "undo" });
  assert.equal(undo.status, 409);
  const undoBody = await read(undo);
  assert.equal(undoBody.error.code, "not_undoable");
  assert.equal(undoBody.action.status, "rejected");
});

test("süresi dolmuş kart onaylanamaz: 410 expired, kart süresi doldu", async () => {
  const past = new Date(Date.now() - 2 * 60 * MINUTE);
  const { world, store, createAction, logs } = setup({ storeNow: past });
  const pending = await createAction("delete_task", { task: "t1" }, past);
  store.setDbNow(new Date());

  const response = await post(pending.id, { op: "approve" });
  assert.equal(response.status, 410);
  const body = await read(response);
  assert.equal(body.ok, false);
  assert.equal(body.error.code, "expired");
  assert.equal(body.action.status, "expired");
  assert.deepEqual(world.executed, []);
  assert.equal(logs[0].success, false);
  assert.equal(logs[0].error_type, "expired");
  assert.equal(logs[0].error_message, "Action approve failed.");
});

test("geri al: uygulanmış doğrudan yazma geri alınır, changed döner; tekrar geri al güncel kartı döner", async () => {
  const { world, createAction, logs } = setup();
  const applied = await createAction("add_task", { title: "Su iç" });
  assert.equal(applied.status, "applied");
  assert.equal(world.tasks.size, 2);

  const response = await post(applied.id, { op: "undo" });
  assert.equal(response.status, 200);
  const body = await read(response);
  assert.equal(body.action.status, "undone");
  assert.deepEqual(body.changed, ["tasks"]);
  assert.equal(world.tasks.size, 1);
  assert.equal(logs[0].tool_writes, 1);

  const again = await post(applied.id, { op: "undo" });
  assert.equal(again.status, 200);
  assert.equal((await read(again)).action.status, "undone");
  assert.equal(world.executed.filter((item) => item.tool === "add_task.undo").length, 1);
});

test("geri alma süresi geçtiyse 410 undo_expired", async () => {
  const past = new Date(Date.now() - 25 * 60 * MINUTE);
  const { world, store, createAction } = setup({ storeNow: past });
  const applied = await createAction("add_task", { title: "Eski" }, past);
  store.setDbNow(new Date());

  const response = await post(applied.id, { op: "undo" });
  assert.equal(response.status, 410);
  const body = await read(response);
  assert.equal(body.error.code, "undo_expired");
  assert.equal(body.action.undoable, false);
  assert.equal(world.executed.filter((item) => item.tool === "add_task.undo").length, 0);
});

test("aracın kendi hatası 422 ve başarısız kartla döner; depo hatası 500", async () => {
  const { world, createAction } = setup();
  const pending = await createAction("delete_task", { task: "t1" });
  world.state.failDelete = true;

  const response = await post(pending.id, { op: "approve" });
  assert.equal(response.status, 422);
  const body = await read(response);
  assert.equal(body.error.code, "stale_record");
  assert.equal(body.action.status, "failed");
  assert.equal(body.action.errorCode, "stale_record");

  setup({ storeOptions: { failReads: true } });
  const broken = await post("00000000-0000-4000-8000-000000000001", { op: "approve" });
  assert.equal(broken.status, 500);
  assert.equal((await read(broken)).error.code, "action_store_failed");
});

test("maxDuration: onayda çalışan en uzun araç (öğün hesaplaması) ve bitirme/log payı sığar", async () => {
  const { TASK_TOOLS } = await import("../../lib/ai/tools/task-tools.ts");
  const { NUTRITION_TOOLS } = await import("../../lib/ai/tools/nutrition-tools.ts");
  const { CALENDAR_TOOLS } = await import("../../lib/ai/tools/calendar.ts");
  const { DEFAULT_TOOL_TIMEOUT_MS } = await import("../../lib/ai/tools/constants.ts");

  const writes = [...TASK_TOOLS, ...NUTRITION_TOOLS, ...CALENDAR_TOOLS].filter((tool) => tool.kind === "write");
  const longest = Math.max(...writes.map((tool) => tool.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS));
  assert.equal(longest, 60_000, "add_meal hesaplayıcısı");
  assert.ok(actionRoute.maxDuration * 1000 >= longest + 30_000, `maxDuration ${actionRoute.maxDuration} sn yetmez`);
  assert.ok(actionRoute.maxDuration <= 300, "Vercel Fluid üst sınırı (sohbet route'u ile aynı)");
});
