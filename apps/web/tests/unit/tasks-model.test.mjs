import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Görev katmanının saf parçaları: bitişsiz görev (end_time null), form saat adımı, servis hata metinleri ve yazma
// kuyruğu. Dosyalar "@/..." içe aktardığı için kancalar yüklenir; Supabase istemcisi sahtedir (veritabanına gidilmez).
registerRouteHooks();

const { mapTaskListRows } = await import("../../lib/features/tasks/mappers.ts");
const { stepFormTime, taskDurationMinutes, taskEndTime, taskToFormValues, timeRangeLabel } = await import(
  "../../components/tasks/task-visuals.ts"
);
const { createTask, deleteTask, restoreTask, toggleTaskStatus, updateTask } = await import(
  "../../lib/features/tasks/services/client.ts"
);
const { createSerialQueue } = await import("../../lib/features/tasks/mutation-queue.ts");

function row(overrides = {}) {
  return {
    id: "task-1",
    title: "Raporu bitir",
    description: null,
    status: "todo",
    priority: "medium",
    due_date: "2026-10-30",
    // 11:00Z = 14:00 Europe/Istanbul
    start_time: "2026-10-30T11:00:00+00:00",
    end_time: "2026-10-30T12:30:00+00:00",
    completed_at: null,
    created_at: "2026-10-29T08:00:00+00:00",
    xp_reward: 20,
    category: "İş",
    color: "blue",
    ...overrides,
  };
}

function task(overrides = {}) {
  const [mapped] = mapTaskListRows([row()]);
  return { ...mapped, ...overrides };
}

/** Sıradaki RPC cevaplarını sırayla döner ve çağrıları kaydeder. */
function rpcClient(...responses) {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => {
      calls.push({ name, args });
      return responses.shift() ?? { data: null, error: null };
    },
  };
}

/** console.error'u test süresince susturur ve çağrıları döner. */
function captureConsoleError(t) {
  const calls = [];
  const original = console.error;
  console.error = (...args) => calls.push(args);
  t.after(() => {
    console.error = original;
  });
  return calls;
}

// --- Bitişsiz görev -----------------------------------------------------------

test("mapTaskListRows bitiş saati olmayan kaydı hasEndTime=false ile işaretler", () => {
  const [withEnd, withoutEnd] = mapTaskListRows([row(), row({ id: "task-2", end_time: null })]);
  assert.equal(withEnd.startTime, "14:00");
  assert.equal(withEnd.endTime, "15:30");
  assert.equal(withEnd.hasEndTime, true);
  assert.equal(withoutEnd.startTime, "14:00");
  assert.equal(withoutEnd.hasEndTime, false);
  assert.equal(taskEndTime(withoutEnd), null);
});

test("timeRangeLabel bitişsiz görevde yalnız başlangıcı yazar (sahte 10:00 bitişi yok)", () => {
  assert.equal(timeRangeLabel(task()), "14:00 – 15:30");
  assert.equal(timeRangeLabel(task(), "–"), "14:00–15:30");
  assert.equal(timeRangeLabel(task({ hasEndTime: false })), "14:00");
  // hasEndTime tanımsız (eski/iyimser nesne) = bitiş var.
  assert.equal(timeRangeLabel(task({ hasEndTime: undefined })), "14:00 – 15:30");
});

test("taskDurationMinutes bitişsiz görevde 0, bitişli görevde farkı verir", () => {
  assert.equal(taskDurationMinutes(task()), 90);
  assert.equal(taskDurationMinutes(task({ hasEndTime: false })), 0);
  // Başlangıç mapper varsayılanından sonra olsa da negatif/yanlış süre çıkmaz.
  assert.equal(taskDurationMinutes(task({ startTime: "08:00", endTime: "10:00", hasEndTime: false })), 0);
});

test("taskToFormValues bitişsiz görevde bitişi boş bırakır", () => {
  assert.equal(taskToFormValues(task()).endTime, "15:30");
  assert.equal(taskToFormValues(task({ hasEndTime: false })).endTime, "");
});

test("bitişsiz görevi ertelemek bitişi null yazar (check kısıtına takılmaz, sahte bitiş kaydedilmez)", async () => {
  const supabase = rpcClient({ data: null, error: null });
  const target = task({ hasEndTime: false });
  const result = await updateTask(supabase, target.id, { ...taskToFormValues(target), dueDate: "2026-10-31" });
  assert.deepEqual(result, { ok: true, data: undefined });
  assert.equal(supabase.calls[0].name, "update_task_with_label");
  assert.equal(supabase.calls[0].args.p_due_date, "2026-10-31");
  assert.equal(supabase.calls[0].args.p_start_time, "14:00");
  assert.equal(supabase.calls[0].args.p_end_time, null);
});

// --- Form saat adımı -------------------------------------------------------------

function formValues(overrides = {}) {
  return { ...taskToFormValues(task()), ...overrides };
}

test("stepFormTime ±15 dk adım atar, sınırda aynı nesneyi döner", () => {
  assert.equal(stepFormTime(formValues(), "startTime", 15).startTime, "14:15");
  assert.equal(stepFormTime(formValues(), "endTime", -15).endTime, "15:15");

  const atEnd = formValues({ endTime: "23:45" });
  assert.equal(stepFormTime(atEnd, "endTime", 15), atEnd);
  const atStart = formValues({ startTime: "00:00" });
  assert.equal(stepFormTime(atStart, "startTime", -15), atStart);
  // 23:45'ten geç kayıtlı saat artırılınca geri düşmez.
  const late = formValues({ endTime: "23:50" });
  assert.equal(stepFormTime(late, "endTime", 15), late);
});

test("stepFormTime boş bitişte '+' başlangıç + 1 saat koyar, '−' bir şey yapmaz", () => {
  const empty = formValues({ endTime: "" });
  assert.equal(stepFormTime(empty, "endTime", -15), empty);
  assert.equal(stepFormTime(empty, "endTime", 15).endTime, "15:00");
  assert.equal(stepFormTime(formValues({ startTime: "23:30", endTime: "" }), "endTime", 15).endTime, "23:45");
  // Başlangıç 23:45'ten geçse de bitiş başlangıçtan önce olmaz.
  assert.equal(stepFormTime(formValues({ startTime: "23:50", endTime: "" }), "endTime", 15).endTime, "23:50");
});

// --- Servis hata metinleri ------------------------------------------------------

test("görev yazma hataları ham veritabanı/ağ mesajı yerine sabit Türkçe metin döner", async (t) => {
  const logged = captureConsoleError(t);
  const values = taskToFormValues(task());
  const failure = (message, code) => ({ data: null, error: { code, message } });

  assert.deepEqual(await createTask(rpcClient(failure("Task title is required", "22023")), values), {
    ok: false,
    error: "Görev kaydedilemedi.",
  });
  assert.deepEqual(
    await updateTask(rpcClient(failure('new row for relation "tasks" violates check constraint', "23514")), "task-1", values),
    { ok: false, error: "Görev kaydedilemedi." },
  );
  assert.deepEqual(await toggleTaskStatus(rpcClient(failure("TypeError: Failed to fetch", "")), task()), {
    ok: false,
    error: "Görev güncellenemedi.",
  });
  assert.deepEqual(await deleteTask(rpcClient(failure("Task not found", "P0002")), "task-1"), {
    ok: false,
    error: "Görev silinemedi.",
  });
  assert.deepEqual(await restoreTask(rpcClient(failure("Task not found", "P0002")), task()), {
    ok: false,
    error: "Görev geri alınamadı.",
  });
  // Boş cevap (hata yok, veri yok) da aynı metni verir; konsola yazılacak bir hata yoktur.
  assert.deepEqual(await deleteTask(rpcClient({ data: null, error: null }), "task-1"), {
    ok: false,
    error: "Görev silinemedi.",
  });

  assert.equal(logged.length, 5);
  assert.deepEqual(logged[2], ["[tasks] completion_failed", "", "TypeError: Failed to fetch"]);
});

test("istemci tarafı doğrulama mesajı korunur", async () => {
  const supabase = rpcClient();
  const result = await updateTask(supabase, "task-1", { ...taskToFormValues(task()), dueDate: "30.10.2026" });
  assert.deepEqual(result, { ok: false, error: "Geçerli bir görev tarihi seçin." });
  assert.equal(supabase.calls.length, 0);
});

// --- Yazma kuyruğu -----------------------------------------------------------------

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("createSerialQueue işleri sırayla başlatır; yalnız son iş idle döner", async () => {
  const queue = createSerialQueue();
  const started = [];
  const first = deferred();
  const second = deferred();

  const firstRun = queue.run(() => {
    started.push("first");
    return first.promise;
  });
  const secondRun = queue.run(() => {
    started.push("second");
    return second.promise;
  });

  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(started, ["first"], "ikinci istek ilki bitmeden sunucuya gitmez");
  assert.equal(queue.busy, true);

  first.resolve("a");
  assert.deepEqual(await firstRun, { value: "a", idle: false });
  assert.deepEqual(started, ["first", "second"]);

  second.resolve("b");
  assert.deepEqual(await secondRun, { value: "b", idle: true });
  assert.equal(queue.busy, false);
});

test("createSerialQueue önceki iş hata verse de sıradakini çalıştırır", async () => {
  const queue = createSerialQueue();
  const failing = queue.run(() => Promise.reject(new Error("ağ")));
  const next = queue.run(async () => "ok");

  await assert.rejects(failing, /ağ/);
  assert.deepEqual(await next, { value: "ok", idle: true });
  assert.equal(queue.busy, false);
});
