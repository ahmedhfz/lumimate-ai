import assert from "node:assert/strict";
import test from "node:test";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// PATCH /api/ai/memories gerçek haliyle çalışır; Supabase sahtedir. Sözleşme: kullanıcı yalnız kendi aktif kaydının
// içeriğini ve türünü günceller, POST ile aynı doğrulama ve hassas içerik koruması uygulanır.
registerRouteHooks({ "@/lib/supabase/server": SUPABASE_SERVER_STUB });

const memoriesRoute = await import("../../app/api/ai/memories/route.ts");

const USER = { id: "user-1" };
const MEMORY_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_ID = "44444444-4444-4444-8444-444444444444";
const ACTIVE = [
  { id: MEMORY_ID, type: "preference", content: "Kahveyi şekersiz içerim", importance: 3 },
  { id: OTHER_ID, type: "communication_style", content: "Kısa cevap ver", importance: 5 },
];

function memorySupabase({ active = ACTIVE, updateResult } = {}) {
  return fakeSupabase({
    user: USER,
    tables: {
      user_memories: (chain) => {
        const update = chain.ops.find(([op]) => op === "update");
        if (!update) return { data: active, error: null };
        if (updateResult) return updateResult(update[1]);
        return {
          data: { id: MEMORY_ID, ...update[1], importance: update[1].importance ?? 3, source: "manual_seed", updated_at: "2026-11-02T10:00:00Z" },
          error: null,
        };
      },
    },
  });
}

function patch(body) {
  return memoriesRoute.PATCH(
    new Request("http://localhost/api/ai/memories", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

const updates = (calls) =>
  calls.filter((call) => call.table === "user_memories" && call.ops.some(([op]) => op === "update"));

test("memories PATCH: içerik ve tür güncellenir; yalnız oturum sahibinin aktif kaydına yazılır", async () => {
  const calls = memorySupabase();
  const response = await patch({ id: MEMORY_ID, content: "  Kahveyi   sütlü içerim ", type: "constraint" });

  assert.equal(response.status, 200);
  const { memory } = await response.json();
  assert.equal(memory.content, "Kahveyi sütlü içerim");
  assert.equal(memory.type, "constraint");

  const [update] = updates(calls);
  assert.deepEqual(update.ops.find(([op]) => op === "update")[1], { content: "Kahveyi sütlü içerim", type: "constraint", importance: 4 });
  assert.deepEqual(
    update.ops.filter(([op]) => op === "eq" || op === "is"),
    [
      ["eq", "id", MEMORY_ID],
      ["eq", "user_id", USER.id],
      ["is", "deleted_at", null],
    ],
  );
});

test("memories PATCH: yalnız tür değişince içerik korunur; tür aynıysa önem değişmez", async () => {
  let calls = memorySupabase();
  let response = await patch({ id: MEMORY_ID, type: "long_term_goal" });
  assert.equal(response.status, 200);
  assert.deepEqual(updates(calls)[0].ops.find(([op]) => op === "update")[1], {
    content: "Kahveyi şekersiz içerim",
    type: "long_term_goal",
    importance: 4,
  });

  calls = memorySupabase();
  response = await patch({ id: MEMORY_ID, content: "Kahveyi az şekerli içerim" });
  assert.equal(response.status, 200);
  assert.deepEqual(updates(calls)[0].ops.find(([op]) => op === "update")[1], {
    content: "Kahveyi az şekerli içerim",
    type: "preference",
  });
});

test("memories PATCH: POST doğrulamaları ve hassas içerik koruması aynen uygulanır; yazma yapılmaz", async () => {
  for (const [body, error] of [
    [{ id: MEMORY_ID, content: "   " }, "Bellek notu boş olamaz."],
    [{ id: MEMORY_ID, content: "x".repeat(301) }, "Bellek notu 300 karakterden kısa olmalı."],
    [{ id: MEMORY_ID, content: "Wi-Fi şifrem kedi42" }, "Gizli anahtar, şifre, token, kimlik, finans veya sağlık bilgisini belleğe kaydetmiyorum."],
    [{ id: MEMORY_ID, content: 42 }, "Bellek notu metin olmalı."],
    [{ id: MEMORY_ID, type: "secret" }, "Bellek türü geçersiz."],
    [{ id: MEMORY_ID }, "Güncellenecek bir alan yok."],
    [{ id: "not-a-uuid", content: "Kısa" }, "Bellek kaydı seçilmedi."],
  ]) {
    const calls = memorySupabase();
    const response = await patch(body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.deepEqual(await response.json(), { error });
    assert.equal(updates(calls).length, 0);
  }
});

test("memories PATCH: kayıt yoksa (silinmiş ya da başkasının) 404, aynı içerik başka kayıtta varsa 409", async () => {
  let calls = memorySupabase({ active: ACTIVE.slice(1) });
  let response = await patch({ id: MEMORY_ID, content: "Yeni" });
  assert.equal(response.status, 404);
  assert.equal(updates(calls).length, 0);

  calls = memorySupabase();
  response = await patch({ id: MEMORY_ID, content: "kısa cevap ver!", type: "communication_style" });
  assert.equal(response.status, 409);
  assert.equal(updates(calls).length, 0);

  // Eşzamanlı yazma tekil indekse takılırsa da 409.
  memorySupabase({ updateResult: () => ({ data: null, error: { code: "23505", message: "duplicate" } }) });
  response = await patch({ id: MEMORY_ID, content: "Başka bir tercih" });
  assert.equal(response.status, 409);

  memorySupabase({ updateResult: () => ({ data: null, error: { code: "XX000", message: "boom" } }) });
  response = await patch({ id: MEMORY_ID, content: "Başka bir tercih" });
  assert.equal(response.status, 500);
});

test("memories PATCH: oturum yoksa 401 ve veritabanına gidilmez", async () => {
  const calls = fakeSupabase({ user: null });
  const response = await patch({ id: MEMORY_ID, content: "Kısa" });
  assert.equal(response.status, 401);
  assert.equal(calls.filter((call) => call.table).length, 0);
});
