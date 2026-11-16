import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";
import { icsDateToKey, icsUtcToMs, physicalLineProblems, readCalendar, unfold } from "./helpers/ics-check.mjs";

// Takvim adresinin iCalendar üreticisi (lib/calendar-feed/ics.ts) ve görev → etkinlik kuralları (events.ts). Üretilen
// metin bağımsız bir okuyucuyla (helpers/ics-check.mjs) geri okunur: CRLF, 75 sekizli katlama, kaçış, bileşen yapısı,
// zorunlu alanlar ve DTEND > DTSTART. Yalnız yapay veri kullanılır.
registerRouteHooks();

const { buildIcsCalendar, escapeIcsText, foldIcsLine, formatIcsDate, formatIcsUtc } = await import("../../lib/calendar-feed/ics.ts");
const { buildCalendarFeed, taskToIcsEvent, COMPLETED_PREFIX, CALENDAR_FEED_NAME } = await import("../../lib/calendar-feed/events.ts");
const { calendarFeedUrl, readCalendarFeedToken, isCalendarFeedToken } = await import("../../lib/calendar-feed/constants.ts");

const ORIGIN = "https://app.example.test";
const NOW = new Date("2026-11-16T09:30:00.000Z");
const encoder = new TextEncoder();

/** İstanbul yerel saati (Türkiye 2016'dan beri UTC+3) → ISO; veritabanının timestamptz metnine benzer. */
const istanbul = (date, time) => new Date(`${date}T${time}:00+03:00`).toISOString().replace("Z", "+00:00");

function row(overrides = {}) {
  return {
    task_id: "9c000000-0000-4000-8000-000000000001",
    task_title: "Dişçi",
    task_status: "todo",
    task_date: "2026-11-17",
    task_start: null,
    task_end: null,
    task_completed_at: null,
    task_created_at: "2026-11-10T08:00:00+00:00",
    task_updated_at: "2026-11-12T08:00:00+00:00",
    ...overrides,
  };
}

function feed(rows) {
  const text = buildCalendarFeed(rows, { origin: ORIGIN, now: NOW });
  const parsed = readCalendar(text);
  assert.deepEqual(parsed.problems, [], "RFC 5545 yapı denetimi");
  return { text, ...parsed };
}

const only = (rows) => {
  const { events } = feed(rows);
  assert.equal(events.length, 1);
  return events[0];
};

// --- Kaçış ve katlama -----------------------------------------------------------------------------------------------

test("TEXT kaçışı: ters bölü, noktalı virgül, virgül ve satır sonları; kontrol karakterleri atılır", () => {
  assert.equal(escapeIcsText("a\\b;c,d"), "a\\\\b\\;c\\,d");
  assert.equal(escapeIcsText("bir\r\niki\rüç\ndört"), "bir\\niki\\nüç\\ndört");
  assert.equal(escapeIcsText("sek\tme"), "sek\tme");
  assert.equal(escapeIcsText("nul\u0000bel\u0007esc\u001bdel\u007f"), "nulbelescdel");
  assert.equal(escapeIcsText("yarım \ud83d vekil"), "yarım � vekil");
  assert.equal(escapeIcsText(":\"'<>"), ":\"'<>", "iki nokta ve tırnak kaçışlanmaz");
});

test("katlama: en çok 75 sekizli, devam satırı tek boşlukla başlar, açınca aynı satır", () => {
  assert.equal(foldIcsLine("a".repeat(75)), "a".repeat(75));
  const folded = foldIcsLine(`SUMMARY:${"x".repeat(200)}`);
  const lines = folded.split("\r\n");
  assert.equal(lines[0].length, 75);
  for (const line of lines.slice(1)) {
    assert.ok(line.startsWith(" "));
    assert.ok(encoder.encode(line).length <= 75);
  }
  assert.equal(folded.replace(/\r\n /g, ""), `SUMMARY:${"x".repeat(200)}`);
});

test("katlama çok baytlı karakteri ve emojiyi bölmez (Türkçe karakterler, vekil çiftler)", () => {
  for (const sample of ["ğüşıöçĞÜŞİÖÇ".repeat(20), "Görev 🎉👩‍💻 ".repeat(15), `a${"ş".repeat(80)}`]) {
    const line = `SUMMARY:${sample}`;
    const folded = foldIcsLine(line);
    const parts = folded.split("\r\n");
    for (const part of parts) {
      assert.ok(encoder.encode(part).length <= 75, `${encoder.encode(part).length} sekizli`);
      // Her parça kendi başına geçerli UTF-8 (yarım vekil yok).
      assert.equal(part, part.toWellFormed());
    }
    assert.equal(folded.replace(/\r\n /g, ""), line);
  }
});

test("UTC ve tarih biçimleri", () => {
  assert.equal(formatIcsUtc(Date.UTC(2026, 10, 16, 12, 5, 9, 999)), "20261116T120509Z");
  assert.equal(formatIcsDate("2026-01-02"), "20260102");
  assert.throws(() => formatIcsDate("2026-02-30"));
  assert.throws(() => formatIcsUtc(Number.NaN));
});

// --- Takvim ---------------------------------------------------------------------------------------------------------

test("boş takvim geçerlidir: başlık alanları, CRLF ve son satır sonu", () => {
  const { text, calendar, events } = feed([]);
  assert.equal(events.length, 0);
  assert.ok(text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(text.endsWith("END:VCALENDAR\r\n"));
  assert.equal(calendar.props.METHOD, "PUBLISH");
  assert.equal(calendar.props.CALSCALE, "GREGORIAN");
  assert.equal(calendar.props["X-WR-CALNAME"], CALENDAR_FEED_NAME);
  assert.equal(calendar.props["X-WR-TIMEZONE"], "Europe/Istanbul");
  assert.equal(calendar.props["REFRESH-INTERVAL"], "PT1H");
  assert.equal(calendar.params["REFRESH-INTERVAL"].VALUE, "DURATION");
  assert.equal(text.replace(/\r\n/g, "").includes("\n"), false, "çıplak LF yok");
});

test("geçersiz yenileme aralığı yazılmaz; saatli etkinlikte bitiş başlangıca eşitse DTEND yok", () => {
  const text = buildIcsCalendar({
    prodId: "-//Test//TR",
    name: "Test",
    refreshInterval: "1 saat",
    stampMs: NOW.getTime(),
    events: [{ uid: "a@test", summary: "An", start: { allDay: false, ms: NOW.getTime() }, end: { allDay: false, ms: NOW.getTime() } }],
  });
  const { calendar, events, problems } = readCalendar(text);
  assert.deepEqual(problems, []);
  assert.equal(calendar.props["REFRESH-INTERVAL"], undefined);
  assert.equal(events[0].props.DTEND, undefined);
});

test("bağımsız denetleyici bozuk metni yakalar (boş geçmesin)", () => {
  const event = (lines) =>
    ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//T//TR", "BEGIN:VEVENT", ...lines, "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  const good = ["UID:a", "DTSTAMP:20261116T093000Z", "DTSTART:20261116T100000Z", "DTEND:20261116T110000Z", "SUMMARY:x"];
  assert.deepEqual(readCalendar(event(good)).problems, []);
  assert.notDeepEqual(readCalendar(event([...good.slice(0, 4), `SUMMARY:${"a".repeat(80)}`])).problems, [], "uzun satır");
  assert.notDeepEqual(readCalendar(event([...good.slice(0, 4), "SUMMARY:a, b"])).problems, [], "kaçışsız virgül");
  assert.notDeepEqual(readCalendar(event([...good.slice(0, 3), "DTEND:20261116T090000Z", "SUMMARY:x"])).problems, [], "ters bitiş");
  assert.notDeepEqual(readCalendar(event(good.slice(1))).problems, [], "UID yok");
  assert.notDeepEqual(readCalendar(event(good).replace(/\r\n/g, "\n")).problems, [], "LF satır sonu");
  assert.notDeepEqual(readCalendar(event([...good, "DTSTART;VALUE=DATE:20261116"])).problems, [], "tekrarlanan alan");
});

// --- Görev → etkinlik -----------------------------------------------------------------------------------------------

test("saatli görev: İstanbul saatiyle UTC'ye çevrilir, bitiş korunur", () => {
  const event = only([row({ task_start: istanbul("2026-11-17", "15:00"), task_end: istanbul("2026-11-17", "16:30") })]);
  assert.equal(event.props.DTSTART, "20261117T120000Z");
  assert.equal(event.props.DTEND, "20261117T133000Z");
  assert.equal(event.props.SUMMARY, "Dişçi");
  assert.equal(event.props.TRANSP, "OPAQUE");
  assert.equal(event.props.DTSTAMP, "20261116T093000Z");
  assert.equal(event.props["LAST-MODIFIED"], "20261112T080000Z");
  assert.equal(event.props.CREATED, "20261110T080000Z");
});

test("bitişi olmayan saatli görev 30 dakikadır; gün sonunu aşmaz", () => {
  const plain = only([row({ task_start: istanbul("2026-11-17", "09:15") })]);
  assert.equal(icsUtcToMs(plain.props.DTEND) - icsUtcToMs(plain.props.DTSTART), 30 * 60_000);

  const late = only([row({ task_start: istanbul("2026-11-17", "23:50") })]);
  assert.equal(late.props.DTSTART, "20261117T205000Z");
  assert.equal(late.props.DTEND, "20261117T210000Z", "İstanbul 00:00'da biter");

  const sameAsStart = only([row({ task_start: istanbul("2026-11-17", "10:00"), task_end: istanbul("2026-11-17", "10:00") })]);
  assert.equal(icsUtcToMs(sameAsStart.props.DTEND) - icsUtcToMs(sameAsStart.props.DTSTART), 30 * 60_000);
});

test("gece yarısını aşan görev ertesi güne uzanır; çok uzun süre 7 günde kesilir", () => {
  const overnight = only([row({ task_start: istanbul("2026-11-17", "23:00"), task_end: istanbul("2026-11-18", "01:30") })]);
  assert.equal(overnight.props.DTSTART, "20261117T200000Z");
  assert.equal(overnight.props.DTEND, "20261117T223000Z");

  const huge = only([row({ task_start: istanbul("2026-11-17", "08:00"), task_end: istanbul("2027-02-01", "08:00") })]);
  assert.equal(icsUtcToMs(huge.props.DTEND) - icsUtcToMs(huge.props.DTSTART), 7 * 24 * 60 * 60_000);
});

test("saat görevin gününe oturur (uygulamadaki gibi); saklanan başlangıç başka günde olsa da", () => {
  const event = only([
    row({ task_date: "2026-11-20", task_start: istanbul("2026-11-17", "14:00"), task_end: istanbul("2026-11-17", "15:00") }),
  ]);
  assert.equal(event.props.DTSTART, "20261120T110000Z");
  assert.equal(event.props.DTEND, "20261120T120000Z");
});

test("saatsiz görev tüm gün etkinliğidir (hariç bitiş günü; ay ve yıl sınırı)", () => {
  const event = only([row({ task_date: "2026-12-31" })]);
  assert.equal(event.params.DTSTART.VALUE, "DATE");
  assert.equal(event.props.DTSTART, "20261231");
  assert.equal(event.props.DTEND, "20270101");
  assert.equal(event.props.TRANSP, "TRANSPARENT");
  assert.equal(icsDateToKey(event.props.DTSTART), "2026-12-31");
});

test("tamamlanan görev ✓ ile kalır ve meşgul göstermez", () => {
  const event = only([row({ task_status: "done", task_start: istanbul("2026-11-17", "10:00"), task_completed_at: NOW.toISOString() })]);
  assert.equal(event.props.SUMMARY, `${COMPLETED_PREFIX}Dişçi`);
  assert.equal(event.props.TRANSP, "TRANSPARENT");
  const inProgress = only([row({ task_status: "in_progress" })]);
  assert.equal(inProgress.props.SUMMARY, "Dişçi");
});

test("özel karakterli ve Türkçe başlık kaçışlanır, katlanır ve aynen geri okunur", () => {
  const title = 'Dişçi; randevu, "özel" \\ yol: İĞÜŞÖÇ ığüşöç 🦷 — '.repeat(6).trim();
  const { text, events } = feed([row({ task_title: title })]);
  assert.equal(events[0].props.SUMMARY, title);
  assert.deepEqual(physicalLineProblems(text), []);
  assert.ok(text.includes("Dişçi\\; randevu\\, "), "noktalı virgül ve virgül kaçışlı");
});

test("başlıktaki satır sonu ve kontrol karakterleri temizlenir; boş başlık 'Adsız görev' olur", () => {
  assert.equal(only([row({ task_title: "Bir\nİki\u0000 Üç" })]).props.SUMMARY, "Bir İki Üç");
  assert.equal(only([row({ task_title: "   " })]).props.SUMMARY, "Adsız görev");
});

test("UID görev kimliğinden gelir: düzenleme aynı UID'yi korur, tekrarlayan örnekler ayrı etkinliktir", () => {
  const before = only([row({ task_title: "Eski ad" })]);
  const after = only([row({ task_title: "Yeni ad", task_date: "2026-11-19", task_updated_at: "2026-11-15T08:00:00+00:00" })]);
  assert.equal(before.props.UID, "9c000000-0000-4000-8000-000000000001@lumimate");
  assert.equal(after.props.UID, before.props.UID);
  assert.ok(Number(after.props.SEQUENCE) > Number(before.props.SEQUENCE), "düzenleme SEQUENCE'ı artırır");

  // Tekrarlayan görev: her örnek ayrı satırdır (source = recurring, occurrence_date); aynı başlık, farklı kimlik.
  const occurrences = ["2026-11-16", "2026-11-17", "2026-11-18"].map((date, index) =>
    row({
      task_id: `9d000000-0000-4000-8000-00000000000${index + 1}`,
      task_title: "Yürüyüş",
      task_date: date,
      task_start: istanbul(date, "07:30"),
      task_end: istanbul(date, "08:00"),
    }),
  );
  const { events, text } = feed(occurrences);
  assert.equal(events.length, 3);
  assert.equal(new Set(events.map((event) => event.props.UID)).size, 3);
  assert.deepEqual(
    events.map((event) => event.props.DTSTART),
    ["20261116T043000Z", "20261117T043000Z", "20261118T043000Z"],
  );
  assert.equal(text.includes("RRULE"), false, "örnekler tek tek yazılır");
});

test("etkinlik açıklaması yalnız uygulamada o günü açan bağlantıdır", () => {
  const event = only([row({ task_title: "Gizli olmayan başlık" })]);
  assert.equal(event.props.DESCRIPTION, `LumiMate'te aç: ${ORIGIN}/dashboard/plan?date=2026-11-17`);
  assert.equal(event.props.URL, `${ORIGIN}/dashboard/plan?date=2026-11-17`);
});

test("bozuk satırlar atlanır; etkinlikler başlangıca göre sıralanır (aynı günde tüm gün önce)", () => {
  const { events } = feed([
    row({ task_id: "9e000000-0000-4000-8000-000000000003", task_title: "Akşam", task_start: istanbul("2026-11-17", "19:00") }),
    row({ task_id: "9e000000-0000-4000-8000-000000000002", task_title: "Tüm gün" }),
    row({ task_id: "9e000000-0000-4000-8000-000000000001", task_title: "Sabah", task_start: istanbul("2026-11-17", "08:00") }),
    row({ task_id: "9e000000-0000-4000-8000-000000000004", task_title: "Önceki gün", task_date: "2026-11-16" }),
    row({ task_date: "2026-02-30" }),
    row({ task_date: null }),
    row({ task_id: "kimlik-yok" }),
    null,
    "satır",
  ]);
  assert.deepEqual(
    events.map((event) => event.props.SUMMARY),
    ["Önceki gün", "Tüm gün", "Sabah", "Akşam"],
  );
  assert.equal(taskToIcsEvent(row({ task_date: "16.11.2026" }), ORIGIN), null);
  assert.deepEqual(readCalendar(buildCalendarFeed("bozuk", { origin: ORIGIN, now: NOW })).events, []);
});

test("büyük besleme (2000 görev) yapı denetiminden geçer", () => {
  const rows = Array.from({ length: 2000 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 10, 1 + (index % 300))).toISOString().slice(0, 10);
    return row({
      task_id: `9f000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      task_title: `Görev ${index} — ${"uzun açıklamasız başlık ".repeat(index % 4)}`,
      task_date: date,
      task_start: index % 3 === 0 ? null : istanbul(date, `${String(index % 24).padStart(2, "0")}:15`),
      task_status: index % 5 === 0 ? "done" : "todo",
    });
  });
  const { events, text } = feed(rows);
  assert.equal(events.length, 2000);
  assert.ok(encoder.encode(text).length < 1_500_000, `${encoder.encode(text).length} bayt`);
  assert.equal(unfold(text).length > 2000 * 10, true);
});

// --- Adres ----------------------------------------------------------------------------------------------------------

test("adres yolu: belirteç biçimi ve .ics uzantısı", () => {
  const token = `lmc_${"Ab3_-x".repeat(7)}Q`;
  assert.equal(isCalendarFeedToken(token), true);
  assert.equal(readCalendarFeedToken(`${token}.ics`), token);
  assert.equal(readCalendarFeedToken(token), token);
  for (const bad of [null, "", `${token}.ICS`, `${token}.ics.ics`, `lm_${token.slice(4)}`, `${token}x`, token.slice(0, -1), `${token} `]) {
    assert.equal(readCalendarFeedToken(bad), null, String(bad));
  }
  assert.equal(calendarFeedUrl("https://app.example.test/", token), `https://app.example.test/api/v1/calendar/${token}.ics`);
});
