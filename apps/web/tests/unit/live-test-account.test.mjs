import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

// Ajan test hesabı altyapısı (tests/live/test-account): kalkanın test modu (geçenler, "asla" listesi, istek başına
// kimlik denetimi), varsayılan modun değişmediği, test hesabı oturumunun sabit/gerçek hesap denetimleri (yenilemeden
// önce), sunucu işareti, kanıt nesnesi, örnek veri kimlikleri ve istemci bekçisi. Ağ yok: fetch sahtedir, oturum
// klasörleri geçici klasördür.

const realDir = mkdtempSync(join(tmpdir(), "lumimate-real-"));
const testDir = mkdtempSync(join(tmpdir(), "lumimate-test-"));
process.env.LIVE_SESSION_DIR = realDir;
process.env.LIVE_TEST_SESSION_DIR = testDir;
delete process.env.LIVE_ACCOUNT;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://testref.supabase.co";

const shield = await import("../live/write-shield.ts");
const store = await import("../live/session-store.ts");
const identity = await import("../live/test-account/identity.ts");
const seed = await import("../live/test-account/seed-data.ts");
const { guardedRequestProblem } = await import("../live/test-account/client.ts");

test.after(() => {
  rmSync(realDir, { recursive: true, force: true });
  rmSync(testDir, { recursive: true, force: true });
});

const APP = "https://app.lumimateai.com";
const SUPABASE = "https://testref.supabase.co";
const TEST_USER = "11111111-1111-4111-8111-111111111111";
const REAL_USER = "22222222-2222-4222-8222-222222222222";
const OTHER_USER = "33333333-3333-4333-8333-333333333333";

function jwt(payload) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "ES256", typ: "JWT" })}.${part(payload)}.sig`;
}

function sessionFor(userId, { expiresInS = 3600, refresh = `rt-${userId.slice(0, 4)}`, sub = userId } = {}) {
  const expires_at = Math.floor(Date.now() / 1000) + expiresInS;
  return {
    access_token: jwt({ iss: `${SUPABASE}/auth/v1`, sub, exp: expires_at, role: "authenticated" }),
    refresh_token: refresh,
    expires_at,
    expires_in: expiresInS,
    token_type: "bearer",
    user: { id: userId, email: `${userId.slice(0, 4)}@example.invalid` },
  };
}

function recordFor(userId, options) {
  return {
    version: 1,
    appOrigin: APP,
    supabaseUrl: SUPABASE,
    storageKey: "sb-testref-auth-token",
    cookieDefaults: { path: "/", httpOnly: false, secure: true, sameSite: "Lax" },
    extraCookies: [],
    session: sessionFor(userId, options),
    savedAt: new Date().toISOString(),
    refreshedAt: null,
  };
}

function writeSession(dir, record) {
  writeFileSync(join(dir, "session.json"), JSON.stringify(record));
}

function writePin(userId) {
  writeFileSync(join(testDir, "test-account.json"), JSON.stringify({ userId, email: null, pinnedAt: new Date().toISOString() }));
}

function clearDirs() {
  for (const dir of [realDir, testDir]) {
    for (const name of ["session.json", "test-account.json", "session.lock"]) rmSync(join(dir, name), { force: true });
  }
}

function withFetch(handler) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers ?? {} });
    return handler(calls.length, String(url));
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

const json = (status, value) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

/** Mesajda kimlik/e-posta yok. */
function assertNoIdentity(message) {
  for (const secret of [TEST_USER, REAL_USER, OTHER_USER, "1111@", "2222@"]) assert.ok(!message.includes(secret), `mesaj kimlik içeriyor: ${message}`);
}

// --- Kalkan: varsayılan mod değişmedi ------------------------------------------------------------------------------

const CASES = [
  ["GET", `${SUPABASE}/rest/v1/tasks?select=*`],
  ["POST", `${SUPABASE}/rest/v1/rpc/list_tasks_in_date_range`],
  ["POST", `${SUPABASE}/rest/v1/rpc/get_new_stats`],
  ["POST", `${SUPABASE}/rest/v1/rpc/create_task_with_id`],
  ["POST", `${SUPABASE}/rest/v1/rpc/track_product_event`],
  ["PATCH", `${SUPABASE}/rest/v1/profiles?id=eq.u1`],
  ["POST", `${SUPABASE}/auth/v1/token?grant_type=refresh_token`],
  ["POST", `${SUPABASE}/auth/v1/logout`],
  ["PUT", `${SUPABASE}/auth/v1/user`],
  ["POST", `${SUPABASE}/storage/v1/object/bucket/a.png`],
  ["POST", `${SUPABASE}/functions/v1/x`],
  ["POST", `${APP}/api/ai/chat`],
  ["POST", `${APP}/api/nutrition/parse`],
  ["DELETE", `${APP}/api/integrations/google-calendar`],
  ["POST", `${APP}/api/product-events`],
  ["PATCH", `${APP}/api/user-preferences`],
  ["POST", `${APP}/share`],
  ["POST", "https://o1.ingest.de.sentry.io/api/2/envelope/"],
  ["GET", `${APP}/api/integrations/google-calendar/callback?code=x`],
];

test("varsayılan mod eski sınıflandırmayı aynen verir; test modu alanları kalkan modunda yok sayılır", () => {
  const bearer = { authorization: `Bearer ${jwt({ sub: TEST_USER })}` };
  for (const [method, url] of CASES) {
    const request = { method, url, headers: bearer, postData: "{}" };
    const plain = shield.classifyRequest(request, { appOrigin: APP });
    assert.deepEqual(shield.classifyRequest(request, { appOrigin: APP, mode: "shield" }), plain, `${method} ${url}`);
    assert.deepEqual(
      shield.classifyRequest(request, { appOrigin: APP, mode: "shield", expectedUserId: TEST_USER, supabaseOrigin: SUPABASE, allowAi: true, allowCalendarDisconnect: true }),
      plain,
      `${method} ${url}: test alanları kalkanı gevşetmemeli`,
    );
    if (method !== "GET" && !/list_tasks|get_new_stats/.test(url)) assert.equal(plain.action, "block", `${method} ${url}`);
  }
  assert.throws(() => shield.classifyRequest({ method: "POST", url: `${APP}/api/x`, headers: {} }, { appOrigin: APP, mode: "yaz" }));
});

// --- Kalkan: test modu -----------------------------------------------------------------------------------------

const testRules = { appOrigin: APP, mode: "test-writes", expectedUserId: TEST_USER, supabaseOrigin: SUPABASE };

function authCookie(userId, sub = userId) {
  const session = { access_token: jwt({ sub }), refresh_token: "x", expires_at: 1, user: { id: userId } };
  return `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
}

function decideTest(method, url, { headers = {}, postData = "{}", cookies, rules = testRules } = {}) {
  return shield.classifyRequest({ method, url, headers, postData, ...(cookies ? { cookies } : {}) }, rules);
}

const asTest = { authorization: `Bearer ${jwt({ sub: TEST_USER })}` };
const asTestCookie = { cookie: `theme=dark; sb-testref-auth-token=${authCookie(TEST_USER)}` };

test("test modunda test hesabının yazmaları geçer ve kaydedilir", () => {
  const pass = [
    ["POST", `${SUPABASE}/rest/v1/rpc/create_task_with_id`, asTest, { category: "supabase-rpc", rpc: "create_task_with_id" }],
    ["POST", `${SUPABASE}/rest/v1/rpc/ensure_recurring_tasks`, asTest, { category: "supabase-rpc", rpc: "ensure_recurring_tasks" }],
    ["PATCH", `${SUPABASE}/rest/v1/profiles?id=eq.x`, asTest, { category: "supabase-table", table: "profiles" }],
    ["POST", `${SUPABASE}/storage/v1/object/bucket/a.png`, asTest, { category: "supabase-storage" }],
    ["PATCH", `${APP}/api/user-preferences`, asTestCookie, { category: "app-api" }],
    ["PUT", `${APP}/api/weather/location`, asTestCookie, { category: "app-api" }],
    ["GET", `${APP}/api/integrations/google-calendar/callback?code=x`, asTestCookie, { category: "app-api" }],
  ];
  for (const [method, url, headers, write] of pass) {
    assert.deepEqual(decideTest(method, url, { headers }), { action: "allow", write }, `${method} ${url}`);
  }

  // Parçalı çerez (sb-…-auth-token.0/.1) birleştirilir.
  const value = authCookie(TEST_USER);
  const chunked = { cookie: `sb-testref-auth-token.0=${value.slice(0, 40)}; sb-testref-auth-token.1=${value.slice(40)}` };
  assert.equal(decideTest("POST", `${APP}/api/push/test`, { headers: chunked }).action, "allow");

  // Çerez başlığı yoksa context çerezleriyle denetlenir.
  const jar = [{ name: "sb-testref-auth-token", value: authCookie(TEST_USER) }];
  assert.equal(decideTest("PATCH", `${APP}/api/user-preferences`, { cookies: jar }).action, "allow");

  // Kullanıcı verisi (user_metadata) güncellemesi geçer; kimlik bilgisi değişikliği geçmez (aşağıda).
  assert.deepEqual(decideTest("PUT", `${SUPABASE}/auth/v1/user`, { headers: asTest, postData: JSON.stringify({ data: { intro_state: {} } }) }), {
    action: "allow",
    write: { category: "supabase-auth" },
  });

  // Okumalar kimlik denetimsiz geçer.
  assert.deepEqual(decideTest("GET", `${SUPABASE}/rest/v1/tasks?select=*`), { action: "allow" });
  assert.deepEqual(decideTest("POST", `${SUPABASE}/rest/v1/rpc/list_tasks_in_date_range`), { action: "allow" });
  assert.deepEqual(decideTest("POST", `${APP}/api/integrations/google-calendar/events`), { action: "allow" });
});

test("test modunda da engellenenler: auth, analitik, AI, takvim kopar, sayfa POST'u, başka köken", () => {
  const blocked = [
    ["POST", `${SUPABASE}/auth/v1/token?grant_type=refresh_token`, asTest, "{}", "supabase-auth-refresh"],
    ["POST", `${SUPABASE}/auth/v1/token?grant_type=password`, asTest, "{}", "supabase-auth-refresh"],
    ["POST", `${SUPABASE}/auth/v1/logout?scope=global`, asTest, "{}", "supabase-auth"],
    ["PUT", `${SUPABASE}/auth/v1/user`, asTest, JSON.stringify({ email: "x@example.invalid" }), "supabase-auth"],
    ["PUT", `${SUPABASE}/auth/v1/user`, asTest, JSON.stringify({ password: "x" }), "supabase-auth"],
    ["PUT", `${SUPABASE}/auth/v1/user`, asTest, JSON.stringify({ phone: "+90" }), "supabase-auth"],
    ["PUT", `${SUPABASE}/auth/v1/user`, asTest, "bozuk", "supabase-auth"],
    ["POST", `${SUPABASE}/auth/v1/factors`, asTest, "{}", "supabase-auth"],
    ["POST", `${SUPABASE}/functions/v1/anything`, asTest, "{}", "supabase-functions"],
    ["POST", `${SUPABASE}/rest/v1/rpc/track_product_event`, asTest, "{}", "telemetry"],
    ["POST", `${APP}/api/product-events`, asTestCookie, "{}", "telemetry"],
    ["POST", `${APP}/_vercel/insights/event`, asTestCookie, "{}", "telemetry"],
    ["POST", `${APP}/monitoring?o=1`, asTestCookie, "{}", "telemetry"],
    ["POST", "https://o1.ingest.de.sentry.io/api/2/envelope/", {}, "{}", "telemetry"],
    ["POST", `${APP}/api/ai/chat`, asTestCookie, "{}", "app-ai"],
    ["POST", `${APP}/api/ai/weekly-review`, asTestCookie, "{}", "app-ai"],
    ["POST", `${APP}/api/nutrition/parse`, asTestCookie, "{}", "app-ai"],
    ["DELETE", `${APP}/api/integrations/google-calendar`, asTestCookie, null, "app-guarded"],
    ["DELETE", `${APP}/api/integrations/google-calendar?accountId=x`, asTestCookie, null, "app-guarded"],
    ["POST", `${APP}/share`, asTestCookie, "{}", "app-other"],
    // Başka Supabase projesi (geçerli token olsa bile) ve başka kökenler.
    ["POST", "https://otherref.supabase.co/rest/v1/rpc/create_task_with_id", asTest, "{}", "supabase-rpc"],
    ["DELETE", "https://otherref.supabase.co/rest/v1/tasks?id=eq.x", asTest, null, "supabase-table"],
    ["POST", "https://example.com/collect", asTest, "{}", "external"],
  ];
  for (const [method, url, headers, postData, category] of blocked) {
    const decision = decideTest(method, url, { headers, postData });
    assert.equal(decision.action, "block", `${method} ${url}`);
    assert.equal(decision.category, category, `${method} ${url}`);
  }

  // Sahte cevaplar: takvim koparma açık hata (403), AI 503, kullanıcı güncelleme 422.
  const fake = (method, url, postData = "{}", headers = asTestCookie) => {
    const request = { method, url, headers, postData };
    return shield.buildFakeResponse(request, shield.classifyRequest(request, testRules), testRules);
  };
  assert.equal(fake("DELETE", `${APP}/api/integrations/google-calendar`).status, 403);
  assert.equal(fake("POST", `${APP}/api/ai/chat`).status, 503);
  assert.equal(fake("PUT", `${SUPABASE}/auth/v1/user`, JSON.stringify({ password: "x" }), asTest).status, 422);
  assert.equal(fake("POST", `${SUPABASE}/auth/v1/token?grant_type=refresh_token`, "{}", asTest).status, 503);
});

test("spec açıkça izin verirse AI ve takvim koparma geçer (yine kimlik denetimiyle)", () => {
  const open = { ...testRules, allowAi: true, allowCalendarDisconnect: true };
  assert.deepEqual(decideTest("POST", `${APP}/api/ai/chat`, { headers: asTestCookie, rules: open }), { action: "allow", write: { category: "app-ai" } });
  assert.deepEqual(decideTest("DELETE", `${APP}/api/integrations/google-calendar`, { headers: asTestCookie, rules: open }), {
    action: "allow",
    write: { category: "app-api" },
  });
  assert.equal(decideTest("POST", `${APP}/api/ai/chat`, { headers: { cookie: `sb-testref-auth-token=${authCookie(OTHER_USER)}` }, rules: open }).action, "abort");
  // allowAppPaths/allowRpcs test modunda engelli listeyi açmaz.
  const lists = { ...testRules, allowAppPaths: ["/api/product-events"], allowRpcs: ["track_product_event"] };
  assert.equal(decideTest("POST", `${APP}/api/product-events`, { headers: asTestCookie, rules: lists }).category, "telemetry");
  assert.equal(decideTest("POST", `${SUPABASE}/rest/v1/rpc/track_product_event`, { headers: asTest, rules: lists }).category, "telemetry");
});

test("kimlik uyuşmazsa ya da okunamazsa yazma kesilir (abort), gerekçede kimlik yok", () => {
  const rpc = `${SUPABASE}/rest/v1/rpc/create_task_with_id`;
  const aborts = [
    ["başka kullanıcının token'ı", "POST", rpc, { authorization: `Bearer ${jwt({ sub: REAL_USER })}` }],
    ["Authorization yok", "POST", rpc, {}],
    ["anon anahtar (JWT değil)", "POST", rpc, { authorization: "Bearer sb_publishable_abc" }],
    ["sub'sız JWT (anon rolü)", "POST", rpc, { authorization: `Bearer ${jwt({ role: "anon" })}` }],
    ["bozuk JWT", "POST", rpc, { authorization: "Bearer a.b.c" }],
    ["Bearer değil", "POST", rpc, { authorization: `Basic ${jwt({ sub: TEST_USER })}` }],
    ["tablo yazması başka kullanıcı", "DELETE", `${SUPABASE}/rest/v1/tasks?id=eq.x`, { authorization: `Bearer ${jwt({ sub: OTHER_USER })}` }],
    ["storage başka kullanıcı", "POST", `${SUPABASE}/storage/v1/object/b/a.png`, { authorization: `Bearer ${jwt({ sub: REAL_USER })}` }],
    ["user_metadata başka kullanıcı", "PUT", `${SUPABASE}/auth/v1/user`, { authorization: `Bearer ${jwt({ sub: REAL_USER })}` }],
    ["uygulama: başka kullanıcının çerezi", "PATCH", `${APP}/api/user-preferences`, { cookie: `sb-testref-auth-token=${authCookie(REAL_USER)}` }],
    ["uygulama: çerez yok", "PATCH", `${APP}/api/user-preferences`, { cookie: "theme=dark" }],
    ["uygulama: çerez okunamıyor", "PATCH", `${APP}/api/user-preferences`, { cookie: "sb-testref-auth-token=base64-!!!" }],
    ["uygulama: user.id tutuyor, token sub'ı tutmuyor", "PATCH", `${APP}/api/user-preferences`, { cookie: `sb-testref-auth-token=${authCookie(TEST_USER, REAL_USER)}` }],
    [
      "uygulama: iki oturum çerezinden biri başkasının",
      "PATCH",
      `${APP}/api/user-preferences`,
      { cookie: `sb-testref-auth-token=${authCookie(TEST_USER)}; sb-other-auth-token=${authCookie(REAL_USER)}` },
    ],
    ["OAuth dönüşü başka kullanıcı", "GET", `${APP}/api/integrations/google-calendar/callback?code=x`, { cookie: `sb-testref-auth-token=${authCookie(REAL_USER)}` }],
  ];
  for (const [label, method, url, headers] of aborts) {
    const decision = decideTest(method, url, { headers, postData: "{}" });
    assert.equal(decision.action, "abort", label);
    assert.equal(decision.category, "identity", label);
    assertNoIdentity(decision.reason);
  }

  // Beklenen kimlik ya da Supabase kökeni verilmemişse hiçbir yazma geçmez.
  assert.equal(decideTest("POST", rpc, { headers: asTest, rules: { ...testRules, expectedUserId: undefined } }).action, "abort");
  assert.equal(decideTest("POST", rpc, { headers: asTest, rules: { ...testRules, supabaseOrigin: undefined } }).action, "block");
  // Context çerezleri başkasınınsa da kesilir.
  assert.equal(decideTest("PATCH", `${APP}/api/x`, { cookies: [{ name: "sb-testref-auth-token", value: authCookie(REAL_USER) }] }).action, "abort");
});

test("test modu kalkanı yalnız assertTestAccount kanıtıyla kurulur; gerçek fixture'lar kalkan modunda kalır", async () => {
  const context = { route: async () => undefined, unroute: async () => undefined, cookies: async () => [] };
  await assert.rejects(shield.installWriteShield(context, { appOrigin: APP, mode: "test-writes", logFile: false }), /assertTestAccount/);
  const forged = Object.freeze({ userId: TEST_USER, supabaseUrl: SUPABASE, verifiedAt: new Date().toISOString() });
  await assert.rejects(shield.installWriteShield(context, { appOrigin: APP, mode: "test-writes", testAccount: forged, logFile: false }), /assertTestAccount/);
  await assert.rejects(shield.installWriteShield(context, { appOrigin: APP, mode: "yaz", logFile: false }));
  const plain = await shield.installWriteShield(context, { appOrigin: APP, logFile: false });
  assert.equal(plain.mode, "shield");
});

// --- Oturum deposu: hesaplar ---------------------------------------------------------------------------------------

test("hesap seçimi: varsayılan gerçek hesap ve eski klasör; test klasörü ayrı; aynı klasör ya da tanınmayan değer hata", () => {
  assert.equal(store.liveAccount(undefined), "real");
  assert.equal(store.liveAccount("test"), "test");
  assert.throws(() => store.liveAccount("prod"), (error) => error.kind === "config");
  assert.equal(store.sessionPaths().session, join(realDir, "session.json"));
  assert.equal(store.sessionPaths("test").session, join(testDir, "session.json"));
  assert.equal(store.sessionPaths("test").pin, join(testDir, "test-account.json"));
  assert.match(store.describeRecord(recordFor(REAL_USER), false), /^Oturum geçerli: access token \d+ dk/);
  assert.match(store.describeRecord(recordFor(REAL_USER), true), /^Oturum yenilendi/);

  const saved = process.env.LIVE_TEST_SESSION_DIR;
  try {
    process.env.LIVE_TEST_SESSION_DIR = `${realDir}/`;
    assert.throws(() => store.sessionPaths("test"), (error) => error.kind === "config");
  } finally {
    process.env.LIVE_TEST_SESSION_DIR = saved;
  }
});

test("test oturumu yokken yeniden giriş komutu test hesabınınkidir; gerçek hesap komutları aynı", async () => {
  clearDirs();
  await assert.rejects(store.ensureFreshSession({ account: "test" }), (error) => error.kind === "missing" && /session:login:test/.test(error.message));
  await assert.rejects(store.ensureFreshSession(), (error) => error.kind === "missing" && /npm run session:login\b(?!:)/.test(error.message));
});

test("sabit yokken, sabit uyuşmazken ya da sabit gerçek hesapken test modu açılmaz ve hiç yenileme yapılmaz", async () => {
  const cases = [
    ["sabit yok", () => {}],
    ["sabit başka hesap", () => writePin(OTHER_USER)],
    [
      "sabit gerçek hesap",
      () => {
        writePin(REAL_USER);
        writeSession(realDir, recordFor(REAL_USER));
      },
    ],
    [
      "gerçek oturum dosyası bozuk",
      () => {
        writePin(TEST_USER);
        writeFileSync(join(realDir, "session.json"), "{bozuk");
      },
    ],
    ["oturumda user.id ile token sub'ı farklı", () => writePin(TEST_USER), { sub: OTHER_USER }],
  ];

  for (const [label, arrange, sessionOptions] of cases) {
    clearDirs();
    // Süresi dolmak üzere: normalde yenilenirdi. Kimlik denetimi yenilemeden önce durdurmalı.
    const record = label === "sabit gerçek hesap" ? recordFor(REAL_USER, { expiresInS: 60 }) : recordFor(TEST_USER, { expiresInS: 60, ...sessionOptions });
    writeSession(testDir, record);
    arrange();
    const fetchMock = withFetch(() => json(200, sessionFor(TEST_USER)));
    try {
      await assert.rejects(
        store.ensureFreshSession({ account: "test", minRemainingMs: 15 * 60_000 }),
        (error) => {
          assertNoIdentity(error.message);
          return error.kind === "identity";
        },
        label,
      );
      assert.equal(fetchMock.calls.length, 0, `${label}: refresh token kullanılmamalı`);
      await assert.rejects(store.contextStorageState(APP, "test"), (error) => error.kind === "identity", label);
    } finally {
      fetchMock.restore();
    }
  }
});

test("test hesabı girişi: ilk girişte sabitlenir, aynı hesap kabul, başka hesap ve gerçek hesap reddedilir", () => {
  clearDirs();
  writeSession(realDir, recordFor(REAL_USER));
  assert.equal(store.pinTestAccountForLogin(recordFor(TEST_USER)), true);
  const pin = JSON.parse(readFileSync(join(testDir, "test-account.json"), "utf8"));
  assert.equal(pin.userId, TEST_USER);
  assert.equal(store.pinTestAccountForLogin(recordFor(TEST_USER)), false);
  assert.throws(() => store.pinTestAccountForLogin(recordFor(OTHER_USER)), (error) => error.kind === "identity");
  assert.equal(JSON.parse(readFileSync(join(testDir, "test-account.json"), "utf8")).userId, TEST_USER, "sabit değişmez");

  clearDirs();
  writeSession(realDir, recordFor(REAL_USER));
  assert.throws(() => store.pinTestAccountForLogin(recordFor(REAL_USER)), (error) => error.kind === "identity" && /gerçek hesab/.test(error.message));
  assert.throws(() => store.readTestAccountPin(), (error) => error.kind === "identity", "gerçek hesap sabitlenmedi");
  assert.throws(() => store.pinTestAccountForLogin(recordFor(TEST_USER, { sub: OTHER_USER })), (error) => error.kind === "identity");
});

// --- assertTestAccount -------------------------------------------------------------------------------------------

function arrangeValidTestAccount({ expiresInS = 3600 } = {}) {
  clearDirs();
  writeSession(realDir, recordFor(REAL_USER));
  writeSession(testDir, recordFor(TEST_USER, { expiresInS }));
  writePin(TEST_USER);
}

test("assertTestAccount: dört katman geçince donmuş kanıt; sunucu true demedikçe kapalı başarısızlık", async () => {
  arrangeValidTestAccount();
  const record = store.readSessionRecord("test");

  const ok = withFetch((_, url) => (url.endsWith("/rest/v1/rpc/is_agent_test_account") ? json(200, true) : json(500, {})));
  let proof;
  try {
    proof = await identity.assertTestAccount(record);
    assert.equal(ok.calls.length, 1);
    assert.equal(ok.calls[0].url, `${SUPABASE}/rest/v1/rpc/is_agent_test_account`);
    assert.equal(ok.calls[0].headers.Authorization, `Bearer ${record.session.access_token}`, "test oturumunun token'ı");
  } finally {
    ok.restore();
  }
  assert.equal(proof.userId, TEST_USER);
  assert.ok(Object.isFrozen(proof));
  assert.ok(identity.isVerifiedTestAccount(proof));
  assert.ok(!identity.isVerifiedTestAccount({ ...proof }), "kopya kanıt sayılmaz");

  for (const [label, response] of [
    ["false", () => json(200, false)],
    ["null", () => json(200, null)],
    ["\"true\" metni", () => json(200, "true")],
    ["404 (migration yok)", () => json(404, { code: "PGRST202" })],
    ["401", () => json(401, { message: "JWT expired" })],
    ["ağ hatası", () => Promise.reject(new TypeError("fetch failed"))],
  ]) {
    const mock = withFetch(response);
    try {
      await assert.rejects(identity.assertTestAccount(record), (error) => {
        assertNoIdentity(error.message);
        return error.kind === "identity";
      }, label);
    } finally {
      mock.restore();
    }
  }
});

test("assertTestAccount: test klasöründen okunmamış kayıt (a) ve gerçek hesap kaydı geçmez; sunucuya hiç sorulmaz", async () => {
  arrangeValidTestAccount();
  const mock = withFetch(() => json(200, true));
  try {
    // Elle kurulmuş (diskten okunmamış) kayıt.
    await assert.rejects(identity.assertTestAccount(recordFor(TEST_USER)), (error) => error.kind === "identity");
    // Gerçek hesabın klasöründen okunan kayıt.
    await assert.rejects(identity.assertTestAccount(store.readSessionRecord("real")), (error) => error.kind === "identity");
    // Test klasöründen okunmuş ama bellekte değiştirilmiş kopya (kaynak bilgisi kopyaya geçmez).
    await assert.rejects(identity.assertTestAccount({ ...store.readSessionRecord("test") }), (error) => error.kind === "identity");
    assert.equal(mock.calls.length, 0);
  } finally {
    mock.restore();
  }
});

test("test hesabının storageState'i kanıtla eşleşmeli ve refresh token taşımaz", async () => {
  arrangeValidTestAccount();
  const ok = withFetch(() => json(200, true));
  try {
    const proof = await identity.assertTestAccount(store.readSessionRecord("test"));
    const state = await identity.testAccountStorageState(APP, proof);
    const decoded = await store.decodeSessionFromCookies(state.cookies);
    assert.equal(decoded.session.user.id, TEST_USER);
    assert.equal(decoded.session.refresh_token, store.DISABLED_REFRESH_TOKEN);
    await assert.rejects(identity.testAccountStorageState(APP, { ...proof }), (error) => error.kind === "identity");
  } finally {
    ok.restore();
  }
});

// --- Örnek veri ve istemci bekçisi --------------------------------------------------------------------------------

test("uuid v5 standart vektörü tutar; seed kimlikleri deterministik ve hesaba özeldir", () => {
  assert.equal(seed.uuidV5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8"), "2ed6657d-e927-568b-95e1-2665a8aea6a2");
  assert.equal(seed.seedId(TEST_USER, "task", "market"), seed.seedId(TEST_USER, "task", "market"));
  assert.notEqual(seed.seedId(TEST_USER, "task", "market"), seed.seedId(OTHER_USER, "task", "market"));
  const ids = new Set(seed.SEED_TASKS.map((task) => seed.seedId(TEST_USER, "task", task.key)));
  assert.equal(ids.size, seed.SEED_TASKS.length, "görev anahtarları tekil");
  assert.ok(seed.SEED_TASKS.every((task) => task.dayOffset >= -7 && task.dayOffset <= 7));
  assert.ok(seed.SEED_MEAL_DAYS.every((day) => day.dayOffset <= 0) && seed.SEED_WATER_DAYS.every((day) => day.dayOffset <= 0));
  assert.ok(seed.SEED_TASKS.some((task) => task.completed) && seed.SEED_TASKS.some((task) => task.dayOffset < 0 && !task.completed));
});

test("tarih yardımcıları ve seed tanıma kuralları", () => {
  assert.match(seed.istanbulDateKey(new Date("2026-11-24T22:30:00Z")), /^2026-11-25$/, "İstanbul günü (UTC+3)");
  assert.equal(seed.addDays("2026-11-25", -7), "2026-11-18");
  assert.equal(seed.addDays("2026-12-30", 3), "2027-01-02");

  const day = "2026-11-25";
  assert.ok(seed.isSeedWaterLog(TEST_USER, { id: seed.seedWaterId(TEST_USER, day, 2), logged_on: day }));
  assert.ok(!seed.isSeedWaterLog(TEST_USER, { id: seed.seedWaterId(TEST_USER, "2026-11-24", 2), logged_on: day }));
  assert.ok(!seed.isSeedWaterLog(TEST_USER, { id: "44444444-4444-4444-8444-444444444444", logged_on: day }));

  const weight = seed.seedWeightFor(day);
  assert.ok(weight >= 64 && weight <= 65.2);
  assert.ok(seed.isSeedWeightLog({ logged_on: day, weight_kg: weight }));
  assert.ok(seed.isSeedWeightLog({ logged_on: day, weight_kg: String(weight) }));
  assert.ok(!seed.isSeedWeightLog({ logged_on: day, weight_kg: weight + 0.3 }));
  assert.ok(seed.isSeedWeather({ place_id: 745044, name: "İstanbul" }));
  assert.ok(!seed.isSeedWeather({ place_id: 323786, name: "Ankara" }));
  assert.ok(seed.SEED_MEMORY.startsWith("## İletişim\n- ") && seed.SEED_MEMORY.includes("\n\n## Tercihler\n"));
});

test("seed görevi: saatsiz görev saatsiz yazılır (Lumi ve kişisel API gibi start/end null)", () => {
  const market = seed.SEED_TASKS.find((task) => task.key === "market");
  assert.equal(market.start, null);
  assert.equal(market.end, null);
  const values = seed.seedTaskValues(market, "2026-11-25");
  assert.equal(values.p_start_time, null);
  assert.equal(values.p_end_time, null);
  assert.equal(values.p_due_date, "2026-11-25");
  assert.equal(values.p_title, "Market alışverişi");
  const vitamin = seed.SEED_TASKS.find((task) => task.key === "ilac");
  assert.deepEqual([seed.seedTaskValues(vitamin, "2026-11-25").p_start_time, seed.seedTaskValues(vitamin, "2026-11-25").p_end_time], ["09:00", null]);
});

test("seed görevi: tekrar koşunca saati değişmiş kayıt örnekteki hâline döner", () => {
  const market = seed.SEED_TASKS.find((task) => task.key === "market");
  const vitamin = seed.SEED_TASKS.find((task) => task.key === "ilac");
  const report = seed.SEED_TASKS.find((task) => task.key === "haftalik-rapor");
  const day = "2026-11-25";
  const row = (task, overrides = {}) => ({
    title: task.title,
    due_date: day,
    start_time: null,
    end_time: null,
    description: task.description,
    priority: task.priority,
    ...overrides,
  });

  // Saatsiz kayıt yerinde: dokunulmaz.
  assert.equal(seed.seedTaskNeedsUpdate(row(market), market, day), false);
  // Arayüzden kaydedilince saatsiz görev 09:00 alır (formda saatsiz görev yok): seed onu saatsize geri çevirir.
  assert.equal(seed.seedTaskNeedsUpdate(row(market, { start_time: "2026-11-25T06:00:00+00:00" }), market, day), true);
  assert.equal(seed.seedTaskNeedsUpdate(row(market, { end_time: "2026-11-25T07:00:00+00:00" }), market, day), true);

  // Saatli kayıt: veritabanının UTC anı İstanbul saatine göre karşılaştırılır.
  assert.equal(seed.seedTaskNeedsUpdate(row(vitamin, { start_time: "2026-11-25T06:00:00+00:00" }), vitamin, day), false);
  assert.equal(seed.seedTaskNeedsUpdate(row(vitamin, { start_time: "2026-11-25T06:30:00+00:00" }), vitamin, day), true);
  assert.equal(seed.seedTaskNeedsUpdate(row(vitamin, { start_time: null }), vitamin, day), true);
  // Başlangıç başka güne kaymışsa da (tarih aynı kalsa bile) düzeltilir.
  assert.equal(seed.seedTaskNeedsUpdate(row(vitamin, { start_time: "2026-11-24T06:00:00+00:00" }), vitamin, day), true);
  assert.equal(
    seed.seedTaskNeedsUpdate(row(report, { start_time: "2026-11-25T07:00:00+00:00", end_time: "2026-11-25T08:00:00+00:00" }), report, day),
    false,
  );

  // Tarih, ad, not ve öncelik de örneğe döner (eski davranış: yalnız tarih ve ad).
  assert.equal(seed.seedTaskNeedsUpdate(row(market, { due_date: "2026-11-24" }), market, day), true);
  assert.equal(seed.seedTaskNeedsUpdate(row(market, { title: "Market" }), market, day), true);
  assert.equal(seed.seedTaskNeedsUpdate(row(market, { description: null }), market, day), true);
  assert.equal(seed.seedTaskNeedsUpdate(row(market, { priority: "high" }), market, day), true);
  // Veritabanı boş notu null saklar.
  assert.equal(seed.seedTaskNeedsUpdate(row(vitamin, { start_time: "2026-11-25T06:00:00+00:00", description: null }), vitamin, day), false);
});

test("istemci bekçisi: yalnız test oturumunun Supabase'i, auth uçları yok, Bearer sub test hesabı", () => {
  const account = { userId: TEST_USER, supabaseUrl: SUPABASE, verifiedAt: "x" };
  const bearer = (sub) => `Bearer ${jwt({ sub })}`;
  assert.equal(guardedRequestProblem(new URL(`${SUPABASE}/rest/v1/rpc/add_meal_entries`), bearer(TEST_USER), account), null);
  assert.ok(guardedRequestProblem(new URL("https://otherref.supabase.co/rest/v1/rpc/x"), bearer(TEST_USER), account));
  assert.ok(guardedRequestProblem(new URL(`${SUPABASE}/auth/v1/logout`), bearer(TEST_USER), account));
  assert.ok(guardedRequestProblem(new URL(`${SUPABASE}/rest/v1/tasks`), bearer(REAL_USER), account));
  assert.ok(guardedRequestProblem(new URL(`${SUPABASE}/rest/v1/tasks`), null, account));
  assert.ok(guardedRequestProblem(new URL(`${SUPABASE}/rest/v1/tasks`), "Bearer test-anon-key", account));
});
