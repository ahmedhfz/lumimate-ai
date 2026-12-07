import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Plan ve Bugün'ün ekran okuması (`listDisplayEvents`): istekler sahte fetch'e gider (gerçek Google'a gidilmez).
// Dar alanlar (fields, maxAttendees), varsayılan birincil takvim, iptal/ret/çalışma yeri süzgeci, saat dilimi ve gün
// sınırları, tekilleştirme, kısmi hata ve kimlik hatası.
registerRouteHooks();

const { DISPLAY_EVENT_FIELDS, listAccountsDisplayEvents, listDisplayEvents, MAX_DISPLAY_EVENTS } = await import(
  "../../lib/integrations/google-calendar/client.ts"
);
const { GoogleCalendarError } = await import("../../lib/integrations/google-calendar/errors.ts");

const API = "https://www.googleapis.com/calendar/v3/";
const PRIMARY = "ali@example.com";
const WORK = "is@group.calendar.google.com";
const FAMILY = "aile@group.calendar.google.com";

const CALENDAR_ITEMS = [
  { id: WORK, summary: "İş", accessRole: "writer", selected: true },
  { id: PRIMARY, summary: PRIMARY, summaryOverride: "Kişisel", primary: true, accessRole: "owner", selected: true },
  { id: FAMILY, summary: "Aile", accessRole: "reader", selected: false },
];

function json(status, body) {
  return new Response(JSON.stringify(body ?? {}), { status, headers: { "content-type": "application/json" } });
}

function googleError(status, reason) {
  return json(status, { error: { code: status, message: reason, errors: [{ reason, message: reason }] } });
}

function fakeGoogle(handler) {
  const calls = [];
  const fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    assert.ok(url.href.startsWith(API), `Google Calendar API dışı istek: ${url.href}`);
    const segments = url.pathname.slice("/calendar/v3/".length).split("/").map(decodeURIComponent);
    const call = { method: init.method ?? "GET", route: segments.join("/"), segments, query: Object.fromEntries(url.searchParams) };
    calls.push(call);
    if (call.route === "users/me/calendarList") return json(200, { items: CALENDAR_ITEMS });
    const response = await handler(call);
    return response ?? json(418, {});
  };
  return { fetch, calls };
}

const auth = { getAccessToken: async () => "token-1", refreshAccessToken: async () => "token-2" };
const opts = (google) => ({ fetch: google.fetch, sleep: async () => {} });

const at = (date, time, offset = "+03:00") => ({ dateTime: `${date}T${time}:00${offset}` });

function raw(id, fields = {}) {
  return {
    id,
    status: "confirmed",
    summary: `Etkinlik ${id}`,
    start: at("2026-11-17", "10:00"),
    end: at("2026-11-17", "11:00"),
    htmlLink: `https://www.google.com/calendar/event?eid=${id}`,
    ...fields,
  };
}

function eventsOf(call) {
  return call.segments[0] === "calendars" && call.segments[2] === "events" ? call.segments[1] : null;
}

test("varsayılan: yalnız birincil takvim; dar alanlar, maxAttendees=1, tekil örnekler, İstanbul saat dilimi", async () => {
  const google = fakeGoogle((call) => (eventsOf(call) === "primary" ? json(200, { items: [raw("a1")] }) : undefined));
  const result = await listDisplayEvents(auth, { from: "2026-11-01", to: "2026-12-12" }, opts(google));

  const eventCalls = google.calls.filter((call) => eventsOf(call));
  assert.equal(eventCalls.length, 1);
  const query = eventCalls[0].query;
  assert.equal(eventCalls[0].segments[1], "primary");
  assert.equal(query.fields, DISPLAY_EVENT_FIELDS);
  assert.doesNotMatch(query.fields, /description|attendees\(email|conferenceData|attachments|creator/);
  // Düzenleyiciden yalnız "bu takvim mi" bayrağı (kopya seçimi için); e-postası ve adı istenmez.
  assert.match(query.fields, /organizer\(self\)/);
  assert.doesNotMatch(query.fields.replace("organizer(self)", ""), /organizer/);
  for (const field of ["iCalUID", "originalStartTime", "guestsCanModify", "locked"]) assert.match(query.fields, new RegExp(field));
  assert.match(query.fields, /^accessRole,/);
  assert.equal(query.maxAttendees, "1");
  assert.equal(query.singleEvents, "true");
  assert.equal(query.orderBy, "startTime");
  assert.equal(query.timeZone, "Europe/Istanbul");
  assert.equal(query.timeMin, "2026-11-01T00:00:00+03:00");
  assert.equal(query.timeMax, "2026-12-13T00:00:00+03:00");
  assert.equal(query.maxResults, "250");

  assert.deepEqual(result.calendars, [{ id: PRIMARY, name: "Kişisel", primary: true }]);
  assert.deepEqual(result.events, [
    {
      id: "a1",
      calendarId: PRIMARY,
      title: "Etkinlik a1",
      allDay: false,
      start: { date: "2026-11-17", time: "10:00" },
      end: { date: "2026-11-17", time: "11:00" },
      recurring: false,
      link: "https://www.google.com/calendar/event?eid=a1",
    },
  ]);
  assert.equal(result.failedCalendarCount, 0);
  assert.equal(result.truncated, false);
});

test("süzgeç ve biçim: iptal, ret ve çalışma yeri düşer; belki/yanıtsız işaretlenir; tüm gün bitişi dahil; başka saat dilimi İstanbul'a", async () => {
  const google = fakeGoogle((call) =>
    eventsOf(call) === "primary"
      ? json(200, {
          items: [
            raw("iptal", { status: "cancelled" }),
            raw("ret", { attendees: [{ self: true, responseStatus: "declined" }] }),
            raw("ev", { eventType: "workingLocation", start: { date: "2026-11-17" }, end: { date: "2026-11-18" } }),
            raw("belki", { attendees: [{ self: true, responseStatus: "tentative" }] }),
            raw("yanitsiz", { attendees: [{ self: true, responseStatus: "needsAction" }] }),
            raw("kabul", { attendees: [{ self: true, responseStatus: "accepted" }] }),
            raw("tatil", { summary: "Tatil", start: { date: "2026-11-20" }, end: { date: "2026-11-23" } }),
            // Londra'da 21:30 = İstanbul'da 00:30 (ertesi gün).
            raw("londra", { start: at("2026-11-18", "21:30", "+00:00"), end: at("2026-11-18", "22:30", "+00:00") }),
            raw("gece", { start: at("2026-11-17", "23:00"), end: at("2026-11-18", "01:30") }),
            raw("tekrar", { recurringEventId: "seri" }),
            raw("html", { summary: "<b>Plan</b> &amp; gözden geçirme", location: "Ofis\u0000 2. kat", htmlLink: "https://evil.example/x" }),
            raw("bos", { summary: undefined }),
          ],
        })
      : undefined,
  );
  const { events } = await listDisplayEvents(auth, { from: "2026-11-16", to: "2026-11-30" }, opts(google));
  const byId = Object.fromEntries(events.map((event) => [event.id, event]));

  assert.deepEqual(Object.keys(byId).sort(), ["belki", "bos", "gece", "html", "kabul", "londra", "tatil", "tekrar", "yanitsiz"]);
  assert.equal(byId.belki.tentative, true);
  assert.equal(byId.yanitsiz.tentative, true);
  assert.equal(byId.kabul.tentative, undefined);
  assert.deepEqual([byId.tatil.allDay, byId.tatil.start, byId.tatil.end], [
    true,
    { date: "2026-11-20", time: null },
    { date: "2026-11-22", time: null },
  ]);
  assert.deepEqual([byId.londra.start, byId.londra.end], [
    { date: "2026-11-19", time: "00:30" },
    { date: "2026-11-19", time: "01:30" },
  ]);
  assert.deepEqual([byId.gece.start, byId.gece.end], [
    { date: "2026-11-17", time: "23:00" },
    { date: "2026-11-18", time: "01:30" },
  ]);
  assert.equal(byId.tekrar.recurring, true);
  // Başlık Google'da düz metindir: HTML yorumlanmaz, olduğu gibi kalır (arayüz metin olarak çizer).
  assert.equal(byId.html.title, "<b>Plan</b> &amp; gözden geçirme");
  assert.equal(byId.html.location.includes("\u0000"), false);
  assert.equal(byId.html.link, undefined, "Google dışı bağlantı taşınmaz");
  assert.equal(byId.bos.title, "");
  for (const event of events) {
    assert.deepEqual(
      Object.keys(event).filter((key) => !["id", "calendarId", "title", "allDay", "start", "end", "location", "link", "recurring", "tentative"].includes(key)),
      [],
      "ekran etkinliği yalnız dar alanları taşır",
    );
  }
});

test("seçili takvimler paralel okunur; aynı etkinlik bir kez; okunamayan takvim kısmi sonuç verir", async () => {
  const google = fakeGoogle((call) => {
    const id = eventsOf(call);
    if (id === WORK) return json(200, { items: [raw("ortak", { summary: "Ekip" }), raw("is1", { start: at("2026-11-17", "09:00") })] });
    if (id === FAMILY) return json(200, { items: [raw("ortak", { summary: "Ekip (kopya)" }), raw("aile1")] });
    if (id === "silinmis@group.calendar.google.com") return googleError(404, "notFound");
    return undefined;
  });
  const result = await listDisplayEvents(
    auth,
    { from: "2026-11-17", to: "2026-11-17", calendarIds: [WORK, FAMILY, "silinmis@group.calendar.google.com", WORK] },
    opts(google),
  );
  assert.equal(google.calls.filter((call) => eventsOf(call)).length, 3, "tekrarlanan kimlik bir kez okunur");
  // Başlangıca göre; aynı aralıkta başlığa göre ("Ekip" < "Etkinlik aile1"). Ortak etkinlik seçimdeki ilk takvimde.
  assert.deepEqual(result.events.map((event) => `${event.id}@${event.calendarId}`), [
    `is1@${WORK}`,
    `ortak@${WORK}`,
    `aile1@${FAMILY}`,
  ]);
  assert.equal(result.events.find((event) => event.id === "ortak").title, "Ekip");
  assert.deepEqual(result.calendars, [
    { id: WORK, name: "İş", primary: false },
    { id: FAMILY, name: "Aile", primary: false },
  ]);
  assert.equal(result.failedCalendarCount, 1);
});

test("boş seçim Google'a gitmez; geçersiz aralık ve fazla takvim reddedilir", async () => {
  const google = fakeGoogle(() => undefined);
  assert.deepEqual(await listDisplayEvents(auth, { from: "2026-11-17", to: "2026-11-17", calendarIds: [] }, opts(google)), {
    events: [],
    calendars: [],
    failedCalendarCount: 0,
    truncated: false,
  });
  assert.equal(google.calls.length, 0);

  await assert.rejects(listDisplayEvents(auth, { from: "2026-11-01", to: "2027-01-05" }, opts(google)), (error) => error.code === "invalid");
  await assert.rejects(listDisplayEvents(auth, { from: "2026-11-05", to: "2026-11-01" }, opts(google)), (error) => error.code === "invalid");
  const eleven = Array.from({ length: 11 }, (_, index) => `t${index}@group.calendar.google.com`);
  await assert.rejects(listDisplayEvents(auth, { from: "2026-11-01", calendarIds: eleven }, opts(google)), (error) => error.code === "invalid");
  assert.equal(google.calls.length, 0);
});

test("kimlik hatası ya da bütün takvimlerin hatası fırlatılır; sayfalar 4 ile sınırlı, fazlası truncated", async () => {
  const reauth = fakeGoogle((call) => (eventsOf(call) ? googleError(401, "authError") : undefined));
  await assert.rejects(listDisplayEvents(auth, { from: "2026-11-17" }, opts(reauth)), (error) => {
    assert.ok(error instanceof GoogleCalendarError);
    return error.code === "reauth";
  });

  const down = fakeGoogle((call) => (eventsOf(call) ? googleError(500, "backendError") : undefined));
  await assert.rejects(listDisplayEvents(auth, { from: "2026-11-17" }, opts(down)), (error) => error.code === "unavailable");

  let page = 0;
  const many = fakeGoogle((call) => {
    if (!eventsOf(call)) return undefined;
    page += 1;
    return json(200, { items: [raw(`p${page}`)], nextPageToken: `next-${page}` });
  });
  const result = await listDisplayEvents(auth, { from: "2026-11-17" }, opts(many));
  assert.equal(many.calls.filter((call) => eventsOf(call)).length, 4);
  assert.equal(result.events.length, 4);
  assert.equal(result.truncated, true);
  assert.equal(MAX_DISPLAY_EVENTS, 1500);
});

// ---------------------------------------------------------------------------------------------------------------
// Çok hesap (`listAccountsDisplayEvents`): her hesap kendi kimliğiyle; sahte Google hesabı belirteçten tanır.

const SHARED = "ortak@group.calendar.google.com";

/** byToken[token] = { calendars: [...], events: { [takvim]: { accessRole?, items } | (call) => Response } } */
function multiGoogle(byToken) {
  const calls = [];
  const fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    assert.ok(url.href.startsWith(API), `Google Calendar API dışı istek: ${url.href}`);
    const token = String(init.headers.Authorization).replace(/^Bearer /, "");
    const segments = url.pathname.slice("/calendar/v3/".length).split("/").map(decodeURIComponent);
    const call = { token, route: segments.join("/"), segments, query: Object.fromEntries(url.searchParams) };
    calls.push(call);
    const account = byToken[token];
    assert.ok(account, `bilinmeyen belirteç: ${token}`);
    if (call.route === "users/me/calendarList") return json(200, { items: account.calendars ?? [] });
    const spec = account.events?.[eventsOf(call)];
    if (typeof spec === "function") return spec(call);
    if (spec) return json(200, spec);
    return googleError(404, "notFound");
  };
  return { fetch, calls };
}

const authFor = (token) => ({ getAccessToken: async () => token, refreshAccessToken: async () => token });

function account(id, fields = {}) {
  return { accountId: id, email: `${id}@example.com`, isDefault: false, auth: authFor(`token-${id}`), calendarIds: null, ...fields };
}

const RANGE_17 = { from: "2026-11-17", to: "2026-11-18" };

test("çok hesap: hesaplar kendi kimlikleriyle paralel okunur; etkinlik ve takvim hesap taşır; seçimi boş hesap Google'a gitmez", async () => {
  const google = multiGoogle({
    "token-a": {
      calendars: [{ id: "a@example.com", summary: "a@example.com", primary: true, accessRole: "owner", selected: true }],
      events: { primary: { accessRole: "owner", items: [raw("a1")] } },
    },
    "token-b": {
      calendars: [{ id: SHARED, summary: "Ortak", accessRole: "reader", selected: true }],
      events: { [SHARED]: { accessRole: "reader", items: [raw("b1", { start: at("2026-11-17", "08:00") })] } },
    },
    "token-c": { calendars: [] },
  });
  const result = await listAccountsDisplayEvents(
    [account("a", { isDefault: true }), account("b", { calendarIds: [SHARED] }), account("c", { calendarIds: [] })],
    RANGE_17,
    opts(google),
  );
  assert.equal(google.calls.some((call) => call.token === "token-c"), false, "gizli hesap Google'a gitmez");
  assert.deepEqual(result.accounts, [
    { accountId: "a", hidden: false, error: null, failedCalendarCount: 0 },
    { accountId: "b", hidden: false, error: null, failedCalendarCount: 0 },
    { accountId: "c", hidden: true, error: null, failedCalendarCount: 0 },
  ]);
  assert.deepEqual(result.events.map((event) => [event.id, event.accountId, event.calendarId]), [
    ["b1", "b", SHARED],
    ["a1", "a", "a@example.com"],
  ]);
  assert.deepEqual(result.calendars, [
    { id: "a@example.com", name: "a@example.com", primary: true, accountId: "a", accountEmail: "a@example.com" },
    { id: SHARED, name: "Ortak", primary: false, accountId: "b", accountEmail: "b@example.com" },
  ]);
  assert.equal(result.truncated, false);
  const allowed = ["id", "accountId", "calendarId", "title", "allDay", "start", "end", "location", "link", "recurring", "tentative"];
  for (const event of result.events) {
    assert.deepEqual(Object.keys(event).filter((key) => !allowed.includes(key)), [], "ayıklama alanları (iCalUID, erişim) dışarı çıkmaz");
  }
});

test("çok hesap: paylaşılan takvim iki hesapta çakışmaz; aynı etkinlik bir kez (düzenleyebilen kopya, yoksa varsayılan hesabınki)", async () => {
  const invited = { organizer: {}, attendees: [{ self: true, responseStatus: "accepted" }] };
  const noon = { start: at("2026-11-17", "12:00"), end: at("2026-11-17", "13:00") };
  const google = multiGoogle({
    "token-a": {
      calendars: [
        { id: SHARED, summary: "Ortak (A)", accessRole: "writer", selected: true },
        { id: "a@example.com", summary: "a@example.com", primary: true, accessRole: "owner", selected: true },
      ],
      events: {
        // A düzenleyici: kopyası düzenlenebilir.
        primary: {
          accessRole: "owner",
          items: [
            raw("davetA", { iCalUID: "davet@google.com", summary: "Davet (A)", organizer: { self: true } }),
            raw("salt1", { iCalUID: "salt@google.com", summary: "Salt (A)", ...noon, ...invited }),
          ],
        },
        [SHARED]: { accessRole: "writer", items: [raw("ortak1", { iCalUID: "ortak1@google.com", start: at("2026-11-18", "09:00"), end: at("2026-11-18", "10:00") })] },
      },
    },
    "token-b": {
      calendars: [
        { id: SHARED, summary: "Ortak (B)", accessRole: "reader", selected: true },
        { id: "b@example.com", summary: "b@example.com", primary: true, accessRole: "owner", selected: true },
      ],
      events: {
        // B davetli: kopyası düzenlenemez (B varsayılan olsa da A'nınki kalır). "Salt" iki hesapta da düzenlenemez: B'ninki.
        primary: {
          accessRole: "owner",
          items: [
            raw("davetB", { iCalUID: "davet@google.com", summary: "Davet (B)", ...invited }),
            raw("salt2", { iCalUID: "salt@google.com", summary: "Salt (B)", ...noon, ...invited }),
          ],
        },
        [SHARED]: { accessRole: "reader", items: [raw("ortak1", { iCalUID: "ortak1@google.com", start: at("2026-11-18", "09:00"), end: at("2026-11-18", "10:00") })] },
      },
    },
  });
  const result = await listAccountsDisplayEvents(
    [account("a", { calendarIds: ["primary", SHARED] }), account("b", { isDefault: true, calendarIds: ["primary", SHARED] })],
    RANGE_17,
    opts(google),
  );
  assert.deepEqual(result.events.map((event) => [event.id, event.accountId, event.title]), [
    ["davetA", "a", "Davet (A)"],
    ["salt2", "b", "Salt (B)"],
    ["ortak1", "a", "Etkinlik ortak1"],
  ]);
  // Aynı takvim kimliği iki hesapta ayrı takvimdir (adlar hesabın listesinden).
  assert.deepEqual(
    result.calendars.filter((calendar) => calendar.id === SHARED).map((calendar) => [calendar.accountId, calendar.name]),
    [
      ["a", "Ortak (A)"],
      ["b", "Ortak (B)"],
    ],
  );

  // Varsayılan hesap ters olsa da düzenlenebilen kopya kazanır; eşitlikte varsayılan hesap.
  const swapped = await listAccountsDisplayEvents(
    [account("a", { isDefault: true, calendarIds: ["primary", SHARED] }), account("b", { calendarIds: ["primary", SHARED] })],
    RANGE_17,
    opts(google),
  );
  assert.deepEqual(swapped.events.map((event) => [event.id, event.accountId]), [
    ["davetA", "a"],
    ["salt1", "a"],
    ["ortak1", "a"],
  ]);
});

test("çok hesap: tekrarlayan serinin örnekleri (aynı iCalUID) ayrı kalır, iki hesaptaki aynı örnek bir kez; iCalUID yoksa kimlikle", async () => {
  const instance = (id, date) =>
    raw(id, {
      iCalUID: "seri@google.com",
      recurringEventId: "seri",
      start: at(date, "10:00"),
      end: at(date, "11:00"),
      originalStartTime: { dateTime: `${date}T10:00:00+03:00` },
    });
  const legacy = (id) => {
    const event = raw(id);
    delete event.iCalUID;
    return event;
  };
  const google = multiGoogle({
    "token-a": {
      events: { primary: { accessRole: "reader", items: [instance("seri_20261117", "2026-11-17"), instance("seri_20261118", "2026-11-18"), legacy("eski")] } },
    },
    "token-b": {
      // Aynı örnek başka ofsetle yazılmış olsa da aynı an: eşleşir.
      events: {
        primary: {
          accessRole: "reader",
          items: [{ ...instance("seri_20261117", "2026-11-17"), originalStartTime: { dateTime: "2026-11-17T07:00:00Z" } }, legacy("eski")],
        },
      },
    },
  });
  const result = await listAccountsDisplayEvents([account("a", { isDefault: true }), account("b")], RANGE_17, opts(google));
  assert.deepEqual(result.events.map((event) => [event.id, event.accountId]), [
    ["eski", "a"],
    ["seri_20261117", "a"],
    ["seri_20261118", "a"],
  ]);
});

test("çok hesap: bir hesabın kimlik ya da Google hatası yalnız o hesabın sonucudur; diğerleri gelir; aralık geçersizse fırlatır", async () => {
  const google = multiGoogle({
    "token-b": { events: { primary: () => googleError(500, "backendError") } },
    "token-c": { events: { primary: { accessRole: "owner", items: [raw("c1")] } } },
  });
  const reauthAuth = {
    getAccessToken: async () => {
      throw new GoogleCalendarError("reauth");
    },
    refreshAccessToken: async () => {
      throw new GoogleCalendarError("reauth");
    },
  };
  const result = await listAccountsDisplayEvents(
    [account("a", { auth: reauthAuth }), account("b"), account("c", { calendarIds: ["primary", "silinmis@group.calendar.google.com"] })],
    RANGE_17,
    opts(google),
  );
  assert.deepEqual(result.accounts, [
    { accountId: "a", hidden: false, error: "reauth", failedCalendarCount: 0 },
    { accountId: "b", hidden: false, error: "unavailable", failedCalendarCount: 0 },
    { accountId: "c", hidden: false, error: null, failedCalendarCount: 1 },
  ]);
  assert.deepEqual(result.events.map((event) => [event.id, event.accountId]), [["c1", "c"]]);
  assert.deepEqual(result.calendars.map((calendar) => calendar.accountId), ["c"]);

  await assert.rejects(
    listAccountsDisplayEvents([account("c")], { from: "2026-11-01", to: "2027-01-05" }, opts(google)),
    (error) => error.code === "invalid",
  );
  assert.deepEqual(await listAccountsDisplayEvents([], RANGE_17, opts(google)), { events: [], calendars: [], accounts: [], truncated: false });
});

test("çok hesap: toplam etkinlik tavanı (1500) bütün hesaplarda; fazlası truncated", async () => {
  const many = (prefix) =>
    Array.from({ length: 800 }, (_, index) => {
      const minute = String(index % 60).padStart(2, "0");
      const hour = String(8 + (Math.floor(index / 60) % 12)).padStart(2, "0");
      return raw(`${prefix}${index}`, { start: at("2026-11-17", `${hour}:${minute}`), end: at("2026-11-17", "21:00") });
    });
  const google = multiGoogle({
    "token-a": { events: { primary: { accessRole: "owner", items: many("a") } } },
    "token-b": { events: { primary: { accessRole: "owner", items: many("b") } } },
  });
  const result = await listAccountsDisplayEvents([account("a", { isDefault: true }), account("b")], RANGE_17, opts(google));
  assert.equal(result.events.length, MAX_DISPLAY_EVENTS);
  assert.equal(result.truncated, true);
  assert.ok(result.events.some((event) => event.accountId === "a") && result.events.some((event) => event.accountId === "b"));
});
