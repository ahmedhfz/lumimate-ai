import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Plan ve Bugün'ün ekran okuması (`listDisplayEvents`): istekler sahte fetch'e gider (gerçek Google'a gidilmez).
// Dar alanlar (fields, maxAttendees), varsayılan birincil takvim, iptal/ret/çalışma yeri süzgeci, saat dilimi ve gün
// sınırları, tekilleştirme, kısmi hata ve kimlik hatası.
registerRouteHooks();

const { DISPLAY_EVENT_FIELDS, listDisplayEvents, MAX_DISPLAY_EVENTS } = await import(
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
  assert.doesNotMatch(query.fields, /description|attendees\(email|conferenceData|attachments|organizer|creator/);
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
