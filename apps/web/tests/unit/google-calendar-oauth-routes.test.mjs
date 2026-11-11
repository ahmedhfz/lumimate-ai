import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inspect } from "node:util";
import test from "node:test";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// Google Takvim bağlama route'ları gerçek haliyle çalışır; Supabase ve Google (fetch) sahtedir.
// connect (POST), callback (GET), durum (GET) ve bağlantıyı kes (DELETE) sözleşmeleri ile CSRF/state/hesap kuralları.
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
const COOKIE_NAME = "__Secure-lumimate-gcal-oauth";
const EVENTS = "https://www.googleapis.com/auth/calendar.events";
const CALENDARLIST = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const FULL_SCOPE = `openid https://www.googleapis.com/auth/userinfo.email ${EVENTS} ${CALENDARLIST}`;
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
  // Hiçbir log satırı sır, kod, state ya da e-posta taşımaz.
  for (const line of logs) {
    for (const secret of [...Object.values(SECRETS), ENV.GOOGLE_CALENDAR_CLIENT_SECRET, ENV.INTEGRATION_TOKEN_KEY]) {
      assert.equal(line.includes(secret), false, `logda sır: ${line}`);
    }
  }
});

function rpcCalls(calls, name) {
  return calls.filter((call) => call.kind === "rpc" && call.name === name);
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

function connect({ origin = ORIGIN } = {}) {
  const headers = origin ? { origin } : {};
  return connectRoute.POST(new NextRequest(`${ORIGIN}/api/integrations/google-calendar/connect`, { method: "POST", headers }));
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

function assertRedirect(response, result) {
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), `${ORIGIN}/dashboard/settings?tab=ai&calendar=${result}`);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assertCookieDeleted(response);
}

function credentialsRow(overrides = {}) {
  const { ciphertext, keyId } = encryptRefreshToken("1//existing-refresh", USER.id, KEY);
  return { status: "active", ciphertext, key_id: keyId, google_sub: "google-sub-1", scopes: [EVENTS, CALENDARLIST], ...overrides };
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

test("connect: yetki URL'si (S256, offline, consent select_account, kapsamlar, env'deki dönüş adresi) ve çerez özellikleri", async () => {
  fakeSupabase({ user: USER });
  const response = await connect();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");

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
  assert.equal(params.scope, `openid email ${EVENTS} ${CALENDARLIST}`);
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

  let calls = fakeSupabase({ user: OTHER_USER });
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "account_mismatch");
  assert.equal(rpcCalls(calls, "save_google_calendar_connection").length, 0);

  calls = fakeSupabase({ user: null });
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "account_mismatch");

  assert.equal(google.length, 0, "token uç noktasına gidilmemeli");
});

test("callback: başarı; kod client secret + PKCE verifier ile takas edilir, kaydedilen değerde düz token yok", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle();
  const calls = fakeSupabase({ user: USER });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state, scope: FULL_SCOPE }, cookieValue), "connected");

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

  const [save] = rpcCalls(calls, "save_google_calendar_connection");
  assert.ok(save, "kayıt yapılmalı");
  assert.equal(save.args.p_google_sub, "google-sub-1");
  assert.equal(save.args.p_google_email, SECRETS.email);
  assert.deepEqual(save.args.p_scopes, [EVENTS, CALENDARLIST, "openid", "https://www.googleapis.com/auth/userinfo.email"]);
  const serializedSave = JSON.stringify(save.args);
  for (const secret of [SECRETS.refresh, SECRETS.access, SECRETS.code]) assert.equal(serializedSave.includes(secret), false);
  assert.match(save.args.p_ciphertext, /^v1\.[0-9a-f]{8}\./);
  assert.equal(save.args.p_key_id, save.args.p_ciphertext.split(".")[1]);
  assert.equal(decryptRefreshToken(save.args.p_ciphertext, USER.id, { current: KEY }).plaintext, SECRETS.refresh);
});

test("callback: takvim kapsamlarından biri eksikse token iptal edilir, kayıt YAPILMAZ → scope_missing", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle({ token: () => ({ status: 200, json: tokenResponse({ scope: `openid ${EVENTS}` }) }) });
  const calls = fakeSupabase({ user: USER });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "scope_missing");

  const revokes = google.filter((call) => call.url === "https://oauth2.googleapis.com/revoke");
  assert.equal(revokes.length, 1);
  assert.equal(revokes[0].body.get("token"), SECRETS.refresh);
  assert.equal(rpcCalls(calls, "save_google_calendar_connection").length, 0);
  assert.equal(rpcCalls(calls, "mark_google_calendar_needs_reauth").length, 0, "kayıtlı bağlantı yokken işaretleme yok");
});

test("callback: eksik kapsamda aynı Google hesabının kayıtlı bağlantısı (iptalle ölen) needs_reauth'a çekilir", async () => {
  const { cookieValue, payload } = await startFlow();
  fakeGoogle({ token: () => ({ status: 200, json: tokenResponse({ scope: `openid ${CALENDARLIST}` }) }) });
  const existing = credentialsRow();
  const calls = fakeSupabase({ user: USER, rpc: { get_google_calendar_credentials: () => ({ data: existing, error: null }) } });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "scope_missing");
  const [mark] = rpcCalls(calls, "mark_google_calendar_needs_reauth");
  assert.deepEqual(mark.args, { p_reason: "scope_missing", p_expected_ciphertext: existing.ciphertext });
  assert.equal(rpcCalls(calls, "save_google_calendar_connection").length, 0);
});

test("callback: refresh token gelmezse access token iptal edilir, kayıt yapılmaz → error", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle({ token: () => ({ status: 200, json: tokenResponse({ refresh_token: undefined }) }) });
  const calls = fakeSupabase({ user: USER });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "error");
  const revokes = google.filter((call) => call.url.endsWith("/revoke"));
  assert.equal(revokes.length, 1);
  assert.equal(revokes[0].body.get("token"), SECRETS.access);
  assert.equal(rpcCalls(calls, "save_google_calendar_connection").length, 0);
});

test("callback: token takası başarısız (invalid_grant, ağ) ya da id_token geçersizse error; ham Google hatası sızmaz", async () => {
  const { cookieValue, payload } = await startFlow();
  fakeSupabase({ user: USER });

  fakeGoogle({ token: () => ({ status: 400, json: { error: "invalid_grant", error_description: "Bad Request sentinel-desc" } }) });
  let response = await callback({ code: SECRETS.code, state: payload.state }, cookieValue);
  assertRedirect(response, "error");
  assert.equal(logs.some((line) => line.includes("sentinel-desc")), false);
  assert.ok(logs.some((line) => line.includes("token_exchange_failed") && line.includes("invalid_grant")));

  fakeGoogle({ token: () => "network" });
  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "error");

  const calls = fakeSupabase({ user: USER });
  const google = fakeGoogle({ token: () => ({ status: 200, json: tokenResponse({ id_token: idToken({ aud: "baska-client" }) }) }) });
  response = await callback({ code: SECRETS.code, state: payload.state }, cookieValue);
  assertRedirect(response, "error");
  assert.equal(rpcCalls(calls, "save_google_calendar_connection").length, 0);
  assert.equal(google.filter((call) => call.url.endsWith("/revoke"))[0].body.get("token"), SECRETS.refresh);
});

test("callback: farklı Google hesabıyla yeniden bağlanınca eski token kayıttan SONRA iptal edilir", async () => {
  const { cookieValue, payload } = await startFlow();
  const order = [];
  const google = fakeGoogle({
    revoke: (body) => {
      order.push(`revoke:${body.get("token")}`);
      return { status: 200, json: {} };
    },
  });
  const existing = credentialsRow({ google_sub: "google-sub-old" });
  fakeSupabase({
    user: USER,
    rpc: {
      get_google_calendar_credentials: () => ({ data: existing, error: null }),
      save_google_calendar_connection: () => {
        order.push("save");
        return { data: null, error: null };
      },
    },
  });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "connected");
  assert.deepEqual(order, ["save", "revoke:1//existing-refresh"]);
  assert.equal(google.length, 2);
});

test("callback: aynı Google hesabıyla yeniden bağlanınca eski token iptal edilmez (aynı izin)", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle();
  fakeSupabase({ user: USER, rpc: { get_google_calendar_credentials: () => ({ data: credentialsRow(), error: null }) } });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "connected");
  assert.equal(google.filter((call) => call.url.endsWith("/revoke")).length, 0);
});

test("callback: kayıt başarısızsa error; sahipsiz yeni izin iptal edilir", async () => {
  const { cookieValue, payload } = await startFlow();
  const google = fakeGoogle();
  fakeSupabase({
    user: USER,
    rpc: { save_google_calendar_connection: () => ({ data: null, error: { code: "22023", message: "x", details: SECRETS.email } }) },
  });

  assertRedirect(await callback({ code: SECRETS.code, state: payload.state }, cookieValue), "error");
  assert.equal(google.filter((call) => call.url.endsWith("/revoke"))[0].body.get("token"), SECRETS.refresh);
});

// --- durum ve bağlantıyı kes --------------------------------------------------------------------------------------

function statusRequest(method, origin = ORIGIN) {
  const headers = origin ? { origin } : {};
  return new NextRequest(`${ORIGIN}/api/integrations/google-calendar`, { method, headers });
}

test("durum GET: oturum yoksa 401; özellik kapalıyken veritabanına gidilmez; şifreli metin dönmez", async () => {
  fakeSupabase({ user: null });
  assert.equal((await statusRoute.GET()).status, 401);

  setEnv({});
  let calls = fakeSupabase({ user: USER });
  let response = await statusRoute.GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { enabled: false, status: "not_connected", email: null, lastError: null });
  assert.equal(calls.length, 0);

  setEnv();
  calls = fakeSupabase({
    user: USER,
    rpc: {
      get_google_calendar_status: () => ({
        data: { connected: true, status: "active", email: SECRETS.email, scopes: [EVENTS], last_error: null, connected_at: "2026-11-11T10:00:00Z" },
        error: null,
      }),
    },
  });
  response = await statusRoute.GET();
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { enabled: true, status: "active", email: SECRETS.email, lastError: null });
  assert.equal(rpcCalls(calls, "get_google_calendar_credentials").length, 0);

  fakeSupabase({
    user: USER,
    rpc: {
      get_google_calendar_status: () => ({
        data: { connected: true, status: "needs_reauth", email: SECRETS.email, scopes: [], last_error: "invalid_grant", connected_at: null },
        error: null,
      }),
    },
  });
  assert.deepEqual(await (await statusRoute.GET()).json(), {
    enabled: true,
    status: "needs_reauth",
    email: SECRETS.email,
    lastError: "invalid_grant",
  });

  fakeSupabase({ user: USER, rpc: { get_google_calendar_status: () => ({ data: { connected: false }, error: null }) } });
  assert.deepEqual(await (await statusRoute.GET()).json(), { enabled: true, status: "not_connected", email: null, lastError: null });
});

test("DELETE: köken 403, oturum yok 401, özellik kapalı 404; RPC'ye gidilmez", async () => {
  let calls = fakeSupabase({ user: USER });
  assert.equal((await statusRoute.DELETE(statusRequest("DELETE", null))).status, 403);
  assert.equal((await statusRoute.DELETE(statusRequest("DELETE", "https://evil.example"))).status, 403);
  assert.equal(calls.length, 0);

  calls = fakeSupabase({ user: null });
  assert.equal((await statusRoute.DELETE(statusRequest("DELETE"))).status, 401);
  assert.equal(rpcCalls(calls, "delete_google_calendar_connection").length, 0);

  setEnv({});
  calls = fakeSupabase({ user: USER });
  assert.equal((await statusRoute.DELETE(statusRequest("DELETE"))).status, 404);
  assert.equal(calls.length, 0);
});

test("DELETE: refresh token Google'da iptal edilip satır silinir; iptal ağ hatası verse de silinir ({ revoked: false }); anahtar yoksa revokeAttempted: false", async () => {
  const existing = credentialsRow();
  const credentialsRpc = { get_google_calendar_credentials: () => ({ data: existing, error: null }), delete_google_calendar_connection: () => ({ data: true, error: null }) };

  let google = fakeGoogle();
  let calls = fakeSupabase({ user: USER, rpc: credentialsRpc });
  let response = await statusRoute.DELETE(statusRequest("DELETE"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { revoked: true, revokeAttempted: true, deleted: true });
  assert.equal(google.length, 1);
  assert.equal(google[0].url, "https://oauth2.googleapis.com/revoke");
  assert.equal(google[0].body.get("token"), "1//existing-refresh");
  assert.equal(rpcCalls(calls, "delete_google_calendar_connection").length, 1);

  // 400 invalid_token (zaten iptal) yok sayılır.
  fakeGoogle({ revoke: () => ({ status: 400, json: { error: "invalid_token" } }) });
  fakeSupabase({ user: USER, rpc: credentialsRpc });
  assert.deepEqual(await (await statusRoute.DELETE(statusRequest("DELETE"))).json(), { revoked: true, revokeAttempted: true, deleted: true });

  for (const revoke of [() => "network", () => ({ status: 503, json: {} })]) {
    google = fakeGoogle({ revoke });
    calls = fakeSupabase({ user: USER, rpc: credentialsRpc });
    response = await statusRoute.DELETE(statusRequest("DELETE"));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { revoked: false, revokeAttempted: true, deleted: true });
    assert.equal(rpcCalls(calls, "delete_google_calendar_connection").length, 1);
  }

  // needs_reauth satırda (token yok) Google'a gidilmez, satır yine silinir. İptal edilecek bir şey olmadığı için
  // revokeAttempted: false (arayüz "izin kaldırılamadı" diye yanlış alarm vermez).
  google = fakeGoogle();
  fakeSupabase({
    user: USER,
    rpc: {
      get_google_calendar_credentials: () => ({ data: { status: "needs_reauth", ciphertext: null, key_id: null, google_sub: "g", scopes: [] }, error: null }),
      delete_google_calendar_connection: () => ({ data: true, error: null }),
    },
  });
  assert.deepEqual(await (await statusRoute.DELETE(statusRequest("DELETE"))).json(), { revoked: false, revokeAttempted: false, deleted: true });
  assert.equal(google.length, 0);

  // Anahtar var ama çözülemiyor (başka anahtarla şifrelenmiş): Google'daki izin duruyor, kullanıcıya not gerekir.
  google = fakeGoogle();
  fakeSupabase({
    user: USER,
    rpc: {
      get_google_calendar_credentials: () => ({ data: credentialsRow({ ciphertext: "v1.bozuk.sifreli.metin" }), error: null }),
      delete_google_calendar_connection: () => ({ data: true, error: null }),
    },
  });
  assert.deepEqual(await (await statusRoute.DELETE(statusRequest("DELETE"))).json(), { revoked: false, revokeAttempted: true, deleted: true });
  assert.equal(google.length, 0);

  // Silme RPC'si başarısızsa 500.
  fakeGoogle();
  fakeSupabase({
    user: USER,
    rpc: {
      get_google_calendar_credentials: () => ({ data: existing, error: null }),
      delete_google_calendar_connection: () => ({ data: null, error: { code: "XX000", message: "boom" } }),
    },
  });
  assert.equal((await statusRoute.DELETE(statusRequest("DELETE"))).status, 500);
});
