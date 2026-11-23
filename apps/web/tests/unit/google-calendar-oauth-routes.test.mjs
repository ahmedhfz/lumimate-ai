import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inspect } from "node:util";
import test from "node:test";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// Google hesabı bağlama route'ları gerçek haliyle çalışır; Supabase ve Google (fetch) sahtedir.
// connect (POST), callback (GET), hesaplar (GET), varsayılan hesap (PATCH) ve hesabı kaldır (DELETE) sözleşmeleri ile
// CSRF/state/hesap kuralları. Çok hesap: en çok 3 hesap, hesap kimlikli kaldırma, Google Tasks isteğe bağlı kapsam.
registerRouteHooks({ "@/lib/supabase/server": SUPABASE_SERVER_STUB });

const { NextRequest } = await import("next/server");
const statusRoute = await import("../../app/api/integrations/google-calendar/route.ts");
const connectRoute = await import("../../app/api/integrations/google-calendar/connect/route.ts");
const callbackRoute = await import("../../app/api/integrations/google-calendar/callback/route.ts");
const { decryptRefreshToken, encryptRefreshToken, openStateCookie, sealStateCookie } = await import(
  "../../lib/integrations/google-calendar/crypto.ts"
);

const ORIGIN = "https://app.lumimateai.com";
const CALLBACK_PATH = "/api/integrations/google-calendar/callback";
const KEY = Buffer.alloc(32, 7);
const OLD_KEY = Buffer.alloc(32, 8);
const ENV = {
  GOOGLE_CALENDAR_CLIENT_ID: "client-id.apps.googleusercontent.com",
  GOOGLE_CALENDAR_CLIENT_SECRET: "client-secret-sentinel",
  GOOGLE_CALENDAR_REDIRECT_URI: `${ORIGIN}${CALLBACK_PATH}`,
  INTEGRATION_TOKEN_KEY: KEY.toString("base64"),
};
const USER = { id: "11111111-1111-4111-8111-111111111111" };
const OTHER_USER = { id: "22222222-2222-4222-8222-222222222222" };
const ACCOUNT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACCOUNT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ACCOUNT_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const COOKIE_NAME = "__Secure-lumimate-gcal-oauth";
const EVENTS = "https://www.googleapis.com/auth/calendar.events";
const CALENDARLIST = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const TASKS = "https://www.googleapis.com/auth/tasks";
const USERINFO_EMAIL = "https://www.googleapis.com/auth/userinfo.email";
const FULL_SCOPE = `openid ${USERINFO_EMAIL} ${EVENTS} ${CALENDARLIST} ${TASKS}`;
const SECRETS = {
  code: "4/0Aauth-code-sentinel",
  refresh: "1//refresh-token-sentinel",
  access: "ya29.access-token-sentinel",
  email: "person@example.com",
};

function setEnv(values = ENV) {
  for (const key of [...Object.keys(ENV), "INTEGRATION_TOKEN_KEY_PREVIOUS"]) delete process.env[key];
  Object.assign(process.env, values);
}

function idToken(claims = {}) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return [
    encode({ alg: "RS256", typ: "JWT" }),
    encode({ iss: "https://accounts.google.com", aud: ENV.GOOGLE_CALENDAR_CLIENT_ID, sub: "google-sub-1", email: SECRETS.email, ...claims }),
    "signature",
  ].join(".");
}

function tokenResponse(overrides = {}) {
  return {
    access_token: SECRETS.access,
    expires_in: 3599,
    refresh_token: SECRETS.refresh,
    scope: FULL_SCOPE,
    token_type: "Bearer",
    id_token: idToken(),
    ...overrides,
  };
}

/**
 * Sahte Google: token ve revoke uç noktaları. handlers.token/revoke(body) → { status, json } ya da "network" (fetch
 * reddedilir). Gerçek ağa çıkan her istek testi düşürür.
 */
function fakeGoogle({ token = () => ({ status: 200, json: tokenResponse() }), revoke = () => ({ status: 200, json: {} }) } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    const body = new URLSearchParams(String(init.body ?? ""));
    calls.push({ url: target, body, init });
    const handler =
      target === "https://oauth2.googleapis.com/token" ? token : target === "https://oauth2.googleapis.com/revoke" ? revoke : null;
    if (!handler) throw new Error(`beklenmeyen istek: ${target}`);
    const result = handler(body);
    if (result === "network") throw new TypeError("fetch failed");
    return new Response(JSON.stringify(result.json), { status: result.status, headers: { "Content-Type": "application/json" } });
  };
  return calls;
}

let logs = [];
const originalConsoleError = console.error;
test.beforeEach(() => {
  setEnv();
  logs = [];
  console.error = (...args) => logs.push(args.map((arg) => (typeof arg === "string" ? arg : inspect(arg, { depth: 5 }))).join(" "));
});
test.afterEach(() => {
  console.error = originalConsoleError;
  // Hiçbir log satırı sır, kod, state, e-posta ya da hesap kimliği taşımaz.
  for (const line of logs) {
    for (const secret of [...Object.values(SECRETS), ENV.GOOGLE_CALENDAR_CLIENT_SECRET, ENV.INTEGRATION_TOKEN_KEY, ACCOUNT_A, ACCOUNT_B]) {
      assert.equal(line.includes(secret), false, `logda sır: ${line}`);
    }
  }
});

function rpcCalls(calls, name) {
  return calls.filter((call) => call.kind === "rpc" && call.name === name);
}

function revokeCalls(google) {
  return google.filter((call) => call.url === "https://oauth2.googleapis.com/revoke");
}

function parseSetCookie(header) {
  const [pair, ...attributes] = header.split(/;\s*/);
  const index = pair.indexOf("=");
  const result = { name: pair.slice(0, index), value: decodeURIComponent(pair.slice(index + 1)), attributes: {} };
  for (const attribute of attributes) {
    const [key, ...rest] = attribute.split("=");
    result.attributes[key.toLowerCase()] = rest.length ? rest.join("=") : true;
  }
  return result;
}

function stateCookie(response) {
  const cookies = response.headers.getSetCookie().map(parseSetCookie).filter((cookie) => cookie.name === COOKIE_NAME);
  assert.equal(cookies.length, 1, "durum çerezi tam bir kez yazılmalı");
  return cookies[0];
}

function assertCookieDeleted(response) {
  const cookie = stateCookie(response);
  assert.equal(cookie.value, "");
  assert.equal(cookie.attributes["max-age"], "0");
  assert.equal(cookie.attributes.path, CALLBACK_PATH);
}

/** Hesap listesi satırı (`list_google_calendar_accounts`). */
function accountRow(overrides = {}) {
  return {
    id: ACCOUNT_A,
    google_sub: "google-sub-1",
    google_email: SECRETS.email,
    status: "active",
    last_error: null,
    is_default: true,
    scopes: [EVENTS, CALENDARLIST],
    calendar_ids: null,
    connected_at: "2026-11-11T10:00:00+00:00",
    created_at: "2026-11-11T10:00:00+00:00",
    ...overrides,
  };
}

/** `get_google_calendar_account_credentials` cevabı (şifreli metin gerçek anahtarla). */
function credentialsRow(overrides = {}) {
  const { ciphertext, keyId } = encryptRefreshToken("1//existing-refresh", USER.id, KEY);
  return {
    id: ACCOUNT_A,
    status: "active",
    ciphertext,
    key_id: keyId,
    google_sub: "google-sub-1",
    google_email: SECRETS.email,
    is_default: true,
    scopes: [EVENTS, CALENDARLIST],
    ...overrides,
  };
}

/** Hesap RPC'leri: liste, kimlik bilgisi ve kayıt. Kayıt varsayılan olarak yeni hesap B'yi döner. */
function accountRpcs({ accounts = [], credentials = null, save, extra = {} } = {}) {
  return {
    list_google_calendar_accounts: () => ({ data: accounts, error: null }),
    get_google_calendar_account_credentials: (args) => ({
      data: typeof credentials === "function" ? credentials(args) : credentials,
      error: null,
    }),
    save_google_calendar_account: save ?? (() => ({ data: { id: ACCOUNT_B, created: true, is_default: accounts.length === 0 }, error: null })),
    ...extra,
  };
}

function connect({ origin = ORIGIN, body } = {}) {
  const headers = origin ? { origin } : {};
  const init = { method: "POST", headers };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    headers["content-type"] = "application/json";
  }
  return connectRoute.POST(new NextRequest(`${ORIGIN}/api/integrations/google-calendar/connect`, init));
}

/** Akışı başlatır: connect yanıtından çerez değeri, state ve PKCE verifier'ı döner. */
async function startFlow(user = USER) {
  fakeSupabase({ user });
  const response = await connect();
  assert.equal(response.status, 200);
  const { url } = await response.json();
  const cookie = stateCookie(response);
  const payload = openStateCookie(cookie.value, KEY);
  return { url: new URL(url), cookieValue: cookie.value, payload };
}

function callback(query, cookieValue) {
  const url = new URL(`${ORIGIN}${CALLBACK_PATH}`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const headers = cookieValue === undefined ? {} : { cookie: `${COOKIE_NAME}=${cookieValue}` };
  return callbackRoute.GET(new NextRequest(url, { headers }));
}

function assertRedirect(response, result, accountId) {
  assert.equal(response.status, 303);
  const account = accountId ? `&account=${accountId}` : "";
  assert.equal(response.headers.get("location"), `${ORIGIN}/dashboard/settings?tab=ai&calendar=${result}${account}`);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assertCookieDeleted(response);
}

// --- connect ----------------------------------------------------------------------------------------------------

test("connect: özellik kapalıyken 404; köken yoksa ya da farklıysa 403; oturum yoksa 401", async () => {
  setEnv({ ...ENV, INTEGRATION_TOKEN_KEY: "" });
  let calls = fakeSupabase({ user: USER });
  assert.equal((await connect()).status, 404);

  setEnv();
  calls = fakeSupabase({ user: USER });
  for (const origin of [null, "https://evil.example", "null", "http://app.lumimateai.com"]) {
    const response = await connect({ origin });
    assert.equal(response.status, 403, String(origin));
    assert.equal(response.headers.getSetCookie().length, 0);
  }
  assert.equal(calls.length, 0);

  fakeSupabase({ user: null });
  const response = await connect();
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Oturum bulunamadı." });
  assert.equal(response.headers.getSetCookie().length, 0);
});

test("connect: yetki URL'si (S256, offline, consent select_account, kapsamlar + isteğe bağlı Tasks, env'deki dönüş adresi) ve çerez özellikleri", async () => {
  const calls = fakeSupabase({ user: USER });
  const response = await connect();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(rpcCalls(calls, "list_google_calendar_accounts").length, 1, "sınır ön denetimi için hesaplar okunur");

  const { url } = await response.json();
  const parsed = new URL(url);
  assert.equal(`${parsed.origin}${parsed.pathname}`, "https://accounts.google.com/o/oauth2/v2/auth");
  const params = Object.fromEntries(parsed.searchParams);
  assert.deepEqual(Object.keys(params).sort(), [
    "access_type",
    "client_id",
    "code_challenge",
    "code_challenge_method",
    "include_granted_scopes",
    "prompt",
    "redirect_uri",
    "response_type",
    "scope",
    "state",
  ]);
  assert.equal(params.client_id, ENV.GOOGLE_CALENDAR_CLIENT_ID);
  assert.equal(params.redirect_uri, ENV.GOOGLE_CALENDAR_REDIRECT_URI);
  assert.equal(params.response_type, "code");
  assert.equal(params.scope, `openid email ${EVENTS} ${CALENDARLIST} ${TASKS}`);
  assert.equal(params.access_type, "offline");
  assert.equal(params.prompt, "consent select_account");
  assert.equal(params.include_granted_scopes, "false");
  assert.equal(params.code_challenge_method, "S256");

  const cookie = stateCookie(response);
  assert.equal(cookie.attributes.httponly, true);
  assert.equal(cookie.attributes.secure, true);
  assert.equal(String(cookie.attributes.samesite).toLowerCase(), "lax");
  assert.equal(cookie.attributes.path, CALLBACK_PATH);
  assert.equal(cookie.attributes["max-age"], "600");
  assert.equal(cookie.value.includes(USER.id), false);
  assert.equal(cookie.value.includes(params.state), false);

  const payload = openStateCookie(cookie.value, KEY);
  assert.equal(payload.uid, USER.id);
  assert.equal(payload.state, params.state);
  assert.ok(payload.state.length >= 43);
  assert.equal(params.code_challenge, createHash("sha256").update(payload.verifier).digest("base64url"));
  assert.ok(Math.abs(payload.iat - Date.now() / 1000) < 5);
});

test("connect: localhost http dönüş adresinde çerez Secure değil ve öneksiz", async () => {
  setEnv({ ...ENV, GOOGLE_CALENDAR_REDIRECT_URI: `http://localhost:3000${CALLBACK_PATH}` });
  fakeSupabase({ user: USER });
  const response = await connectRoute.POST(
    new NextRequest("http://localhost:3000/api/integrations/google-calendar/connect", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
    }),
  );
  assert.equal(response.status, 200);
  const [cookie] = response.headers.getSetCookie().map(parseSetCookie);
  assert.equal(cookie.name, "lumimate-gcal-oauth");
  assert.equal(cookie.attributes.secure, undefined);
  assert.equal(cookie.attributes.httponly, true);
});

test("connect: 3 hesap bağlıyken yeni hesap 409 limit_reached; çerez yazılmaz", async () => {
  const accounts = [
    accountRow(),
    accountRow({ id: ACCOUNT_B, google_sub: "google-sub-2", is_default: false }),
    accountRow({ id: ACCOUNT_C, google_sub: "google-sub-3", is_default: false, status: "needs_reauth", last_error: "invalid_grant" }),
  ];
  fakeSupabase({ user: USER, rpc: accountRpcs({ accounts }) });
  const response = await connect();
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "En fazla 3 Google hesabı bağlanabilir.", code: "limit_reached" });
  assert.equal(response.headers.getSetCookie().length, 0);
});

test("connect: hesap kimliğiyle yeniden bağlama login_hint taşır ve sınır denetlenmez; bilinmeyen hesap 404, bozuk gövde 400", async () => {
  const accounts = [
    accountRow(),
    accountRow({ id: ACCOUNT_B, google_sub: "google-sub-2", google_email: "work@example.com", is_default: false }),
    accountRow({ id: ACCOUNT_C, google_sub: "google-sub-3", is_default: false }),
  ];
  fakeSupabase({ user: USER, rpc: accountRpcs({ accounts }) });
  let response = await connect({ body: { accountId: ACCOUNT_B.toUpperCase() } });
  assert.equal(response.status, 200);
  const params = new URL((await response.json()).url).searchParams;
  assert.equal(params.get("login_hint"), "work@example.com");
  assert.equal(params.get("prompt"), "consent");
  stateCookie(response);

  // Boş gövde ve accountId: null yeni hesap eklemedir (burada sınır dolu).
  fakeSupabase({ user: USER, rpc: accountRpcs({ accounts }) });
  assert.equal((await connect({ body: { accountId: null } })).status, 409);

  fakeSupabase({ user: USER, rpc: accountRpcs({ accounts }) });
  response = await connect({ body: { accountId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" } });
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "Google hesabı bulunamadı.", code: "account_not_found" });
  assert.equal(response.headers.getSetCookie().length, 0);

  for (const body of ["{bozuk", { accountId: "not-a-uuid" }, { accountId: 42 }, [ACCOUNT_A]]) {
    const calls = fakeSupabase({ user: USER, rpc: accountRpcs({ accounts }) });
    response = await connect({ body });
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.equal(rpcCalls(calls, "list_google_calendar_accounts").length, 0);
  }

  fakeSupabase({ user: USER, rpc: { list_google_calendar_accounts: () => ({ data: null, error: { code: "57014" } }) } });
  assert.equal((await connect()).status, 500);
});

// --- callback ---------------------------------------------------------------------------------------------------

test("callback: özellik kapalıyken 404", async () => {
  setEnv({ ...ENV, GOOGLE_CALENDAR_CLIENT_ID: "" });
  fakeSupabase({ user: USER });
  const response = await callback({ code: SECRETS.code, state: "x" }, "y");
  assert.equal(response.status, 404);
});

test("callback: state uyuşmazlığı, çerez yokluğu ya da süresi geçmiş çerez → error; Google'a gidilmez, çerez silinir", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle();
  const calls = fakeSupabase({ user: USER });

  assertRedirect(await callback({ code: SECRETS.code, state: `${payload.state}x` }, cookieValue), "error");
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }), "error");
  assertRedirect(await callback({ code: SECRETS.code }, cookieValue), "error");
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, "s1.bozuk.cerez.degeri"), "error");

  const expired = sealStateCookie({ ...payload, iat: Math.floor(Date.now() / 1000) - 11 * 60 }, KEY);
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, expired), "error");

  // Başka bir anahtarla (ör. saldırganın) mühürlenmiş çerez kabul edilmez.
  const forged = sealStateCookie(payload, OLD_KEY);
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, forged), "error");

  assert.equal(google.length, 0);
  assert.equal(calls.length, 0);
});

test("callback: access_denied → denied; başka Google hatası → error; takas yapılmaz", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle();
  fakeSupabase({ user: USER });

  assertRedirect(await callback({ error: "access_denied", state: payload.state }, cookieValue), "denied");
  assertRedirect(await callback({ error: "invalid_scope", state: payload.state }, cookieValue), "error");
  assert.equal(google.length, 0);
});

test("callback: o anki oturum akışı başlatan kullanıcı değilse account_mismatch ve kod HİÇ takas edilmez", async () => {
  const { cookieValue, payload } = await startFlow(USER);
  const google = fakeGoogle();

  let calls = fakeSupabase({ user: OTHER_USER, rpc: accountRpcs() });
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "account_mismatch");
  assert.equal(rpcCalls(calls, "save_google_calendar_account").length, 0);

  calls = fakeSupabase({ user: null });
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "account_mismatch");

  assert.equal(google.length, 0, "token uç noktasına gidilmemeli");
});

test("callback: ilk hesap; kod client secret + PKCE verifier ile takas edilir, kaydedilen değerde düz token yok", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle();
  const calls = fakeSupabase({
    user: USER,
    rpc: accountRpcs({ save: () => ({ data: { id: ACCOUNT_A, created: true, is_default: true }, error: null }) }),
  });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state, scope: FULL_SCOPE }, cookieValue), "connected", ACCOUNT_A);

  assert.equal(google.length, 1);
  const [exchange] = google;
  assert.equal(exchange.url, "https://oauth2.googleapis.com/token");
  assert.equal(exchange.init.method, "POST");
  assert.equal(exchange.init.headers["Content-Type"], "application/x-www-form-urlencoded");
  assert.deepEqual(Object.fromEntries(exchange.body), {
    grant_type: "authorization_code",
    code: SECRETS.code,
    client_id: ENV.GOOGLE_CALENDAR_CLIENT_ID,
    client_secret: ENV.GOOGLE_CALENDAR_CLIENT_SECRET,
    redirect_uri: ENV.GOOGLE_CALENDAR_REDIRECT_URI,
    code_verifier: payload.verifier,
  });

  assert.equal(rpcCalls(calls, "save_google_calendar_connection").length, 0, "yeni kod eski save RPC'sini çağırmaz");
  const [save] = rpcCalls(calls, "save_google_calendar_account");
  assert.ok(save, "kayıt yapılmalı");
  assert.equal(save.args.p_google_sub, "google-sub-1");
  assert.equal(save.args.p_google_email, SECRETS.email);
  assert.deepEqual(save.args.p_scopes, [EVENTS, CALENDARLIST, "openid", USERINFO_EMAIL, TASKS]);
  const serializedSave = JSON.stringify(save.args);
  for (const secret of [SECRETS.refresh, SECRETS.access, SECRETS.code]) assert.equal(serializedSave.includes(secret), false);
  assert.match(save.args.p_ciphertext, /^v1\.[0-9a-f]{8}\./);
  assert.equal(save.args.p_key_id, save.args.p_ciphertext.split(".")[1]);
  assert.equal(decryptRefreshToken(save.args.p_ciphertext, USER.id, { current: KEY }).plaintext, SECRETS.refresh);
});

test("callback: Google Tasks izni verilmezse bağlantı yine kurulur (kayıtlı kapsamlarda Tasks yok)", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle({ token: () => ({ status: 200, json: tokenResponse({ scope: `openid ${EVENTS} ${CALENDARLIST}` }) }) });
  const calls = fakeSupabase({ user: USER, rpc: accountRpcs() });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "connected", ACCOUNT_B);
  const [save] = rpcCalls(calls, "save_google_calendar_account");
  assert.deepEqual(save.args.p_scopes, [EVENTS, CALENDARLIST, "openid"]);
  assert.equal(revokeCalls(google).length, 0);
});

test("callback: ikinci Google hesabı yeni hesap olarak eklenir; mevcut hesabın token'ı İPTAL EDİLMEZ", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle({ token: () => ({ status: 200, json: tokenResponse({ id_token: idToken({ sub: "google-sub-2", email: "work@example.com" }) }) }) });
  const calls = fakeSupabase({
    user: USER,
    rpc: accountRpcs({ accounts: [accountRow()], credentials: credentialsRow() }),
  });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "connected", ACCOUNT_B);
  const [save] = rpcCalls(calls, "save_google_calendar_account");
  assert.equal(save.args.p_google_sub, "google-sub-2");
  assert.equal(revokeCalls(google).length, 0, "başka hesabın izni iptal edilmez");
  assert.equal(rpcCalls(calls, "get_google_calendar_account_credentials").length, 0, "mevcut hesabın token'ı okunmaz");
  assert.equal(rpcCalls(calls, "mark_google_calendar_account_needs_reauth").length, 0);
});

test("callback: aynı Google hesabıyla yeniden bağlanınca o satır güncellenir; token iptal edilmez", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle();
  const calls = fakeSupabase({
    user: USER,
    rpc: accountRpcs({
      accounts: [accountRow({ status: "needs_reauth", last_error: "invalid_grant" })],
      save: () => ({ data: { id: ACCOUNT_A, created: false, is_default: true }, error: null }),
    }),
  });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "connected", ACCOUNT_A);
  assert.equal(rpcCalls(calls, "save_google_calendar_account").length, 1);
  assert.equal(revokeCalls(google).length, 0);
});

test("callback: sınır doluyken yeni Google hesabı → yeni izin iptal edilir, limit_reached; kayıtlı hesaplara dokunulmaz", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle({ token: () => ({ status: 200, json: tokenResponse({ id_token: idToken({ sub: "google-sub-4" }) }) }) });
  const calls = fakeSupabase({
    user: USER,
    rpc: accountRpcs({
      accounts: [
        accountRow(),
        accountRow({ id: ACCOUNT_B, google_sub: "google-sub-2", is_default: false }),
        accountRow({ id: ACCOUNT_C, google_sub: "google-sub-3", is_default: false }),
      ],
      save: () => ({ data: null, error: { code: "54000", message: "At most 3", details: "account_limit" } }),
    }),
  });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "limit_reached");
  const revokes = revokeCalls(google);
  assert.equal(revokes.length, 1);
  assert.equal(revokes[0].body.get("token"), SECRETS.refresh);
  assert.equal(rpcCalls(calls, "mark_google_calendar_account_needs_reauth").length, 0);
  assert.equal(rpcCalls(calls, "delete_google_calendar_account").length, 0);
});

test("callback: takvim kapsamlarından biri eksikse token iptal edilir, kayıt YAPILMAZ → scope_missing", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle({ token: () => ({ status: 200, json: tokenResponse({ scope: `openid ${EVENTS} ${TASKS}` }) }) });
  const calls = fakeSupabase({ user: USER, rpc: accountRpcs() });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "scope_missing");

  const revokes = revokeCalls(google);
  assert.equal(revokes.length, 1);
  assert.equal(revokes[0].body.get("token"), SECRETS.refresh);
  assert.equal(rpcCalls(calls, "save_google_calendar_account").length, 0);
  assert.equal(rpcCalls(calls, "mark_google_calendar_account_needs_reauth").length, 0, "kayıtlı bağlantı yokken işaretleme yok");
});

test("callback: eksik kapsamda yalnız AYNI Google hesabının kayıtlı satırı (iptalle ölen) needs_reauth'a çekilir", async () => {
  const { cookieValue, payload } = await startFlow();
  const order = [];
  fakeGoogle({
    token: () => ({ status: 200, json: tokenResponse({ scope: `openid ${CALENDARLIST}`, id_token: idToken({ sub: "google-sub-2" }) }) }),
    revoke: () => {
      order.push("revoke");
      return { status: 200, json: {} };
    },
  });
  const existing = credentialsRow({ id: ACCOUNT_B, google_sub: "google-sub-2", is_default: false });
  const calls = fakeSupabase({
    user: USER,
    rpc: accountRpcs({
      accounts: [accountRow(), accountRow({ id: ACCOUNT_B, google_sub: "google-sub-2", is_default: false })],
      credentials: (args) => {
        order.push(`read:${args.p_account_id}`);
        return args.p_account_id === ACCOUNT_B ? existing : null;
      },
      extra: {
        mark_google_calendar_account_needs_reauth: (args) => {
          order.push("mark");
          return { data: args.p_account_id === ACCOUNT_B, error: null };
        },
      },
    }),
  });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "scope_missing");
  // Beklenen şifreli metin iptalden ÖNCE okunur.
  assert.deepEqual(order, [`read:${ACCOUNT_B}`, "revoke", "mark"]);
  const [mark] = rpcCalls(calls, "mark_google_calendar_account_needs_reauth");
  assert.deepEqual(mark.args, { p_account_id: ACCOUNT_B, p_reason: "scope_missing", p_expected_ciphertext: existing.ciphertext });
  assert.equal(rpcCalls(calls, "save_google_calendar_account").length, 0);
});

test("callback: refresh token gelmezse access token iptal edilir, kayıt yapılmaz → error", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle({ token: () => ({ status: 200, json: tokenResponse({ refresh_token: undefined }) }) });
  const calls = fakeSupabase({ user: USER, rpc: accountRpcs() });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "error");
  const revokes = revokeCalls(google);
  assert.equal(revokes.length, 1);
  assert.equal(revokes[0].body.get("token"), SECRETS.access);
  assert.equal(rpcCalls(calls, "save_google_calendar_account").length, 0);
});

test("callback: token takası başarısız (invalid_grant, ağ) ya da id_token geçersizse error; ham Google hatası sızmaz", async () => {
  const { cookieValue, payload } = await startFlow();
  fakeSupabase({ user: USER, rpc: accountRpcs() });

  fakeGoogle({ token: () => ({ status: 400, json: { error: "invalid_grant", error_description: "Bad Request sentinel-desc" } }) });
  let response = await callback({ code: SECRETS.code, state: payload.state }, cookieValue);
  assertRedirect(response, "error");
  assert.equal(logs.some((line) => line.includes("sentinel-desc")), false);
  assert.ok(logs.some((line) => line.includes("token_exchange_failed") && line.includes("invalid_grant")));

  fakeGoogle({ token: () => "network" });
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "error");

  const calls = fakeSupabase({ user: USER, rpc: accountRpcs() });
  const google = fakeGoogle({ token: () => ({ status: 200, json: tokenResponse({ id_token: idToken({ aud: "baska-client" }) }) }) });
  response = await callback({ code: SECRETS.code, state: payload.state }, cookieValue);
  assertRedirect(response, "error");
  assert.equal(rpcCalls(calls, "save_google_calendar_account").length, 0);
  assert.equal(revokeCalls(google)[0].body.get("token"), SECRETS.refresh);
});

test("callback: kayıt başarısızsa error; yalnız kayıtlı karşılığı olmadığı BİLİNEN yeni izin iptal edilir", async () => {
  const saveError = () => ({ data: null, error: { code: "22023", message: "x", details: SECRETS.email } });

  // Yeni hesap (liste okundu, bu sub yok): sahipsiz izin iptal edilir.
  let { cookieValue, payload } = await startFlow();
  let google = fakeGoogle();
  fakeSupabase({ user: USER, rpc: accountRpcs({ save: saveError }) });
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "error");
  assert.equal(revokeCalls(google)[0].body.get("token"), SECRETS.refresh);

  // Aynı Google hesabı kayıtlı: iptal kayıtlı token'ı da öldürürdü, yapılmaz.
  ({ cookieValue, payload } = await startFlow());
  google = fakeGoogle();
  fakeSupabase({ user: USER, rpc: accountRpcs({ accounts: [accountRow()], save: saveError }) });
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "error");
  assert.equal(revokeCalls(google).length, 0);

  // Liste okunamadı (kayıtlı olup olmadığı bilinmiyor): iptal edilmez.
  ({ cookieValue, payload } = await startFlow());
  google = fakeGoogle();
  fakeSupabase({
    user: USER,
    rpc: { ...accountRpcs({ save: saveError }), list_google_calendar_accounts: () => ({ data: null, error: { code: "57014" } }) },
  });
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "error");
  assert.equal(revokeCalls(google).length, 0);
});

// --- hesaplar, varsayılan hesap ve hesabı kaldır ----------------------------------------------------------------------

function statusRequest(method, { origin = ORIGIN, query = "", body } = {}) {
  const headers = origin ? { origin } : {};
  const init = { method, headers };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    headers["content-type"] = "application/json";
  }
  return new NextRequest(`${ORIGIN}/api/integrations/google-calendar${query}`, init);
}

const TWO_ACCOUNTS = [
  accountRow({ scopes: [EVENTS, CALENDARLIST, "openid"], calendar_ids: ["person@example.com", "team@group.calendar.google.com"] }),
  accountRow({
    id: ACCOUNT_B,
    google_sub: "google-sub-2",
    google_email: "work@example.com",
    status: "needs_reauth",
    last_error: "invalid_grant",
    is_default: false,
    scopes: [EVENTS, CALENDARLIST, TASKS],
    calendar_ids: [],
    connected_at: "2026-11-20T09:00:00+00:00",
    created_at: "2026-11-20T09:00:00+00:00",
  }),
];

const TWO_ACCOUNTS_VIEW = [
  {
    id: ACCOUNT_A,
    email: SECRETS.email,
    status: "active",
    lastError: null,
    isDefault: true,
    connectedAt: "2026-11-11T10:00:00+00:00",
    capabilities: { calendar: true, tasks: false },
    calendarIds: ["person@example.com", "team@group.calendar.google.com"],
  },
  {
    id: ACCOUNT_B,
    email: "work@example.com",
    status: "needs_reauth",
    lastError: "invalid_grant",
    isDefault: false,
    connectedAt: "2026-11-20T09:00:00+00:00",
    capabilities: { calendar: true, tasks: true },
    calendarIds: [],
  },
];

test("hesaplar GET: oturum yoksa 401; özellik kapalıyken veritabanına gidilmez; hesaplar, sınırlar ve varsayılan özeti", async () => {
  fakeSupabase({ user: null });
  assert.equal((await statusRoute.GET()).status, 401);

  setEnv({});
  let calls = fakeSupabase({ user: USER });
  let response = await statusRoute.GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    enabled: false,
    accounts: [],
    maxAccounts: 3,
    maxDisplayCalendars: 10,
    status: "not_connected",
    email: null,
    lastError: null,
  });
  assert.equal(calls.length, 0);

  setEnv();
  calls = fakeSupabase({ user: USER, rpc: accountRpcs({ accounts: TWO_ACCOUNTS }) });
  response = await statusRoute.GET();
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.deepEqual(body, {
    enabled: true,
    accounts: TWO_ACCOUNTS_VIEW,
    maxAccounts: 3,
    maxDisplayCalendars: 10,
    status: "active",
    email: SECRETS.email,
    lastError: null,
  });
  // Google kimliği, ham kapsamlar ve şifreli metin istemciye gitmez; kimlik bilgisi RPC'si çağrılmaz.
  assert.equal(JSON.stringify(body).includes("google-sub"), false);
  assert.equal(JSON.stringify(body).includes("scopes"), false);
  assert.equal(rpcCalls(calls, "get_google_calendar_account_credentials").length, 0);
  assert.equal(rpcCalls(calls, "get_google_calendar_status").length, 0, "yeni kod eski durum RPC'sini çağırmaz");

  // Varsayılan hesap needs_reauth ise özet onu söyler.
  fakeSupabase({
    user: USER,
    rpc: accountRpcs({ accounts: [accountRow({ status: "needs_reauth", last_error: "decrypt_failed" })] }),
  });
  const reauth = await (await statusRoute.GET()).json();
  assert.deepEqual([reauth.status, reauth.email, reauth.lastError], ["needs_reauth", SECRETS.email, "decrypt_failed"]);

  fakeSupabase({ user: USER, rpc: accountRpcs({ accounts: [] }) });
  assert.deepEqual(await (await statusRoute.GET()).json(), {
    enabled: true,
    accounts: [],
    maxAccounts: 3,
    maxDisplayCalendars: 10,
    status: "not_connected",
    email: null,
    lastError: null,
  });

  fakeSupabase({ user: USER, rpc: { list_google_calendar_accounts: () => ({ data: null, error: { code: "57014" } }) } });
  assert.equal((await statusRoute.GET()).status, 500);
});

test("PATCH varsayılan hesap: köken 403, oturum 401, özellik kapalı 404, bozuk gövde 400; RPC'ye gidilmez", async () => {
  let calls = fakeSupabase({ user: USER });
  assert.equal((await statusRoute.PATCH(statusRequest("PATCH", { origin: null, body: { defaultAccountId: ACCOUNT_B } }))).status, 403);
  assert.equal(
    (await statusRoute.PATCH(statusRequest("PATCH", { origin: "https://evil.example", body: { defaultAccountId: ACCOUNT_B } }))).status,
    403,
  );
  assert.equal(calls.length, 0);

  calls = fakeSupabase({ user: null });
  assert.equal((await statusRoute.PATCH(statusRequest("PATCH", { body: { defaultAccountId: ACCOUNT_B } }))).status, 401);
  assert.equal(rpcCalls(calls, "set_google_calendar_default_account").length, 0);

  for (const body of [{}, { defaultAccountId: "x" }, { defaultAccountId: null }, "{bozuk", [ACCOUNT_B]]) {
    calls = fakeSupabase({ user: USER });
    assert.equal((await statusRoute.PATCH(statusRequest("PATCH", { body }))).status, 400, JSON.stringify(body));
    assert.equal(rpcCalls(calls, "set_google_calendar_default_account").length, 0);
  }

  setEnv({});
  calls = fakeSupabase({ user: USER });
  assert.equal((await statusRoute.PATCH(statusRequest("PATCH", { body: { defaultAccountId: ACCOUNT_B } }))).status, 404);
  assert.equal(calls.length, 0);
});

test("PATCH varsayılan hesap: hesap kimliğiyle değişir ve güncel liste döner; başka kullanıcının/bilinmeyen hesap 404", async () => {
  const updated = [accountRow({ is_default: false }), accountRow({ id: ACCOUNT_B, google_sub: "google-sub-2", is_default: true })];
  let calls = fakeSupabase({
    user: USER,
    rpc: accountRpcs({ accounts: updated, extra: { set_google_calendar_default_account: () => ({ data: true, error: null }) } }),
  });
  let response = await statusRoute.PATCH(statusRequest("PATCH", { body: { defaultAccountId: ACCOUNT_B.toUpperCase() } }));
  assert.equal(response.status, 200);
  assert.deepEqual(rpcCalls(calls, "set_google_calendar_default_account").map((call) => call.args), [{ p_account_id: ACCOUNT_B }]);
  const body = await response.json();
  assert.deepEqual(
    body.accounts.map((account) => [account.id, account.isDefault]),
    [
      [ACCOUNT_A, false],
      [ACCOUNT_B, true],
    ],
  );
  assert.equal(body.enabled, true);

  // RPC false: hesap bu kullanıcının değil ya da yok (veritabanı sahipliği uygular).
  calls = fakeSupabase({ user: USER, rpc: { set_google_calendar_default_account: () => ({ data: false, error: null }) } });
  response = await statusRoute.PATCH(statusRequest("PATCH", { body: { defaultAccountId: ACCOUNT_C } }));
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "Google hesabı bulunamadı.", code: "account_not_found" });
  assert.equal(rpcCalls(calls, "list_google_calendar_accounts").length, 0);

  fakeSupabase({ user: USER, rpc: { set_google_calendar_default_account: () => ({ data: null, error: { code: "XX000" } }) } });
  assert.equal((await statusRoute.PATCH(statusRequest("PATCH", { body: { defaultAccountId: ACCOUNT_B } }))).status, 500);
});

test("DELETE: köken 403, oturum yok 401, özellik kapalı 404, bozuk accountId 400; RPC'ye gidilmez", async () => {
  let calls = fakeSupabase({ user: USER });
  assert.equal((await statusRoute.DELETE(statusRequest("DELETE", { origin: null }))).status, 403);
  assert.equal((await statusRoute.DELETE(statusRequest("DELETE", { origin: "https://evil.example" }))).status, 403);
  assert.equal(calls.length, 0);

  calls = fakeSupabase({ user: null });
  assert.equal((await statusRoute.DELETE(statusRequest("DELETE"))).status, 401);
  assert.equal(rpcCalls(calls, "delete_google_calendar_account").length, 0);

  calls = fakeSupabase({ user: USER });
  assert.equal((await statusRoute.DELETE(statusRequest("DELETE", { query: "?accountId=not-a-uuid" }))).status, 400);
  assert.equal(calls.filter((call) => call.kind === "rpc").length, 0);

  setEnv({});
  calls = fakeSupabase({ user: USER });
  assert.equal((await statusRoute.DELETE(statusRequest("DELETE"))).status, 404);
  assert.equal(calls.length, 0);
});

test("DELETE ?accountId: o hesabın token'ı Google'da iptal edilip satırı silinir; diğer hesaplara dokunulmaz", async () => {
  const existing = credentialsRow({ id: ACCOUNT_B, google_sub: "google-sub-2", is_default: false });
  const google = fakeGoogle();
  const calls = fakeSupabase({
    user: USER,
    rpc: accountRpcs({
      credentials: (args) => (args.p_account_id === ACCOUNT_B ? existing : null),
      extra: { delete_google_calendar_account: () => ({ data: true, error: null }) },
    }),
  });
  const response = await statusRoute.DELETE(statusRequest("DELETE", { query: `?accountId=${ACCOUNT_B}` }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { accountId: ACCOUNT_B, revoked: true, revokeAttempted: true, deleted: true });
  assert.deepEqual(rpcCalls(calls, "get_google_calendar_account_credentials").map((call) => call.args), [{ p_account_id: ACCOUNT_B }]);
  assert.deepEqual(rpcCalls(calls, "delete_google_calendar_account").map((call) => call.args), [{ p_account_id: ACCOUNT_B }]);
  assert.equal(rpcCalls(calls, "delete_google_calendar_connection").length, 0, "yeni kod eski silme RPC'sini çağırmaz");
  assert.equal(google.length, 1);
  assert.equal(google[0].body.get("token"), "1//existing-refresh");
});

test("DELETE accountId'siz (eski istemci): varsayılan hesap çözülür ve o hesap silinir", async () => {
  fakeGoogle();
  const calls = fakeSupabase({
    user: USER,
    rpc: accountRpcs({
      credentials: (args) => (args.p_account_id === null ? credentialsRow() : null),
      extra: { delete_google_calendar_account: () => ({ data: true, error: null }) },
    }),
  });
  const response = await statusRoute.DELETE(statusRequest("DELETE"));
  assert.deepEqual(await response.json(), { accountId: ACCOUNT_A, revoked: true, revokeAttempted: true, deleted: true });
  assert.deepEqual(rpcCalls(calls, "delete_google_calendar_account").map((call) => call.args), [{ p_account_id: ACCOUNT_A }]);
});

test("DELETE: hesap yoksa (ya da başka kullanıcının kimliği) Google'a ve silme RPC'sine gidilmez", async () => {
  const google = fakeGoogle();
  const calls = fakeSupabase({ user: USER, rpc: accountRpcs({ credentials: null }) });
  const response = await statusRoute.DELETE(statusRequest("DELETE", { query: `?accountId=${ACCOUNT_C}` }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { accountId: null, revoked: false, revokeAttempted: false, deleted: false });
  assert.equal(google.length, 0);
  assert.equal(rpcCalls(calls, "delete_google_calendar_account").length, 0);
});

test("DELETE: iptal ağ hatası verse de silinir ({ revoked: false }); anahtar yoksa revokeAttempted: false; çözülemeyen anahtar; silme hatası 500", async () => {
  const deleteRpc = { delete_google_calendar_account: () => ({ data: true, error: null }) };

  // 400 invalid_token (zaten iptal) yok sayılır.
  fakeGoogle({ revoke: () => ({ status: 400, json: { error: "invalid_token" } }) });
  fakeSupabase({ user: USER, rpc: accountRpcs({ credentials: credentialsRow(), extra: deleteRpc }) });
  assert.deepEqual(await (await statusRoute.DELETE(statusRequest("DELETE", { query: `?accountId=${ACCOUNT_A}` }))).json(), {
    accountId: ACCOUNT_A,
    revoked: true,
    revokeAttempted: true,
    deleted: true,
  });

  for (const revoke of [() => "network", () => ({ status: 503, json: {} })]) {
    fakeGoogle({ revoke });
    const calls = fakeSupabase({ user: USER, rpc: accountRpcs({ credentials: credentialsRow(), extra: deleteRpc }) });
    const response = await statusRoute.DELETE(statusRequest("DELETE", { query: `?accountId=${ACCOUNT_A}` }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { accountId: ACCOUNT_A, revoked: false, revokeAttempted: true, deleted: true });
    assert.equal(rpcCalls(calls, "delete_google_calendar_account").length, 1);
  }

  // needs_reauth hesapta (token yok) Google'a gidilmez, satır yine silinir.
  let google = fakeGoogle();
  fakeSupabase({
    user: USER,
    rpc: accountRpcs({
      credentials: credentialsRow({ status: "needs_reauth", ciphertext: null, key_id: null }),
      extra: deleteRpc,
    }),
  });
  assert.deepEqual(await (await statusRoute.DELETE(statusRequest("DELETE", { query: `?accountId=${ACCOUNT_A}` }))).json(), {
    accountId: ACCOUNT_A,
    revoked: false,
    revokeAttempted: false,
    deleted: true,
  });
  assert.equal(google.length, 0);

  // Anahtar var ama çözülemiyor (başka anahtarla şifrelenmiş): Google'daki izin duruyor, kullanıcıya not gerekir.
  google = fakeGoogle();
  fakeSupabase({
    user: USER,
    rpc: accountRpcs({ credentials: credentialsRow({ ciphertext: "v1.bozuk.sifreli.metin" }), extra: deleteRpc }),
  });
  assert.deepEqual(await (await statusRoute.DELETE(statusRequest("DELETE", { query: `?accountId=${ACCOUNT_A}` }))).json(), {
    accountId: ACCOUNT_A,
    revoked: false,
    revokeAttempted: true,
    deleted: true,
  });
  assert.equal(google.length, 0);

  // Kimlik bilgisi okunamazsa ya da silme RPC'si başarısızsa 500.
  fakeGoogle();
  fakeSupabase({ user: USER, rpc: { get_google_calendar_account_credentials: () => ({ data: null, error: { code: "57014" } }) } });
  assert.equal((await statusRoute.DELETE(statusRequest("DELETE", { query: `?accountId=${ACCOUNT_A}` }))).status, 500);

  fakeGoogle();
  fakeSupabase({
    user: USER,
    rpc: accountRpcs({
      credentials: credentialsRow(),
      extra: { delete_google_calendar_account: () => ({ data: null, error: { code: "XX000", message: "boom" } }) },
    }),
  });
  assert.equal((await statusRoute.DELETE(statusRequest("DELETE", { query: `?accountId=${ACCOUNT_A}` }))).status, 500);
});
