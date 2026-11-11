import assert from "node:assert/strict";
import test from "node:test";

// Güvenilmeyen takvim metninin temizlenmesi ve modele verilen dar görünüm (saf fonksiyonlar).
import {
  calendarKey,
  eventRef,
  MODEL_PAYLOAD_MAX_CHARS,
  normalizeWriteText,
  parseEventRef,
  resolveCalendarKey,
  toModelCalendar,
  toModelEvent,
  toModelEventList,
  toModelListResult,
  toPlainText,
} from "../../lib/integrations/google-calendar/sanitize.ts";
import { GoogleCalendarError } from "../../lib/integrations/google-calendar/errors.ts";

// Görünmez karakterler kaynakta düz yazılmaz; kod noktasından üretilir.
const ch = (code) => String.fromCodePoint(code);

function calendarEvent(overrides = {}) {
  return {
    id: "abc123def",
    calendarId: "ali@example.com",
    title: "Proje toplantısı",
    start: { date: "2026-11-12", time: "10:00", iso: "2026-11-12T10:00:00+03:00" },
    end: { date: "2026-11-12", time: "11:00", iso: "2026-11-12T11:00:00+03:00" },
    allDay: false,
    recurring: false,
    busy: true,
    otherAttendeeCount: 0,
    isOrganizer: true,
    canEdit: true,
    createdByLumiMate: false,
    etag: '"3181161784712000"',
    htmlLink: "https://www.google.com/calendar/event?eid=abc",
    ...overrides,
  };
}

test("HTML açıklama: script/style içeriğiyle atılır, etiketler ayıklanır, varlıklar çözülür", () => {
  const html =
    '<p>Gündem:</p><script>alert("x")</script><style>p{color:red}</style><ul><li>Bütçe &amp; plan</li>' +
    "<li>Ali&#39;nin notu &quot;acil&quot;</li></ul>Satır<br>iki<!-- gizli yorum -->";
  assert.equal(toPlainText(html, { html: true, multiline: true }), 'Gündem:\nBütçe & plan\nAli\'nin notu "acil"\nSatır\niki');

  // Kaçışlı etiketler çözülünce de etiket olarak taşınmaz; tek geçiş: &amp;lt; → &lt; kalır.
  assert.equal(toPlainText("Önce &lt;b&gt;kalın&lt;/b&gt; sonra &amp;lt;", { html: true }), "Önce kalın sonra &lt;");
  // Kapanmamış etiket ve script sona kadar atılır.
  assert.equal(toPlainText('Not <a href="javascript:alert(1)"', { html: true }), "Not");
  assert.equal(toPlainText("Not <script>steal()", { html: true }), "Not");
  // Etiket olmayan "<" korunur.
  assert.equal(toPlainText("3 < 5 ve 5 > 3", { html: true }), "3 < 5 ve 5 > 3");
  // Başlık düz metindir: html seçeneği olmadan etiket benzeri metin aynen kalır.
  assert.equal(toPlainText("Toplantı <Proje X>"), "Toplantı <Proje X>");
});

test("kontrol, sıfır genişlikli ve yön karakterleri atılır; emoji ZWJ dizisi korunur; boşluk daralır", () => {
  const dirty = `Top\u0000lan${ch(0x200b)}tı${ch(0x202e)}${ch(0x2066)} \t\t yarın\u0007${ch(0xfeff)}`;
  assert.equal(toPlainText(dirty), "Toplantı yarın");
  const family = `Aile \u{1F468}${ch(0x200d)}\u{1F469}${ch(0x200d)}\u{1F467} yemeği`;
  assert.equal(toPlainText(family), family);
  assert.equal(toPlainText(`a\r\n\r\n\r\nb${ch(0x2028)}c`, { multiline: true }), "a\nb\nc");
  assert.equal(toPlainText("a\nb"), "a b");
  assert.equal(toPlainText(null), "");
  assert.equal(toPlainText(42), "");
});

test("bağlantılar ve e-postalar model görünümünde yer tutucuyla değişir", () => {
  const text =
    "Katıl: https://meet.google.com/abc-defg-hij?authuser=0 ya da meet.google.com/xyz-abcd-efg, " +
    "www.ornek.com/kayit, zoom.us/j/123456 mailto:veli@example.com yaz veli.yilmaz+is@sirket.com.tr adresine. " +
    "javascript:alert(1) data:text/html;base64,AAAA tel:+905551112233. Site: ornek.com";
  const redacted = toPlainText(text, { redactLinks: true });
  assert.equal(
    redacted,
    "Katıl: [bağlantı] ya da [bağlantı], [bağlantı], [bağlantı] [bağlantı] yaz [e-posta] adresine. " +
      "[bağlantı] [bağlantı] [bağlantı]. Site: ornek.com",
  );
  assert.doesNotMatch(redacted, /@|https?:|meet\.google|alert/);
  // Sona yapışan noktalama ve eşi olmayan parantez bağlantıdan sayılmaz; dengeli parantez bağlantının parçasıdır.
  assert.equal(
    toPlainText("(bkz. https://tr.wikipedia.org/wiki/Ankara_(il)). Bitti", { redactLinks: true }),
    "(bkz. [bağlantı]). Bitti",
  );
});

test("kırpma kod noktası güvenli ve '…' ile biter", () => {
  assert.equal(toPlainText("a".repeat(250), { maxLength: 200 }).length, 200);
  assert.ok(toPlainText("a".repeat(250), { maxLength: 200 }).endsWith("…"));
  const emoji = "\u{1F600}".repeat(10);
  const cut = toPlainText(emoji, { maxLength: 5 });
  assert.equal(Array.from(cut).length, 5);
  assert.equal(cut, `${"\u{1F600}".repeat(4)}…`);
  assert.equal(toPlainText("kısa", { maxLength: 200 }), "kısa");
});

test("toModelEvent: dar görünüm; e-posta, htmlLink, etag, takvim kimliği yok; katılımcı yalnız sayı", () => {
  const model = toModelEvent(
    calendarEvent({
      title: `Bütçe${ch(0x202e)} toplantısı https://evil.example/x`,
      location: "Ofis, kat 3 — ali@example.com",
      notes: "Ajanda:\nhttps://docs.google.com/document/d/1\n" + "x".repeat(800),
      otherAttendeeCount: 3,
      isOrganizer: false,
      canEdit: false,
      myResponse: "accepted",
      recurring: true,
      recurringEventId: "abc",
      createdByLumiMate: true,
    }),
    { calendarName: "İş" },
  );
  assert.equal(model.ref, `${calendarKey("ali@example.com")}:abc123def`);
  assert.equal(model.title, "Bütçe toplantısı [bağlantı]");
  assert.equal(model.location, "Ofis, kat 3 — [e-posta]");
  assert.equal(Array.from(model.notes).length, 500);
  assert.ok(model.notes.startsWith("Ajanda:\n[bağlantı]\nxxx"));
  assert.ok(model.notes.endsWith("…"));
  assert.equal(model.start, "2026-11-12 10:00");
  assert.equal(model.end, "2026-11-12 11:00");
  assert.equal(model.calendar, "İş");
  assert.equal(model.otherAttendees, 3);
  assert.equal(model.isOrganizer, false);
  assert.equal(model.canEdit, false);
  assert.equal(model.myResponse, "accepted");
  assert.equal(model.recurring, true);
  assert.equal(model.createdByLumiMate, true);

  const serialized = JSON.stringify(model);
  for (const forbidden of ["@", "htmlLink", "google.com/calendar", "etag", "3181161784712000", "calendarId", "recurringEventId"]) {
    assert.ok(!serialized.includes(forbidden), `${forbidden} sızmamalı`);
  }

  const allDayModel = toModelEvent(
    calendarEvent({
      title: "",
      allDay: true,
      start: { date: "2026-11-12", time: null, iso: "2026-11-12" },
      end: { date: "2026-11-13", time: null, iso: "2026-11-13" },
    }),
  );
  assert.equal(allDayModel.title, "(başlıksız)");
  assert.equal(allDayModel.start, "2026-11-12");
  assert.equal(allDayModel.end, "2026-11-13");
  assert.equal("otherAttendees" in allDayModel, false);
  assert.equal("calendar" in allDayModel, false);
});

test("takvim anahtarı kararlı, e-posta içermez ve geri çözülür; etkinlik tutamacı ayrıştırılır", () => {
  const key = calendarKey("ali@example.com");
  assert.match(key, /^c[0-9a-z]{1,8}$/);
  assert.equal(calendarKey("ali@example.com"), key);
  assert.notEqual(calendarKey("veli@example.com"), key);
  const calendars = [{ id: "veli@example.com" }, { id: "ali@example.com" }];
  assert.equal(resolveCalendarKey(key, calendars), calendars[1]);
  assert.equal(resolveCalendarKey("cyok", calendars), undefined);

  const ref = eventRef({ calendarId: "ali@example.com", id: "abc123_20261112T070000Z" });
  assert.deepEqual(parseEventRef(ref), { calendarKey: key, eventId: "abc123_20261112T070000Z" });
  assert.equal(parseEventRef("ali@example.com:abc"), null);
  assert.equal(parseEventRef("c123:"), null);
  assert.equal(parseEventRef(42), null);
});

test("toModelCalendar: e-posta adlı takvim adı modele sızmaz", () => {
  const primary = toModelCalendar({ id: "ali@example.com", name: "ali@example.com", primary: true, access: "owner", selected: true });
  assert.deepEqual(primary, { key: calendarKey("ali@example.com"), name: "Ana takvim", primary: true, access: "owner", selected: true });
  const shared = toModelCalendar({ id: "veli@example.com", name: "veli@example.com", primary: false, access: "reader", selected: true });
  assert.equal(shared.name, "Paylaşılan takvim");
  const named = toModelCalendar({ id: "x@group.calendar.google.com", name: `Spor${ch(0x200b)}`, primary: false, access: "writer", selected: false });
  assert.equal(named.name, "Spor");
});

test("model listesi ≈6000 karakter tavanı: önce notlar kısalır, sonra sondan kırpılır", () => {
  const events = Array.from({ length: 50 }, (_, index) =>
    calendarEvent({
      id: `event${String(index).padStart(3, "0")}`,
      title: `Etkinlik ${index}`,
      notes: "Uzun not ".repeat(60),
    }),
  );
  const list = toModelEventList(events);
  assert.equal(list.notesShortened, true);
  assert.equal(list.truncated, true);
  assert.ok(list.events.length > 10 && list.events.length < 50);
  assert.ok(JSON.stringify(list.events).length <= MODEL_PAYLOAD_MAX_CHARS);
  assert.equal(list.events[0].title, "Etkinlik 0");
  assert.ok(Array.from(list.events[0].notes).length <= 100);

  const small = toModelEventList(events.slice(0, 2));
  assert.equal(small.truncated, false);
  assert.equal(small.notesShortened, false);
  assert.equal(Array.from(small.events[0].notes).length, 500);
});

test("toModelListResult: zarf dahil tavan, okunamayan takvim adı e-posta göstermez", () => {
  const calendars = [
    { id: "ali@example.com", name: "ali@example.com", primary: true, access: "owner", selected: true },
    { id: "is@group.calendar.google.com", name: "İş", primary: false, access: "writer", selected: true },
  ];
  const events = Array.from({ length: 50 }, (_, index) =>
    calendarEvent({ id: `event${index}`, calendarId: index % 2 ? calendars[1].id : calendars[0].id, notes: "n".repeat(400) }),
  );
  const model = toModelListResult({
    events,
    truncated: false,
    totalFound: 50,
    failedCalendars: [{ calendarId: "veli@example.com", code: "forbidden" }, { calendarId: "is@group.calendar.google.com", name: "İş", code: "unavailable" }],
    calendars,
    skippedCalendarCount: 2,
  });
  const serialized = JSON.stringify(model);
  assert.ok(serialized.length <= MODEL_PAYLOAD_MAX_CHARS, String(serialized.length));
  assert.ok(!serialized.includes("@"));
  assert.equal(model.truncated, true);
  assert.equal(model.totalFound, 50);
  assert.equal(model.notesShortened, true);
  assert.equal(model.skippedCalendarCount, 2);
  assert.deepEqual(model.failedCalendars, [
    { calendar: calendarKey("veli@example.com"), reason: "forbidden" },
    { calendar: "İş", reason: "unavailable" },
  ]);
  assert.equal(model.events[0].calendar, "Ana takvim");
  assert.equal(model.events[1].calendar, "İş");
});

test("yazma metni: kontrol karakterleri atılır, sınır aşımı kırpılmaz hata olur", () => {
  assert.equal(normalizeWriteText(`  Diş\u0000hekimi ${ch(0x200b)} randevusu `, { label: "Başlık", maxLength: 200 }), "Dişhekimi randevusu");
  assert.equal(normalizeWriteText("a\n\n\nb", { label: "Not", maxLength: 200, multiline: true }), "a\nb");
  assert.equal(normalizeWriteText(undefined, { label: "Not", maxLength: 200 }), undefined);
  for (const [value, options] of [
    ["x".repeat(201), { label: "Başlık", maxLength: 200 }],
    ["   ", { label: "Başlık", maxLength: 200, required: true }],
    [undefined, { label: "Başlık", maxLength: 200, required: true }],
    [42, { label: "Başlık", maxLength: 200 }],
  ]) {
    assert.throws(() => normalizeWriteText(value, options), (error) => error instanceof GoogleCalendarError && error.code === "invalid");
  }
});
