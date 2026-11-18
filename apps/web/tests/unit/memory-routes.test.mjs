import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryDb, fakeMemoryModel } from "./helpers/memory-fakes.mjs";
import { SUPABASE_SERVER_STUB, registerRouteHooks } from "./helpers/route-hooks.mjs";

// Bellek API'si (Ayarlar › AI › Lumi'nin belleği): /api/ai/memory (GET okuma, POST taşıma, PUT düzenleme, PATCH aç/kapa) ve
// /api/ai/memory/versions (GET geçmiş, POST geri yükleme). Route'lar gerçek; Supabase bellek içi, model sahte.
registerRouteHooks({ "@/lib/supabase/server": SUPABASE_SERVER_STUB });

const memoryRoute = await import("../../app/api/ai/memory/route.ts");
const versionsRoute = await import("../../app/api/ai/memory/versions/route.ts");
const { memoryModelProvider } = await import("../../lib/ai/memory/model.ts");

const ORIGIN = "http://localhost";

function installDb(options = {}, { user = { id: "user-1" } } = {}) {
  const memory = createMemoryDb(options);
  const client = {
    ...memory.db,
    auth: { getClaims: async () => ({ data: user ? { claims: { sub: user.id } } : null, error: null }) },
  };
  globalThis.__routeSupabase = () => client;
  return memory;
}

function request(url, method, body, { origin = ORIGIN } = {}) {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const DOC = { content: "## Tercihler\n- Çay seviyor.", version: 1, enabled: true, legacy_migrated_at: "2026-11-18T08:00:00.000Z" };

test.beforeEach(() => {
  memoryModelProvider.create = () => null;
});

test("GET: belge bölüm bölüm, sürüm, aç/kapa ve sınırlar; oturum yoksa 401; taşıma GET'te yapılmaz", async () => {
  installDb({ document: DOC });
  let response = await memoryRoute.GET();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const { memory } = await response.json();
  assert.deepEqual(memory.sections, [{ section: "Tercihler", lines: ["Çay seviyor."] }]);
  assert.deepEqual([memory.version, memory.enabled, memory.needsMigration, memory.lineCount, memory.hardLimit], [1, true, false, 1, 6000]);

  const legacy = installDb({ legacy: [{ type: "preference", content: "kahve severim" }] });
  response = await memoryRoute.GET();
  const body = await response.json();
  assert.equal(body.memory.needsMigration, true);
  assert.deepEqual(body.memory.sections, [{ section: "Tercihler", lines: ["Kahve severim"] }]);
  assert.equal(legacy.state.revisions.length, 0, "GET yazmaz");

  installDb({}, { user: null });
  assert.equal((await memoryRoute.GET()).status, 401);
});

test("yazmalar aynı köken ister (403): taşıma, düzenleme, aç/kapa, geri yükleme; hiçbir şey yazılmaz", async () => {
  for (const origin of ["https://evil.example", null]) {
    const memory = installDb({ legacy: [{ type: "preference", content: "kahve severim" }] });
    const model = fakeMemoryModel([]);
    memoryModelProvider.create = () => model.client;
    const responses = [
      await memoryRoute.POST(request("/api/ai/memory", "POST", { action: "migrate" }, { origin })),
      await memoryRoute.PUT(request("/api/ai/memory", "PUT", { content: "- x", expectedVersion: 0 }, { origin })),
      await memoryRoute.PATCH(request("/api/ai/memory", "PATCH", { enabled: false }, { origin })),
      await versionsRoute.POST(request("/api/ai/memory/versions", "POST", { version: 1, expectedVersion: 0 }, { origin })),
    ];
    for (const response of responses) {
      assert.equal(response.status, 403, String(origin));
      assert.deepEqual(await response.json(), { error: "İstek kaynağı doğrulanamadı." });
    }
    assert.equal(model.requests.length, 0);
    assert.equal(memory.state.revisions.length, 0);
    assert.equal(memory.state.document, null);
  }
});

test("POST migrate: eski kayıtlar bir kez taşınır (model yoksa ham); ikinci çağrı bir şey yazmaz", async () => {
  const memory = installDb({ legacy: [{ type: "communication_style", content: "kısa cevap seviyorum" }, { type: "preference", content: "çay severim" }] });
  let response = await memoryRoute.POST(request("/api/ai/memory", "POST", { action: "migrate" }));
  assert.equal(response.status, 200);
  const { memory: view } = await response.json();
  assert.equal(view.needsMigration, false);
  assert.equal(view.version, 1);
  assert.deepEqual(view.sections, [
    { section: "İletişim", lines: ["Kısa cevap seviyorum"] },
    { section: "Tercihler", lines: ["Çay severim"] },
  ]);
  response = await memoryRoute.POST(request("/api/ai/memory", "POST", { action: "migrate" }));
  assert.equal((await response.json()).memory.version, 1);
  assert.equal(memory.state.revisions.length, 1);
  assert.equal((await memoryRoute.POST(request("/api/ai/memory", "POST", { action: "nuke" }))).status, 400);
});

test("PUT: düzenleme kaydedilir; başlık/sır hatası 400, sürüm çakışması 409 code conflict", async () => {
  const memory = installDb({ document: DOC });
  let response = await memoryRoute.PUT(request("/api/ai/memory", "PUT", { content: "## Hedefler\n- Koşu.\n## Tercihler\n- Çay seviyor.", expectedVersion: 1 }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).memory.version, 2);
  assert.equal(memory.state.revisions.at(-1).source, "settings");

  response = await memoryRoute.PUT(request("/api/ai/memory", "PUT", { content: "- x", expectedVersion: 1 }));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "conflict");

  response = await memoryRoute.PUT(request("/api/ai/memory", "PUT", { content: "## Gizli\n- x", expectedVersion: 2 }));
  assert.equal(response.status, 400);
  response = await memoryRoute.PUT(request("/api/ai/memory", "PUT", { content: "- kart numaram 4111 1111 1111 1111", expectedVersion: 2 }));
  assert.equal(response.status, 400);
  assert.equal((await memoryRoute.PUT(request("/api/ai/memory", "PUT", { content: 5, expectedVersion: 2 }))).status, 400);
});

test("PATCH: bellek aç/kapa; yalnız { enabled } kabul edilir", async () => {
  const memory = installDb({ document: DOC });
  let response = await memoryRoute.PATCH(request("/api/ai/memory", "PATCH", { enabled: false }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).memory.enabled, false);
  assert.equal(memory.state.document.enabled, false);
  response = await memoryRoute.PATCH(request("/api/ai/memory", "PATCH", { enabled: "no" }));
  assert.equal(response.status, 400);
  response = await memoryRoute.PATCH(request("/api/ai/memory", "PATCH", { enabled: true, content: "x" }));
  assert.equal(response.status, 400);
});

test("sürümler: GET geçmiş (içeriksiz, değişikliklerle) ve tek sürüm; POST geri yükleme yeni sürüm yazar", async () => {
  const memory = installDb({ document: DOC });
  memory.state.revisions.push(
    { user_id: "user-1", version: 1, content: "## Tercihler\n- Çay seviyor.", ops: [{ kind: "add", section: "Tercihler", before: null, after: "Çay seviyor." }], source: "chat", user_message_id: null, created_at: "2026-11-18T08:00:00.000Z" },
  );
  await memoryRoute.PUT(request("/api/ai/memory", "PUT", { content: "", expectedVersion: 1 }));

  let response = await versionsRoute.GET(request("/api/ai/memory/versions", "GET"));
  const { versions } = await response.json();
  assert.deepEqual(versions.map((version) => [version.version, version.source]), [[2, "settings"], [1, "chat"]]);
  assert.deepEqual(versions[1].changes, [{ kind: "add", section: "Tercihler", before: null, after: "Çay seviyor." }]);
  assert.equal("content" in versions[0], false);

  response = await versionsRoute.GET(request("/api/ai/memory/versions?version=1", "GET"));
  assert.deepEqual((await response.json()).version.sections, [{ section: "Tercihler", lines: ["Çay seviyor."] }]);
  assert.equal((await versionsRoute.GET(request("/api/ai/memory/versions?version=9", "GET"))).status, 404);
  assert.equal((await versionsRoute.GET(request("/api/ai/memory/versions?version=x", "GET"))).status, 400);

  response = await versionsRoute.POST(request("/api/ai/memory/versions", "POST", { version: 1, expectedVersion: 2 }));
  assert.equal(response.status, 200);
  assert.equal(memory.content(), "## Tercihler\n- Çay seviyor.");
  assert.equal(memory.state.revisions.at(-1).source, "restore");
  assert.equal((await versionsRoute.POST(request("/api/ai/memory/versions", "POST", { version: 1, expectedVersion: 2 }))).status, 409);
});
