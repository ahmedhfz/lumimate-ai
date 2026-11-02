import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// İyimser görev yazmaları: denetleyici (lib/features/tasks/mutation-controller.ts) sahte API ve sıra kuyruğuyla
// sürülür. Ağ yoktur; her sunucu cevabı testte elle çözülür, böylece sıralama ve geri alma adım adım doğrulanır.
registerRouteHooks();

const { createTaskMutationController } = await import("../../lib/features/tasks/mutation-controller.ts");
const { createSerialQueue } = await import("../../lib/features/tasks/mutation-queue.ts");
const { createOptimisticJournal, createTaskIdRegistry, isTempTaskId, upsertTask, xpRewardForPriority } = await import(
  "../../lib/features/tasks/optimistic.ts"
);
const { taskFailureMessage, taskFailureToastText } = await import("../../lib/features/tasks/feedback.ts");
const { mapTaskListRows } = await import("../../lib/features/tasks/mappers.ts");
const { taskToFormValues } = await import("../../components/tasks/task-visuals.ts");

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

function deferred() {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Bekleyen mikro görevleri ve zincirlenmiş then'leri boşaltır. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** Her çağrıyı kaydeden, cevabı testin elle verdiği sahte görev API'si. */
function fakeApi() {
  const calls = [];
  const call = (name, args) => {
    const response = deferred();
    calls.push({ name, args, respond: response.resolve });
    return response.promise;
  };
  return {
    calls,
    api: {
      create: (values) => call("create", values),
      update: (id, values) => call("update", { id, values }),
      setCompletion: (target) => call("setCompletion", target),
      archive: (id) => call("archive", id),
      restore: (target) => call("restore", target),
    },
  };
}

function harness(initial = [task()]) {
  const { api, calls } = fakeApi();
  const state = { tasks: [...initial], settled: [] };
  const ids = createTaskIdRegistry();
  const journal = createOptimisticJournal();
  let sequence = 0;
  const controller = createTaskMutationController({
    queue: createSerialQueue(),
    api,
    ids,
    journal,
    hooks: {
      apply: (transform) => {
        state.tasks = transform(state.tasks, RANGE);
      },
      find: (id) => state.tasks.find((item) => item.id === id) ?? null,
      settled: (info) => state.settled.push(info),
    },
    now: () => new Date("2026-11-02T10:00:00Z"),
    createId: () => `tmp-${(sequence += 1)}`,
  });
  return { state, calls, controller, ids, journal };
}

const ok = (data) => ({ ok: true, data });
const fail = (error = "Görev kaydedilemedi.") => ({ ok: false, error });
const titles = (tasks) => tasks.map((item) => item.title);

function newValues(overrides = {}) {
  return { ...taskToFormValues(task()), title: "Yeni görev", startTime: "15:00", endTime: "16:00", ...overrides };
}

// --- Ekleme ------------------------------------------------------------------------------------------------------

test("ekleme: görev sunucuyu beklemeden geçici kimlikle listeye girer, başarıda kimlik sunucuya bağlanır", async () => {
  const { state, calls, controller, ids } = harness();
  const { task: created, settled } = controller.create(newValues({ priority: "high" }));

  assert.equal(created.id, "tmp-1");
  assert.ok(isTempTaskId(created.id));
  assert.deepEqual(titles(state.tasks), ["Raporu bitir", "Yeni görev"]);
  assert.equal(created.xpReward, 20, "XP sunucunun öncelik kuralıyla aynı");
  assert.equal(created.status, "todo");

  await flush();
  assert.equal(calls.length, 1);
  calls[0].respond(ok("server-9"));
  assert.deepEqual(await settled, { ok: true, data: undefined });
  assert.equal(ids.resolve("tmp-1"), "server-9");
  assert.deepEqual(state.settled, [{ ok: true, idle: true }]);
  // Görev listede ilk kimliğiyle kalır (açık panel ve liste anahtarı değişmez); sunucu listesi geri eşlenir.
  assert.equal(state.tasks[1].id, "tmp-1");
  assert.equal(ids.toClient([task({ id: "server-9" })])[0].id, "tmp-1");
});

test("ekleme hatası: görev listeden kalkar ve hata sonucu döner", async () => {
  const { state, calls, controller } = harness();
  const { settled } = controller.create(newValues());
  await flush();
  calls[0].respond(fail());
  assert.deepEqual(await settled, { ok: false, error: "Görev kaydedilemedi." });
  assert.deepEqual(titles(state.tasks), ["Raporu bitir"]);
  assert.deepEqual(state.settled, [{ ok: false, idle: true }]);
});

test("aralık dışına eklenen görev listeye girmez (yüklü aralığı bozmaz)", () => {
  const { state, controller } = harness();
  controller.create(newValues({ dueDate: "2027-03-01" }));
  assert.deepEqual(titles(state.tasks), ["Raporu bitir"]);
});

// --- Geçici kimliğe bağlı işlemler ----------------------------------------------------------------------------------

test("geçici görevi hemen tamamlamak: istek oluşturmadan sonra ve sunucu kimliğiyle gider", async () => {
  const { state, calls, controller } = harness();
  const { task: created } = controller.create(newValues());
  const toggled = controller.toggle(created);

  assert.equal(state.tasks.find((item) => item.id === "tmp-1").status, "done", "tamamlama da iyimser");
  await flush();
  assert.deepEqual(
    calls.map((call) => call.name),
    ["create"],
    "tamamlama oluşturma bitmeden sunucuya gitmez",
  );

  calls[0].respond(ok("server-9"));
  await flush();
  assert.deepEqual(
    calls.map((call) => call.name),
    ["create", "setCompletion"],
  );
  assert.equal(calls[1].args.id, "server-9");
  assert.equal(calls[1].args.status, "todo", "toggleTaskStatus mevcut duruma göre tamamlar");
  calls[1].respond(ok(undefined));
  assert.deepEqual(await toggled.settled, { ok: true, data: undefined });
  assert.deepEqual(state.settled, [
    { ok: true, idle: false },
    { ok: true, idle: true },
  ]);
});

test("geçici görevi hemen silmek: arşivleme sunucu kimliğiyle ve sırayla gider", async () => {
  const { state, calls, controller } = harness();
  controller.create(newValues());
  const removed = controller.remove("tmp-1");
  assert.equal(removed.task.title, "Yeni görev");
  assert.deepEqual(titles(state.tasks), ["Raporu bitir"]);

  await flush();
  calls[0].respond(ok("server-9"));
  await flush();
  assert.equal(calls[1].name, "archive");
  assert.equal(calls[1].args, "server-9");
  calls[1].respond(ok("server-9"));
  assert.deepEqual(await removed.settled, { ok: true, data: undefined });
});

test("oluşturma başarısızsa bağlı istekler sunucuya gitmez ve hata yalnız oluşturmadan gelir", async () => {
  const { state, calls, controller } = harness();
  const created = controller.create(newValues());
  const toggled = controller.toggle(created.task);
  await flush();
  calls[0].respond(fail());

  assert.deepEqual(await created.settled, { ok: false, error: "Görev kaydedilemedi." });
  assert.deepEqual(await toggled.settled, { ok: true, data: undefined }, "görev zaten geri alındı; ikinci hata yok");
  assert.equal(calls.length, 1, "tamamlama isteği gönderilmedi");
  assert.deepEqual(titles(state.tasks), ["Raporu bitir"]);
});

test("kullanıcı geçici görevi sildiyse oluşturma hatası istenen son durumdur (hata bildirilmez)", async () => {
  const { calls, controller } = harness();
  const created = controller.create(newValues());
  const removed = controller.remove("tmp-1");
  await flush();
  calls[0].respond(fail());
  assert.deepEqual(await created.settled, { ok: true, data: undefined });
  assert.deepEqual(await removed.settled, { ok: true, data: undefined });
  assert.equal(calls.length, 1);
});

// --- Düzenleme ve erteleme ------------------------------------------------------------------------------------------

test("düzenleme iyimser: değişiklik hemen görünür, hata yalnız form alanlarını geri alır", async () => {
  const original = task();
  const { state, calls, controller } = harness([original]);
  const edited = controller.update("task-1", { ...taskToFormValues(original), title: "Raporu gönder", priority: "urgent" });
  assert.equal(state.tasks[0].title, "Raporu gönder");
  assert.equal(state.tasks[0].xpReward, 30);

  // Araya giren tamamlama (sunucuda başarılı) düzenlemenin geri alınmasıyla kaybolmaz.
  const toggled = controller.toggle(state.tasks[0]);
  await flush();
  calls[0].respond(fail());
  assert.deepEqual(await edited.settled, { ok: false, error: "Görev kaydedilemedi." });
  assert.equal(state.tasks[0].title, "Raporu bitir");
  assert.equal(state.tasks[0].xpReward, 10);
  assert.equal(state.tasks[0].status, "done", "tamamlama korunur");

  await flush();
  calls[1].respond(ok(undefined));
  assert.deepEqual(await toggled.settled, { ok: true, data: undefined });
  assert.deepEqual(state.settled.at(-1), { ok: true, idle: true });
});

test("erteleme aralık dışına taşırsa görev listeden çıkar, hata olursa geri gelir", async () => {
  const original = task();
  const { state, calls, controller } = harness([original]);
  const moved = controller.update("task-1", { ...taskToFormValues(original), dueDate: "2027-01-04" });
  assert.equal(state.tasks.length, 0);
  await flush();
  calls[0].respond(fail());
  await moved.settled;
  assert.deepEqual(titles(state.tasks), ["Raporu bitir"]);
  assert.equal(state.tasks[0].dueDate, "2026-11-02");
});

test("bitişsiz göreve bitiş eklemek iyimser görevde hasEndTime'ı açar", () => {
  const { state, controller } = harness([task({ end_time: null })]);
  assert.equal(state.tasks[0].hasEndTime, false);
  controller.update("task-1", { ...taskToFormValues(state.tasks[0]), endTime: "16:00" });
  assert.equal(state.tasks[0].hasEndTime, true);
  assert.equal(state.tasks[0].endTime, "16:00");
});

// --- Tamamlama -----------------------------------------------------------------------------------------------------

test("tamamlama hatası: durum ve tamamlanma zamanı geri döner", async () => {
  const { state, calls, controller } = harness();
  const toggled = controller.toggle(state.tasks[0]);
  assert.equal(state.tasks[0].status, "done");
  assert.equal(state.tasks[0].completedAt, "2026-11-02T10:00:00.000Z");
  await flush();
  calls[0].respond(fail("Görev güncellenemedi."));
  assert.deepEqual(await toggled.settled, { ok: false, error: "Görev güncellenemedi." });
  assert.equal(state.tasks[0].status, "todo");
  assert.equal(state.tasks[0].completedAt, undefined);
});

test("fırlatan istek başarısız sonuca çevrilir ve kuyruk durmaz", async (t) => {
  const original = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = original;
  });
  const state = { tasks: [task()] };
  const throwing = createTaskMutationController({
    queue: createSerialQueue(),
    api: { setCompletion: () => Promise.reject(new Error("istemci yok")) },
    ids: createTaskIdRegistry(),
    journal: createOptimisticJournal(),
    hooks: {
      apply: (transform) => {
        state.tasks = transform(state.tasks, RANGE);
      },
      find: (id) => state.tasks.find((item) => item.id === id) ?? null,
      settled: () => {},
    },
  });
  const result = await throwing.toggle(state.tasks[0]).settled;
  assert.equal(result.ok, false);
  assert.equal(state.tasks[0].status, "todo");
});

// --- Silme ve geri yükleme -----------------------------------------------------------------------------------------

test("silme iyimser: görev hemen kalkar; sunucu hatasında geri gelir", async () => {
  const { state, calls, controller } = harness();
  const removed = controller.remove("task-1");
  assert.equal(state.tasks.length, 0);
  await flush();
  calls[0].respond(fail("Görev silinemedi."));
  assert.deepEqual(await removed.settled, { ok: false, error: "Görev silinemedi." });
  assert.deepEqual(titles(state.tasks), ["Raporu bitir"]);
});

test("listede olmayan görev silinmez ve istek gitmez", async () => {
  const { calls, controller } = harness();
  const removed = controller.remove("yok");
  assert.equal(removed.task, null);
  assert.equal((await removed.settled).ok, false);
  assert.equal(calls.length, 0);
});

test("geri yükleme iyimser ve silmeden sonra sunucuya gider", async () => {
  const { state, calls, controller } = harness();
  const removed = controller.remove("task-1");
  const restored = controller.restore(removed.task);
  assert.deepEqual(titles(state.tasks), ["Raporu bitir"], "görev hemen geri döner");

  await flush();
  assert.deepEqual(
    calls.map((call) => call.name),
    ["archive"],
  );
  calls[0].respond(ok("task-1"));
  await flush();
  assert.equal(calls[1].name, "restore");
  assert.equal(calls[1].args.id, "task-1");
  calls[1].respond(ok("task-1"));
  assert.deepEqual(await removed.settled, { ok: true, data: undefined });
  assert.deepEqual(await restored.settled, { ok: true, data: undefined });
  assert.deepEqual(titles(state.tasks), ["Raporu bitir"]);
});

test("silme başarısız ama kullanıcı geri aldıysa: hata yok, geri yükleme sunucuya gitmez, görev bir kez listede", async () => {
  const { state, calls, controller } = harness();
  const removed = controller.remove("task-1");
  const restored = controller.restore(removed.task);
  await flush();
  calls[0].respond(fail("Görev silinemedi."));
  assert.deepEqual(await removed.settled, { ok: true, data: undefined });
  assert.deepEqual(await restored.settled, { ok: true, data: undefined });
  assert.equal(calls.length, 1, "görev sunucuda hiç silinmedi; geri yükleme gönderilmez");
  assert.deepEqual(titles(state.tasks), ["Raporu bitir"]);
});

test("geri yükleme hatası: görev yeniden kalkar", async () => {
  const { state, calls, controller } = harness();
  const removed = controller.remove("task-1");
  await flush();
  calls[0].respond(ok("task-1"));
  await removed.settled;

  const restored = controller.restore(removed.task);
  assert.equal(state.tasks.length, 1);
  await flush();
  calls[1].respond(fail("Görev geri alınamadı."));
  assert.deepEqual(await restored.settled, { ok: false, error: "Görev geri alınamadı." });
  assert.equal(state.tasks.length, 0);
});

test("silinmiş görevin başarısız düzenlemesi görevi geri getirmez", async () => {
  const original = task();
  const { state, calls, controller } = harness([original]);
  const edited = controller.update("task-1", { ...taskToFormValues(original), title: "Yeni ad" });
  controller.remove("task-1");
  await flush();
  calls[0].respond(fail());
  await edited.settled;
  assert.equal(state.tasks.length, 0);
});

// --- Saf parçalar ----------------------------------------------------------------------------------------------------

test("upsertTask aralıktaki görevi saate göre sıralar, aralık dışındakini çıkarır", () => {
  const morning = task({ id: "a", title: "Sabah", start_time: "2026-11-02T06:00:00+00:00" });
  const noon = task({ id: "b", title: "Öğle", start_time: "2026-11-02T10:00:00+00:00" });
  const list = upsertTask(noon)([morning], RANGE);
  assert.deepEqual(titles(upsertTask({ ...morning, startTime: "23:00" })(list, RANGE)), ["Öğle", "Sabah"]);
  assert.deepEqual(titles(upsertTask({ ...noon, dueDate: "2030-01-01" })(list, RANGE)), ["Sabah"]);
  assert.deepEqual(upsertTask(noon)([], null), [], "aralık bilinmiyorsa eklenmez");
});

test("XP ödülü sunucu kuralıyla aynı (acil 30, yüksek 20, diğer 10)", () => {
  assert.deepEqual(["low", "medium", "high", "urgent"].map(xpRewardForPriority), [10, 10, 20, 30]);
});

test("kimlik kaydı: başarısız oluşturma ve bilinmeyen geçici kimlik çözülmez, kalıcı kimlik aynen gider", () => {
  const ids = createTaskIdRegistry();
  assert.equal(ids.resolve("task-1"), "task-1");
  assert.equal(ids.resolve("tmp-x"), null);
  ids.link("tmp-a", "srv-a");
  ids.fail("tmp-b");
  assert.equal(ids.resolve("tmp-a"), "srv-a");
  assert.equal(ids.resolve("tmp-b"), null);
  const list = [task({ id: "task-1" })];
  assert.equal(ids.toClient(list), list, "eşlenecek kimlik yoksa aynı dizi");
});

// --- Hata metinleri ----------------------------------------------------------------------------------------------------

test("hata metinleri: çevrimdışıysa neden, değilse çözüm söylenir; art arda hatalar sayıyla birleşir", () => {
  assert.equal(taskFailureToastText("create", false), "Görev eklenemedi");
  assert.equal(taskFailureToastText("complete", true), "Bağlantı yok · Görev tamamlanamadı");
  assert.equal(taskFailureToastText("postpone", false, 3), "3 görev ertelenemedi");
  assert.equal(taskFailureToastText("update", false, 2), "2 değişiklik kaydedilemedi");
  assert.equal(taskFailureMessage("complete", false), "Görev tamamlanamadı. Birazdan tekrar dene.");
  assert.equal(taskFailureMessage("delete", true), "Bağlantı yok. Görev silinemedi, bağlanınca tekrar dene.");
});

// --- Okuma ile yazmanın yarışı (değişiklik günlüğü) ------------------------------------------------------------------

test("havadaki okuma atılmaz: yazmadan önce başlayıp sonra dönen okumaya iyimser değişiklik uygulanır", async () => {
  const { state, calls, controller, journal } = harness();
  // Aralık değişimi okuması başladı (sunucu listesi: görev açık).
  const readBefore = journal.startRead();
  const serverList = [task()];
  const toggled = controller.toggle(state.tasks[0]);

  // Okuma yazma sürerken döner: tamamlama kaybolmaz.
  assert.equal(journal.apply(serverList, RANGE)[0].status, "done");
  journal.commit(readBefore);
  assert.equal(journal.size, 1, "sonuç gelmeden günlükten çıkmaz");

  await flush();
  calls[0].respond(ok(undefined));
  await toggled.settled;
  // Yazmadan önce başlamış okuma yazmayı içermeyebilir: hâlâ uygulanır.
  assert.equal(journal.apply(serverList, RANGE)[0].status, "done");
  journal.commit(readBefore);
  assert.equal(journal.size, 1);

  // Sonuçtan sonra başlayan okuma sunucunun yeni hâlini getirir; değişiklik günlükten çıkar.
  const readAfter = journal.startRead();
  journal.commit(readAfter);
  assert.equal(journal.size, 0);
});

test("başarısız yazma günlükten hemen çıkar: sonradan dönen okuma sunucunun hâlini gösterir", async () => {
  const { state, calls, controller, journal } = harness();
  const read = journal.startRead();
  const created = controller.create(newValues());
  const removed = controller.remove("task-1");
  assert.deepEqual(titles(journal.apply([task()], RANGE)), ["Yeni görev"]);

  await flush();
  calls[0].respond(fail());
  await created.settled;
  await flush();
  calls[1].respond(fail("Görev silinemedi."));
  await removed.settled;
  assert.equal(journal.size, 0);
  assert.deepEqual(titles(journal.apply([task()], RANGE)), ["Raporu bitir"]);
  assert.deepEqual(titles(state.tasks), ["Raporu bitir"]);
  journal.commit(read);
});

test("günlük: aralık dışına düşen değişiklik o aralığın okumasına eklenmez", () => {
  const journal = createOptimisticJournal();
  journal.track(upsertTask(task({ id: "x", title: "Aralık dışı", due_date: "2027-02-01" })));
  journal.track(upsertTask(task({ id: "y", title: "Aralıkta" })));
  assert.deepEqual(titles(journal.apply([], RANGE)), ["Aralıkta"]);
});
