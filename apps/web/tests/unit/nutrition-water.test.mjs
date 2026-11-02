import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Beslenme ana ekranı: su kartının iyimser kuyruğu (saf fonksiyonlar) ve "Geri al"ın kullandığı servis sonuçları.
// Supabase istemcisi sahtedir; veritabanına gidilmez. Servis dosyası "@/..." içe aktardığı için kancalar yüklenir.
registerRouteHooks();

const { pruneWaterOps, waterUndoTarget, waterView } = await import("../../lib/features/nutrition/view-model.ts");
const { addMealEntries, addWaterLog, deleteMealEntries, deleteWaterLog } = await import(
  "../../lib/features/nutrition/services/client.ts"
);

const DAY = "2026-11-02";
const log = (id, amount_ml = 250) => ({ id, amount_ml });
const server = (logs, fetchedAt = 100, day = DAY) => ({
  day,
  waterMl: logs.reduce((sum, item) => sum + item.amount_ml, 0),
  logs,
  fetchedAt,
});
let nextKey = 0;
const op = (overrides) => ({
  key: (nextKey += 1),
  day: DAY,
  kind: "add",
  amountMl: 250,
  logId: null,
  status: "queued",
  completedAt: null,
  cancelled: false,
  ...overrides,
});

test("hızlı üç dokunuş: hepsi anında sayılır, hiçbiri yutulmaz", () => {
  const base = server([log("a")]);
  const ops = [op({ status: "sending" }), op(), op()];
  assert.deepEqual(waterView(base, ops), { waterMl: 1000, canUndo: true });
});

test("başka günün işlemleri gösterilen güne sayılmaz", () => {
  const base = server([]);
  assert.equal(waterView(base, [op({ day: "2026-11-01" })]).waterMl, 0);
});

test("biten ekleme, yazmadan sonra başlayan okumaya kadar sayılır; sonra okumadan gelir", () => {
  const done = op({ status: "done", logId: "new", completedAt: 150 });
  // Okuma yazmadan önce başladı: kayıt veride yok, ekleme sayılır.
  assert.equal(waterView(server([log("a")], 100), [done]).waterMl, 500);
  // Okuma yazmadan sonra başladı: kayıt veride, ekleme listeden çıkar (çift sayım yok).
  const fresh = server([log("a"), log("new")], 200);
  assert.equal(waterView(fresh, [done]).waterMl, 500);
  assert.deepEqual(pruneWaterOps([done], fresh), []);
  // Okuma erken başlayıp kaydı yine de gördüyse kimlikten tanınır, iki kez sayılmaz.
  assert.equal(waterView(server([log("a"), log("new")], 100), [done]).waterMl, 500);
});

test("pruneWaterOps değişiklik yoksa aynı diziyi döner; başka günün biten işlemini atar", () => {
  const ops = [op({ status: "sending" })];
  assert.equal(pruneWaterOps(ops, { day: DAY, fetchedAt: 500 }), ops);
  const otherDay = [op({ day: "2026-11-01", status: "done", completedAt: 900 })];
  assert.deepEqual(pruneWaterOps(otherDay, { day: DAY, fetchedAt: 100 }), []);
});

test("geri al: kuyruktaki ekleme ağa gitmeden düşer, gönderilen iptal edilir, sonra son kayıt silinir", () => {
  const base = server([log("a"), log("b")]);
  const queued = op();
  const sending = op({ status: "sending" });
  assert.deepEqual(waterUndoTarget(base, [sending, queued]), { type: "drop", key: queued.key });
  assert.deepEqual(waterUndoTarget(base, [sending]), { type: "cancel", key: sending.key });
  // İptal edilen ekleme sayılmaz; sıradaki hedef sunucudaki son kayıt.
  const cancelled = { ...sending, cancelled: true };
  assert.equal(waterView(base, [cancelled]).waterMl, 500);
  assert.deepEqual(waterUndoTarget(base, [cancelled]), { type: "remove", logId: "b", amountMl: 250 });
});

test("geri al: kimliği bilinen biten ekleme silinir; silinmekte olan kayıt sayılmaz ve yeniden hedeflenmez", () => {
  const base = server([log("a"), log("b")]);
  const done = op({ status: "done", logId: "c", completedAt: 150 });
  assert.deepEqual(waterUndoTarget(base, [done]), { type: "remove", logId: "c", amountMl: 250 });

  const removing = [done, op({ kind: "remove", logId: "c", status: "sending" })];
  assert.equal(waterView(base, removing).waterMl, 500);
  assert.deepEqual(waterUndoTarget(base, removing), { type: "remove", logId: "b", amountMl: 250 });

  // Art arda "−": iki sunucu kaydı da silinmekteyse toplam 0, geri alınacak bir şey kalmaz.
  const both = [op({ kind: "remove", logId: "b" }), op({ kind: "remove", logId: "a" })];
  assert.deepEqual(waterView(base, both), { waterMl: 0, canUndo: false });
  assert.equal(waterUndoTarget(base, both), null);
});

test("kimliği dönmeyen biten ekleme hedeflenemez, bir önceki kayda geçilir", () => {
  const base = server([log("a")]);
  const done = op({ status: "done", logId: null, completedAt: 150 });
  assert.equal(waterView(base, [done]).waterMl, 500);
  assert.deepEqual(waterUndoTarget(base, [done]), { type: "remove", logId: "a", amountMl: 250 });
});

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

test("addWaterLog yazılan kaydın kimliğini döner; cevapta kimlik yoksa null", async () => {
  const client = rpcClient({ data: { id: "w1", amount_ml: 250 }, error: null }, { data: {}, error: null });
  assert.deepEqual(await addWaterLog(client, DAY, 250), { ok: true, data: "w1" });
  assert.deepEqual(client.calls[0], { name: "add_water_log", args: { p_logged_on: DAY, p_amount_ml: 250 } });
  assert.deepEqual(await addWaterLog(client, DAY, 250), { ok: true, data: null });
});

test("deleteWaterLog zaten silinmiş kaydı (P0002) başarı sayar, diğer hataları döner", async () => {
  const client = rpcClient({ data: null, error: { code: "P0002", message: "not found" } }, { data: null, error: { code: "42501", message: "x" } });
  assert.deepEqual(await deleteWaterLog(client, "w1"), { ok: true, data: undefined });
  assert.equal((await deleteWaterLog(client, "w1")).ok, false);
});

test("addMealEntries eklenen kalemlerin kimliklerini döner (Geri al bunları siler)", async () => {
  const item = { meal: "lunch", name: "Ayran", quantity: 1, unit: "kutu", grams: 200, kcal: 76, protein_g: 3, carbs_g: 6, fat_g: 4, food_id: null, source: "manual" };
  const client = rpcClient({ data: [{ id: "e1" }, { id: "e2" }], error: null });
  assert.deepEqual(await addMealEntries(client, DAY, [item, item], null), { ok: true, data: ["e1", "e2"] });
});

test("deleteMealEntries her kalemi siler; P0002 başarı, başka hata başarısızlık", async () => {
  const ok = rpcClient({ data: null, error: null }, { data: null, error: { code: "P0002", message: "gone" } });
  assert.deepEqual(await deleteMealEntries(ok, ["e1", "e2"]), { ok: true, data: undefined });
  assert.deepEqual(
    ok.calls.map((call) => call.args.p_entry_id),
    ["e1", "e2"],
  );
  const failed = rpcClient({ data: null, error: null }, { data: null, error: { code: "42501", message: "denied" } });
  assert.equal((await deleteMealEntries(failed, ["e1", "e2"])).ok, false);
});
