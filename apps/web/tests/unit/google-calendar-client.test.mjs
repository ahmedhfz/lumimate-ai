import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Google Calendar REST istemcisi: istekler sahte fetch'e gider (gerçek Google'a gidilmez), bekleme sahte sleep'tir.
// Modüller "@lumimate/shared" içe aktardığı için kancalar yüklenir.
registerRouteHooks();

const {
  clientEventIdFromUuid,
  deleteEvent,
  findFreeSlots,
  getEvent,
  insertEvent,
  listCalendars,
  listEvents,
  patchEvent,
} = await import("../../lib/integrations/google-calendar/client.ts");
const { GoogleCalendarError } = await import("../../lib/integrations/google-calendar/errors.ts");

const API = "https://www.googleapis.com/calendar/v3/";
const PRIMARY = "ali@example.com";
const WORK = "is@group.calendar.google.com";
const HOLIDAYS = "tr.turkish#holiday@group.v.calendar.google.com";
const HIDDEN = "gizli@group.calendar.google.com";

const CALENDAR_ITEMS = [
  { id: WORK, summary: "İş", accessRole: "writerWithoutPrivateAccess", selected: true },
  { id: PRIMARY, summary: PRIMARY, primary: true, accessRole: "owner", selected: true, timeZone: "Europe/Istanbul" },
  { id: HOLIDAYS, summary: "Türkiye'deki Tatiller", accessRole: "reader", selected: true },
  { id: HIDDEN, summary: "Gizli", accessRole: "owner", selected: false },
];

function json(status, body, headers = {}) {
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(body ?? {}), { status, headers: { "content-type": "application/json", ...headers } });
}

function googleError(status, reason, { headers, message, details, statusText } = {}) {
  const error = { code: status, message: message ?? reason, errors: [{ domain: "global", reason, message: message ?? reason }] };
  if (details) error.details = details;
  if (statusText) error.status = statusText;
  return json(status, { error }, headers);
}

/** Sahte Google: handler(call) bir Response döner; dönmezse istek "beklenmeyen" olarak kaydedilir. */
function fakeGoogle(handler) {
  const calls = [];
  const unexpected = [];
  const fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    assert.ok(url.href.startsWith(API), `Google Calendar API dışı istek: ${url.href}`);
    const segments = url.pathname.slice("/calendar/v3/".length).split("/").map(decodeURIComponent);
    const call = {
      method: init.method ?? "GET",
      route: segments.join("/"),
      segments,
      query: Object.fromEntries(url.searchParams),
      headers: init.headers ?? {},
      body: init.body === undefined ? undefined : JSON.parse(init.body),
      signal: init.signal,
    };
    calls.push(call);
    const response = await handler(call, calls);
    if (response) return response;
    unexpected.push(`${call.method} ${call.route}`);
    return json(418, {});
  };
  return { fetch, calls, unexpected };
}

function fakeAuth() {
  const state = { gets: 0, refreshes: 0 };
  return {
    state,
    auth: {
      async getAccessToken() {
        state.gets += 1;
        return "token-1";
      },
      async refreshAccessToken() {
        state.refreshes += 1;
        return `token-${state.refreshes + 1}`;
      },
    },
  };
}

function options(google, sleeps = []) {
  return {
    fetch: google.fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  };
}

function at(date, time) {
  return { dateTime: `${date}T${time}:00+03:00`, timeZone: "Europe/Istanbul" };
}

function rawEvent(id, fields = {}) {
  return {
    kind: "calendar#event",
    id,
    etag: `"etag-${id}"`,
    status: "confirmed",
    summary: `Etkinlik ${id}`,
    start: at("2026-11-12", "10:00"),
    end: at("2026-11-12", "11:00"),
    organizer: { email: PRIMARY, self: true },
    creator: { email: PRIMARY, self: true },
    htmlLink: `https://www.google.com/calendar/event?eid=${id}`,
    iCalUID: `${id}@google.com`,
    ...fields,
  };
}

function eventsPage(items, extra = {}) {
  return json(200, { kind: "calendar#events", accessRole: "owner", timeZone: "Europe/Istanbul", items, ...extra });
}

function calendarListRoute(call, items = CALENDAR_ITEMS) {
  if (call.method === "GET" && call.route === "users/me/calendarList") return json(200, { items });
  if (call.method === "GET" && call.segments[0] === "users" && call.segments.length === 4) {
    const entry = items.find((item) => item.id === call.segments[3] || (call.segments[3] === "primary" && item.primary));
    return entry ? json(200, entry) : googleError(404, "notFound");
  }
  return undefined;
}

function eventsRoute(call) {
  return call.method === "GET" && call.segments[0] === "calendars" && call.segments[2] === "events" && call.segments.length === 3
    ? call.segments[1]
    : null;
}

async function rejectsWith(promise, code, extra = {}) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof GoogleCalendarError, `GoogleCalendarError bekleniyordu: ${error?.stack ?? error}`);
    assert.equal(error.code, code);
    for (const [key, value] of Object.entries(extra)) assert.equal(error[key], value, key);
    return true;
  });
}

// ---------------------------------------------------------------------------------------------------------------

test("listCalendars: sayfalama, 250 tavanı parametresi, yetki eşlemesi, birincil takvim başta", async () => {
  const google = fakeGoogle((call) => {
    if (call.route !== "users/me/calendarList") return undefined;
    if (!call.query.pageToken) {
      return json(200, {
        items: [
          CALENDAR_ITEMS[0],
          { id: "silinen@group", summary: "Silinen", accessRole: "owner", selected: true, deleted: true },
          { ...CALENDAR_ITEMS[1], summaryOverride: "Kişisel" },
        ],
        nextPageToken: "sayfa-2",
      });
    }
    return json(200, { items: [CALENDAR_ITEMS[2], { id: "fb@x", summary: "Meşgul bilgisi", accessRole: "freeBusyReader" }] });
  });
  const { auth } = fakeAuth();
  const calendars = await listCalendars(auth, options(google));

  assert.equal(google.calls.length, 2);
  assert.equal(google.calls[0].query.maxResults, "250");
  assert.equal(google.calls[0].query.pageToken, undefined);
  assert.equal(google.calls[1].query.pageToken, "sayfa-2");
  assert.equal(google.calls[0].headers.Authorization, "Bearer token-1");
  assert.deepEqual(calendars, [
    { id: PRIMARY, name: "Kişisel", primary: true, access: "owner", selected: true, timeZone: "Europe/Istanbul" },
    { id: WORK, name: "İş", primary: false, access: "writer", selected: true },
    { id: HOLIDAYS, name: "Türkiye'deki Tatiller", primary: false, access: "reader", selected: true },
    { id: "fb@x", name: "Meşgul bilgisi", primary: false, access: "freeBusyReader", selected: false },
  ]);
});

test("listEvents: yalnız görünür takvimler, istek parametreleri, birleştirme, tekilleştirme ve dar etkinlik", async () => {
  const google = fakeGoogle((call) => {
    const listed = calendarListRoute(call);
    if (listed) return listed;
    const calendarId = eventsRoute(call);
    if (calendarId === PRIMARY) {
      return eventsPage([
        rawEvent("bütce1", {
          summary: "Bütçe toplantısı",
          description: '<b>Gündem</b><br>Bağlantı: <a href="https://meet.google.com/abc">katıl</a>',
          location: "Ofis",
          attendees: [
            { email: PRIMARY, self: true, organizer: true, responseStatus: "accepted" },
            { email: "veli@example.com", responseStatus: "needsAction" },
            { email: "oda-1@resource.calendar.google.com", resource: true, responseStatus: "accepted" },
          ],
          conferenceData: { entryPoints: [{ uri: "https://meet.google.com/abc" }] },
          extendedProperties: { private: { lumimate: "1" }, shared: { secret: "x" } },
          recurringEventId: "seri1",
        }),
        rawEvent("dogumgunu", {
          summary: "Ayşe'nin doğum günü",
          start: { date: "2026-11-12" },
          end: { date: "2026-11-13" },
          transparency: "transparent",
          eventType: "birthday",
        }),
      ]);
    }
    if (calendarId === WORK) {
      return eventsPage(
        [
          rawEvent("sabah", { start: at("2026-11-12", "09:00"), end: at("2026-11-12", "09:30") }),
          // Aynı etkinliğin İş takvimindeki kopyası (davetli kopyası): tekilleştirmede düzenlenebilir kopya kalır.
          rawEvent("bütce1", { organizer: { email: "veli@example.com" }, summary: "Bütçe toplantısı (kopya)" }),
        ],
        { accessRole: "writer" },
      );
    }
    if (calendarId === HOLIDAYS) {
      return eventsPage(
        [rawEvent("tatil", { summary: "Tatil", start: { date: "2026-11-12" }, end: { date: "2026-11-13" }, organizer: { email: HOLIDAYS, self: true } })],
        { accessRole: "reader" },
      );
    }
    return undefined;
  });
  const { auth } = fakeAuth();
  const result = await listEvents(auth, { from: "2026-11-12", query: " bütçe " }, options(google));

  assert.deepEqual(google.unexpected, []);
  const eventCalls = google.calls.filter((call) => eventsRoute(call));
  assert.deepEqual(eventCalls.map((call) => call.segments[1]).sort(), [HOLIDAYS, PRIMARY, WORK].sort());
  for (const call of eventCalls) {
    assert.deepEqual(call.query, {
      singleEvents: "true",
      orderBy: "startTime",
      timeZone: "Europe/Istanbul",
      timeMin: "2026-11-12T00:00:00+03:00",
      timeMax: "2026-11-13T00:00:00+03:00",
      maxResults: "100",
      q: "bütçe",
    });
  }

  assert.deepEqual(
    result.events.map((event) => event.id),
    ["dogumgunu", "tatil", "sabah", "bütce1"],
  );
  assert.equal(result.truncated, false);
  assert.equal(result.totalFound, 4);
  assert.deepEqual(result.failedCalendars, []);
  assert.equal(result.skippedCalendarCount, 0);
  assert.deepEqual(result.calendars.map((calendar) => calendar.id), [PRIMARY, WORK, HOLIDAYS]);

  const meeting = result.events[3];
  assert.deepEqual(meeting, {
    id: "bütce1",
    calendarId: PRIMARY,
    title: "Bütçe toplantısı",
    start: { date: "2026-11-12", time: "10:00", iso: "2026-11-12T10:00:00+03:00" },
    end: { date: "2026-11-12", time: "11:00", iso: "2026-11-12T11:00:00+03:00" },
    allDay: false,
    location: "Ofis",
    notes: "Gündem\nBağlantı: katıl",
    recurring: true,
    recurringEventId: "seri1",
    busy: true,
    myResponse: "accepted",
    otherAttendeeCount: 1,
    isOrganizer: true,
    canEdit: true,
    createdByLumiMate: true,
    etag: '"etag-bütce1"',
    htmlLink: "https://www.google.com/calendar/event?eid=bütce1",
  });
  const birthday = result.events[0];
  assert.equal(birthday.allDay, true);
  assert.equal(birthday.busy, false);
  assert.deepEqual(birthday.end, { date: "2026-11-12", time: null, iso: "2026-11-12" });
  assert.equal(result.events[1].canEdit, false);

  const serialized = JSON.stringify(result.events);
  for (const leak of ["veli@example.com", "oda-1", "conferenceData", "secret", "iCalUID"]) {
    assert.ok(!serialized.includes(leak), `${leak} sızmamalı`);
  }
});

test("listEvents: istenen takvimler görünür olanlarla sınırlı; doğrulama hataları ağa çıkmadan döner", async () => {
  const google = fakeGoogle((call) => calendarListRoute(call) ?? (eventsRoute(call) ? eventsPage([rawEvent("a")]) : undefined));
  const { auth } = fakeAuth();
  const result = await listEvents(auth, { from: "2026-11-12", calendarIds: ["primary", HIDDEN, "yok@example.com"] }, options(google));
  assert.deepEqual(google.calls.filter((call) => eventsRoute(call)).map((call) => call.segments[1]), [PRIMARY]);
  assert.deepEqual(result.failedCalendars, [
    { calendarId: HIDDEN, code: "not_found" },
    { calendarId: "yok@example.com", code: "not_found" },
  ]);
  assert.equal(result.events.length, 1);

  const quiet = fakeGoogle(() => undefined);
  await rejectsWith(listEvents(auth, { from: "2026-11-01", to: "2026-12-02" }, options(quiet)), "invalid");
  await rejectsWith(listEvents(auth, { from: "2026-11-12", to: "2026-11-10" }, options(quiet)), "invalid");
  await rejectsWith(
    listEvents(auth, { from: "2026-11-12", calendarIds: Array.from({ length: 11 }, (_, i) => `c${i}@x`) }, options(quiet)),
    "invalid",
  );
  await rejectsWith(listEvents(auth, { from: "2026-11-12", calendarIds: [] }, options(quiet)), "invalid");
  assert.equal(quiet.calls.length, 0);
});

function dayEvents(prefix, count, firstDay = 1) {
  return Array.from({ length: count }, (_, index) => {
    const day = String(firstDay + (index % 28)).padStart(2, "0");
    const hour = String(8 + Math.floor(index / 28)).padStart(2, "0");
    return rawEvent(`${prefix}${index}`, { start: at(`2026-11-${day}`, `${hour}:00`), end: at(`2026-11-${day}`, `${hour}:30`) });
  });
}

test("listEvents: takvim başına en fazla 2 sayfa, sonuç 50 ile sınırlı ve sıralı", async () => {
  const google = fakeGoogle((call) => {
    const listed = calendarListRoute(call);
    if (listed) return listed;
    const calendarId = eventsRoute(call);
    if (calendarId === PRIMARY) {
      return call.query.pageToken === "n2" ? eventsPage(dayEvents("p2-", 30, 2)) : eventsPage(dayEvents("p1-", 30), { nextPageToken: "n2" });
    }
    if (calendarId === WORK) return eventsPage(dayEvents("w", 10, 3));
    if (calendarId === HOLIDAYS) return eventsPage([]);
    return undefined;
  });
  const { auth } = fakeAuth();
  const result = await listEvents(auth, { from: "2026-11-01", to: "2026-11-30" }, options(google));
  const primaryCalls = google.calls.filter((call) => eventsRoute(call) === PRIMARY);
  assert.equal(primaryCalls.length, 2);
  assert.equal(primaryCalls[1].query.pageToken, "n2");
  assert.equal(result.events.length, 50);
  assert.equal(result.totalFound, 70);
  assert.equal(result.truncated, true);
  const starts = result.events.map((event) => event.start.iso);
  assert.deepEqual(starts, [...starts].sort());

  // Sayfa tavanı: 2 sayfadan sonra hâlâ sayfa varsa toplam 50'nin altında olsa da truncated.
  const paged = fakeGoogle((call) => {
    const listed = calendarListRoute(call, [CALENDAR_ITEMS[1]]);
    if (listed) return listed;
    if (eventsRoute(call) !== PRIMARY) return undefined;
    const page = call.query.pageToken ?? "n1";
    return eventsPage(dayEvents(`${page}-`, 5), { nextPageToken: `${page}x` });
  });
  const pagedResult = await listEvents(auth, { from: "2026-11-01", to: "2026-11-30" }, options(paged));
  assert.equal(paged.calls.filter((call) => eventsRoute(call)).length, 2);
  assert.equal(pagedResult.events.length, 10);
  assert.equal(pagedResult.truncated, true);
});

test("listEvents: bir takvimin hatası diğerlerini durdurmaz; hepsi başarısızsa hata", async () => {
  const sleeps = [];
  const google = fakeGoogle((call) => {
    const listed = calendarListRoute(call);
    if (listed) return listed;
    const calendarId = eventsRoute(call);
    if (calendarId === PRIMARY) return eventsPage([rawEvent("a")]);
    if (calendarId === WORK) return googleError(503, "backendError");
    if (calendarId === HOLIDAYS) return googleError(403, "requiredAccessLevel");
    return undefined;
  });
  const { auth } = fakeAuth();
  const result = await listEvents(auth, { from: "2026-11-12" }, options(google, sleeps));
  assert.deepEqual(result.events.map((event) => event.id), ["a"]);
  assert.deepEqual(result.failedCalendars, [
    { calendarId: WORK, name: "İş", code: "unavailable" },
    { calendarId: HOLIDAYS, name: "Türkiye'deki Tatiller", code: "forbidden" },
  ]);
  // 5xx okuma isteğinde bir kez tekrar; 403 izin hatası tekrar edilmez.
  assert.equal(google.calls.filter((call) => eventsRoute(call) === WORK).length, 2);
  assert.equal(google.calls.filter((call) => eventsRoute(call) === HOLIDAYS).length, 1);
  assert.deepEqual(sleeps, [300]);

  const down = fakeGoogle((call) => calendarListRoute(call) ?? googleError(500, "backendError"));
  await rejectsWith(listEvents(auth, { from: "2026-11-12", calendarIds: ["primary"] }, options(down)), "unavailable", { status: 500 });
});

test("401: bir kez yenile ve tekrarla; ikinci 401 reauth; paralel isteklerde tek yenileme", async () => {
  const once = fakeGoogle((call) =>
    call.headers.Authorization === "Bearer token-1" ? googleError(401, "authError") : json(200, { items: [CALENDAR_ITEMS[1]] }),
  );
  const first = fakeAuth();
  const calendars = await listCalendars(first.auth, options(once));
  assert.equal(calendars.length, 1);
  assert.equal(first.state.refreshes, 1);
  assert.deepEqual(once.calls.map((call) => call.headers.Authorization), ["Bearer token-1", "Bearer token-2"]);

  const always = fakeGoogle(() => googleError(401, "authError"));
  const second = fakeAuth();
  await rejectsWith(listCalendars(second.auth, options(always)), "reauth", { status: 401 });
  assert.equal(second.state.refreshes, 1);
  assert.equal(always.calls.length, 2);

  const parallel = fakeGoogle((call) => {
    const listed = calendarListRoute(call);
    if (listed) return listed;
    if (!eventsRoute(call)) return undefined;
    return call.headers.Authorization === "Bearer token-1" ? googleError(401, "authError") : eventsPage([rawEvent(`e-${call.segments[1]}`)]);
  });
  const third = fakeAuth();
  const result = await listEvents(third.auth, { from: "2026-11-12" }, options(parallel));
  assert.equal(third.state.refreshes, 1);
  assert.equal(third.state.gets, 1);
  assert.equal(result.events.length, 3);
  assert.deepEqual(result.failedCalendars, []);

  // Bir takvimde kimlik sorunu kalırsa kısmi sonuç değil reauth.
  const partial = fakeGoogle((call) => {
    const listed = calendarListRoute(call);
    if (listed) return listed;
    if (eventsRoute(call) === WORK) return googleError(401, "authError");
    return eventsRoute(call) ? eventsPage([]) : undefined;
  });
  await rejectsWith(listEvents(fakeAuth().auth, { from: "2026-11-12" }, options(partial)), "reauth");
});

test("kimlik sağlayıcı hataları: GoogleCalendarError aynen, diğerleri unavailable; boş belirteç reauth", async () => {
  const google = fakeGoogle(() => json(200, { items: [] }));
  const reauthAuth = {
    getAccessToken: async () => {
      throw new GoogleCalendarError("reauth");
    },
    refreshAccessToken: async () => "x",
  };
  await rejectsWith(listCalendars(reauthAuth, options(google)), "reauth");
  const brokenAuth = {
    getAccessToken: async () => {
      throw new Error("ağ yok");
    },
    refreshAccessToken: async () => "x",
  };
  await rejectsWith(listCalendars(brokenAuth, options(google)), "unavailable");
  await rejectsWith(listCalendars({ getAccessToken: async () => "", refreshAccessToken: async () => "" }, options(google)), "reauth");
  await rejectsWith(listCalendars(null, options(google)), "reauth");
  assert.equal(google.calls.length, 0);
});

test("hız sınırı: 403 rateLimitExceeded ve 429 bir kez beklenip tekrarlanır (Retry-After en fazla 2 sn)", async () => {
  const sleeps = [];
  let attempt = 0;
  const recovering = fakeGoogle(() => {
    attempt += 1;
    return attempt === 1
      ? googleError(403, "rateLimitExceeded", { headers: { "retry-after": "5" } })
      : json(200, { items: [CALENDAR_ITEMS[1]] });
  });
  const { auth } = fakeAuth();
  assert.equal((await listCalendars(auth, options(recovering, sleeps))).length, 1);
  assert.deepEqual(sleeps, [2000]);

  for (const response of [
    () => googleError(429, "rateLimitExceeded"),
    () => googleError(403, "userRateLimitExceeded", { headers: { "retry-after": "1" } }),
  ]) {
    const waits = [];
    const limited = fakeGoogle(response);
    await rejectsWith(listCalendars(auth, options(limited, waits)), "rate_limited");
    assert.equal(limited.calls.length, 2);
    assert.equal(waits.length, 1);
    assert.ok(waits[0] <= 2000);
  }
});

test("403 ayrımı: kapsam yetersiz → reauth, kota → rate_limited, diğer izin → forbidden (tekrarsız)", async () => {
  const { auth } = fakeAuth();
  const cases = [
    [googleError(403, "insufficientPermissions", { message: "Insufficient Permission" }), "reauth"],
    [
      googleError(403, "forbidden", {
        message: "Request had insufficient authentication scopes.",
        statusText: "PERMISSION_DENIED",
        details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }],
      }),
      "reauth",
    ],
    [googleError(403, "quotaExceeded"), "rate_limited"],
    [googleError(403, "requiredAccessLevel", { message: "You need to have writer access to this calendar." }), "forbidden"],
    [googleError(403, "forbiddenForNonOrganizer"), "forbidden"],
    [googleError(400, "invalid"), "invalid"],
    [googleError(404, "notFound"), "not_found"],
  ];
  for (const [response, code] of cases) {
    const sleeps = [];
    const google = fakeGoogle(() => response.clone());
    await rejectsWith(listCalendars(auth, options(google, sleeps)), code);
    assert.equal(google.calls.length, 1, code);
    assert.deepEqual(sleeps, [], code);
  }
});

test("zaman aşımı ve ağ hatası: zaman aşımı tekrar edilmez; okumada ağ hatası bir kez tekrar edilir", async () => {
  const { auth } = fakeAuth();
  let calls = 0;
  const hanging = {
    fetch: (_url, init) =>
      new Promise((_, reject) => {
        calls += 1;
        init.signal.addEventListener("abort", () => reject(init.signal.reason));
      }),
    timeoutMs: 30,
    sleep: async () => {},
  };
  await assert.rejects(listCalendars(auth, hanging), (error) => {
    assert.ok(error instanceof GoogleCalendarError);
    assert.equal(error.code, "unavailable");
    assert.match(error.message, /zamanında/);
    return true;
  });
  assert.equal(calls, 1);

  let networkCalls = 0;
  const flaky = {
    fetch: async () => {
      networkCalls += 1;
      if (networkCalls === 1) throw new TypeError("fetch failed");
      return json(200, { items: [CALENDAR_ITEMS[1]] });
    },
    sleep: async () => {},
  };
  assert.equal((await listCalendars(auth, flaky)).length, 1);
  assert.equal(networkCalls, 2);

  const controller = new AbortController();
  controller.abort(new Error("istemci ayrıldı"));
  await assert.rejects(listCalendars(auth, { fetch: async () => json(200, { items: [] }), signal: controller.signal }), /istemci ayrıldı/);
});

// ---------------------------------------------------------------------------------------------------------------
// Tek etkinlik

function singleEventServer(raw, { calendars = CALENDAR_ITEMS, eventStatus = 200, extra } = {}) {
  return fakeGoogle((call) => {
    const listed = calendarListRoute(call, calendars);
    if (listed) return listed;
    if (call.method === "GET" && call.segments[2] === "events" && call.segments.length === 4) {
      assert.equal(call.query.timeZone, "Europe/Istanbul");
      return eventStatus === 200 ? json(200, raw) : googleError(eventStatus, eventStatus === 410 ? "deleted" : "notFound");
    }
    return extra ? extra(call) : undefined;
  });
}

test("getEvent: yetki (takvim rolü, düzenleyici, guestsCanModify, kilit), yanıt durumu ve meşguliyet", async () => {
  const { auth } = fakeAuth();
  const attendeeCopy = {
    organizer: { email: "veli@example.com" },
    attendees: [
      { email: "veli@example.com", organizer: true, responseStatus: "accepted" },
      { email: PRIMARY, self: true, responseStatus: "declined" },
      { email: "ayse@example.com", responseStatus: "tentative" },
    ],
  };
  const cases = [
    ["sahibi ve düzenleyici", PRIMARY, {}, { canEdit: true, isOrganizer: true, busy: true }],
    ["salt okunur takvim", HOLIDAYS, {}, { canEdit: false, isOrganizer: true }],
    ["davetli kopyası", PRIMARY, attendeeCopy, { canEdit: false, isOrganizer: false, busy: false, myResponse: "declined", otherAttendeeCount: 2 }],
    ["davetli + guestsCanModify", PRIMARY, { ...attendeeCopy, guestsCanModify: true }, { canEdit: true, isOrganizer: false }],
    ["kilitli", PRIMARY, { locked: true }, { canEdit: false }],
    ["şeffaf", PRIMARY, { transparency: "transparent" }, { busy: false }],
    ["çalışma yeri", PRIMARY, { eventType: "workingLocation" }, { busy: false }],
  ];
  for (const [label, calendarId, fields, expected] of cases) {
    const google = singleEventServer(rawEvent("tek", fields));
    const event = await getEvent(auth, { calendarId, eventId: "tek" }, options(google));
    for (const [key, value] of Object.entries(expected)) assert.equal(event[key], value, `${label}: ${key}`);
    assert.ok(!JSON.stringify(event).includes("veli@example.com"), label);
    assert.deepEqual(google.unexpected, [], label);
  }

  // Takvim girdisi okunamazsa yetki etkinlik düzeyinden hesaplanır (Google yine denetler).
  const unknownCalendar = singleEventServer(rawEvent("tek"), { calendars: [] });
  assert.equal((await getEvent(auth, { calendarId: "baska@x", eventId: "tek" }, options(unknownCalendar))).canEdit, true);
});

test("getEvent: görünmeyen takvim, iptal edilmiş etkinlik ve 404 → not_found", async () => {
  const { auth } = fakeAuth();
  await rejectsWith(getEvent(auth, { calendarId: HIDDEN, eventId: "tek" }, options(singleEventServer(rawEvent("tek")))), "not_found");
  await rejectsWith(
    getEvent(auth, { calendarId: PRIMARY, eventId: "tek" }, options(singleEventServer(rawEvent("tek", { status: "cancelled" })))),
    "not_found",
  );
  await rejectsWith(
    getEvent(auth, { calendarId: PRIMARY, eventId: "tek" }, options(singleEventServer(null, { eventStatus: 404 }))),
    "not_found",
    { status: 404 },
  );
  await rejectsWith(getEvent(auth, { calendarId: "", eventId: "tek" }, options(singleEventServer(null))), "invalid");
});

// ---------------------------------------------------------------------------------------------------------------
// Oluşturma

function insertServer(respond) {
  const created = [];
  const google = fakeGoogle((call) => {
    const listed = calendarListRoute(call);
    if (listed) return listed;
    if (call.method === "POST" && call.segments[2] === "events") {
      const response = respond(call);
      if (response) return response;
      const event = rawEvent(call.body.id ?? "sunucu1", { ...call.body });
      created.push(event);
      return json(200, event);
    }
    if (call.method === "GET" && call.segments[2] === "events" && call.segments.length === 4) {
      const found = created.find((event) => event.id === call.segments[3]);
      return found ? json(200, found) : googleError(404, "notFound");
    }
    return undefined;
  });
  return { google, created };
}

test("insertEvent: sendUpdates=none, istemci kimliği, LumiMate işareti, RRULE; davetli yok", async () => {
  const { auth } = fakeAuth();
  const clientEventId = clientEventIdFromUuid("123E4567-e89b-12d3-a456-426614174000");
  assert.equal(clientEventId, "123e4567e89b12d3a456426614174000");
  const { google } = insertServer(() => undefined);
  const result = await insertEvent(
    auth,
    {
      calendarId: PRIMARY,
      clientEventId,
      event: {
        title: "  Spor\u0000 salonu ",
        timing: { allDay: false, date: "2026-11-16", startTime: "18:00", endTime: "19:30" },
        location: "Moda",
        notes: "Su şişesi\nhavlu",
        recurrence: { frequency: "weekly", weekdays: [1, 3], until: "2026-12-30" },
      },
    },
    options(google),
  );
  const post = google.calls[0];
  assert.equal(post.method, "POST");
  assert.equal(post.route, `calendars/${PRIMARY}/events`);
  assert.deepEqual(post.query, { sendUpdates: "none" });
  assert.equal(post.headers["Content-Type"], "application/json");
  assert.deepEqual(post.body, {
    summary: "Spor salonu",
    start: { dateTime: "2026-11-16T18:00:00", timeZone: "Europe/Istanbul" },
    end: { dateTime: "2026-11-16T19:30:00", timeZone: "Europe/Istanbul" },
    extendedProperties: { private: { lumimate: "1" } },
    id: clientEventId,
    location: "Moda",
    description: "Su şişesi\nhavlu",
    recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261230T205959Z"],
  });
  assert.equal("attendees" in post.body, false);
  assert.equal(result.alreadyExisted, false);
  assert.equal(result.event.id, clientEventId);
  assert.equal(result.event.createdByLumiMate, true);
  assert.equal(result.event.recurring, true);
  assert.equal(result.event.canEdit, true);

  const allDay = insertServer(() => undefined);
  const allDayResult = await insertEvent(
    auth,
    { event: { title: "Tatil", timing: { allDay: true, date: "2026-12-31", endDate: "2027-01-02" } } },
    options(allDay.google),
  );
  assert.equal(allDay.google.calls[0].route, "calendars/primary/events");
  assert.deepEqual(allDay.google.calls[0].body.start, { date: "2026-12-31" });
  assert.deepEqual(allDay.google.calls[0].body.end, { date: "2027-01-03" });
  assert.deepEqual(allDayResult.event.end, { date: "2027-01-02", time: null, iso: "2027-01-02" });
});

test("insertEvent: 409 başarı sayılır (mevcut LumiMate etkinliği döner); yabancı ya da silinmiş kimlik conflict", async () => {
  const { auth } = fakeAuth();
  const clientEventId = "abcdef0123456789abcdef0123456789";
  const input = {
    calendarId: PRIMARY,
    clientEventId,
    event: { title: "Diş hekimi", timing: { allDay: false, date: "2026-11-20", startTime: "14:00", endTime: "15:00" } },
  };

  const first = insertServer(() => undefined);
  await insertEvent(auth, input, options(first.google));
  const again = await insertEvent(auth, input, options(insertServerWith(first.created)));
  assert.equal(again.alreadyExisted, true);
  assert.equal(again.event.id, clientEventId);

  const foreign = rawEvent(clientEventId, { summary: "Başka" });
  await rejectsWith(insertEvent(auth, input, options(insertServerWith([foreign]))), "conflict");
  const deleted = rawEvent(clientEventId, { status: "cancelled", extendedProperties: { private: { lumimate: "1" } } });
  await rejectsWith(insertEvent(auth, input, options(insertServerWith([deleted]))), "conflict");

  function insertServerWith(existing) {
    return fakeGoogle((call) => {
      const listed = calendarListRoute(call);
      if (listed) return listed;
      if (call.method === "POST") return googleError(409, "duplicate", { message: "The requested identifier already exists." });
      if (call.method === "GET" && call.segments[3] === clientEventId) {
        const found = existing.find((event) => event.id === clientEventId);
        return found ? json(200, found) : googleError(404, "notFound");
      }
      return undefined;
    });
  }
});

test("insertEvent: 5xx'te istemci kimliği yoksa tekrar yok; varsa bir kez tekrar ve 409 → mevcut kayıt", async () => {
  const { auth } = fakeAuth();
  const event = { title: "Toplantı", timing: { allDay: false, date: "2026-11-20", startTime: "10:00", endTime: "11:00" } };

  const noId = insertServer(() => googleError(503, "backendError"));
  await rejectsWith(insertEvent(auth, { event }, options(noId.google)), "unavailable", { status: 503 });
  assert.equal(noId.google.calls.filter((call) => call.method === "POST").length, 1);

  let posts = 0;
  const clientEventId = "0123456789abcdefghijklmnopqrstuv";
  const withId = insertServer((call) => {
    posts += 1;
    if (posts === 1) {
      // Google kaydı oluşturdu ama yanıt 5xx döndü: ikinci deneme 409 alır.
      withId.created.push(rawEvent(clientEventId, { ...call.body }));
      return googleError(503, "backendError");
    }
    return googleError(409, "duplicate");
  });
  const result = await insertEvent(auth, { event, clientEventId }, options(withId.google));
  assert.equal(posts, 2);
  assert.equal(result.alreadyExisted, true);
  assert.equal(result.event.title, "Toplantı");
});

test("insertEvent: geçersiz girdi ağa çıkmadan reddedilir", async () => {
  const { auth } = fakeAuth();
  const google = fakeGoogle(() => undefined);
  const timing = { allDay: false, date: "2026-11-20", startTime: "10:00", endTime: "11:00" };
  for (const input of [
    { clientEventId: "ABCDEF12345", event: { title: "x", timing } },
    { clientEventId: "abcw1234", event: { title: "x", timing } },
    { clientEventId: "abc", event: { title: "x", timing } },
    { event: { title: "x", timing, recurrence: "RRULE:FREQ=SECONDLY" } },
    { event: { title: "x".repeat(201), timing } },
    { event: { title: "   ", timing } },
    { event: { title: "x", timing: { ...timing, endTime: "09:00" } } },
    { event: { title: "x", timing, notes: "n".repeat(2001) } },
  ]) {
    await rejectsWith(insertEvent(auth, input, options(google)), "invalid");
  }
  assert.equal(google.calls.length, 0);
  assert.throws(() => clientEventIdFromUuid("not-a-uuid!"), GoogleCalendarError);
});

// ---------------------------------------------------------------------------------------------------------------
// Değiştirme ve silme

function writeServer(raw, { calendars = CALENDAR_ITEMS, onWrite } = {}) {
  return fakeGoogle((call) => {
    const listed = calendarListRoute(call, calendars);
    if (listed) return listed;
    if (call.segments[2] !== "events" || call.segments.length !== 4) return undefined;
    if (call.method === "GET") return raw ? json(200, raw) : googleError(404, "notFound");
    return onWrite ? onWrite(call) : undefined;
  });
}

const MEETING = rawEvent("toplanti1", {
  summary: "Planlama",
  description: "<b>Gündem</b> https://docs.example.com/x",
  attendees: [
    { email: PRIMARY, self: true, organizer: true, responseStatus: "accepted" },
    { email: "veli@example.com", responseStatus: "accepted" },
    { email: "ayse@example.com", responseStatus: "needsAction" },
  ],
});

test("patchEvent: If-Match + sendUpdates=none; tüm güne geçişte karşı alanlar null; katılımcı bilgisi döner", async () => {
  const { auth } = fakeAuth();
  const google = writeServer(MEETING, {
    onWrite: (call) =>
      call.method === "PATCH"
        ? json(200, { ...MEETING, ...call.body, start: { date: "2026-11-13" }, end: { date: "2026-11-14" }, etag: '"etag-2"' })
        : undefined,
  });
  const result = await patchEvent(
    auth,
    {
      calendarId: PRIMARY,
      eventId: "toplanti1",
      etag: MEETING.etag,
      changes: { title: "Planlama (ertelendi)", timing: { allDay: true, date: "2026-11-13" } },
    },
    options(google),
  );
  const patch = google.calls.find((call) => call.method === "PATCH");
  assert.equal(patch.route, `calendars/${PRIMARY}/events/toplanti1`);
  assert.deepEqual(patch.query, { sendUpdates: "none" });
  assert.equal(patch.headers["If-Match"], '"etag-toplanti1"');
  assert.deepEqual(patch.body, {
    summary: "Planlama (ertelendi)",
    start: { date: "2026-11-13", dateTime: null, timeZone: null },
    end: { date: "2026-11-14", dateTime: null, timeZone: null },
  });
  assert.equal(result.previous.title, "Planlama");
  assert.equal(result.event.title, "Planlama (ertelendi)");
  assert.equal(result.event.allDay, true);
  assert.equal(result.event.etag, '"etag-2"');
  assert.equal(result.event.otherAttendeeCount, 2);
  assert.equal(result.event.isOrganizer, true);
  assert.equal(google.calls.filter((call) => call.method === "PATCH").length, 1);

  // Saatliye geçişte tarih alanı silinir; appendNotes mevcut HTML açıklamayı korur.
  const second = writeServer(MEETING, { onWrite: (call) => json(200, { ...MEETING, ...call.body }) });
  await patchEvent(
    auth,
    {
      calendarId: PRIMARY,
      eventId: "toplanti1",
      etag: MEETING.etag,
      changes: { timing: { allDay: false, date: "2026-11-12", startTime: "15:00", endTime: "16:00" }, appendNotes: "Sunumu getir" },
    },
    options(second),
  );
  const body = second.calls.find((call) => call.method === "PATCH").body;
  assert.deepEqual(body.start, { dateTime: "2026-11-12T15:00:00", timeZone: "Europe/Istanbul", date: null });
  assert.equal(body.description, "<b>Gündem</b> https://docs.example.com/x\n\nSunumu getir");
});

test("patchEvent: sürüm farkı, yetkisizlik ve seri ana kaydı yazmadan reddedilir; 412 conflict; 5xx tekrar edilmez", async () => {
  const { auth } = fakeAuth();
  const base = { calendarId: PRIMARY, eventId: "toplanti1", etag: MEETING.etag, changes: { title: "Yeni" } };

  const stale = writeServer(MEETING);
  await rejectsWith(patchEvent(auth, { ...base, etag: '"eski"' }, options(stale)), "conflict");
  const notMine = writeServer(rawEvent("toplanti1", { organizer: { email: "veli@example.com" } }));
  await rejectsWith(patchEvent(auth, base, options(notMine)), "forbidden");
  const readOnly = writeServer(MEETING);
  await rejectsWith(patchEvent(auth, { ...base, calendarId: HOLIDAYS }, options(readOnly)), "forbidden");
  const series = writeServer(rawEvent("toplanti1", { recurrence: ["RRULE:FREQ=DAILY"] }));
  await rejectsWith(patchEvent(auth, base, options(series)), "invalid");
  const gone = writeServer(null);
  await rejectsWith(patchEvent(auth, base, options(gone)), "not_found");
  for (const server of [stale, notMine, readOnly, series, gone]) {
    assert.equal(server.calls.filter((call) => call.method === "PATCH").length, 0);
  }

  const changed = writeServer(MEETING, { onWrite: () => googleError(412, "conditionNotMet", { message: "Precondition Failed" }) });
  await rejectsWith(patchEvent(auth, base, options(changed)), "conflict", { status: 412 });

  const sleeps = [];
  const failing = writeServer(MEETING, { onWrite: () => googleError(503, "backendError") });
  await rejectsWith(patchEvent(auth, base, options(failing, sleeps)), "unavailable");
  assert.equal(failing.calls.filter((call) => call.method === "PATCH").length, 1);
  assert.deepEqual(sleeps, []);

  const quiet = fakeGoogle(() => undefined);
  for (const changes of [{}, { color: "red" }, { notes: "a", appendNotes: "b" }, { title: "" }, null]) {
    await rejectsWith(patchEvent(auth, { ...base, changes }, options(quiet)), "invalid");
  }
  await rejectsWith(patchEvent(auth, { ...base, etag: "" }, options(quiet)), "invalid");
  assert.equal(quiet.calls.length, 0);
});

test("deleteEvent: If-Match + sendUpdates=none; başka katılımcılı etkinlik silinir; zaten silinmiş başarı", async () => {
  const { auth } = fakeAuth();
  const base = { calendarId: PRIMARY, eventId: "toplanti1", etag: MEETING.etag };

  const ok = writeServer(MEETING, { onWrite: (call) => (call.method === "DELETE" ? json(204) : undefined) });
  const result = await deleteEvent(auth, base, options(ok));
  const del = ok.calls.find((call) => call.method === "DELETE");
  assert.equal(del.route, `calendars/${PRIMARY}/events/toplanti1`);
  assert.deepEqual(del.query, { sendUpdates: "none" });
  assert.equal(del.headers["If-Match"], '"etag-toplanti1"');
  assert.equal(del.body, undefined);
  assert.equal(result.alreadyDeleted, false);
  assert.equal(result.event.otherAttendeeCount, 2);

  const missing = writeServer(null);
  assert.deepEqual(await deleteEvent(auth, base, options(missing)), { alreadyDeleted: true, event: null });
  const gone = fakeGoogle((call) => calendarListRoute(call) ?? (call.method === "GET" ? googleError(410, "deleted") : undefined));
  assert.deepEqual(await deleteEvent(auth, base, options(gone)), { alreadyDeleted: true, event: null });
  const cancelled = writeServer({ ...MEETING, status: "cancelled" });
  assert.deepEqual(await deleteEvent(auth, base, options(cancelled)), { alreadyDeleted: true, event: null });
  for (const server of [missing, gone, cancelled]) assert.equal(server.calls.filter((call) => call.method === "DELETE").length, 0);

  const raced = writeServer(MEETING, { onWrite: () => googleError(410, "deleted") });
  const racedResult = await deleteEvent(auth, base, options(raced));
  assert.equal(racedResult.alreadyDeleted, true);
  assert.equal(racedResult.event.id, "toplanti1");

  await rejectsWith(deleteEvent(auth, base, options(writeServer(MEETING, { onWrite: () => googleError(412, "conditionNotMet") }))), "conflict");
  await rejectsWith(deleteEvent(auth, { ...base, etag: '"eski"' }, options(writeServer(MEETING))), "conflict");
  await rejectsWith(deleteEvent(auth, { ...base, calendarId: HOLIDAYS }, options(writeServer(MEETING))), "forbidden");
  await rejectsWith(
    deleteEvent(auth, base, options(writeServer(rawEvent("toplanti1", { recurrence: ["RRULE:FREQ=WEEKLY"] })))),
    "invalid",
  );
});

test("findFreeSlots: 50 tavanı olmadan bütün etkinlikler okunur; okunamayan takvim complete=false", async () => {
  const { auth } = fakeAuth();
  // 09:00-18:00 arasında 08:00'den başlayan 60 yarım saatlik etkinlik (50 tavanı aşılır), 15:00 sonrası boş.
  const busy = Array.from({ length: 60 }, (_, index) => {
    const minutes = 8 * 60 + index * 7;
    const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
    const mm = String(minutes % 60).padStart(2, "0");
    const endMinutes = minutes + 30;
    return rawEvent(`m${index}`, {
      start: at("2026-11-12", `${hh}:${mm}`),
      end: at("2026-11-12", `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(endMinutes % 60).padStart(2, "0")}`),
    });
  });
  const google = fakeGoogle((call) => {
    const listed = calendarListRoute(call, [CALENDAR_ITEMS[1]]);
    if (listed) return listed;
    return eventsRoute(call) ? eventsPage(busy) : undefined;
  });
  const result = await findFreeSlots(
    auth,
    { from: "2026-11-12", durationMinutes: 60, now: new Date(Date.UTC(2026, 10, 1)) },
    options(google),
  );
  const eventsCall = google.calls.find((call) => eventsRoute(call));
  assert.equal(eventsCall.query.maxResults, "250");
  // Son etkinlik 08:00 + 59×7 dk = 14:53'te başlar, 15:23'te biter.
  assert.deepEqual(
    result.slots.map((slot) => `${slot.start}-${slot.end}`),
    ["15:23-18:00"],
  );
  assert.equal(result.complete, true);

  const partial = fakeGoogle((call) => {
    const listed = calendarListRoute(call);
    if (listed) return listed;
    if (eventsRoute(call) === WORK) return googleError(403, "requiredAccessLevel");
    return eventsRoute(call) ? eventsPage([]) : undefined;
  });
  const partialResult = await findFreeSlots(
    auth,
    { from: "2026-11-12", durationMinutes: 60, now: new Date(Date.UTC(2026, 10, 1)) },
    options(partial),
  );
  assert.equal(partialResult.complete, false);
  assert.deepEqual(partialResult.failedCalendars.map((failed) => failed.code), ["forbidden"]);
  assert.deepEqual(partialResult.slots.map((slot) => `${slot.start}-${slot.end}`), ["09:00-18:00"]);

  const quiet = fakeGoogle(() => undefined);
  await rejectsWith(findFreeSlots(auth, { from: "2026-11-12", durationMinutes: 5 }, options(quiet)), "invalid");
  assert.equal(quiet.calls.length, 0);
});
