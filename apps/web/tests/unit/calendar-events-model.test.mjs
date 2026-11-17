import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Plan ve Bugün'deki Google Takvim etkinliklerinin saf modeli ve deposu: cevap doğrulama, günlere yerleştirme (tüm
// gün, çok günlü, gece yarısını geçen), metinler, Bugün seçimi, ajandada görevlerle birleştirme; depo için önbellek,
// tazelik, yeniden deneme, bağlantı kesilince silme ve geçersizleme. Ağ ve IndexedDB sahtedir.
registerRouteHooks();

const model = await import("../../lib/features/calendar/calendar-events-model.ts");
const { createCalendarEventsStore } = await import("../../lib/features/calendar/calendar-events-store.ts");

const {
  CALENDAR_EVENTS_CACHE_PREFIX,
  CALENDAR_FRESH_MS,
  CALENDAR_INACTIVE_RECHECK_MS,
  CALENDAR_RETRY_MS,
  calendarEventsCacheKey,
  dayEventA11yLabel,
  dayEventRangeLabel,
  eventOnDay,
  eventWhenLabel,
  eventsByDate,
  eventsOnDay,
  mergeAgenda,
  moreLabel,
  parseCalendarEventsResponse,
  todayEventsView,
} = model;

const timed = (id, startDate, startTime, endDate, endTime, extra = {}) => ({
  id,
  calendarId: "ali@example.com",
  title: `E ${id}`,
  allDay: false,
  start: { date: startDate, time: startTime },
  end: { date: endDate, time: endTime },
  recurring: false,
  ...extra,
});
const allDay = (id, startDate, endDate, extra = {}) => ({
  id,
  calendarId: "ali@example.com",
  title: `E ${id}`,
  allDay: true,
  start: { date: startDate, time: null },
  end: { date: endDate, time: null },
  recurring: false,
  ...extra,
});

const minutes = (clock) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

test("cevap doğrulama: özellik kapalı, bağlı değil, bozuk etkinlik atılır, Google dışı bağlantı düşer", () => {
  assert.deepEqual(parseCalendarEventsResponse({ enabled: false }).connection, "disabled");
  assert.equal(parseCalendarEventsResponse({ enabled: true, status: "needs_reauth", events: [] }).connection, "needs_reauth");
  assert.equal(parseCalendarEventsResponse({ enabled: true, status: "garip" }), null);
  assert.equal(parseCalendarEventsResponse(null), null);
  assert.equal(parseCalendarEventsResponse({ enabled: true, status: "active" }), null, "etkinlik dizisi zorunlu");

  const parsed = parseCalendarEventsResponse({
    enabled: true,
    status: "active",
    events: [
      timed("ok", "2026-11-17", "10:00", "2026-11-17", "11:00", { link: "https://www.google.com/calendar/event?eid=x" }),
      timed("ters", "2026-11-17", "12:00", "2026-11-17", "11:00"),
      timed("saatsiz", "2026-11-17", null, "2026-11-17", "11:00"),
      allDay("tumgun-saatli", "2026-11-17", "2026-11-17", { start: { date: "2026-11-17", time: "10:00" } }),
      timed("kotu-baglanti", "2026-11-17", "10:00", "2026-11-17", "11:00", { link: "javascript:alert(1)" }),
      { id: "", calendarId: "x" },
    ],
    calendars: [{ id: "ali@example.com", name: "Kişisel", primary: true }, { id: 3 }],
    partial: true,
  });
  assert.deepEqual(parsed.payload.events.map((event) => event.id), ["ok", "kotu-baglanti"]);
  assert.equal(parsed.payload.events[0].link, "https://www.google.com/calendar/event?eid=x");
  assert.equal(parsed.payload.events[1].link, undefined);
  assert.deepEqual(parsed.payload.calendars, [{ id: "ali@example.com", name: "Kişisel", primary: true }]);
  assert.equal(parsed.payload.partial, true);
});

test("günlere yerleştirme: tüm gün (dahil son gün), gece yarısını geçen, tam gece yarısında biten, çok günlü saatli", () => {
  const holiday = allDay("tatil", "2026-11-20", "2026-11-22");
  assert.equal(eventOnDay(holiday, "2026-11-19"), null);
  assert.deepEqual(
    ["2026-11-20", "2026-11-21", "2026-11-22"].map((day) => {
      const item = eventOnDay(holiday, day);
      return [item.allDay, item.continued, item.continues];
    }),
    [
      [true, false, true],
      [true, true, true],
      [true, true, false],
    ],
  );
  assert.equal(eventOnDay(holiday, "2026-11-23"), null);

  const night = timed("gece", "2026-11-17", "23:00", "2026-11-18", "01:30");
  const first = eventOnDay(night, "2026-11-17");
  const second = eventOnDay(night, "2026-11-18");
  assert.deepEqual([first.startTime, first.endTime, first.continues, first.sortMinutes], ["23:00", null, true, 23 * 60]);
  assert.deepEqual([second.startTime, second.endTime, second.continued, second.sortMinutes], [null, "01:30", true, 0]);

  const untilMidnight = timed("yarim", "2026-11-17", "22:00", "2026-11-18", "00:00");
  assert.deepEqual([eventOnDay(untilMidnight, "2026-11-17").endTime, eventOnDay(untilMidnight, "2026-11-17").continues], ["00:00", false]);
  assert.equal(eventOnDay(untilMidnight, "2026-11-18"), null, "gece yarısında biten etkinlik ertesi güne düşmez");

  const conference = timed("konf", "2026-11-17", "09:00", "2026-11-19", "17:00");
  const middle = eventOnDay(conference, "2026-11-18");
  assert.deepEqual([middle.allDay, middle.continued, middle.continues], [true, true, true]);
  assert.equal(dayEventRangeLabel(middle), "Devam ediyor");

  const zero = timed("an", "2026-11-17", "12:00", "2026-11-17", "12:00");
  assert.ok(eventOnDay(zero, "2026-11-17"));
});

test("gün sırası ve aralık haritası: tüm gün önce, sonra saat; yalnız etkinlikli günler", () => {
  const events = [
    timed("ogle", "2026-11-17", "12:00", "2026-11-17", "13:00"),
    allDay("dogum", "2026-11-17", "2026-11-17", { title: "Doğum günü" }),
    timed("sabah", "2026-11-17", "08:30", "2026-11-17", "09:00"),
    timed("gece", "2026-11-16", "23:00", "2026-11-17", "01:00"),
  ];
  assert.deepEqual(eventsOnDay(events, "2026-11-17").map((item) => item.event.id), ["dogum", "gece", "sabah", "ogle"]);

  const map = eventsByDate([...events, allDay("uzun", "2026-10-25", "2026-11-02")], { from: "2026-10-27", to: "2026-11-30" });
  assert.deepEqual([...map.keys()].sort(), [
    "2026-10-27",
    "2026-10-28",
    "2026-10-29",
    "2026-10-30",
    "2026-10-31",
    "2026-11-01",
    "2026-11-02",
    "2026-11-16",
    "2026-11-17",
  ]);
  assert.equal(map.get("2026-11-17").length, 4);
});

test("metinler: satırın aralığı, panelin mutlak zamanı, erişilebilir ad", () => {
  const meeting = timed("t", "2026-11-17", "10:00", "2026-11-17", "11:00", { title: "Ekip", tentative: true });
  const item = eventOnDay(meeting, "2026-11-17");
  assert.equal(dayEventRangeLabel(item), "10:00 – 11:00");
  assert.equal(eventWhenLabel(meeting), "17 Kasım Salı · 10:00 – 11:00");
  assert.equal(dayEventA11yLabel(item, "İş"), "Takvim etkinliği: Ekip, 10:00 – 11:00, İş, yanıt bekliyor. Ayrıntıları aç");

  const night = timed("g", "2026-11-17", "23:00", "2026-11-18", "01:30");
  assert.equal(dayEventRangeLabel(eventOnDay(night, "2026-11-17")), "23:00 – ertesi gün 01:30");
  assert.equal(dayEventRangeLabel(eventOnDay(night, "2026-11-18")), "Önceki günden · bitiş 01:30");
  assert.equal(eventWhenLabel(night), "17 Kasım 23:00 – 18 Kasım 01:30");
  assert.equal(eventWhenLabel(timed("y", "2026-11-17", "22:00", "2026-11-18", "00:00")), "17 Kasım Salı · 22:00 – 00:00");

  assert.equal(dayEventRangeLabel(eventOnDay(allDay("a", "2026-11-17", "2026-11-17"), "2026-11-17")), "Tüm gün");
  assert.equal(dayEventRangeLabel(eventOnDay(allDay("b", "2026-11-17", "2026-11-19"), "2026-11-18")), "Tüm gün · 17 – 19 Kasım");
  assert.equal(eventWhenLabel(allDay("c", "2026-11-30", "2026-12-02")), "Tüm gün · 30 Kasım – 2 Aralık");
  assert.equal(eventWhenLabel(allDay("d", "2026-11-17", "2026-11-17")), "Tüm gün · 17 Kasım Salı");
  assert.equal(model.eventTitle({ title: "  " }), "(başlıksız)");
});

test("Bugün: biten saatli etkinlik düşer, süren 'Şimdi', tüm gün ve gece yarısına kadar sürenler kalır", () => {
  const day = eventsOnDay(
    [
      allDay("tum", "2026-11-17", "2026-11-17"),
      timed("bitti", "2026-11-17", "08:00", "2026-11-17", "09:00"),
      timed("suruyor", "2026-11-17", "09:30", "2026-11-17", "10:30"),
      timed("sonra", "2026-11-17", "14:00", "2026-11-17", "15:00"),
      timed("gece", "2026-11-17", "23:00", "2026-11-18", "00:00"),
      timed("dunden", "2026-11-16", "22:00", "2026-11-17", "09:45"),
    ],
    "2026-11-17",
  );
  const view = todayEventsView(day, minutes("10:00"));
  assert.deepEqual(view.items.map((item) => item.event.id), ["tum", "suruyor", "sonra", "gece"]);
  assert.deepEqual([...view.ongoing].map((key) => key.split("\u0000")[1]), ["suruyor"]);
  assert.equal(todayEventsView(day, null).items.length, 6, "saat bilinmiyorsa hepsi");
  assert.deepEqual(todayEventsView(day, minutes("23:30")).items.map((item) => item.event.id), ["tum", "gece"]);
});

test("ajanda: tüm gün en üstte, görev ve saatli etkinlik saat sırasıyla (aynı saatte etkinlik önce); +N metni", () => {
  const tasks = [
    { id: "t1", startTime: "09:00" },
    { id: "t2", startTime: "10:00" },
    { id: "t3", startTime: "18:00" },
  ];
  const day = eventsOnDay(
    [
      timed("e10", "2026-11-17", "10:00", "2026-11-17", "11:00"),
      allDay("a", "2026-11-17", "2026-11-17"),
      timed("e20", "2026-11-17", "20:00", "2026-11-17", "21:00"),
      timed("dunden", "2026-11-16", "23:00", "2026-11-17", "01:00"),
    ],
    "2026-11-17",
  );
  const entries = mergeAgenda(tasks, day).map((entry) => (entry.kind === "task" ? entry.task.id : entry.item.event.id));
  assert.deepEqual(entries, ["a", "dunden", "t1", "e10", "t2", "t3", "e20"]);
  assert.deepEqual(mergeAgenda([], []), []);

  assert.equal(moreLabel(0, 0), null);
  assert.equal(moreLabel(2, 0), "+2 görev");
  assert.equal(moreLabel(0, 3), "+3 etkinlik");
  assert.equal(moreLabel(1, 1), "+2 daha");
});

// ---------------------------------------------------------------------------------------------------------------
// Depo

const RANGE = { from: "2026-11-01", to: "2026-12-12" };
const OTHER = { from: "2026-12-01", to: "2027-01-11" };
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function activeBody(ids) {
  return { enabled: true, status: "active", events: ids.map((id) => timed(id, "2026-11-17", "10:00", "2026-11-17", "11:00")), calendars: [] };
}

function harness({ cache = new Map(), online = true, start = 1_000_000 } = {}) {
  let clock = start;
  const requests = [];
  const queue = [];
  const invalidated = [];
  const store = createCalendarEventsStore({
    fetchEvents: (range) => {
      requests.push(range);
      const next = queue.shift() ?? { ok: true, body: activeBody(["x"]) };
      return Promise.resolve(next);
    },
    readCache: async (name) => cache.get(name) ?? null,
    writeCache: async (name, data, savedAt) => {
      cache.set(name, { data, savedAt });
    },
    invalidateCache: async (prefix) => {
      invalidated.push(prefix);
      for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key);
    },
    isOnline: () => online,
    now: () => clock,
  });
  return {
    store,
    requests,
    queue,
    cache,
    invalidated,
    advance: (ms) => {
      clock += ms;
    },
    setOnline: (value) => {
      online = value;
    },
    now: () => clock,
  };
}

const ids = (snapshot) => snapshot.payload?.events.map((event) => event.id) ?? null;

test("depo: önce cihazdaki önbellek, sonra (eskiyse) sunucu; taze önbellekte istek yok", async () => {
  const stale = harness();
  stale.cache.set(calendarEventsCacheKey(RANGE), { data: activeBody(["eski"]), savedAt: stale.now() - CALENDAR_FRESH_MS - 1 });
  stale.queue.push({ ok: true, body: activeBody(["yeni"]) });
  stale.store.retain(RANGE);
  await flush();
  await flush();
  assert.deepEqual(ids(stale.store.getSnapshot(RANGE)), ["yeni"]);
  assert.equal(stale.requests.length, 1);
  assert.deepEqual(ids({ payload: stale.cache.get(calendarEventsCacheKey(RANGE)).data }), ["yeni"]);
  assert.equal(stale.store.getConnection(), "active");

  const fresh = harness();
  fresh.cache.set(calendarEventsCacheKey(RANGE), { data: activeBody(["taze"]), savedAt: fresh.now() - 1000 });
  fresh.store.retain(RANGE);
  await flush();
  await flush();
  assert.deepEqual(ids(fresh.store.getSnapshot(RANGE)), ["taze"]);
  assert.equal(fresh.requests.length, 0, "5 dakikadan yeni veri için Google'a gidilmez");

  fresh.advance(CALENDAR_FRESH_MS);
  fresh.store.refreshStale();
  await flush();
  assert.equal(fresh.requests.length, 1, "eskiyince tazelenir");
});

test("depo: çevrimdışıyken önbellek gösterilir, istek atılmaz; okuma düşerse veri kalır, bekleyip yeniden dener", async () => {
  const h = harness({ online: false });
  h.cache.set(calendarEventsCacheKey(RANGE), { data: activeBody(["kayitli"]), savedAt: h.now() - 3 * 60 * 60 * 1000 });
  h.store.retain(RANGE);
  await flush();
  await flush();
  assert.deepEqual(ids(h.store.getSnapshot(RANGE)), ["kayitli"]);
  assert.equal(h.requests.length, 0);

  h.setOnline(true);
  h.queue.push({ ok: false, reason: "http" });
  h.store.refreshStale();
  await flush();
  assert.equal(h.requests.length, 1);
  assert.deepEqual(ids(h.store.getSnapshot(RANGE)), ["kayitli"]);
  assert.equal(h.store.getSnapshot(RANGE).stale, true);

  h.store.refreshStale();
  await flush();
  assert.equal(h.requests.length, 1, "yeniden deneme beklemesi dolmadan istek yok");
  h.advance(CALENDAR_RETRY_MS);
  h.store.refreshStale();
  await flush();
  assert.equal(h.requests.length, 2);
  assert.deepEqual(ids(h.store.getSnapshot(RANGE)), ["x"]);
});

test("depo: bağlantı yoksa ya da yenilenmeliyse etkinlikler bellekten ve cihazdan silinir; durum seyrek sorulur", async () => {
  const h = harness();
  h.cache.set(calendarEventsCacheKey(RANGE), { data: activeBody(["eski"]), savedAt: h.now() - CALENDAR_FRESH_MS - 1 });
  h.queue.push({ ok: true, body: { enabled: true, status: "needs_reauth", events: [] } });
  h.store.retain(RANGE);
  await flush();
  await flush();
  const snapshot = h.store.getSnapshot(RANGE);
  assert.equal(snapshot.connection, "needs_reauth");
  assert.equal(snapshot.payload, null);
  assert.deepEqual(h.invalidated, [CALENDAR_EVENTS_CACHE_PREFIX]);
  assert.equal(h.cache.size, 0);

  h.advance(CALENDAR_FRESH_MS * 2);
  h.store.refreshStale();
  await flush();
  assert.equal(h.requests.length, 1, "bağlı olmayan kullanıcı için dakikalık istek atılmaz");
  h.advance(CALENDAR_INACTIVE_RECHECK_MS);
  h.store.refreshStale();
  await flush();
  assert.equal(h.requests.length, 2);
});

test("depo: özellik kapalıysa bir daha sorulmaz; geçersizleme önbelleği siler ve açık aralıkları hemen okur", async () => {
  const off = harness();
  off.queue.push({ ok: true, body: { enabled: false } });
  off.store.retain(RANGE);
  await flush();
  await flush();
  assert.equal(off.store.getConnection(), "disabled");
  off.advance(CALENDAR_INACTIVE_RECHECK_MS * 2);
  off.store.refreshStale();
  off.store.invalidate();
  await flush();
  assert.equal(off.requests.length, 1);

  const h = harness();
  const release = h.store.retain(OTHER);
  h.store.retain(RANGE);
  await flush();
  await flush();
  assert.equal(h.requests.length, 2);
  release();
  h.queue.push({ ok: true, body: activeBody(["asistan"]) });
  h.store.invalidate();
  await flush();
  assert.equal(h.requests.length, 3, "yalnız açık aralık yeniden okunur, taze olsa da");
  assert.deepEqual(h.requests[2], RANGE);
  assert.deepEqual(ids(h.store.getSnapshot(RANGE)), ["asistan"]);
  assert.ok(h.invalidated.includes(CALENDAR_EVENTS_CACHE_PREFIX));
  assert.equal(h.store.getSnapshot(OTHER).payload, null, "kapalı aralık bellekten atılır");
});

test("depo: geçersizlemeden önce başlamış okumanın sonucu yazılmaz; aynı aralık için tek istek", async () => {
  let resolveFirst;
  const requests = [];
  const store = createCalendarEventsStore({
    fetchEvents: (range) => {
      requests.push(range);
      if (requests.length === 1) return new Promise((resolve) => (resolveFirst = resolve));
      return Promise.resolve({ ok: true, body: activeBody(["yeni"]) });
    },
    readCache: async () => null,
    writeCache: async () => {},
    invalidateCache: async () => {},
    isOnline: () => true,
    now: () => 5_000_000,
  });
  store.retain(RANGE);
  store.retain(RANGE);
  await flush();
  store.refreshStale();
  assert.equal(requests.length, 1, "uçuştaki okuma tekrarlanmaz");
  store.invalidate();
  await flush();
  assert.equal(requests.length, 2);
  resolveFirst({ ok: true, body: activeBody(["eski"]) });
  await flush();
  assert.deepEqual(ids(store.getSnapshot(RANGE)), ["yeni"]);
});
