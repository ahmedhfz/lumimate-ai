import assert from "node:assert/strict";
import test from "node:test";
import { fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// "Kayıtlı öğünler" (kişisel foods kütüphanesi) silme ve geri alma: saf liste güncellemeleri ve servislerin RPC
// argümanları. Supabase istemcisi sahtedir; veritabanına gidilmez. Servis dosyası "@/..." içe aktardığı için kancalar
// yüklenir.
registerRouteHooks();

const { libraryFocusAfterRemoval, withLibraryFood, withoutLibraryFood } = await import("../../lib/features/nutrition/library-foods.ts");
const { addMealEntries, deleteLibraryFood, fetchLibraryFoods, restoreLibraryFood } = await import(
  "../../lib/features/nutrition/services/client.ts"
);

function food(id, overrides = {}) {
  return {
    id,
    name: `Ürün ${id}`,
    aliases: [],
    barcode: null,
    serving_description: null,
    serving_grams: null,
    kcal: 100,
    protein_g: 1,
    carbs_g: 2,
    fat_g: 3,
    source: "manual",
    ...overrides,
  };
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

const ids = (list) => list.map((item) => item.id);

test("withoutLibraryFood kalemi çıkarır, listeyi yerinde değiştirmez", () => {
  const list = [food("a"), food("b"), food("c")];
  assert.deepEqual(ids(withoutLibraryFood(list, "b")), ["a", "c"]);
  assert.deepEqual(ids(withoutLibraryFood(list, "x")), ["a", "b", "c"]);
  assert.deepEqual(ids(list), ["a", "b", "c"]);
});

test("withLibraryFood kalemi eski sırasına koyar; liste kısaldıysa sona ekler, kopya üretmez", () => {
  const list = [food("a"), food("c")];
  assert.deepEqual(ids(withLibraryFood(list, food("b"), 1)), ["a", "b", "c"], "silme hatasında eski yerine döner");
  assert.deepEqual(ids(withLibraryFood(list, food("b"), 0)), ["b", "a", "c"]);
  assert.deepEqual(ids(withLibraryFood(list, food("b"), 9)), ["a", "c", "b"], "o arada başka kalem silindiyse sona");
  assert.deepEqual(ids(withLibraryFood(list, food("b"), -2)), ["b", "a", "c"]);
  assert.deepEqual(ids(withLibraryFood([], food("b"), 3)), ["b"]);
  // Geri alma upsert'i listede zaten olan (aynı barkodlu) satırı dönebilir: tek kopya, yeni değerlerle.
  const restored = withLibraryFood([food("a"), food("c", { kcal: 50 })], food("c", { kcal: 80 }), 0);
  assert.deepEqual(ids(restored), ["c", "a"]);
  assert.equal(restored[0].kcal, 80);
  assert.deepEqual(ids(list), ["a", "c"]);
});

test("libraryFocusAfterRemoval odağı sonraki, yoksa önceki kaleme verir; liste boşalınca null", () => {
  const list = [food("a"), food("b"), food("c")];
  assert.equal(libraryFocusAfterRemoval(list, "a"), "b");
  assert.equal(libraryFocusAfterRemoval(list, "b"), "c");
  assert.equal(libraryFocusAfterRemoval(list, "c"), "b");
  assert.equal(libraryFocusAfterRemoval([food("a")], "a"), null);
  assert.equal(libraryFocusAfterRemoval(list, "x"), null);
});

test("deleteLibraryFood delete_food'u kalem kimliğiyle çağırır; zaten silinmiş kalem (P0002) başarı sayılır", async () => {
  const ok = rpcClient({ data: null, error: null });
  assert.deepEqual(await deleteLibraryFood(ok, "food-1"), { ok: true, data: undefined });
  assert.deepEqual(ok.calls, [{ name: "delete_food", args: { p_food_id: "food-1" } }]);

  const gone = rpcClient({ data: null, error: { code: "P0002", message: "Food not found" } });
  assert.deepEqual(await deleteLibraryFood(gone, "food-1"), { ok: true, data: undefined });
});

test("deleteLibraryFood hatayı Türkçe mesaja çevirir, ham veritabanı mesajını göstermez", async () => {
  const expired = await deleteLibraryFood(rpcClient({ data: null, error: { code: "42501", message: "Not authenticated" } }), "food-1");
  assert.equal(expired.ok, false);
  assert.match(expired.error, /Oturum/);

  const unknown = await deleteLibraryFood(rpcClient({ data: null, error: { code: "XX000", message: "internal detail" } }), "food-1");
  assert.deepEqual(unknown, { ok: false, error: "Kayıtlı öğün silinemedi." });
});

test("restoreLibraryFood ürünü aynı değerlerle (barkod, porsiyon, takma ad, kaynak) yeni kalem olarak yazar", async () => {
  const deleted = food("old-id", {
    name: "Ayran 200 ml",
    aliases: ["ayran"],
    barcode: "8690000000001",
    serving_description: "1 kutu (200 ml)",
    serving_grams: 200,
    kcal: 76,
    protein_g: 3.4,
    carbs_g: 5.6,
    fat_g: 4,
    source: "open_food_facts",
  });
  const row = { ...deleted, id: "new-id", user_id: "user-1", created_at: "2026-10-30T10:00:00Z", updated_at: "2026-10-30T10:00:00Z" };
  const client = rpcClient({ data: row, error: null });

  const result = await restoreLibraryFood(client, deleted);

  assert.deepEqual(client.calls, [
    {
      name: "upsert_food",
      args: {
        p_food_id: null,
        p_name: "Ayran 200 ml",
        p_aliases: ["ayran"],
        p_barcode: "8690000000001",
        p_serving_description: "1 kutu (200 ml)",
        p_serving_grams: 200,
        p_kcal: 76,
        p_protein_g: 3.4,
        p_carbs_g: 5.6,
        p_fat_g: 4,
        p_source: "open_food_facts",
      },
    },
  ]);
  assert.deepEqual(result, { ok: true, data: { ...deleted, id: "new-id" } }, "kullanıcı ve zaman alanları listeye taşınmaz");
});

test("restoreLibraryFood hata ya da boş cevapta geri alınamadı der", async () => {
  const failed = await restoreLibraryFood(rpcClient({ data: null, error: { code: "XX000", message: "internal" } }), food("a"));
  assert.deepEqual(failed, { ok: false, error: "Kayıtlı öğün geri alınamadı." });
  const empty = await restoreLibraryFood(rpcClient({ data: null, error: null }), food("a"));
  assert.deepEqual(empty, { ok: false, error: "Kayıtlı öğün geri alınamadı." });
});

test("fetchLibraryFoods geri alma için barkod, takma ad ve kaynağı da okur; en son güncellenen önce", async () => {
  const rows = [food("a", { barcode: "12345678" })];
  const calls = fakeSupabase({ tables: { foods: () => ({ data: rows, error: null }) } });

  const result = await fetchLibraryFoods(globalThis.__routeSupabase(), 50);

  assert.deepEqual(result, { status: "ready", data: rows });
  const [select, neq, order, limit] = calls[0].ops;
  assert.equal(select[0], "select");
  for (const column of ["id", "name", "aliases", "barcode", "serving_description", "serving_grams", "kcal", "source"]) {
    assert.ok(select[1].split(",").map((part) => part.trim()).includes(column), `${column} okunur`);
  }
  // Ev yemeği tarifleri "Paketli ürünler"de görünmez (kendi listeleri var).
  assert.deepEqual(neq, ["neq", "source", "recipe"]);
  assert.deepEqual(order, ["order", "updated_at", { ascending: false }]);
  assert.deepEqual(limit, ["limit", 50]);
});

test("addMealEntries silinmiş kütüphane kalemine bağlı taslağı (P0002) bağsız bir kez daha yazar", async () => {
  const item = { meal: "lunch", name: "Ayran", quantity: 1, unit: "kutu", grams: 200, kcal: 76, protein_g: 3, carbs_g: 6, fat_g: 4, food_id: "deleted-food", source: "library" };
  const other = { ...item, name: "Simit", food_id: null, source: "manual" };
  const client = rpcClient({ data: null, error: { code: "P0002", message: "Food not found" } }, { data: [], error: null });

  const result = await addMealEntries(client, "2026-10-30", [item, other], "ayran ve simit");

  assert.deepEqual(result, { ok: true, data: [] });
  assert.equal(client.calls.length, 2);
  assert.deepEqual(
    client.calls[1].args.p_items.map((entry) => entry.food_id),
    [null, null],
  );
  assert.equal(client.calls[1].args.p_items[0].name, "Ayran", "kalemin değerleri değişmez");
  assert.equal(client.calls[1].args.p_raw_input, "ayran ve simit");

  // Bağlı kalem yoksa P0002 yeniden denenmez, hata gösterilir.
  const unlinked = rpcClient({ data: null, error: { code: "P0002", message: "Food not found" } });
  const failed = await addMealEntries(unlinked, "2026-10-30", [other], null);
  assert.equal(failed.ok, false);
  assert.equal(unlinked.calls.length, 1);
});
