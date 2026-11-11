import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Google Takvim saat/tarih dönüşümleri, RRULE üretimi ve boş zaman hesabı (saf fonksiyonlar; ağa gidilmez).
// Modüller "@lumimate/shared" içe aktardığı için kancalar yüklenir.
registerRouteHooks();

const {
  computeFreeSlots,
  fromGoogleEventTimes,
  istanbulOffsetMinutes,
  localToInstant,
  rangeBoundary,
  resolveDateRange,
  resolveTiming,
  timingDurationMinutes,
  toIstanbulLocal,
  toIstanbulRfc3339,
} = await import("../../lib/integrations/google-calendar/time.ts");
const { buildRecurrence, describeRecurrence, turkishDativeSuffix } = await import(
  "../../lib/integrations/google-calendar/recurrence.ts"
);
const { GoogleCalendarError } = await import("../../lib/integrations/google-calendar/errors.ts");

function assertInvalid(fn, pattern) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof GoogleCalendarError, `GoogleCalendarError bekleniyordu: ${error}`);
    assert.equal(error.code, "invalid");
    if (pattern) assert.match(error.message, pattern);
    return true;
  });
}

test("İstanbul ofseti yıl boyu +03:00; aralık sınırları ofsetli RFC3339", () => {
  for (const date of ["2026-01-15", "2026-03-29", "2026-07-15", "2026-10-25", "2026-12-31"]) {
    assert.equal(istanbulOffsetMinutes(localToInstant(date, "12:00")), 180, date);
    assert.equal(rangeBoundary(date), `${date}T00:00:00+03:00`);
  }
  assert.equal(localToInstant("2026-11-12", "10:00"), Date.UTC(2026, 10, 12, 7, 0));
  assert.equal(toIstanbulRfc3339(Date.UTC(2026, 10, 12, 7, 0)), "2026-11-12T10:00:00+03:00");
  // UTC gece yarısından önce, İstanbul'da ertesi gün.
  assert.deepEqual(toIstanbulLocal(Date.UTC(2026, 10, 11, 21, 30)), { date: "2026-11-12", time: "00:30" });
  assert.deepEqual(toIstanbulLocal(Date.UTC(2026, 11, 31, 21, 0)), { date: "2027-01-01", time: "00:00" });
});

test("tarih aralığı: iki uç dahil, en fazla 31 gün, ters aralık reddedilir", () => {
  const single = resolveDateRange("2026-11-12");
  assert.equal(single.days, 1);
  assert.equal(single.timeMin, "2026-11-12T00:00:00+03:00");
  assert.equal(single.timeMax, "2026-11-13T00:00:00+03:00");

  const month = resolveDateRange("2026-11-01", "2026-12-01");
  assert.equal(month.days, 31);
  assert.equal(month.timeMax, "2026-12-02T00:00:00+03:00");

  assertInvalid(() => resolveDateRange("2026-11-01", "2026-12-02"), /31 gün/);
  assertInvalid(() => resolveDateRange("2026-11-12", "2026-11-11"), /önce olamaz/);
  assertInvalid(() => resolveDateRange("2026-02-30"));
  assertInvalid(() => resolveDateRange("12.11.2026"));
});

test("saatli zaman Google biçimine çevrilir; ters, geçersiz ve aşırı uzun aralık reddedilir", () => {
  const timed = resolveTiming({ allDay: false, date: "2026-11-12", startTime: "09:30", endTime: "10:15" });
  assert.deepEqual(timed.google, {
    start: { dateTime: "2026-11-12T09:30:00", timeZone: "Europe/Istanbul" },
    end: { dateTime: "2026-11-12T10:15:00", timeZone: "Europe/Istanbul" },
  });
  assert.equal(timingDurationMinutes({ allDay: false, date: "2026-11-12", startTime: "09:30", endTime: "10:15" }), 45);

  const overnight = resolveTiming({
    allDay: false,
    date: "2026-11-12",
    startTime: "23:00",
    endTime: "01:00",
    endDate: "2026-11-13",
  });
  assert.equal(overnight.google.end.dateTime, "2026-11-13T01:00:00");
  assert.equal((overnight.endMs - overnight.startMs) / 60000, 120);

  assertInvalid(() => resolveTiming({ allDay: false, date: "2026-11-12", startTime: "23:00", endTime: "01:00" }), /endDate/);
  assertInvalid(() => resolveTiming({ allDay: false, date: "2026-11-12", startTime: "10:00", endTime: "10:00" }));
  assertInvalid(() => resolveTiming({ allDay: false, date: "2026-11-12", startTime: "24:00", endTime: "10:00" }));
  assertInvalid(() => resolveTiming({ allDay: false, date: "2026-11-12", startTime: "9:00", endTime: "10:00" }));
  assertInvalid(() => resolveTiming({ allDay: false, date: "2026-11-31", startTime: "09:00", endTime: "10:00" }));
  assertInvalid(() =>
    resolveTiming({ allDay: false, date: "2026-11-01", startTime: "09:00", endTime: "09:01", endDate: "2026-11-08" }),
  );
  assertInvalid(() => resolveTiming({ date: "2026-11-12", startTime: "09:00", endTime: "10:00" }), /allDay/);
});

test("tüm gün: Google end.date hariç (+1 gün); okumada dahil son güne geri döner", () => {
  const single = resolveTiming({ allDay: true, date: "2026-12-31" });
  assert.deepEqual(single.google, { start: { date: "2026-12-31" }, end: { date: "2027-01-01" } });
  assert.equal(timingDurationMinutes({ allDay: true, date: "2026-12-31" }), 1440);

  const multi = resolveTiming({ allDay: true, date: "2026-11-12", endDate: "2026-11-14" });
  assert.deepEqual(multi.google.end, { date: "2026-11-15" });

  const parsed = fromGoogleEventTimes(multi.google.start, multi.google.end);
  assert.equal(parsed.allDay, true);
  assert.deepEqual(parsed.start, { date: "2026-11-12", time: null, iso: "2026-11-12" });
  assert.deepEqual(parsed.end, { date: "2026-11-14", time: null, iso: "2026-11-14" });

  const roundTrip = fromGoogleEventTimes(single.google.start, single.google.end);
  assert.equal(roundTrip.end.date, "2026-12-31");

  assertInvalid(() => resolveTiming({ allDay: true, date: "2026-11-12", endDate: "2026-11-11" }));
  assertInvalid(() => resolveTiming({ allDay: true, date: "2026-11-01", endDate: "2026-12-02" }), /31 gün/);
});

test("Google saatli yanıtı hangi ofsetle gelirse gelsin İstanbul yereline çevrilir", () => {
  const parsed = fromGoogleEventTimes(
    { dateTime: "2026-11-12T07:00:00Z" },
    { dateTime: "2026-11-12T10:30:00-05:00", timeZone: "America/New_York" },
  );
  assert.equal(parsed.allDay, false);
  assert.deepEqual(parsed.start, { date: "2026-11-12", time: "10:00", iso: "2026-11-12T10:00:00+03:00" });
  assert.deepEqual(parsed.end, { date: "2026-11-12", time: "18:30", iso: "2026-11-12T18:30:00+03:00" });
  assert.equal(fromGoogleEventTimes({ dateTime: "bozuk" }, {}), null);
  assert.equal(fromGoogleEventTimes(null, null), null);
});

test("RRULE: günlük, haftalık (varsayılan ve seçili günler), aylık, sayı ve bitiş tarihi", () => {
  // 2026-11-12 Perşembe.
  assert.deepEqual(buildRecurrence({ frequency: "daily" }, { date: "2026-11-12", time: "09:00" }), ["RRULE:FREQ=DAILY"]);
  assert.deepEqual(buildRecurrence({ frequency: "weekly" }, { date: "2026-11-12", time: "09:00" }), [
    "RRULE:FREQ=WEEKLY;BYDAY=TH",
  ]);
  assert.deepEqual(
    buildRecurrence({ frequency: "weekly", weekdays: [3, 1, 3] }, { date: "2026-11-16", time: "09:00" }),
    ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE"],
  );
  assert.deepEqual(buildRecurrence({ frequency: "monthly", count: 6 }, { date: "2026-11-12", time: "09:00" }), [
    "RRULE:FREQ=MONTHLY;BYMONTHDAY=12;COUNT=6",
  ]);
  // Saatli: UNTIL, bitiş gününün İstanbul 23:59:59'u (UTC).
  assert.deepEqual(
    buildRecurrence({ frequency: "weekly", weekdays: [1, 3], until: "2026-12-30" }, { date: "2026-11-16", time: "09:00" }),
    ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261230T205959Z"],
  );
  // Tüm gün: UNTIL tarih biçiminde.
  assert.deepEqual(buildRecurrence({ frequency: "daily", until: "2026-12-30" }, { date: "2026-11-12", time: null }), [
    "RRULE:FREQ=DAILY;UNTIL=20261230",
  ]);
});

test("RRULE doğrulaması: ham dize, bilinmeyen alan, until+count, sınır dışı sayı ve uyumsuz günler reddedilir", () => {
  const start = { date: "2026-11-12", time: "09:00" };
  assertInvalid(() => buildRecurrence("RRULE:FREQ=DAILY", start), /ham RRULE/);
  assertInvalid(() => buildRecurrence(["RRULE:FREQ=DAILY"], start), /ham RRULE/);
  assertInvalid(() => buildRecurrence({ frequency: "daily", rrule: "FREQ=SECONDLY" }, start), /bilinmeyen alan/);
  assertInvalid(() => buildRecurrence({ frequency: "yearly" }, start));
  assertInvalid(() => buildRecurrence({ frequency: "daily", until: "2026-12-01", count: 3 }, start), /yalnız biri/);
  assertInvalid(() => buildRecurrence({ frequency: "daily", count: 1 }, start));
  assertInvalid(() => buildRecurrence({ frequency: "daily", count: 366 }, start));
  assertInvalid(() => buildRecurrence({ frequency: "daily", count: 2.5 }, start));
  assertInvalid(() => buildRecurrence({ frequency: "daily", weekdays: [1] }, start), /haftalık/);
  assertInvalid(() => buildRecurrence({ frequency: "weekly", weekdays: [] }, start));
  assertInvalid(() => buildRecurrence({ frequency: "weekly", weekdays: [8] }, start));
  assertInvalid(() => buildRecurrence({ frequency: "weekly", weekdays: [1, 3] }, start), /Perşembe/);
  assertInvalid(() => buildRecurrence({ frequency: "daily", until: "2026-11-11" }, start), /önce olamaz/);
});

test("tekrar kuralının Türkçe açıklaması", () => {
  assert.equal(
    describeRecurrence({ frequency: "weekly", weekdays: [1, 3], until: "2026-12-30" }, "2026-11-16"),
    "Her hafta Pazartesi ve Çarşamba, 30 Aralık 2026'ya kadar",
  );
  assert.equal(describeRecurrence({ frequency: "daily", count: 10 }, "2026-11-12"), "Her gün, toplam 10 kez");
  assert.equal(describeRecurrence({ frequency: "weekly" }, "2026-11-12"), "Her hafta Perşembe");
  assert.equal(
    describeRecurrence({ frequency: "weekly", weekdays: [1, 3, 5] }, "2026-11-16"),
    "Her hafta Pazartesi, Çarşamba ve Cuma",
  );
  assert.equal(describeRecurrence({ frequency: "weekly", weekdays: [1, 2, 3, 4, 5] }, "2026-11-16"), "Hafta içi her gün");
  assert.equal(describeRecurrence({ frequency: "monthly" }, "2026-11-12"), "Her ayın 12. günü");
  assert.equal(
    describeRecurrence({ frequency: "monthly", until: "2027-03-31" }, "2026-12-31"),
    "Her ayın 31. günü (bu gün olmayan aylar atlanır), 31 Mart 2027'ye kadar",
  );
  for (const [year, suffix] of [
    [2025, "'e"],
    [2026, "'ya"],
    [2027, "'ye"],
    [2028, "'e"],
    [2029, "'a"],
    [2030, "'a"],
    [2040, "'a"],
    [2050, "'ye"],
    [2020, "'ye"],
    [2100, "'e"],
    [2000, "'e"],
  ]) {
    assert.equal(turkishDativeSuffix(year), suffix, String(year));
  }
});

function event(overrides) {
  const base = {
    id: "e",
    calendarId: "cal",
    title: "Toplantı",
    allDay: false,
    recurring: false,
    busy: true,
    otherAttendeeCount: 0,
    isOrganizer: true,
    canEdit: true,
    createdByLumiMate: false,
    etag: '"1"',
  };
  const merged = { ...base, ...overrides };
  if (!merged.start) throw new Error("start gerekli");
  return merged;
}

function timed(date, start, end, overrides = {}) {
  const parsed = fromGoogleEventTimes(
    { dateTime: `${date}T${start}:00+03:00` },
    { dateTime: `${overrides.endDate ?? date}T${end}:00+03:00` },
  );
  return event({ start: parsed.start, end: parsed.end, ...overrides });
}

function allDay(date, overrides = {}) {
  return event({
    allDay: true,
    start: { date, time: null, iso: date },
    end: { date, time: null, iso: date },
    ...overrides,
  });
}

const EARLY = new Date(Date.UTC(2026, 10, 1, 0, 0)); // aralıktan önce: "şimdi" kırpması etkisiz

function slotTimes(result) {
  return result.slots.map((slot) => `${slot.date} ${slot.start}-${slot.end}`);
}

test("boş zaman: çakışan ve bitişik etkinlikler birleşir, gün penceresiyle kırpılır", () => {
  const events = [
    timed("2026-11-12", "08:00", "09:30"),
    timed("2026-11-12", "10:00", "11:00"),
    timed("2026-11-12", "10:30", "11:30"), // çakışan
    timed("2026-11-12", "11:30", "12:00"), // bitişik
    timed("2026-11-12", "17:30", "19:00"),
  ];
  const result = computeFreeSlots(events, { from: "2026-11-12", durationMinutes: 30, now: EARLY });
  assert.deepEqual(slotTimes(result), ["2026-11-12 09:30-10:00", "2026-11-12 12:00-17:30"]);
  assert.equal(result.slots[1].minutes, 330);
  assert.equal(result.slots[0].startIso, "2026-11-12T09:30:00+03:00");
  assert.equal(result.truncated, false);

  const longer = computeFreeSlots(events, { from: "2026-11-12", durationMinutes: 60, now: EARLY });
  assert.deepEqual(slotTimes(longer), ["2026-11-12 12:00-17:30"]);
});

test("boş zaman: gün sınırını aşan etkinlik iki günü de kapatır; şeffaf/reddedilmiş/tüm gün meşgul sayılmaz", () => {
  const events = [
    timed("2026-11-12", "16:00", "10:00", { endDate: "2026-11-13" }),
    timed("2026-11-13", "12:00", "13:00", { busy: false }), // şeffaf ya da reddedilmiş: normalize'da busy=false
    allDay("2026-11-13"),
    allDay("2026-11-13", { busy: false }), // şeffaf tüm gün (sayılmaz da)
  ];
  const options = { from: "2026-11-12", to: "2026-11-13", durationMinutes: 60, now: EARLY };
  const result = computeFreeSlots(events, options);
  assert.deepEqual(slotTimes(result), ["2026-11-12 09:00-16:00", "2026-11-13 10:00-18:00"]);
  assert.equal(result.ignoredAllDayBusyCount, 1);

  const strict = computeFreeSlots(events, { ...options, allDayBusy: true });
  assert.deepEqual(slotTimes(strict), ["2026-11-12 09:00-16:00"]);
  assert.equal(strict.ignoredAllDayBusyCount, 0);
});

test("boş zaman: şimdiden önceki zaman atlanır (15 dk yuvarlama), en fazla 10 aralık", () => {
  const now = new Date(localToInstant("2026-11-12", "10:07"));
  const result = computeFreeSlots([timed("2026-11-12", "13:00", "14:00")], {
    from: "2026-11-12",
    durationMinutes: 30,
    now,
  });
  assert.deepEqual(slotTimes(result), ["2026-11-12 10:15-13:00", "2026-11-12 14:00-18:00"]);

  const busyEveryOtherHour = [];
  for (let hour = 10; hour < 18; hour += 2) {
    busyEveryOtherHour.push(timed("2026-11-16", `${hour}:00`, `${hour + 1}:00`));
    busyEveryOtherHour.push(timed("2026-11-17", `${hour}:00`, `${hour + 1}:00`));
  }
  // 16 ve 17'sinde günde 5 boşluk, 18'i tamamen boş: 11 aday, 10 döner.
  const many = computeFreeSlots(busyEveryOtherHour, {
    from: "2026-11-16",
    to: "2026-11-18",
    durationMinutes: 30,
    now: EARLY,
  });
  assert.equal(many.slots.length, 10);
  assert.equal(many.truncated, true);

  const exact = computeFreeSlots(busyEveryOtherHour, {
    from: "2026-11-16",
    durationMinutes: 30,
    now: EARLY,
    maxSlots: 5,
  });
  assert.equal(exact.slots.length, 5);
  assert.equal(exact.truncated, false);
});

test("boş zaman seçenekleri doğrulanır", () => {
  const base = { from: "2026-11-12", now: EARLY };
  assertInvalid(() => computeFreeSlots([], { ...base, durationMinutes: 10 }));
  assertInvalid(() => computeFreeSlots([], { ...base, durationMinutes: 481 }));
  assertInvalid(() => computeFreeSlots([], { ...base, durationMinutes: 30.5 }));
  assertInvalid(() => computeFreeSlots([], { ...base, durationMinutes: 30, dayStart: "18:00", dayEnd: "09:00" }));
  assertInvalid(() => computeFreeSlots([], { ...base, durationMinutes: 120, dayStart: "09:00", dayEnd: "10:00" }));
  assertInvalid(() => computeFreeSlots([], { from: "2026-11-01", to: "2026-12-05", durationMinutes: 30, now: EARLY }));
  const empty = computeFreeSlots([], { ...base, durationMinutes: 480, dayStart: "08:00", dayEnd: "16:00" });
  assert.deepEqual(slotTimes(empty), ["2026-11-12 08:00-16:00"]);
});
