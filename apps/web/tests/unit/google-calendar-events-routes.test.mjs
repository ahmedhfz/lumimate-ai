import assert from "node:assert/strict";
import { inspect } from "node:util";
import test from "node:test";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// Plan ve Bugün'ün takvim route'ları gerçek haliyle çalışır; Supabase ve Google (fetch) sahtedir:
// POST /api/integrations/google-calendar/events (etkinlikler) ve POST/PUT .../calendars (takvim seçimi), birden çok
// Google hesabıyla (her hesap kendi refresh token'ı → kendi access token'ı; sahte Google isteği belirteçten tanır).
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
const ACCOUNT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACCOUNT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ACCOUNT_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const EMAIL = { [ACCOUNT_A]: "ali@example.com", [ACCOUNT_B]: "ali.is@example.com", [ACCOUNT_C]: "aile@example.com" };
const PRIMARY = EMAIL[ACCOUNT_A];
const WORK = "is@group.calendar.google.com";
const SHARED = "ortak@group.calendar.google.com";
const SECRETS = {
  refreshA: "1//refresh-token-A-sentinel",
  refreshB: "1//refresh-token-B-sentinel",
  refreshC: "1//refresh-token-C-sentinel",
  accessA: "ya29.access-token-A-sentinel",
  accessB: "ya29.access-token-B-sentinel",
  accessC: "ya29.access-token-C-sentinel",
  title: "Gizli toplantı başlığı",
};
const REFRESH = { [ACCOUNT_A]: SECRETS.refreshA, [ACCOUNT_B]: SECRETS.refreshB, [ACCOUNT_C]: SECRETS.refreshC };
const ACCESS_BY_REFRESH = { [SECRETS.refreshA]: SECRETS.accessA, [SECRETS.refreshB]: SECRETS.accessB, [SECRETS.refreshC]: SECRETS.accessC };
const ACCOUNT_BY_ACCESS = { [SECRETS.accessA]: ACCOUNT_A, [SECRETS.accessB]: ACCOUNT_B, [SECRETS.accessC]: ACCOUNT_C };
const EVENTS_SCOPE = "https://www.googleapis.com/auth/calendar.events";
const CALENDARLIST_SCOPE = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const SCOPES = `${EVENTS_SCOPE} ${CALENDARLIST_SCOPE}`;
const CIPHERTEXT = Object.fromEntries(
  Object.entries(REFRESH).map(([id, refresh]) => [id, encryptRefreshToken(refresh, USER.id, KEY).ciphertext]),
);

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
    for (const secret of [...Object.values(SECRETS), ...Object.values(EMAIL), WORK, SHARED, ...Object.values(CIPHERTEXT), ACCOUNT_A, ACCOUNT_B]) {
      assert.equal(line.includes(secret), false, `logda gizli değer: ${line}`);
    }
  }
});

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

/**
 * Sahte Google: token uç noktası (refresh token → hesabın access token'ı) + Calendar API.
 * handlers.token(refreshToken) / handlers.calendar({ account, route, query }) → Response | undefined.
 */
function fakeGoogle({ token, calendar } = {}) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.href === "https://oauth2.googleapis.com/token") {
      const refresh = new URLSearchParams(String(init.body)).get("refresh_token");
      calls.push({ kind: "token", refresh });
      const custom = token?.(refresh);
      if (custom) return custom;
      return json(200, { access_token: ACCESS_BY_REFRESH[refresh], expires_in: 3599, scope: SCOPES, token_type: "Bearer" });
    }
    if (url.href.startsWith("https://www.googleapis.com/calendar/v3/")) {
      const route = url.pathname.slice("/calendar/v3/".length).split("/").map(decodeURIComponent);
      const access = String(init.headers.Authorization).replace(/^Bearer /, "");
      const account = ACCOUNT_BY_ACCESS[access];
      assert.ok(account, "bilinmeyen erişim belirteci");
      const call = { kind: "calendar", account, route, url, query: Object.fromEntries(url.searchParams) };
      calls.push(call);
      const response = calendar?.(call);
      if (response) return response;
    }
    throw new Error(`beklenmeyen istek: ${url.href}`);
  };
  return calls;
}

/** Hesap listesi satırı (`list_google_calendar_accounts`). */
function accountRow(id, overrides = {}) {
  return {
    id,
    google_sub: `sub-${id.slice(0, 4)}`,
    google_email: EMAIL[id],
    status: "active",
    last_error: null,
    is_default: id === ACCOUNT_A,
    scopes: SCOPES.split(" "),
    calendar_ids: null,
    connected_at: "2026-11-11T10:00:00+00:00",
    created_at: id === ACCOUNT_A ? "2026-11-01T10:00:00+00:00" : "2026-11-11T10:00:00+00:00",
    ...overrides,
  };
}

function supabaseWith({ accounts = [accountRow(ACCOUNT_A)], user = USER, listError = null, saveResult = true, saveError = null } = {}) {
  return fakeSupabase({
    user,
    rpc: {
      list_google_calendar_accounts: () => (listError ? { data: null, error: listError } : { data: accounts, error: null }),
      get_google_calendar_account_credentials: ({ p_account_id }) => {
        const row = accounts.find((account) => account.id === p_account_id);
        if (!row) return { data: null, error: null };
        return {
          data: {
            id: row.id,
            status: row.status,
            ciphertext: row.status === "active" ? CIPHERTEXT[row.id] : null,
            key_id: "k1",
            google_sub: row.google_sub,
            google_email: row.google_email,
            is_default: row.is_default,
            scopes: row.scopes,
          },
          error: null,
        };
      },
      mark_google_calendar_account_needs_reauth: () => ({ data: true, error: null }),
      set_google_calendar_display_selections: () => (saveError ? { data: null, error: saveError } : { data: saveResult, error: null }),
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

const rpcCalls = (calls, name) => calls.filter((call) => call.kind === "rpc" && (!name || call.name === name));
const rpcNames = (calls) => rpcCalls(calls).map((call) => call.name);
const calendarCalls = (google) => google.filter((call) => call.kind === "calendar");

const CALENDAR_LIST = {
  [ACCOUNT_A]: {
    items: [
      { id: WORK, summary: "İş", accessRole: "writer", selected: true },
      { id: PRIMARY, summary: PRIMARY, primary: true, accessRole: "owner", selected: true },
      { id: SHARED, summary: "Ortak", accessRole: "writer", selected: true },
      { id: "fb@group.calendar.google.com", summary: "Meşgul", accessRole: "freeBusyReader", selected: true },
      { id: "z@group.calendar.google.com", summary: "Arşiv", accessRole: "reader", selected: false },
    ],
  },
  [ACCOUNT_B]: {
    items: [
      { id: EMAIL[ACCOUNT_B], summary: EMAIL[ACCOUNT_B], primary: true, accessRole: "owner", selected: true },
      { id: SHARED, summary: "Ortak (paylaşılan)", accessRole: "reader", selected: true },
    ],
  },
};

function timedEvent(id, fields = {}) {
  return {
    id,
    iCalUID: `${id}@google.com`,
    status: "confirmed",
    summary: `Etkinlik ${id}`,
    start: { dateTime: "2026-11-17T10:00:00+03:00" },
    end: { dateTime: "2026-11-17T11:00:00+03:00" },
    htmlLink: `https://www.google.com/calendar/event?eid=${id}`,
    ...fields,
  };
}

/** Takvim listesi + hesap/takvim başına etkinlikler: events[account][calendarId] = items | Response. */
function calendarHandler(events) {
  return ({ account, route }) => {
    if (route.join("/") === "users/me/calendarList") return json(200, CALENDAR_LIST[account] ?? { items: [] });
    if (route[0] === "calendars" && route[2] === "events") {
      const items = events[account]?.[route[1]];
      if (items instanceof Response) return items;
      if (items) return json(200, { accessRole: (CALENDAR_LIST[account]?.items ?? []).find((item) => item.id === route[1])?.accessRole, items });
      return json(404, { error: { code: 404, message: "notFound", errors: [{ reason: "notFound" }] } });
    }
    return undefined;
  };
}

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

test("events: özellik kapalı, hesap yok, hepsi yenilenmeli ve hiç takvim seçilmemiş → etkinliksiz cevap, Google'a gidilmez", async () => {
  const google = fakeGoogle();
  setEnv({});
  let calls = supabaseWith();
  let response = await eventsRoute.POST(eventsRequest());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    enabled: false,
    status: "not_connected",
    accounts: [],
    events: [],
    calendars: [],
    partial: false,
    truncated: false,
    hidden: false,
  });
  assert.deepEqual(rpcNames(calls), [], "özellik kapalıyken veritabanına gidilmez");

  setEnv();
  supabaseWith({ accounts: [] });
  assert.deepEqual(await (await eventsRoute.POST(eventsRequest())).json(), {
    enabled: true,
    status: "not_connected",
    accounts: [],
    events: [],
    calendars: [],
    partial: false,
    truncated: false,
    hidden: false,
  });

  calls = supabaseWith({
    accounts: [
      accountRow(ACCOUNT_A, { status: "needs_reauth", last_error: "invalid_grant" }),
      accountRow(ACCOUNT_B, { status: "needs_reauth", last_error: "scope_missing", calendar_ids: [] }),
    ],
  });
  let body = await (await eventsRoute.POST(eventsRequest())).json();
  assert.equal(body.status, "needs_reauth");
  assert.deepEqual(body.accounts, [
    { id: ACCOUNT_A, email: EMAIL[ACCOUNT_A], status: "needs_reauth", hidden: false, partial: false, error: null },
    { id: ACCOUNT_B, email: EMAIL[ACCOUNT_B], status: "needs_reauth", hidden: true, partial: false, error: null },
  ]);
  assert.deepEqual(body.events, []);
  assert.deepEqual(rpcNames(calls), ["list_google_calendar_accounts"], "yenilenmeli hesabın kimliği okunmaz");

  supabaseWith({ accounts: [accountRow(ACCOUNT_A, { calendar_ids: [] }), accountRow(ACCOUNT_B, { calendar_ids: [] })] });
  response = await eventsRoute.POST(eventsRequest());
  body = await response.json();
  assert.equal(body.status, "active");
  assert.equal(body.hidden, true);
  assert.deepEqual(body.accounts.map((account) => account.hidden), [true, true]);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(google.length, 0);
});

test("events: iki hesap paralel okunur; etkinlik ve takvim hesap kimliği taşır, paylaşılan takvim iki hesapta çakışmaz", async () => {
  const google = fakeGoogle({
    calendar: calendarHandler({
      [ACCOUNT_A]: {
        [WORK]: [timedEvent("a1", { summary: SECRETS.title })],
        [SHARED]: [timedEvent("ortak1", { organizer: { self: true }, start: { dateTime: "2026-11-18T09:00:00+03:00" }, end: { dateTime: "2026-11-18T10:00:00+03:00" } })],
      },
      [ACCOUNT_B]: {
        primary: [timedEvent("b1", { start: { dateTime: "2026-11-17T08:00:00+03:00" }, end: { dateTime: "2026-11-17T09:00:00+03:00" } })],
        [SHARED]: [timedEvent("ortak1", { organizer: { self: true }, start: { dateTime: "2026-11-18T09:00:00+03:00" }, end: { dateTime: "2026-11-18T10:00:00+03:00" } })],
      },
    }),
  });
  // A: İş + paylaşılan takvim; B (varsayılan değil): birincil + aynı paylaşılan takvim (toplam 4 ≤ 10).
  const calls = supabaseWith({
    accounts: [accountRow(ACCOUNT_A, { calendar_ids: [WORK, SHARED] }), accountRow(ACCOUNT_B, { calendar_ids: ["primary", SHARED] })],
  });
  const response = await eventsRoute.POST(eventsRequest());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(body.status, "active");
  assert.equal(body.partial, false);
  assert.deepEqual(body.accounts, [
    { id: ACCOUNT_A, email: EMAIL[ACCOUNT_A], status: "active", hidden: false, partial: false, error: null },
    { id: ACCOUNT_B, email: EMAIL[ACCOUNT_B], status: "active", hidden: false, partial: false, error: null },
  ]);
  assert.deepEqual(body.calendars, [
    { id: WORK, name: "İş", primary: false, accountId: ACCOUNT_A, accountEmail: EMAIL[ACCOUNT_A] },
    { id: SHARED, name: "Ortak", primary: false, accountId: ACCOUNT_A, accountEmail: EMAIL[ACCOUNT_A] },
    { id: EMAIL[ACCOUNT_B], name: EMAIL[ACCOUNT_B], primary: true, accountId: ACCOUNT_B, accountEmail: EMAIL[ACCOUNT_B] },
    { id: SHARED, name: "Ortak (paylaşılan)", primary: false, accountId: ACCOUNT_B, accountEmail: EMAIL[ACCOUNT_B] },
  ]);
  // Paylaşılan takvimdeki etkinlik iki hesapta da okundu, bir kez döner: A'da yazma yetkisi var (B'de okuyucu).
  assert.deepEqual(
    body.events.map((event) => [event.id, event.accountId, event.calendarId]),
    [
      ["b1", ACCOUNT_B, EMAIL[ACCOUNT_B]],
      ["a1", ACCOUNT_A, WORK],
      ["ortak1", ACCOUNT_A, SHARED],
    ],
  );
  for (const event of body.events) {
    assert.equal("iCalUID" in event || "matchKey" in event || "access" in event, false, "ayıklama alanları istemciye gitmez");
  }
  const tokenCalls = google.filter((call) => call.kind === "token").map((call) => call.refresh).sort();
  assert.deepEqual(tokenCalls, [SECRETS.refreshA, SECRETS.refreshB].sort(), "her hesap kendi refresh token'ıyla");
  assert.deepEqual(
    rpcCalls(calls, "get_google_calendar_account_credentials").map((call) => call.args.p_account_id).sort(),
    [ACCOUNT_A, ACCOUNT_B].sort(),
    "her hesap için ayrı kimlik (accountId'li)",
  );
  assert.equal(rpcCalls(calls, "list_google_calendar_accounts").length, 1);
  const eventCall = calendarCalls(google).find((call) => call.route[2] === "events");
  assert.equal(eventCall.query.timeMin, "2026-11-16T00:00:00+03:00");
  assert.equal(eventCall.query.timeMax, "2026-11-23T00:00:00+03:00");
});

test("events: bir hesabın izni kaldırılmışsa yalnız o hesap needs_reauth (işaretlenir); diğer hesabın etkinlikleri gelir", async () => {
  const google = fakeGoogle({
    token: (refresh) => (refresh === SECRETS.refreshB ? json(400, { error: "invalid_grant" }) : undefined),
    calendar: calendarHandler({ [ACCOUNT_A]: { primary: [timedEvent("a1")] } }),
  });
  const calls = supabaseWith({ accounts: [accountRow(ACCOUNT_A), accountRow(ACCOUNT_B)] });
  const response = await eventsRoute.POST(eventsRequest());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, "active");
  assert.equal(body.partial, false, "yenilenmeli hesap kısmi okuma sayılmaz (notla söylenir)");
  assert.deepEqual(
    body.accounts.map((account) => [account.id, account.status, account.error]),
    [
      [ACCOUNT_A, "active", null],
      [ACCOUNT_B, "needs_reauth", null],
    ],
  );
  assert.deepEqual(body.events.map((event) => [event.id, event.accountId]), [["a1", ACCOUNT_A]]);
  const marks = rpcCalls(calls, "mark_google_calendar_account_needs_reauth");
  assert.equal(marks.length, 1);
  assert.equal(marks[0].args.p_account_id, ACCOUNT_B);
  assert.equal(marks[0].args.p_reason, "invalid_grant");
  assert.ok(calendarCalls(google).every((call) => call.account === ACCOUNT_A));

  // Tek (ya da bütün) hesapların izni kaldırıldıysa genel durum needs_reauth.
  fakeGoogle({ token: () => json(400, { error: "invalid_grant" }) });
  supabaseWith();
  const only = await (await eventsRoute.POST(eventsRequest())).json();
  assert.equal(only.status, "needs_reauth");
  assert.deepEqual(only.events, []);
  assert.deepEqual(only.accounts.map((account) => account.status), ["needs_reauth"]);
});

test("events: bir hesabın Google hatası yalnız o hesabı düşürür (partial); hiçbir hesap okunamazsa 503", async () => {
  fakeGoogle({
    calendar: calendarHandler({
      [ACCOUNT_A]: { primary: [timedEvent("a1")] },
      [ACCOUNT_B]: { primary: json(503, { error: { code: 503, message: "x" } }) },
    }),
  });
  supabaseWith({ accounts: [accountRow(ACCOUNT_A), accountRow(ACCOUNT_B)] });
  let response = await eventsRoute.POST(eventsRequest());
  assert.equal(response.status, 200);
  let body = await response.json();
  assert.equal(body.partial, true);
  assert.deepEqual(
    body.accounts.map((account) => [account.status, account.error]),
    [
      ["active", null],
      ["active", "unavailable"],
    ],
  );
  assert.deepEqual(body.events.map((event) => event.id), ["a1"]);
  assert.ok(logs.some((line) => line.includes("account_read_failed")));

  // Bir takvimi okunamayan hesap: hesap partial.
  fakeGoogle({ calendar: calendarHandler({ [ACCOUNT_A]: { primary: [timedEvent("a1")] } }) });
  supabaseWith({ accounts: [accountRow(ACCOUNT_A, { calendar_ids: ["primary", "silinmis@group.calendar.google.com"] })] });
  body = await (await eventsRoute.POST(eventsRequest())).json();
  assert.deepEqual([body.partial, body.accounts[0].partial, body.accounts[0].error], [true, true, null]);

  // Okunması gereken bütün hesaplar başarısız: 503 (istemci önbelleği korur). Yenilenmeli ve gizli hesap sayılmaz.
  fakeGoogle({ calendar: ({ route }) => (route.join("/") === "users/me/calendarList" ? json(200, { items: [] }) : json(503, { error: { code: 503 } })) });
  supabaseWith({
    accounts: [
      accountRow(ACCOUNT_A),
      accountRow(ACCOUNT_B, { status: "needs_reauth", last_error: "invalid_grant" }),
      accountRow(ACCOUNT_C, { calendar_ids: [] }),
    ],
  });
  response = await eventsRoute.POST(eventsRequest());
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "unavailable");

  fakeGoogle({
    calendar: ({ route }) =>
      route.join("/") === "users/me/calendarList"
        ? json(200, { items: [] })
        : json(429, { error: { code: 429, errors: [{ reason: "rateLimitExceeded" }] } }, { "retry-after": "0" }),
  });
  supabaseWith({ accounts: [accountRow(ACCOUNT_A), accountRow(ACCOUNT_B)] });
  response = await eventsRoute.POST(eventsRequest());
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "rate_limited");
  assert.ok(logs.some((line) => line.includes("read_failed")));
});

test("events: hesaplar okunamazsa 500", async () => {
  fakeGoogle();
  supabaseWith({ listError: { code: "57014" } });
  const response = await eventsRoute.POST(eventsRequest());
  assert.equal(response.status, 500);
});

// ---------------------------------------------------------------------------------------------------------------
// POST /calendars

test("calendars POST: köken 403; hesap hesap liste ve seçim (§8 biçimi), meşgul-yalnız takvim yok, birincil önce", async () => {
  const google = fakeGoogle({ calendar: calendarHandler({}) });
  supabaseWith();
  assert.equal((await calendarsRoute.POST(calendarsRequest("POST", undefined, null))).status, 403);

  supabaseWith({
    accounts: [
      accountRow(ACCOUNT_A, { calendar_ids: [WORK] }),
      accountRow(ACCOUNT_B, { calendar_ids: null }),
      accountRow(ACCOUNT_C, { status: "needs_reauth", last_error: "invalid_grant", calendar_ids: ["aile-takvim"] }),
    ],
  });
  const response = await calendarsRoute.POST(calendarsRequest("POST"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), {
    enabled: true,
    maxDisplayCalendars: 10,
    accounts: [
      {
        id: ACCOUNT_A,
        email: EMAIL[ACCOUNT_A],
        isDefault: true,
        selection: [WORK],
        status: "active",
        calendars: [
          { id: PRIMARY, name: PRIMARY, primary: true, shown: false },
          { id: WORK, name: "İş", primary: false, shown: true },
          { id: SHARED, name: "Ortak", primary: false, shown: false },
          { id: "z@group.calendar.google.com", name: "Arşiv", primary: false, shown: false },
        ],
        error: null,
      },
      {
        id: ACCOUNT_B,
        email: EMAIL[ACCOUNT_B],
        isDefault: false,
        selection: null,
        status: "active",
        calendars: [
          { id: EMAIL[ACCOUNT_B], name: EMAIL[ACCOUNT_B], primary: true, shown: true },
          { id: SHARED, name: "Ortak (paylaşılan)", primary: false, shown: false },
        ],
        error: null,
      },
      { id: ACCOUNT_C, email: EMAIL[ACCOUNT_C], isDefault: false, selection: ["aile-takvim"], status: "needs_reauth", calendars: [], error: null },
    ],
  });
  assert.ok(calendarCalls(google).every((call) => call.account !== ACCOUNT_C), "yenilenmeli hesap Google'a gitmez");
});

test("calendars POST: bir hesabın hatası yalnız o hesaba yazılır; okuma sırasında kimlik hatası needs_reauth olur", async () => {
  fakeGoogle({
    token: (refresh) => (refresh === SECRETS.refreshC ? json(400, { error: "invalid_grant" }) : undefined),
    calendar: ({ account, route }) => {
      if (account === ACCOUNT_B) return json(503, { error: { code: 503 } });
      return calendarHandler({})({ account, route });
    },
  });
  supabaseWith({ accounts: [accountRow(ACCOUNT_A), accountRow(ACCOUNT_B), accountRow(ACCOUNT_C)] });
  const body = await (await calendarsRoute.POST(calendarsRequest("POST"))).json();
  assert.deepEqual(
    body.accounts.map((account) => [account.id, account.status, account.error, account.calendars.length]),
    [
      [ACCOUNT_A, "active", null, 4],
      [ACCOUNT_B, "active", "unavailable", 0],
      [ACCOUNT_C, "needs_reauth", null, 0],
    ],
  );
  assert.ok(logs.some((line) => line.includes("list_failed")));
});

test("calendars POST: hesap yoksa boş liste; özellik kapalı enabled false; hesaplar okunamazsa 500", async () => {
  const google = fakeGoogle();
  supabaseWith({ accounts: [] });
  assert.deepEqual(await (await calendarsRoute.POST(calendarsRequest("POST"))).json(), { enabled: true, maxDisplayCalendars: 10, accounts: [] });
  setEnv({});
  const calls = supabaseWith();
  assert.deepEqual(await (await calendarsRoute.POST(calendarsRequest("POST"))).json(), { enabled: false, maxDisplayCalendars: 10, accounts: [] });
  assert.deepEqual(rpcNames(calls), []);
  setEnv();
  supabaseWith({ listError: { code: "57014" } });
  assert.equal((await calendarsRoute.POST(calendarsRequest("POST"))).status, 500);
  assert.equal(google.length, 0);
});

// ---------------------------------------------------------------------------------------------------------------
// PUT /calendars

test("calendars PUT: köken 403, özellik kapalı 404, gövde doğrulaması 400; Google'a ve veritabanına gidilmez", async () => {
  const google = fakeGoogle();
  const calls = supabaseWith();
  const valid = { selections: [{ accountId: ACCOUNT_A, calendarIds: [WORK] }] };
  assert.equal((await calendarsRoute.PUT(calendarsRequest("PUT", valid, null))).status, 403);
  setEnv({});
  assert.equal((await calendarsRoute.PUT(calendarsRequest("PUT", valid))).status, 404);
  setEnv();

  const invalid = [
    {},
    { calendarIds: [WORK] },
    { selections: [] },
    { selections: "x" },
    { selections: [{ accountId: ACCOUNT_A }] },
    { selections: [{ accountId: "hesap-1", calendarIds: [WORK] }] },
    { selections: [{ accountId: ACCOUNT_A, calendarIds: "x" }] },
    { selections: [{ accountId: ACCOUNT_A, calendarIds: [""] }] },
    { selections: [{ accountId: ACCOUNT_A, calendarIds: ["iki kelime"] }] },
    { selections: [{ accountId: ACCOUNT_A, calendarIds: [1] }] },
    { selections: [{ accountId: ACCOUNT_A, calendarIds: [WORK] }, { accountId: ACCOUNT_A.toUpperCase(), calendarIds: [] }] },
    {
      selections: [
        { accountId: ACCOUNT_A, calendarIds: [] },
        { accountId: ACCOUNT_B, calendarIds: [] },
        { accountId: ACCOUNT_C, calendarIds: [] },
        { accountId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", calendarIds: [] },
      ],
    },
  ];
  for (const body of invalid) {
    const response = await calendarsRoute.PUT(calendarsRequest("PUT", body));
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  assert.deepEqual(rpcNames(calls), []);
  assert.equal(google.length, 0);
});

test("calendars PUT: toplam 10 aşımı 409 display_limit (önceden ya da veritabanından); hesap yok 404; biçim 22023 → 400", async () => {
  fakeGoogle();
  const eleven = Array.from({ length: 11 }, (_, index) => `t${index}@group.calendar.google.com`);
  const six = eleven.slice(0, 6);
  const five = eleven.slice(6, 11);
  let calls = supabaseWith();
  for (const body of [
    { selections: [{ accountId: ACCOUNT_A, calendarIds: eleven }] },
    { selections: [{ accountId: ACCOUNT_A, calendarIds: six }, { accountId: ACCOUNT_B, calendarIds: five }] },
    { selections: [{ accountId: ACCOUNT_A, calendarIds: [...six, ...eleven.slice(6, 10)] }, { accountId: ACCOUNT_B, calendarIds: null }] },
  ]) {
    const response = await calendarsRoute.PUT(calendarsRequest("PUT", body));
    assert.equal(response.status, 409, JSON.stringify(body).slice(0, 80));
    assert.deepEqual(await response.json(), {
      error: "Plan ve Bugün'de en fazla 10 takvim gösterilebilir.",
      code: "display_limit",
      maxDisplayCalendars: 10,
    });
  }
  assert.deepEqual(rpcNames(calls), [], "listedeki toplam zaten aşıyorsa veritabanına gidilmez");

  // Listede olmayan hesaplarla birlikte aşım: veritabanı 54000 verir.
  calls = supabaseWith({ saveError: { code: "54000", message: "display_calendar_limit" } });
  let response = await calendarsRoute.PUT(calendarsRequest("PUT", { selections: [{ accountId: ACCOUNT_A, calendarIds: six }] }));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "display_limit");
  assert.equal(rpcCalls(calls, "set_google_calendar_display_selections").length, 1);

  supabaseWith({ saveResult: false });
  response = await calendarsRoute.PUT(calendarsRequest("PUT", { selections: [{ accountId: ACCOUNT_C, calendarIds: [] }] }));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, "account_not_found");

  supabaseWith({ saveError: { code: "22023" } });
  assert.equal((await calendarsRoute.PUT(calendarsRequest("PUT", { selections: [{ accountId: ACCOUNT_A, calendarIds: [WORK] }] }))).status, 400);

  supabaseWith({ saveError: { code: "XX000" } });
  assert.equal((await calendarsRoute.PUT(calendarsRequest("PUT", { selections: [{ accountId: ACCOUNT_A, calendarIds: [WORK] }] }))).status, 500);
});

test("calendars PUT: bütün hesaplar tek işlemde yazılır; kimlikler küçük harf, tekrarlar atılır; Google'a gidilmez", async () => {
  const google = fakeGoogle();
  const calls = supabaseWith();
  const response = await calendarsRoute.PUT(
    calendarsRequest("PUT", {
      selections: [
        { accountId: ACCOUNT_A.toUpperCase(), calendarIds: [WORK, PRIMARY, WORK] },
        { accountId: ACCOUNT_B, calendarIds: null },
        { accountId: ACCOUNT_C, calendarIds: [] },
      ],
    }),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const expected = [
    { accountId: ACCOUNT_A, calendarIds: [WORK, PRIMARY] },
    { accountId: ACCOUNT_B, calendarIds: null },
    { accountId: ACCOUNT_C, calendarIds: [] },
  ];
  assert.deepEqual(await response.json(), { selections: expected });
  const saves = rpcCalls(calls, "set_google_calendar_display_selections");
  assert.equal(saves.length, 1, "tek RPC (tek işlem)");
  assert.deepEqual(saves[0].args, {
    p_selections: [
      { account_id: ACCOUNT_A, calendar_ids: [WORK, PRIMARY] },
      { account_id: ACCOUNT_B, calendar_ids: null },
      { account_id: ACCOUNT_C, calendar_ids: [] },
    ],
  });
  assert.equal(google.length, 0, "seçim kaydı Google'a gitmez");
});
