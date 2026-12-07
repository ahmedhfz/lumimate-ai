import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";

// Canlı denetim altyapısı (tests/live): yazma kalkanının izin/engel kararı ve sahte cevapları; kayıtlı oturumun çerez
// biçimi, refresh token'ın context'lere gitmemesi, kilitli tek yenileme ve hata türleri. Ağ yok: fetch sahtedir,
// oturum dizini geçici klasördür.

const sessionDir = mkdtempSync(join(tmpdir(), "lumimate-live-session-"));
process.env.LIVE_SESSION_DIR = sessionDir;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://testref.supabase.co";

const { buildFakeResponse, classifyRequest, KNOWN_READ_RPCS, newLiveRunId, redactError, redactSecrets, writeShieldLogPath } = await import(
  "../live/write-shield.ts"
);
const store = await import("../live/session-store.ts");

test.after(() => rmSync(sessionDir, { recursive: true, force: true }));

const APP = "https://app.lumimateai.com";
const SUPABASE = "https://testref.supabase.co";
const rules = { appOrigin: APP };

function decide(method, url, extra = {}) {
  return classifyRequest({ method, url, headers: {}, ...extra }, rules);
}

test("okumalar geçer: GET/HEAD/OPTIONS, okuma RPC'leri, salt-okunur POST uçları", () => {
  assert.equal(decide("GET", `${SUPABASE}/rest/v1/tasks?select=*`).action, "allow");
  assert.equal(decide("HEAD", `${SUPABASE}/rest/v1/tasks`).action, "allow");
  assert.equal(decide("OPTIONS", `${SUPABASE}/rest/v1/rpc/set_task_completion`).action, "allow");
  assert.equal(decide("GET", `${APP}/api/ai/chat?date=2026-11-20`).action, "allow");
  for (const rpc of KNOWN_READ_RPCS) {
    assert.deepEqual(decide("POST", `${SUPABASE}/rest/v1/rpc/${rpc}`), { action: "allow" }, rpc);
  }
  assert.equal(decide("POST", `${APP}/api/integrations/google-calendar/events`).action, "allow");
  assert.equal(decide("POST", `${APP}/api/integrations/google-calendar/calendars`).action, "allow");
  assert.equal(decide("POST", `${SUPABASE}/storage/v1/object/sign/bucket/a.png`).action, "allow");
});

test("listede olmayan get_/list_ RPC geçer ama işaretlenir; yazma kokan adı engellenir", () => {
  assert.deepEqual(decide("POST", `${SUPABASE}/rest/v1/rpc/get_new_stats`), { action: "allow", unknownReadRpc: "get_new_stats" });
  assert.equal(decide("POST", `${SUPABASE}/rest/v1/rpc/get_or_create_day`).action, "block");
  assert.equal(decide("POST", `${SUPABASE}/rest/v1/rpc/list_and_mark_seen`).action, "block");
});

test("yazmalar engellenir: RPC, tablo, auth, storage, uygulama API'si, AI, telemetri, başka köken", () => {
  const cases = [
    ["POST", `${SUPABASE}/rest/v1/rpc/ensure_recurring_tasks`, "supabase-rpc"],
    ["POST", `${SUPABASE}/rest/v1/rpc/set_task_completion`, "supabase-rpc"],
    ["POST", `${SUPABASE}/rest/v1/rpc/track_product_event`, "supabase-rpc"],
    ["PATCH", `${SUPABASE}/rest/v1/profiles?id=eq.u1`, "supabase-table"],
    ["DELETE", `${SUPABASE}/rest/v1/tasks?id=eq.t1`, "supabase-table"],
    ["POST", `${SUPABASE}/auth/v1/token?grant_type=refresh_token`, "supabase-auth-refresh"],
    ["POST", `${SUPABASE}/auth/v1/logout?scope=global`, "supabase-auth"],
    ["PUT", `${SUPABASE}/auth/v1/user`, "supabase-auth"],
    ["POST", `${SUPABASE}/storage/v1/object/bucket/a.png`, "supabase-storage"],
    ["POST", `${SUPABASE}/functions/v1/anything`, "supabase-functions"],
    ["POST", `${APP}/api/ai/chat`, "app-ai"],
    ["POST", `${APP}/api/ai/weekly-review`, "app-ai"],
    ["POST", `${APP}/api/nutrition/parse`, "app-ai"],
    ["PATCH", `${APP}/api/user-preferences`, "app-api"],
    ["PUT", `${APP}/api/integrations/google-calendar/calendars`, "app-api"],
    ["POST", `${APP}/api/product-events`, "app-api"],
    ["POST", `${APP}/share`, "app-other"],
    ["POST", `${APP}/_vercel/insights/event`, "telemetry"],
    ["POST", "https://o1.ingest.de.sentry.io/api/2/envelope/", "telemetry"],
    ["POST", "https://example.com/collect", "external"],
  ];
  for (const [method, url, category] of cases) {
    const decision = decide(method, url);
    assert.equal(decision.action, "block", `${method} ${url}`);
    assert.equal(decision.category, category, `${method} ${url}`);
  }
  assert.equal(decide("GET", `${APP}/api/integrations/google-calendar/callback?code=x`).action, "block");
});

test("bilerek geçirilen RPC ve uygulama yolu ayarla açılır", () => {
  const open = { appOrigin: APP, allowRpcs: ["ensure_recurring_tasks"], allowAppPaths: ["/api/product-events"] };
  assert.equal(classifyRequest({ method: "POST", url: `${SUPABASE}/rest/v1/rpc/ensure_recurring_tasks`, headers: {} }, open).action, "allow");
  assert.equal(classifyRequest({ method: "POST", url: `${APP}/api/product-events`, headers: {} }, open).action, "allow");
});

test("yerel hedefte uygulama kökeni localhost:3001'dir", () => {
  const local = { appOrigin: "http://localhost:3001" };
  assert.equal(classifyRequest({ method: "POST", url: "http://localhost:3001/api/ai/chat", headers: {} }, local).category, "app-ai");
  assert.equal(classifyRequest({ method: "POST", url: `${APP}/api/ai/chat`, headers: {} }, local).category, "external");
});

function fake(method, url, headers = {}, postData = null) {
  const request = { method, url, headers, postData };
  const decision = classifyRequest(request, rules);
  assert.equal(decision.action, "block");
  return buildFakeResponse(request, decision, rules);
}

test("sahte cevaplar istemcinin beklediği biçimde döner", () => {
  // Açılışta çağrılan ensure_recurring_tasks sayı bekler; bilinmeyen yazma RPC'si null alır.
  assert.equal(fake("POST", `${SUPABASE}/rest/v1/rpc/ensure_recurring_tasks`).body, "0");
  assert.equal(fake("POST", `${SUPABASE}/rest/v1/rpc/set_task_completion`).body, "null");

  // PostgREST: return=representation gövdeyi yansıtır, .single() nesne alır; aksi halde boş 201/204.
  const inserted = fake("POST", `${SUPABASE}/rest/v1/tasks?select=*`, { prefer: "return=representation", accept: "application/vnd.pgrst.object+json" }, JSON.stringify({ title: "x" }));
  assert.equal(inserted.status, 201);
  const row = JSON.parse(inserted.body);
  assert.equal(row.title, "x");
  assert.match(row.id, /^[0-9a-f-]{36}$/);
  const updated = JSON.parse(fake("PATCH", `${SUPABASE}/rest/v1/profiles?id=eq.u1`, { prefer: "return=representation" }, JSON.stringify({ display_name: "A" })).body);
  assert.deepEqual(updated.map(({ id, display_name }) => ({ id, display_name })), [{ id: "u1", display_name: "A" }]);
  assert.equal(fake("PATCH", `${SUPABASE}/rest/v1/profiles?id=eq.u1`).status, 204);
  assert.equal(fake("POST", `${SUPABASE}/rest/v1/tasks`).status, 201);

  // Auth: yenileme 503 (auth-js oturumu silmez), çıkış sahte başarı, kullanıcı güncelleme açık hata.
  assert.equal(fake("POST", `${SUPABASE}/auth/v1/token?grant_type=refresh_token`).status, 503);
  assert.equal(fake("POST", `${SUPABASE}/auth/v1/logout?scope=global`).status, 204);
  assert.equal(fake("PUT", `${SUPABASE}/auth/v1/user`).status, 422);

  // Model uçları istemcinin ele aldığı JSON hata biçimini alır.
  const ai = fake("POST", `${APP}/api/ai/chat`, { accept: "text/event-stream" });
  assert.equal(ai.status, 503);
  assert.match(JSON.parse(ai.body).error, /Denetim modu/);

  // Çapraz kökenli sahte cevap CORS başlığı taşır (yoksa tarayıcı cevabı reddeder).
  const cors = fake("POST", `${SUPABASE}/rest/v1/rpc/set_task_completion`, { origin: APP });
  assert.equal(cors.headers["access-control-allow-origin"], APP);
  assert.equal(cors.headers["x-lumimate-write-shield"], "blocked");
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function rpcResult(name, args = {}, rpcRules = rules) {
  const request = { method: "POST", url: `${SUPABASE}/rest/v1/rpc/${name}`, headers: {}, postData: JSON.stringify(args) };
  const decision = classifyRequest(request, rpcRules);
  assert.equal(decision.category, "supabase-rpc", name);
  return JSON.parse(buildFakeResponse(request, decision, rpcRules).body);
}

test("dönüşü kontrol edilen yazma RPC'leri istemcinin beklediği sahte değeri alır (null değil)", () => {
  // Sil / geri al: istemci `!data` ise "Görev silinemedi" der; kimlik geri yansıtılır.
  assert.equal(rpcResult("archive_task_with_progress", { p_task_id: "t-1" }), "t-1");
  assert.equal(rpcResult("restore_task_with_progress", { p_task_id: "t-1" }), "t-1");
  assert.match(rpcResult("archive_task_with_progress"), UUID);

  // Ekleme: kimlik; kuyruk eklemesi kendi kimliğini; tekrarlı ekleme ilk örneğin satırını.
  assert.match(rpcResult("create_task_with_label", { p_title: "x" }), UUID);
  assert.equal(rpcResult("create_task_with_id", { p_task_id: "t-2" }), "t-2");
  const [first] = rpcResult("create_recurring_task", { p_start_date: "2026-11-22" });
  assert.match(first.task_id, UUID);
  assert.match(first.recurrence_id, UUID);
  assert.equal(first.occurrence_date, "2026-11-22");

  // Beslenme: dönen satır alanları istekten.
  const food = rpcResult("upsert_food", { p_food_id: null, p_name: "Yulaf", p_kcal: 150, p_protein_g: 5, p_aliases: ["oat"], p_source: "manual" });
  assert.match(food.id, UUID);
  assert.deepEqual({ name: food.name, kcal: food.kcal, protein_g: food.protein_g, aliases: food.aliases }, { name: "Yulaf", kcal: 150, protein_g: 5, aliases: ["oat"] });
  const recipe = rpcResult("save_recipe", {
    p_recipe_id: "r-1",
    p_name: "Mercimek",
    p_servings: 2,
    p_unit: "kase",
    p_total_grams: 600,
    p_ingredients: [{ kcal: 300, protein_g: 20, carbs_g: 40, fat_g: 6 }, { kcal: 100, protein_g: 0, carbs_g: 0, fat_g: 10 }],
  });
  assert.deepEqual(
    { id: recipe.id, name: recipe.name, kcal: recipe.kcal, fat_g: recipe.fat_g, serving_grams: recipe.serving_grams, recipe_servings: recipe.recipe_servings, recipe_unit: recipe.recipe_unit, source: recipe.source },
    { id: "r-1", name: "Mercimek", kcal: 200, fat_g: 8, serving_grams: 300, recipe_servings: 2, recipe_unit: "kase", source: "recipe" },
  );
  const meal = rpcResult("save_saved_meal", { p_saved_meal_id: null, p_name: "Kahvaltı", p_items: [] });
  assert.match(meal.id, UUID);
  assert.equal(meal.name, "Kahvaltı");
  assert.match(rpcResult("add_water_log", { p_logged_on: "2026-11-22", p_amount_ml: 250 }).id, UUID);
  assert.equal(rpcResult("add_water_log_with_id", { p_log_id: "w-1", p_amount_ml: 250 }).id, "w-1");
  const meals = rpcResult("add_meal_entries", { p_eaten_on: "2026-11-22", p_items: [{ name: "Ekmek", kcal: 80 }, { name: "Peynir", kcal: 90 }] });
  assert.deepEqual(meals.map(({ name, kcal, eaten_on }) => ({ name, kcal, eaten_on })), [
    { name: "Ekmek", kcal: 80, eaten_on: "2026-11-22" },
    { name: "Peynir", kcal: 90, eaten_on: "2026-11-22" },
  ]);
  assert.ok(meals.every((row) => UUID.test(row.id)));

  // Spec'in verdiği sonuç (düz değer ya da fonksiyon) varsayılanı ezer; gövdesiz istek de çökmez.
  const custom = { appOrigin: APP, rpcResults: { archive_task_with_progress: "sabit", set_task_completion: (args) => ({ echo: args.p_task_id }) } };
  assert.equal(rpcResult("archive_task_with_progress", { p_task_id: "t-1" }, custom), "sabit");
  assert.deepEqual(rpcResult("set_task_completion", { p_task_id: "t-3" }, custom), { echo: "t-3" });
  const bare = { method: "POST", url: `${SUPABASE}/rest/v1/rpc/create_task_with_id`, headers: {}, postData: null };
  assert.match(JSON.parse(buildFakeResponse(bare, classifyRequest(bare, rules), rules).body), UUID);
});

test("kalkan logu koşu başınadır; WRITE_SHIELD_LOG geçersiz kılar", () => {
  const saved = { log: process.env.WRITE_SHIELD_LOG, run: process.env.LIVE_RUN_ID };
  try {
    delete process.env.WRITE_SHIELD_LOG;
    delete process.env.LIVE_RUN_ID;
    assert.ok(writeShieldLogPath().endsWith(join("test-results", "live", "write-shield.jsonl")));

    const runId = newLiveRunId(new Date("2026-11-22T10:15:30Z"));
    assert.match(runId, /^20261122-101530-\d+-[0-9a-f]{4}$/);
    assert.notEqual(runId, newLiveRunId(new Date("2026-11-22T10:15:30Z")), "aynı saniyede iki koşu ayrı kimlik alır");
    process.env.LIVE_RUN_ID = runId;
    assert.ok(writeShieldLogPath().endsWith(join("test-results", "live", `write-shield-${runId}.jsonl`)));
    process.env.LIVE_RUN_ID = "../../kaçış";
    const escaped = writeShieldLogPath();
    assert.ok(dirname(escaped).endsWith(join("test-results", "live")) && basename(escaped).startsWith("write-shield-"), "kimlik yola kaçamaz");

    process.env.WRITE_SHIELD_LOG = join(sessionDir, "ozel.jsonl");
    assert.equal(writeShieldLogPath(), join(sessionDir, "ozel.jsonl"));
  } finally {
    for (const [key, value] of [["WRITE_SHIELD_LOG", saved.log], ["LIVE_RUN_ID", saved.run]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("hata çıktısında token, apikey ve oturum çerezi gizlenir; hata sınıfı korunur", () => {
  const token = jwt({ sub: "user-1", exp: 1 });
  const callLog = [
    "route.fetch: getaddrinfo ENOTFOUND testref.supabase.co",
    "Call log:",
    "  - → POST https://testref.supabase.co/rest/v1/rpc/get_nutrition_day",
    "  - user-agent: Mozilla/5.0",
    `  - authorization: Bearer ${token}`,
    "  - apikey: sb_publishable_abcDEF123",
    "  - cookie: sb-testref-auth-token.0=base64-eyJhY2Nlc3NfdG9rZW4iOiJ4In0; theme=dark",
    `  - wss://testref.supabase.co/realtime/v1/websocket?apikey=anon-key-123&vsn=1.0.0`,
    `{"Authorization":"Bearer ${token}","apikey":"anon-key-456"}`,
  ].join("\n");

  const clean = redactSecrets(callLog);
  for (const secret of [token, "sb_publishable_abcDEF123", "base64-eyJhY2Nlc3NfdG9rZW4iOiJ4In0", "anon-key-123", "anon-key-456", "eyJ"]) {
    assert.ok(!clean.includes(secret), `sızdı: ${secret.slice(0, 12)}`);
  }
  for (const kept of ["getaddrinfo ENOTFOUND", "/rest/v1/rpc/get_nutrition_day", "user-agent: Mozilla/5.0", "authorization:", "vsn=1.0.0"]) {
    assert.ok(clean.includes(kept), `gereksiz silindi: ${kept}`);
  }

  class TimeoutError extends Error {}
  const error = new TimeoutError(callLog, { cause: new Error(`iç: Bearer ${token}`) });
  assert.equal(redactError(error), error);
  assert.ok(error instanceof TimeoutError);
  assert.ok(!error.message.includes(token) && !error.stack.includes(token) && !error.cause.message.includes(token));
  assert.equal(redactError(`Bearer ${token}`), "Bearer [gizlendi]");
});

// --- Oturum deposu ----------------------------------------------------------------------------------------------

function jwt(payload) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "ES256", typ: "JWT" })}.${part(payload)}.sig`;
}

function sessionWith({ refresh = "rt-1", expiresInS = 3600 } = {}) {
  const expires_at = Math.floor(Date.now() / 1000) + expiresInS;
  return {
    access_token: jwt({ iss: `${SUPABASE}/auth/v1`, sub: "user-1", exp: expires_at }),
    refresh_token: refresh,
    expires_at,
    expires_in: expiresInS,
    token_type: "bearer",
    // Parçalanmayı (sb-…-auth-token.0/.1) sınamak için büyük kullanıcı nesnesi.
    user: { id: "user-1", user_metadata: { note: "ş".repeat(2500) } },
  };
}

function capturedCookies(session) {
  const auth = store.sessionCookies("sb-testref-auth-token", session, {
    domain: "app.lumimateai.com",
    path: "/",
    httpOnly: false,
    secure: false,
    sameSite: "Lax",
  });
  const cookie = (name, domain) => ({ name, value: "v", domain, path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" });
  return [
    ...auth,
    cookie("sb-testref-auth-token-code-verifier", "app.lumimateai.com"),
    cookie("theme", "app.lumimateai.com"),
    cookie("SID", ".google.com"),
  ];
}

test("girişte yakalanan çerezler: oturum çözülür, Google ve PKCE çerezleri ile Google token'ları alınmaz", async () => {
  const session = { ...sessionWith(), provider_token: "google-at", provider_refresh_token: "google-rt" };
  const cookies = capturedCookies(session);
  assert.ok(cookies.filter((cookie) => cookie.name.startsWith("sb-testref-auth-token.")).length >= 2, "oturum parçalı olmalı");

  const record = await store.recordFromCookies(APP, cookies);
  assert.equal(record.storageKey, "sb-testref-auth-token");
  assert.equal(record.supabaseUrl, SUPABASE);
  assert.equal(record.session.refresh_token, "rt-1");
  assert.equal(record.session.provider_token, undefined);
  assert.equal(record.session.provider_refresh_token, undefined);
  assert.deepEqual(record.extraCookies.map((cookie) => cookie.name), ["theme"]);
});

test("context storageState'inde gerçek refresh token yoktur; yerel hedef aynı oturumu taşır", async () => {
  const record = await store.recordFromCookies(APP, capturedCookies(sessionWith()));

  for (const target of [APP, "http://localhost:3001"]) {
    const state = store.buildStorageState(record, new URL(target));
    const decoded = await store.decodeSessionFromCookies(state.cookies);
    assert.equal(decoded.session.refresh_token, store.DISABLED_REFRESH_TOKEN);
    assert.equal(decoded.session.access_token, record.session.access_token);
    assert.ok(!JSON.stringify(state).includes("rt-1"), "gerçek refresh token sızmamalı");
    assert.ok(state.cookies.every((cookie) => cookie.domain === new URL(target).hostname));
  }
  const local = store.buildStorageState(record, new URL("http://localhost:3001"));
  assert.ok(local.cookies.every((cookie) => cookie.secure === false));
  assert.ok(!local.cookies.some((cookie) => cookie.name === "theme"), "canlı host'un diğer çerezleri yerelde yok");
});

function withFetch(handler) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return handler(calls.length);
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

const jsonResponse = (status, value) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

test("oturum yokken anlamlı hata: yeniden giriş komutu", async () => {
  rmSync(join(sessionDir, "session.json"), { force: true });
  await assert.rejects(store.ensureFreshSession(), (error) => error.kind === "missing" && /npm run session:login/.test(error.message));
});

test("yenileme tek yazıcılıdır: eşzamanlı çağrılar tek istek yapar, yeni token dosyaya geri yazılır", async () => {
  await store.saveSessionRecord(await store.recordFromCookies(APP, capturedCookies(sessionWith({ expiresInS: 60 }))));
  const fetchMock = withFetch(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    const next = sessionWith({ refresh: "rt-2" });
    delete next.expires_at;
    return jsonResponse(200, next);
  });

  try {
    const results = await Promise.all([1, 2, 3].map(() => store.ensureFreshSession({ minRemainingMs: 15 * 60_000 })));
    assert.equal(fetchMock.calls.length, 1, "aynı refresh token yalnız bir kez kullanılmalı");
    assert.equal(fetchMock.calls[0].body.refresh_token, "rt-1");
    assert.match(fetchMock.calls[0].url, /\/auth\/v1\/token\?grant_type=refresh_token$/);
    assert.equal(results.filter((result) => result.refreshed).length, 1);

    const saved = JSON.parse(readFileSync(join(sessionDir, "session.json"), "utf8"));
    assert.equal(saved.session.refresh_token, "rt-2");
    assert.ok(saved.session.expires_at * 1000 - Date.now() > 50 * 60_000, "expires_at expires_in'den hesaplanır");
    assert.ok(!existsSync(join(sessionDir, "session.lock")), "kilit bırakılmalı");

    const live = JSON.parse(readFileSync(join(sessionDir, "storage-state.live.json"), "utf8"));
    assert.equal((await store.decodeSessionFromCookies(live.cookies)).session.refresh_token, store.DISABLED_REFRESH_TOKEN);

    // Taze oturumda ağa gidilmez.
    await store.ensureFreshSession({ minRemainingMs: 15 * 60_000 });
    assert.equal(fetchMock.calls.length, 1);
  } finally {
    fetchMock.restore();
  }
});

test("ölü oturum 'yeniden giriş gerekli' der, geçici hata demez; dosya değişmez", async () => {
  await store.saveSessionRecord(await store.recordFromCookies(APP, capturedCookies(sessionWith({ expiresInS: 60 }))));
  const before = readFileSync(join(sessionDir, "session.json"), "utf8");
  const dead = withFetch(() => jsonResponse(400, { code: 400, error_code: "refresh_token_already_used", msg: "Invalid Refresh Token: Already Used" }));
  try {
    await assert.rejects(store.ensureFreshSession(), (error) => error.kind === "dead" && /refresh_token_already_used/.test(error.message) && /session:login/.test(error.message));
  } finally {
    dead.restore();
  }
  assert.equal(readFileSync(join(sessionDir, "session.json"), "utf8"), before);

  const flaky = withFetch(() => jsonResponse(503, { msg: "unavailable" }));
  try {
    await assert.rejects(store.ensureFreshSession(), (error) => error.kind === "transient");
  } finally {
    flaky.restore();
  }

  const offline = withFetch(() => {
    throw new TypeError("fetch failed");
  });
  try {
    await assert.rejects(store.ensureFreshSession(), (error) => error.kind === "transient");
  } finally {
    offline.restore();
  }
});

test("bozuk ya da çöken süreçten kalan kilit yenilemeyi kilitlemez", async () => {
  const lock = join(sessionDir, "session.lock");
  writeFileSync(lock, "999999 eski");
  const { utimesSync } = await import("node:fs");
  const old = new Date(Date.now() - 120_000);
  utimesSync(lock, old, old);
  const ok = withFetch(() => jsonResponse(200, sessionWith({ refresh: "rt-3" })));
  try {
    const result = await store.ensureFreshSession({ force: true });
    assert.equal(result.refreshed, true);
  } finally {
    ok.restore();
  }
});
