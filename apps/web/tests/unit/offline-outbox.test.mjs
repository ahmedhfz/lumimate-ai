import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Çevrimdışı veri katmanı (lib/offline): kalıcı yazma kuyruğu, gönderme kapısı, okuma önbelleği, su kuyruğu ve görev
// denetleyicisinin kalıcı yolu. Ağ ve IndexedDB yoktur: depo bellektedir, sunucu cevapları testte elle verilir; "sayfa
// kapanıp açılması" aynı depoyla yeni bir kuyruk kurmaktır.
registerRouteHooks();

const { createOutbox, createMemoryOutboxStorage } = await import("../../lib/offline/outbox.ts");
const { createSendGate, backoffDelay, GateClosedError } = await import("../../lib/offline/send-gate.ts");
const { classifyRpcFailure } = await import("../../lib/offline/failure.ts");
const { createClientId, isUuid } = await import("../../lib/offline/client-id.ts");
const { createWaterQueue } = await import("../../lib/offline/water-queue.ts");
const readCacheModule = await import("../../lib/offline/read-cache.ts");
const { lastUpdatedLabel } = await import("../../lib/offline/messages.ts");
const { createTaskMutationController } = await import("../../lib/features/tasks/mutation-controller.ts");
const { createOptimisticJournal, createTaskIdRegistry } = await import("../../lib/features/tasks/optimistic.ts");
const { mapTaskListRows } = await import("../../lib/features/tasks/mappers.ts");
const { taskToFormValues } = await import("../../components/tasks/task-visuals.ts");
const { waterView } = await import("../../lib/features/nutrition/view-model.ts");

const USER = "user-a";
const flush = () => new Promise((resolve) => setImmediate(resolve));

async function settle(times = 4) {
  for (let index = 0; index < times; index += 1) await flush();
}

function deferred() {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Elle sürülen kapı: durum değişince bekleyenler uyanır; çağrılar kaydedilir. */
function fakeGate(initial = "open", { recoverAuth } = {}) {
  let state = initial;
  let waiters = [];
  const listeners = new Set();
  const calls = [];
  const set = (next) => {
    state = next;
    const wake = waiters;
    waiters = [];
    wake.forEach((resolve) => resolve());
    listeners.forEach((listener) => listener());
  };
  return {
    calls,
    set,
    get state() {
      return state;
    },
    async ready() {
      while (state === "offline" || state === "auth") await new Promise((resolve) => waiters.push(resolve));
    },
    async recoverAuth() {
      calls.push("recoverAuth");
      if (recoverAuth) set(recoverAuth());
    },
    freezeAuth() {
      calls.push("freezeAuth");
      set("auth");
    },
    networkFailed() {
      calls.push("networkFailed");
      set("offline");
    },
    async backoff(attempt) {
      calls.push(`backoff:${attempt}`);
    },
    wake() {},
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {},
  };
}

let idSequence = 0;
function outboxWith({ storage = createMemoryOutboxStorage(), gate = fakeGate(), now } = {}) {
  let clock = 1_000;
  const outbox = createOutbox({
    userId: USER,
    storage,
    gate,
    now: now ?? (() => (clock += 1)),
    createId: () => `rec-${(idSequence += 1)}`,
  });
  return { outbox, storage, gate };
}

/** Her çağrıyı kaydeden, cevabı testin verdiği gönderici. */
function fakeSender() {
  const calls = [];
  const send = (name) => () => {
    const response = deferred();
    calls.push({ name, respond: response.resolve });
    return response.promise;
  };
  return { calls, send };
}

const ok = (data) => ({ ok: true, data });
const fail = (kind, error = "Görev kaydedilemedi.") => ({ ok: false, error, kind });
const createOp = (taskId, title = "Raporu bitir") => ({ kind: "task.create", taskId, values: { title } });
const completeOp = (taskId, completed = true) => ({ kind: "task.complete", taskId, completed, completedAt: null });

// --- Kuyruk: sıra, saklama, yeniden deneme ---------------------------------------------------------------------------

test("kayıt göndermeden önce saklanır, sunucu kabul edince silinir; sıra korunur", async () => {
  const { outbox, storage } = outboxWith();
  await outbox.load();
  const { calls, send } = fakeSender();
  const first = outbox.runDurable(createOp("t1"), send("first"));
  const second = outbox.runDurable(completeOp("t1"), send("second"));

  await settle();
  assert.equal(storage.records.size, 2, "iki kayıt da cihazda");
  assert.deepEqual(calls.map((call) => call.name), ["first"], "ikinci istek birinci bitmeden gitmez");
  assert.equal(outbox.getSnapshot().pending.length, 2);

  calls[0].respond(ok("t1"));
  assert.deepEqual((await first).value, { ok: true, data: "t1" });
  await settle();
  assert.deepEqual(calls.map((call) => call.name), ["first", "second"]);
  calls[1].respond(ok(undefined));
  const result = await second;
  assert.equal(result.value.ok, true);
  assert.equal(result.idle, true);
  await settle();
  assert.equal(storage.records.size, 0, "başarılı kayıtlar silindi");
  assert.equal(outbox.getSnapshot().pending.length, 0);
});

test("geçici hata: kayıt atılmaz, deneme sayısı artar, beklemeli yeniden denenir ve sıra korunur", async () => {
  const { outbox, storage, gate } = outboxWith();
  await outbox.load();
  const { calls, send } = fakeSender();
  const first = outbox.runDurable(createOp("t1"), send("create"));
  const second = outbox.runDurable(completeOp("t1"), send("complete"));
  await settle();
  calls[0].respond(fail("transient"));
  await settle();
  assert.deepEqual(gate.calls, ["backoff:1"]);
  assert.equal([...storage.records.values()].find((record) => record.op.kind === "task.create").attempts, 1);
  assert.deepEqual(calls.map((call) => call.name), ["create", "create"], "aynı kayıt yeniden gider, arkadaki beklemede");
  calls[1].respond(ok("t1"));
  assert.equal((await first).value.ok, true);
  await settle();
  calls[2].respond(ok(undefined));
  assert.equal((await second).value.ok, true);
});

test("ağ hatası: kapı çevrimdışına geçer, kayıt bağlantı gelene kadar bekler", async () => {
  const { outbox, storage, gate } = outboxWith();
  await outbox.load();
  const { calls, send } = fakeSender();
  const running = outbox.runDurable(createOp("t1"), send("create"));
  await settle();
  calls[0].respond(fail("network"));
  await settle();
  assert.equal(gate.state, "offline");
  assert.equal(calls.length, 1, "çevrimdışıyken yeniden gönderilmez");
  assert.equal(storage.records.size, 1);

  gate.set("open");
  await settle();
  assert.equal(calls.length, 2);
  calls[1].respond(ok("t1"));
  assert.equal((await running).value.ok, true);
});

test("401: oturum bir kez tazelenir; yine reddedilirse kuyruk donar ve kayıt ASLA atılmaz", async () => {
  const gate = fakeGate("open", { recoverAuth: () => "open" });
  const { outbox, storage } = outboxWith({ gate });
  await outbox.load();
  const { calls, send } = fakeSender();
  const running = outbox.runDurable(createOp("t1"), send("create"));
  await settle();
  calls[0].respond(fail("auth"));
  await settle();
  assert.deepEqual(gate.calls, ["recoverAuth"]);
  calls[1].respond(fail("auth"));
  await settle();
  assert.deepEqual(gate.calls, ["recoverAuth", "freezeAuth"]);
  assert.equal(gate.state, "auth");
  assert.equal(calls.length, 2, "donmuşken gönderilmez");
  assert.equal(storage.records.size, 1, "kayıt cihazda kalır");
  assert.equal(outbox.getSnapshot().gate, "auth");

  // Yeniden giriş: kapı açılınca kayıt gider.
  gate.set("open");
  await settle();
  calls[2].respond(ok("t1"));
  assert.equal((await running).value.ok, true);
  await settle();
  assert.equal(storage.records.size, 0);
});

test("kalıcı hata (çevrimiçi, anlık yazma): kayıt kuyruktan çıkar, hatayı çağıran gösterir", async () => {
  const { outbox, storage } = outboxWith();
  await outbox.load();
  const { calls, send } = fakeSender();
  const running = outbox.runDurable(createOp("t1"), send("create"));
  await settle();
  calls[0].respond(fail("permanent", "Görev kaydedilemedi."));
  assert.deepEqual((await running).value, { ok: false, error: "Görev kaydedilemedi.", deferred: false });
  await settle();
  assert.equal(storage.records.size, 0);
  assert.equal(outbox.getSnapshot().failed.length, 0);
});

test("kalıcı hata (bekleyip sonradan gönderilen): 'Gönderilemedi' listesine girer; Tekrar dene ve Vazgeç", async () => {
  const gate = fakeGate("offline");
  const { outbox, storage } = outboxWith({ gate });
  await outbox.load();
  const replayed = [];
  outbox.setHandler("task", (record) => replayed.push(record));
  const { calls, send } = fakeSender();
  const running = outbox.runDurable(completeOp("gone"), send("complete"));
  gate.set("open");
  await settle();
  calls[0].respond(fail("permanent", "Görev güncellenemedi."));
  const { value } = await running;
  assert.deepEqual(value, { ok: false, error: "Görev güncellenemedi.", deferred: true });
  await settle();
  const [failed] = outbox.getSnapshot().failed;
  assert.equal(failed.status, "failed");
  assert.equal(failed.error, "Görev güncellenemedi.");
  assert.equal(storage.records.get(failed.id).status, "failed", "listede kalan kayıt cihazda saklı");

  outbox.retry(failed.id);
  assert.equal(replayed.length, 1, "Tekrar dene kaydı işleyicisine verir (iyimser hâli yeniden kurar)");
  assert.equal(replayed[0].attempts, 0);
  assert.equal(outbox.getSnapshot().failed.length, 0);
  assert.equal(outbox.getSnapshot().pending.length, 1);

  // İşleyici yeniden gönderir ve yine reddedilir; bu kez Vazgeç.
  const again = outbox.runDurable(replayed[0].op, send("complete-again"), { record: replayed[0] });
  await settle();
  calls[1].respond(fail("permanent", "Görev güncellenemedi."));
  assert.equal((await again).value.deferred, true);
  await settle();
  const [stillFailed] = outbox.getSnapshot().failed;
  outbox.discard(stillFailed.id);
  await settle();
  assert.equal(outbox.getSnapshot().failed.length, 0);
  assert.equal(storage.records.size, 0);
});

test("hatayı gösterecek kimse yoksa (present false) anlık kalıcı hata da listeye girer", async () => {
  const { outbox } = outboxWith();
  await outbox.load();
  const { calls, send } = fakeSender();
  const running = outbox.runDurable(createOp("t1"), send("create"), { present: () => false });
  await settle();
  calls[0].respond(fail("permanent"));
  assert.equal((await running).value.deferred, true);
  assert.equal(outbox.getSnapshot().failed.length, 1);
});

test("fırlatan gönderici kalıcı hataya çevrilir, kuyruk durmaz", async (t) => {
  const original = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = original;
  });
  const { outbox } = outboxWith();
  await outbox.load();
  const thrown = await outbox.runDurable(createOp("t1"), () => Promise.reject(new Error("istemci yok")));
  assert.equal(thrown.value.ok, false);
  const next = await outbox.runDurable(createOp("t2"), () => Promise.resolve(ok("t2")));
  assert.equal(next.value.ok, true);
});

test("drop: kapıda bekleyen kayıt gönderilmeden alınır; yoldaki istek alınamaz", async () => {
  const gate = fakeGate("offline");
  const { outbox, storage } = outboxWith({ gate });
  await outbox.load();
  const { calls, send } = fakeSender();
  const queued = outbox.runDurable(createOp("t1"), send("create"));
  await settle();
  const [record] = outbox.getSnapshot().pending;
  assert.equal(outbox.drop(record.id), true);
  gate.set("open");
  const { value } = await queued;
  assert.equal(value.dropped, true);
  assert.equal(calls.length, 0, "alınan kayıt hiç gönderilmedi");
  await settle();
  assert.equal(storage.records.size, 0);

  const inFlight = outbox.runDurable(createOp("t2"), send("create-2"));
  await settle();
  const sending = outbox.getSnapshot();
  assert.equal(sending.sendingId, sending.pending[0].id);
  assert.equal(outbox.drop(sending.pending[0].id), false, "yoldaki istek geri alınamaz");
  calls[0].respond(ok("t2"));
  assert.equal((await inFlight).value.ok, true);
});

// --- Sayfa kapanıp açılınca ------------------------------------------------------------------------------------------

test("çökme sonrası devam: saklı kayıtlar yeni oturumda sırayla yüklenir, yeni yazmalar onların ardından gider", async () => {
  const storage = createMemoryOutboxStorage();
  const before = outboxWith({ storage, gate: fakeGate("offline") });
  await before.outbox.load();
  void before.outbox.runDurable(createOp("t1"), () => new Promise(() => {}));
  void before.outbox.runDurable(completeOp("t1"), () => new Promise(() => {}));
  void before.outbox.runDurable({ kind: "water.add", logId: "w1", day: "2026-11-11", amountMl: 250 }, () => new Promise(() => {}));
  await settle();
  assert.equal(storage.records.size, 3);
  // Sayfa kapandı: aynı depoyla yeni kuyruk. Başka kullanıcının kaydı yüklenmez.
  storage.records.set("other", { ...[...storage.records.values()][0], id: "other", userId: "user-b" });

  const gate = fakeGate("open");
  const after = outboxWith({ storage, gate });
  const order = [];
  const { calls, send } = fakeSender();
  after.outbox.setHandler("task", (record) => {
    order.push(record.op.kind);
    void after.outbox.runDurable(record.op, send(record.op.kind), { record });
  });
  after.outbox.setHandler("water", (record) => {
    order.push(record.op.kind);
    void after.outbox.runDurable(record.op, send(record.op.kind), { record });
  });
  // Yükleme bitmeden yapılan yeni yazma saklı kayıtların önüne geçmez.
  const fresh = after.outbox.runDurable(completeOp("t1", false), send("fresh-reopen"));
  await after.outbox.load();
  await settle();
  assert.deepEqual(order, ["task.create", "task.complete", "water.add"], "saklı sırayla");
  assert.equal(after.outbox.getSnapshot().pending.filter((record) => record.userId !== USER).length, 0);

  for (let index = 0; index < 4; index += 1) {
    await settle();
    calls[index].respond(ok(undefined));
  }
  await fresh;
  assert.deepEqual(
    calls.map((call) => call.name),
    ["task.create", "task.complete", "water.add", "fresh-reopen"],
    "yeni yazma eskilerin ardından",
  );
  await settle();
  assert.deepEqual([...storage.records.keys()], ["other"], "yalnız başka kullanıcının kaydı kaldı");
});

test("sıra türler arasında da korunur: işleyicisi geç bağlanan türün arkasındaki kayıtlar da bekler; yükleme bir kezdir", async () => {
  const waterOp = { kind: "water.add", logId: "w1", day: "2026-11-11", amountMl: 250 };
  const storage = createMemoryOutboxStorage([
    { id: "r1", seq: 1, userId: USER, op: createOp("t1"), createdAt: 1, attempts: 0, status: "pending", error: null },
    { id: "r2", seq: 2, userId: USER, op: waterOp, createdAt: 2, attempts: 0, status: "pending", error: null },
    { id: "r3", seq: 3, userId: USER, op: completeOp("t1"), createdAt: 3, attempts: 0, status: "pending", error: null },
  ]);
  const { outbox } = outboxWith({ storage });
  const order = [];
  outbox.setHandler("water", (record) => order.push(record.id));
  await Promise.all([outbox.load(), outbox.load()]);
  assert.deepEqual(order, [], "su kaydı öndeki görev kaydını geçmez");
  outbox.setHandler("task", (record) => order.push(record.id));
  assert.deepEqual(order, ["r1", "r2", "r3"]);
  await outbox.load();
  assert.deepEqual(order, ["r1", "r2", "r3"], "ikinci yükleme kayıtları yeniden vermez");
});

test("işleyicisi sonradan bağlanan tür, bağlanınca yeniden yüklenir", async () => {
  const storage = createMemoryOutboxStorage([
    { id: "r1", seq: 1, userId: USER, op: createOp("t1"), createdAt: 1, attempts: 0, status: "pending", error: null },
    { id: "r2", seq: 2, userId: USER, op: createOp("t2"), createdAt: 2, attempts: 3, status: "failed", error: "Görev kaydedilemedi." },
  ]);
  const { outbox } = outboxWith({ storage });
  await outbox.load();
  assert.equal(outbox.getSnapshot().failed.length, 1, "gönderilemeyen kayıt listede, yeniden gönderilmez");
  const replayed = [];
  outbox.setHandler("task", (record) => replayed.push(record.id));
  assert.deepEqual(replayed, ["r1"]);
});

// --- Gönderme kapısı -------------------------------------------------------------------------------------------------

function gateDeps({ online = true, session = "ok", refresh = "ok" } = {}) {
  const state = { online, session, refresh, unreachable: 0, listeners: new Set(), checks: 0 };
  return {
    state,
    setOnline(next) {
      state.online = next;
      state.listeners.forEach((listener) => listener());
    },
    deps: {
      isOnline: () => state.online,
      subscribeConnectivity: (listener) => {
        state.listeners.add(listener);
        return () => state.listeners.delete(listener);
      },
      reportUnreachable: () => {
        state.unreachable += 1;
        state.online = false;
      },
      checkSession: async () => {
        state.checks += 1;
        return state.session;
      },
      refreshSession: async () => state.refresh,
      setTimer: (run, ms) => setTimeout(run, Math.min(ms, 5)),
      clearTimer: (handle) => clearTimeout(handle),
      random: () => 0.5,
    },
  };
}

test("kapı: çevrimdışıyken bekler; bağlantı gelince önce oturumu denetler, sonra açılır", async () => {
  const harness = gateDeps({ online: false });
  const gate = createSendGate(harness.deps);
  assert.equal(gate.state, "offline");
  let opened = false;
  void gate.ready().then(() => {
    opened = true;
  });
  await settle();
  assert.equal(opened, false);
  harness.setOnline(true);
  await settle();
  assert.equal(opened, true);
  assert.equal(harness.state.checks, 1, "bağlantı gelince oturum tazelendi");
  assert.equal(gate.state, "open");
  gate.dispose();
});

test("kapı: oturum yoksa donar (auth); başka sekmede giriş yapılınca wake ile açılır", async () => {
  const harness = gateDeps({ session: "none" });
  const gate = createSendGate(harness.deps);
  let opened = false;
  void gate.ready().then(() => {
    opened = true;
  });
  await settle();
  assert.equal(gate.state, "auth");
  assert.equal(opened, false);
  gate.wake();
  await settle();
  assert.equal(gate.state, "auth", "oturum hâlâ yoksa donuk kalır");
  harness.state.session = "ok";
  gate.wake();
  await settle();
  assert.equal(opened, true);
  assert.equal(gate.state, "open");
  gate.dispose();
});

test("kapı: 401 sonrası tazeleme başarısızsa auth'a, ağ yoksa çevrimdışına geçer", async () => {
  const harness = gateDeps({ refresh: "none" });
  const gate = createSendGate(harness.deps);
  await gate.ready();
  await gate.recoverAuth();
  assert.equal(gate.state, "auth");
  gate.dispose();

  const network = gateDeps({ refresh: "network" });
  const offlineGate = createSendGate(network.deps);
  await offlineGate.ready();
  await offlineGate.recoverAuth();
  assert.equal(offlineGate.state, "offline");
  assert.equal(network.state.unreachable, 1);
  offlineGate.dispose();
});

test("kapı: bekleme artarak 60 sn'ye çıkar; kapatılan kapı bekleyeni sonlandırır", async () => {
  assert.equal(backoffDelay(1, () => 0.5), 1_000);
  assert.equal(backoffDelay(3, () => 0.5), 4_000);
  assert.equal(backoffDelay(20, () => 0.5), 60_000);
  assert.ok(backoffDelay(1, () => 0) >= 800 && backoffDelay(1, () => 1) <= 1_200);

  const harness = gateDeps({ online: false });
  const gate = createSendGate(harness.deps);
  const waiting = gate.ready();
  gate.dispose();
  await assert.rejects(waiting, GateClosedError);
});

// --- Hata türleri ve kimlik ----------------------------------------------------------------------------------------

test("hata türü: ağ, oturum, geçici ve kalıcı ayrımı", () => {
  assert.equal(classifyRpcFailure({ code: "", message: "TypeError: Failed to fetch" }, 0), "network");
  assert.equal(classifyRpcFailure({ code: "PGRST301", message: "JWT expired" }, 401), "auth");
  assert.equal(classifyRpcFailure({ code: "42501" }, 401), "auth");
  assert.equal(classifyRpcFailure({ code: "PGRST202" }, 404), "transient", "fonksiyon henüz şema önbelleğinde yok");
  assert.equal(classifyRpcFailure({ code: "" }, 503), "transient");
  assert.equal(classifyRpcFailure({ code: "" }, 429), "transient");
  assert.equal(classifyRpcFailure({ code: "P0001", message: "Task not found" }, 400), "permanent");
  assert.equal(classifyRpcFailure({ code: "42501" }, 403), "permanent", "RLS / yetki");
  assert.equal(classifyRpcFailure({ code: "23505" }, 409), "permanent", "kimlik çakışması");
});

test("istemci kimliği UUID v4'tür ve her seferinde farklıdır", () => {
  const ids = new Set(Array.from({ length: 200 }, createClientId));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.ok(isUuid(id), id);
  assert.equal(isUuid("tmp-abc"), false);
});

// --- Okuma önbelleği ------------------------------------------------------------------------------------------------

test("önbellek: kullanıcıya bağlıdır; kullanıcı yokken kapalı; başka hesap okuyamaz; çıkışta silinir", async (t) => {
  const { createMemoryCacheBackend, setCacheBackend, setCacheUser, readCache, writeCache, pruneCache, clearCache } =
    readCacheModule;
  const backend = createMemoryCacheBackend();
  setCacheBackend(backend);
  t.after(() => {
    setCacheBackend(null);
    setCacheUser(null);
  });

  setCacheUser(null);
  await writeCache("tasks:a", [1]);
  assert.equal(backend.entries.size, 0, "kullanıcı bilinmiyorsa yazılmaz");

  setCacheUser("user-a");
  await writeCache("tasks:a", [1, 2], 1_700_000_000_000);
  assert.deepEqual(await readCache("tasks:a"), { data: [1, 2], savedAt: 1_700_000_000_000 });
  assert.equal(await readCache("tasks:yok"), null);

  setCacheUser("user-b");
  assert.equal(await readCache("tasks:a"), null, "başka hesap öncekinin verisini görmez");
  await writeCache("tasks:a", ["b"]);
  await pruneCache("user-b");
  assert.deepEqual([...backend.entries.values()].map((entry) => entry.userId), ["user-b"], "açılışta başka hesapların girdileri silinir");

  await writeCache("eski", 1, Date.now() - 60 * 24 * 60 * 60 * 1000);
  await pruneCache("user-b");
  assert.equal(await readCache("eski"), null, "45 günden eski girdi silinir");

  await clearCache();
  assert.equal(backend.entries.size, 0);
});

test("önbellek: önekle geçersiz kılma yalnız oturumdaki kullanıcının o önekli girdilerini siler", async (t) => {
  const { createMemoryCacheBackend, setCacheBackend, setCacheUser, readCache, writeCache, invalidateCache } = readCacheModule;
  const backend = createMemoryCacheBackend();
  setCacheBackend(backend);
  t.after(() => {
    setCacheBackend(null);
    setCacheUser(null);
  });

  setCacheUser("user-a");
  await writeCache("nutrition:day:2026-11-11", { water_ml: 500 });
  await writeCache("nutrition:week:2026-11-11", [1]);
  await writeCache("tasks:2026-11-01:2026-11-30", [1]);
  setCacheUser("user-b");
  await writeCache("nutrition:day:2026-11-11", { water_ml: 0 });

  setCacheUser("user-a");
  await invalidateCache("nutrition:");
  assert.equal(await readCache("nutrition:day:2026-11-11"), null);
  assert.equal(await readCache("nutrition:week:2026-11-11"), null);
  assert.deepEqual((await readCache("tasks:2026-11-01:2026-11-30"))?.data, [1], "başka önek kalır");
  assert.equal(
    [...backend.entries.values()].filter((entry) => entry.userId === "user-b").length,
    1,
    "başka hesabın girdisine dokunulmaz",
  );

  setCacheUser(null);
  await invalidateCache("tasks:");
  setCacheUser("user-a");
  assert.notEqual(await readCache("tasks:2026-11-01:2026-11-30"), null, "kullanıcı bilinmiyorsa bir şey silinmez");
});

test("son güncelleme metni: bugünse saat, değilse gün ve saat", () => {
  const now = Date.parse("2026-11-11T12:00:00+03:00");
  assert.equal(lastUpdatedLabel(Date.parse("2026-11-11T09:05:00+03:00"), now), "Son güncelleme 09:05");
  assert.match(lastUpdatedLabel(Date.parse("2026-11-09T14:32:00+03:00"), now), /^Son güncelleme 9 Kas\S* 14:32$/);
});

// --- Su kuyruğu ------------------------------------------------------------------------------------------------------

const DAY = "2026-11-11";
const server = (logs, fetchedAt = 100) => ({
  day: DAY,
  waterMl: logs.reduce((sum, log) => sum + log.amount_ml, 0),
  logs,
  fetchedAt,
});

function waterHarness(gate = fakeGate("offline")) {
  const { outbox, storage } = outboxWith({ gate });
  const sent = [];
  const responses = [];
  const send = {
    add: (logId, day, amountMl) => {
      sent.push(["add", logId, day, amountMl]);
      const response = deferred();
      responses.push(response.resolve);
      return response.promise;
    },
    remove: (logId) => {
      sent.push(["remove", logId]);
      const response = deferred();
      responses.push(response.resolve);
      return response.promise;
    },
  };
  let clock = 200;
  let ids = 0;
  const water = createWaterQueue(outbox, send, { clock: () => (clock += 10), createId: () => `log-${(ids += 1)}` });
  return { outbox, storage, gate, water, sent, responses };
}

test("su: çevrimdışı ekleme hemen sayılır, kuyrukta bekler; gönderilmemişi '−' ağa gitmeden düşürür", async () => {
  const { outbox, storage, water, sent } = waterHarness();
  await outbox.load();
  water.add(DAY, 250);
  water.add(DAY, 250);
  await settle();
  assert.equal(waterView(server([]), water.getOps()).waterMl, 500);
  assert.equal(storage.records.size, 2, "iki ekleme cihazda");
  const last = water.getOps().at(-1);
  assert.equal(last.status, "queued");
  assert.equal(last.logId, "log-2", "kimlik baştan bellidir");
  assert.equal(water.drop(last.key), true);
  await settle();
  assert.equal(waterView(server([]), water.getOps()).waterMl, 250);
  assert.equal(sent.length, 0);
});

test("su: bağlantı gelince sırayla ve istemci kimliğiyle gider; yazılan, yeni okumaya kadar 'done' sayılır", async () => {
  const { outbox, gate, water, sent, responses } = waterHarness();
  await outbox.load();
  const written = [];
  water.onWritten((info) => written.push(info.idle));
  water.add(DAY, 250);
  water.add(DAY, 500);
  gate.set("open");
  await settle();
  assert.deepEqual(sent, [["add", "log-1", DAY, 250]]);
  responses[0](ok("log-1"));
  await settle();
  assert.deepEqual(sent[1], ["add", "log-2", DAY, 500]);
  assert.equal(waterView(server([]), water.getOps()).waterMl, 750, "biten ekleme okuma gelene kadar sayılır");
  responses[1](ok("log-2"));
  await settle();
  assert.deepEqual(written, [false, true]);
  // Yazmadan sonra başlayan okuma iki kaydı da içerir: biten işlemler ayıklanır, çift sayım yok.
  water.prune({ day: DAY, fetchedAt: 10_000 });
  const fresh = server([{ id: "log-1", amount_ml: 250 }, { id: "log-2", amount_ml: 500 }], 10_000);
  assert.equal(water.getOps().length, 0);
  assert.equal(waterView(fresh, water.getOps()).waterMl, 750);
});

test("su: gönderilmekte olan eklemenin geri alınması kimliğiyle silmeyi ardına koyar", async () => {
  const { outbox, gate, water, sent, responses } = waterHarness(fakeGate("open"));
  await outbox.load();
  water.add(DAY, 250);
  await settle();
  const sending = water.getOps()[0];
  assert.equal(sending.status, "sending");
  water.remove(sending.logId, DAY, 250);
  assert.equal(waterView(server([]), water.getOps()).waterMl, 0, "silinecek ekleme sayılmaz");
  responses[0](ok("log-1"));
  await settle();
  responses[1](ok(undefined));
  await settle();
  assert.deepEqual(sent, [["add", "log-1", DAY, 250], ["remove", "log-1"]]);
  assert.equal(gate.state, "open");
});

test("su: anlık hata dinleyene gider (Tekrar dene yeni kayıtla); dinleyen yoksa listeye girer", async () => {
  const { outbox, water, responses, sent } = waterHarness(fakeGate("open"));
  await outbox.load();
  const failures = [];
  const unsubscribe = water.onFailure((failure) => failures.push(failure));
  water.add(DAY, 250);
  await settle();
  responses[0](fail("permanent", "Su kaydedilemedi."));
  await settle();
  assert.equal(failures.length, 1);
  assert.equal(failures[0].error, "Su kaydedilemedi.");
  assert.equal(outbox.getSnapshot().failed.length, 0);
  failures[0].retry();
  await settle();
  assert.equal(sent.at(-1)[0], "add");
  assert.notEqual(sent.at(-1)[1], "log-1", "tekrar yeni kimlikle (reddedilen kayıt yazılmadı)");
  responses[1](ok("x"));
  await settle();

  unsubscribe();
  water.add(DAY, 250);
  await settle();
  responses[2](fail("permanent", "Su kaydedilemedi."));
  await settle();
  assert.equal(outbox.getSnapshot().failed.length, 1, "Beslenme açık değilken hata kaybolmaz");
});

// --- Görev denetleyicisi + kalıcı kuyruk ------------------------------------------------------------------------------

const RANGE = { from: "2026-10-26", to: "2026-12-06" };

function row(overrides = {}) {
  return {
    id: "task-1",
    title: "Raporu bitir",
    description: null,
    status: "todo",
    priority: "medium",
    due_date: "2026-11-02",
    start_time: "2026-11-02T11:00:00+00:00",
    end_time: "2026-11-02T12:00:00+00:00",
    completed_at: null,
    created_at: "2026-10-29T08:00:00+00:00",
    xp_reward: 10,
    category: "İş",
    color: "blue",
    ...overrides,
  };
}
const task = (overrides = {}) => mapTaskListRows([row(overrides)])[0];

function durableHarness({ storage = createMemoryOutboxStorage(), gate = fakeGate("offline"), initial = [task()] } = {}) {
  const { outbox } = outboxWith({ storage, gate });
  const state = { tasks: [...initial], settled: [] };
  const ids = createTaskIdRegistry();
  const journal = createOptimisticJournal();
  const sent = [];
  const responses = [];
  const respond = (name, args) => {
    sent.push({ name, args });
    const response = deferred();
    responses.push(response.resolve);
    return response.promise;
  };
  let uuid = 0;
  const controller = createTaskMutationController({
    queue: outbox.queue,
    api: { create: (values) => respond("legacy-create", values), setCompletion: (target) => respond("legacy-completion", target) },
    ids,
    journal,
    durable: {
      outbox,
      create: (taskId, values) => respond("create", { taskId, title: values.title }),
      setCompletion: (taskId, completed) => respond("completion", { taskId, completed }),
    },
    hooks: {
      apply: (transform) => {
        state.tasks = transform(state.tasks, RANGE);
      },
      find: (id) => state.tasks.find((item) => item.id === id) ?? null,
      settled: (info) => state.settled.push(info),
    },
    now: () => new Date("2026-11-02T10:00:00Z"),
    createId: () => "tmp-1",
    createClientTaskId: () => `9a000000-0000-4000-8000-00000000000${(uuid += 1)}`,
  });
  outbox.setHandler("task", (record) => controller.replay(record));
  return { outbox, storage, gate, state, ids, journal, controller, sent, responses };
}

function newValues(overrides = {}) {
  return { ...taskToFormValues(task()), title: "Yeni görev", startTime: "15:00", endTime: "16:00", ...overrides };
}

test("çevrimdışı ekleme ve tamamlama: hemen yansır, saklanır; bağlantı gelince sırayla aynı kimlikle gider", async () => {
  const { outbox, storage, gate, state, controller, sent, responses } = durableHarness();
  await outbox.load();
  const { task: created, settled: createSettled } = controller.create(newValues());
  assert.equal(created.id, "9a000000-0000-4000-8000-000000000001", "kimliği istemci üretir (UUID)");
  const { settled: toggleSettled } = controller.toggle(created);
  assert.equal(state.tasks.find((item) => item.id === created.id).status, "done", "tamamlama da hemen yansır");
  await settle();
  assert.equal(sent.length, 0, "çevrimdışıyken istek yok");
  assert.deepEqual(
    [...storage.records.values()].map((record) => record.op.kind),
    ["task.create", "task.complete"],
  );

  gate.set("open");
  await settle();
  assert.deepEqual(sent.map((call) => call.name), ["create"]);
  assert.equal(sent[0].args.taskId, created.id);
  responses[0](ok(created.id));
  await settle();
  assert.deepEqual(sent[1], { name: "completion", args: { taskId: created.id, completed: true } });
  responses[1](ok(undefined));
  assert.deepEqual(await createSettled, { ok: true, data: undefined });
  assert.deepEqual(await toggleSettled, { ok: true, data: undefined });
  await settle();
  assert.equal(storage.records.size, 0);
});

test("sayfa kapanıp açıldı: bekleyen ekleme ve tamamlama yeniden kurulur ve aynı kimlikle, sırayla gönderilir", async () => {
  const storage = createMemoryOutboxStorage();
  const before = durableHarness({ storage });
  await before.outbox.load();
  const { task: created } = before.controller.create(newValues({ title: "Uçakta eklendi" }));
  before.controller.toggle(created);
  before.controller.toggle(before.state.tasks.find((item) => item.id === "task-1"));
  await settle();
  assert.equal(storage.records.size, 3);

  // Yeni oturum: liste sunucudan okunur (eklenen görev henüz yok), saklı kayıtlar günlüğe girer.
  const after = durableHarness({ storage, gate: fakeGate("offline"), initial: [] });
  await after.outbox.load();
  await settle();
  const serverList = [task()];
  const shown = after.journal.apply(serverList, RANGE);
  assert.deepEqual(
    shown.map((item) => [item.title, item.status]),
    [["Raporu bitir", "done"], ["Uçakta eklendi", "done"]],
    "okumanın üstüne bekleyen ekleme ve tamamlamalar uygulanır",
  );
  assert.equal(shown[1].id, created.id, "geçici kimlik eşlemesi gerekmez: kimlik aynı");

  after.gate.set("open");
  for (let index = 0; index < 3; index += 1) {
    await settle();
    after.responses[index](ok(index === 0 ? created.id : undefined));
  }
  await settle();
  assert.deepEqual(
    after.sent.map((call) => [call.name, call.args.taskId]),
    [
      ["create", created.id],
      ["completion", created.id],
      ["completion", "task-1"],
    ],
  );
  assert.equal(storage.records.size, 0);
});

test("ekleme sonradan reddedilirse görev geri alınır, bağlı tamamlama gönderilmez, ekleme listeye girer", async () => {
  const { outbox, gate, state, controller, sent, responses } = durableHarness();
  await outbox.load();
  const { task: created, settled } = controller.create(newValues());
  const toggled = controller.toggle(created);
  gate.set("open");
  await settle();
  responses[0](fail("permanent"));
  const result = await settled;
  assert.equal(result.ok, false);
  assert.equal(result.deferred, true, "çevrimdışı yazmanın hatası listededir; çağıran ayrıca bildirmez");
  assert.deepEqual(await toggled.settled, { ok: true, data: undefined }, "görev zaten geri alındı");
  assert.equal(sent.filter((call) => call.name === "completion").length, 0);
  assert.equal(state.tasks.some((item) => item.id === created.id), false);
  const [failed] = outbox.getSnapshot().failed;
  assert.equal(failed.op.kind, "task.create");

  // "Tekrar dene": görev yeniden listeye girer ve aynı kimlikle gider.
  outbox.retry(failed.id);
  assert.equal(state.tasks.some((item) => item.id === created.id), true);
  await settle();
  assert.deepEqual(sent.at(-1), { name: "create", args: { taskId: created.id, title: "Yeni görev" } });
});

test("son görev yazması bitince 'boşaldı' sayılır (arkada su yazması kalsa da liste yeniden okunur)", async () => {
  const { outbox, gate, state, controller, responses } = durableHarness({ gate: fakeGate("open") });
  await outbox.load();
  controller.toggle(state.tasks[0]);
  void outbox.runDurable({ kind: "water.add", logId: "w1", day: "2026-11-02", amountMl: 250 }, () => new Promise(() => {}));
  await settle();
  responses[0](ok(undefined));
  await settle();
  assert.deepEqual(state.settled, [{ ok: true, idle: true }]);
  assert.equal(gate.state, "open");
});

test("tekrarlı ekleme kalıcı kuyruğa girmez: geçici kimlikle, bellekteki sıradan gider", async () => {
  const { outbox, storage, controller, sent, gate } = durableHarness({ gate: fakeGate("open") });
  await outbox.load();
  const { task: created } = controller.create(newValues({ recurrence: { kind: "daily", weekdays: [], monthDay: null, endsOn: null } }));
  assert.equal(created.id, "tmp-1");
  controller.toggle(created);
  await settle();
  assert.deepEqual(sent.map((call) => call.name), ["legacy-create"]);
  assert.equal(storage.records.size, 0, "geçici kimlikli yazmalar saklanmaz");
  assert.equal(gate.state, "open");
});
