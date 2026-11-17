import assert from "node:assert/strict";
import { inspect } from "node:util";
import test from "node:test";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// Plan ve Bugün'ün takvim route'ları gerçek haliyle çalışır; Supabase ve Google (fetch) sahtedir:
// POST /api/integrations/google-calendar/events (etkinlikler) ve POST/PUT .../calendars (takvim seçimi).
registerRouteHooks({ "@/lib/supabase/server": SUPABASE_SERVER_STUB });

const { NextRequest } = await import("next/server");
const eventsRoute = await import("../../app/api/integrations/google-calendar/events/route.ts");
const calendarsRoute = await import("../../app/api/integrations/google-calendar/calendars/route.ts");
const { encryptRefreshToken } = await import("../../lib/integrations/google-calendar/crypto.ts");

const ORIGIN = "https://app.lumimateai.com";
const KEY = Buffer.alloc(32, 7);
const ENV = {
  GOOGLE_CALENDAR_CLIENT_ID: "client-id.apps.googleusercontent.com",
  GOOGLE_CALENDAR_CLIENT_SECRET: "client-secret-sentinel",
  GOOGLE_CALENDAR_REDIRECT_URI: `${ORIGIN}/api/integrations/google-calendar/callback`,
  INTEGRATION_TOKEN_KEY: KEY.toString("base64"),
};
const USER = { id: "11111111-1111-4111-8111-111111111111" };
const PRIMARY = "ali@example.com";
const WORK = "is@group.calendar.google.com";
const SECRETS = { refresh: "1//refresh-token-sentinel", access: "ya29.access-token-sentinel", title: "Gizli toplantı başlığı" };
const SCOPES = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const CIPHERTEXT = encryptRefreshToken(SECRETS.refresh, USER.id, KEY).ciphertext;

function setEnv(values = ENV) {
  for (const key of [...Object.keys(ENV), "INTEGRATION_TOKEN_KEY_PREVIOUS"]) delete process.env[key];
  Object.assign(process.env, values);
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
  for (const line of logs) {
    for (const secret of [...Object.values(SECRETS), PRIMARY, WORK, CIPHERTEXT]) {
      assert.equal(line.includes(secret), false, `logda gizli değer: ${line}`);
    }
  }
});

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** Sahte Google: token uç noktası + Calendar API. handlers.token() / handlers.calendar(call) → Response. */
function fakeGoogle({ token, calendar } = {}) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    if (url.href === "https://oauth2.googleapis.com/token") {
      return token ? token() : json(200, { access_token: SECRETS.access, expires_in: 3599, scope: SCOPES, token_type: "Bearer" });
    }
    if (url.href.startsWith("https://www.googleapis.com/calendar/v3/")) {
      const route = url.pathname.slice("/calendar/v3/".length).split("/").map(decodeURIComponent);
      assert.equal(init.headers.Authorization, `Bearer ${SECRETS.access}`);
      const response = calendar?.({ route, query: Object.fromEntries(url.searchParams) });
      if (response) return response;
    }
    throw new Error(`beklenmeyen istek: ${url.href}`);
  };
  return calls;
}

function supabaseWith({ status = "active", calendarIds = null, user = USER, setResult = true } = {}) {
  return fakeSupabase({
    user,
    rpc: {
      get_google_calendar_display_settings: () => ({
        data: status === "not_connected" ? { connected: false, status: null, calendar_ids: null } : { connected: true, status, calendar_ids: calendarIds },
        error: null,
      }),
      get_google_calendar_credentials: () => ({
        data: { status: "active", ciphertext: CIPHERTEXT, key_id: "k1", google_sub: "sub", scopes: SCOPES.split(" ") },
        error: null,
      }),
      mark_google_calendar_needs_reauth: () => ({ data: null, error: null }),
      set_google_calendar_display_calendars: () => ({ data: setResult, error: null }),
    },
  });
}

function eventsRequest(body = { from: "2026-11-16", to: "2026-11-22" }, origin = ORIGIN) {
  const headers = { "content-type": "application/json" };
  if (origin) headers.origin = origin;
  return new NextRequest(`${ORIGIN}/api/integrations/google-calendar/events`, { method: "POST", headers, body: JSON.stringify(body) });
}

function calendarsRequest(method, body, origin = ORIGIN) {
  const headers = { "content-type": "application/json" };
  if (origin) headers.origin = origin;
  return new NextRequest(`${ORIGIN}/api/integrations/google-calendar/calendars`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const rpcNames = (calls) => calls.filter((call) => call.kind === "rpc").map((call) => call.name);

const CALENDAR_LIST = {
  items: [
    { id: WORK, summary: "İş", accessRole: "writer", selected: true },
    { id: PRIMARY, summary: PRIMARY, primary: true, accessRole: "owner", selected: true },
    { id: "fb@group.calendar.google.com", summary: "Meşgul", accessRole: "freeBusyReader", selected: true },
    { id: "z@group.calendar.google.com", summary: "Arşiv", accessRole: "reader", selected: false },
  ],
};

// ---------------------------------------------------------------------------------------------------------------
// POST /events

test("events: köken 403, oturum yok 401, geçersiz aralık 400; Google'a ve RPC'ye gidilmez", async () => {
  const google = fakeGoogle();
  let calls = supabaseWith();
  assert.equal((await eventsRoute.POST(eventsRequest(undefined, null))).status, 403);
  assert.equal((await eventsRoute.POST(eventsRequest(undefined, "https://evil.example"))).status, 403);
  calls = supabaseWith({ user: null });
  assert.equal((await eventsRoute.POST(eventsRequest())).status, 401);
  calls = supabaseWith();
  for (const body of [{}, { from: "2026-11-16" }, { from: "2026-11-20", to: "2026-11-16" }, { from: "2026-11-01", to: "2027-01-10" }, { from: "16.11.2026", to: "2026-11-20" }]) {
    const response = await eventsRoute.POST(eventsRequest(body));
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  assert.deepEqual(rpcNames(calls), []);
  assert.equal(google.length, 0);
});

test("events: özellik kapalı, bağlı değil, yenilenmeli ve hiç takvim seçilmemiş → etkinliksiz cevap, Google'a gidilmez", async () => {
  const google = fakeGoogle();
  setEnv({});
  supabaseWith();
  let response = await eventsRoute.POST(eventsRequest());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { enabled: false, status: "not_connected", events: [], calendars: [], partial: false, truncated: false, hidden: false });

  setEnv();
  for (const status of ["not_connected", "needs_reauth"]) {
    supabaseWith({ status });
    response = await eventsRoute.POST(eventsRequest());
    const body = await response.json();
    assert.equal(body.enabled, true);
    assert.equal(body.status, status);
    assert.deepEqual(body.events, []);
  }

  supabaseWith({ calendarIds: [] });
  response = await eventsRoute.POST(eventsRequest());
  assert.deepEqual(await response.json(), { enabled: true, status: "active", events: [], calendars: [], partial: false, truncated: false, hidden: true });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(google.length, 0);
});

test("events: bağlıyken seçili takvimler okunur; cevap dar, no-store", async () => {
  const google = fakeGoogle({
    calendar: ({ route }) => {
      if (route.join("/") === "users/me/calendarList") return json(200, CALENDAR_LIST);
      if (route[0] === "calendars" && route[1] === WORK) {
        return json(200, {
          items: [
            {
              id: "e1",
              status: "confirmed",
              summary: SECRETS.title,
              start: { dateTime: "2026-11-17T10:00:00+03:00" },
              end: { dateTime: "2026-11-17T11:00:00+03:00" },
              htmlLink: "https://www.google.com/calendar/event?eid=e1",
            },
          ],
        });
      }
      return undefined;
    },
  });
  const calls = supabaseWith({ calendarIds: [WORK] });
  const response = await eventsRoute.POST(eventsRequest());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(body.status, "active");
  assert.deepEqual(body.calendars, [{ id: WORK, name: "İş", primary: false }]);
  assert.deepEqual(body.events.map((event) => [event.id, event.title, event.start.time]), [["e1", SECRETS.title, "10:00"]]);
  assert.deepEqual(rpcNames(calls), ["get_google_calendar_display_settings", "get_google_calendar_credentials"]);
  const eventCall = google.find((call) => call.url.pathname.includes("/events"));
  assert.equal(eventCall.url.searchParams.get("timeMin"), "2026-11-16T00:00:00+03:00");
  assert.equal(eventCall.url.searchParams.get("timeMax"), "2026-11-23T00:00:00+03:00");
});

test("events: izin kaldırılmışsa (invalid_grant) needs_reauth ve bağlantı işaretlenir; Google 5xx → 503", async () => {
  fakeGoogle({ token: () => json(400, { error: "invalid_grant" }) });
  let calls = supabaseWith();
  let response = await eventsRoute.POST(eventsRequest());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, "needs_reauth");
  assert.deepEqual(body.events, []);
  assert.ok(rpcNames(calls).includes("mark_google_calendar_needs_reauth"));

  fakeGoogle({
    calendar: ({ route }) => (route.join("/") === "users/me/calendarList" ? json(200, CALENDAR_LIST) : json(503, { error: { code: 503, message: "x" } })),
  });
  calls = supabaseWith();
  response = await eventsRoute.POST(eventsRequest());
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "unavailable");
  assert.ok(logs.some((line) => line.includes("read_failed")));
});

// ---------------------------------------------------------------------------------------------------------------
// POST/PUT /calendars

test("calendars POST: köken 403; liste seçimle (varsayılan birincil), meşgul-yalnız takvim yok, birincil önce", async () => {
  fakeGoogle({ calendar: ({ route }) => (route.join("/") === "users/me/calendarList" ? json(200, CALENDAR_LIST) : undefined) });
  supabaseWith();
  assert.equal((await calendarsRoute.POST(calendarsRequest("POST", undefined, null))).status, 403);

  let response = await calendarsRoute.POST(calendarsRequest("POST"));
  let body = await response.json();
  assert.equal(body.status, "active");
  assert.equal(body.selection, null);
  assert.deepEqual(body.calendars, [
    { id: PRIMARY, name: PRIMARY, primary: true, shown: true },
    { id: WORK, name: "İş", primary: false, shown: false },
    { id: "z@group.calendar.google.com", name: "Arşiv", primary: false, shown: false },
  ]);

  supabaseWith({ calendarIds: [WORK] });
  response = await calendarsRoute.POST(calendarsRequest("POST"));
  body = await response.json();
  assert.deepEqual(body.calendars.map((calendar) => [calendar.id, calendar.shown]), [
    [PRIMARY, false],
    [WORK, true],
    ["z@group.calendar.google.com", false],
  ]);
});

test("calendars POST: bağlı değilken Google'a gidilmez; özellik kapalı enabled false", async () => {
  const google = fakeGoogle();
  supabaseWith({ status: "not_connected" });
  let body = await (await calendarsRoute.POST(calendarsRequest("POST"))).json();
  assert.deepEqual(body, { enabled: true, status: "not_connected", calendars: [], selection: null });
  setEnv({});
  body = await (await calendarsRoute.POST(calendarsRequest("POST"))).json();
  assert.equal(body.enabled, false);
  assert.equal(google.length, 0);
});

test("calendars PUT: köken 403, özellik kapalı 404, gövde doğrulaması, bağlantı yok 409, kaydetme", async () => {
  const google = fakeGoogle();
  let calls = supabaseWith();
  assert.equal((await calendarsRoute.PUT(calendarsRequest("PUT", { calendarIds: [WORK] }, null))).status, 403);
  setEnv({});
  assert.equal((await calendarsRoute.PUT(calendarsRequest("PUT", { calendarIds: [WORK] }))).status, 404);
  setEnv();

  const eleven = Array.from({ length: 11 }, (_, index) => `t${index}@group.calendar.google.com`);
  for (const body of [{}, { calendarIds: "x" }, { calendarIds: [""] }, { calendarIds: ["iki kelime"] }, { calendarIds: [1] }, { calendarIds: eleven }]) {
    assert.equal((await calendarsRoute.PUT(calendarsRequest("PUT", body))).status, 400, JSON.stringify(body));
  }
  assert.deepEqual(rpcNames(calls), []);

  calls = supabaseWith();
  let response = await calendarsRoute.PUT(calendarsRequest("PUT", { calendarIds: [WORK, PRIMARY, WORK] }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { selection: [WORK, PRIMARY] });
  assert.deepEqual(calls.find((call) => call.name === "set_google_calendar_display_calendars").args, { p_calendar_ids: [WORK, PRIMARY] });

  calls = supabaseWith();
  response = await calendarsRoute.PUT(calendarsRequest("PUT", { calendarIds: null }));
  assert.deepEqual(await response.json(), { selection: null });
  assert.deepEqual(calls.find((call) => call.name === "set_google_calendar_display_calendars").args, { p_calendar_ids: null });

  supabaseWith({ setResult: false });
  assert.equal((await calendarsRoute.PUT(calendarsRequest("PUT", { calendarIds: [] }))).status, 409);
  assert.equal(google.length, 0, "seçim kaydı Google'a gitmez");
});
