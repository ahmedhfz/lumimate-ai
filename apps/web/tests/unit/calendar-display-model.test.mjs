import assert from "node:assert/strict";
import test from "node:test";

// Ayarlar › Bağlantılar › "Plan ve Bugün": takvim seçimi panelinin saf modeli (cevap doğrulama, kaydedilecek seçim).
const {
  initialSelection,
  MAX_SHOWN_CALENDARS,
  parseCalendarDisplayList,
  sameSelection,
  selectionNote,
  selectionToSave,
} = await import("../../components/settings/calendar-display-model.ts");

const CALENDARS = [
  { id: "ali@example.com", name: "Kişisel", primary: true, shown: true },
  { id: "is@group.calendar.google.com", name: "İş", primary: false, shown: false },
  { id: "aile@group.calendar.google.com", name: "Aile", primary: false, shown: false },
];

test("liste cevabı: özellik kapalı, etkin değil, bozuk satır atılır, biçimsiz cevap null", () => {
  assert.deepEqual(parseCalendarDisplayList({ enabled: false }), { status: "disabled", calendars: [] });
  assert.deepEqual(parseCalendarDisplayList({ enabled: true, status: "needs_reauth", calendars: [] }), { status: "needs_reauth", calendars: [] });
  assert.equal(parseCalendarDisplayList({ enabled: true, status: "active" }), null);
  assert.equal(parseCalendarDisplayList("x"), null);
  const parsed = parseCalendarDisplayList({ enabled: true, status: "active", calendars: [...CALENDARS, { id: 4 }, { id: "x" }] });
  assert.deepEqual(parsed.calendars, CALENDARS);
});

test("kaydedilecek seçim: yalnız birincil → varsayılan (null), hiçbiri → boş dizi, diğerleri liste sırasıyla", () => {
  assert.equal(selectionToSave(CALENDARS, new Set(["ali@example.com"])), null);
  assert.deepEqual(selectionToSave(CALENDARS, new Set()), []);
  assert.deepEqual(selectionToSave(CALENDARS, new Set(["aile@group.calendar.google.com", "ali@example.com"])), [
    "ali@example.com",
    "aile@group.calendar.google.com",
  ]);
  assert.deepEqual(selectionToSave(CALENDARS, new Set(["is@group.calendar.google.com", "silinmis"])), ["is@group.calendar.google.com"]);
});

test("başlangıç seçimi, değişiklik denetimi ve not", () => {
  const initial = initialSelection(CALENDARS);
  assert.deepEqual([...initial], ["ali@example.com"]);
  assert.equal(sameSelection(initial, new Set(["ali@example.com"])), true);
  assert.equal(sameSelection(initial, new Set(["ali@example.com", "x"])), false);
  assert.equal(selectionNote(0), "Hiçbir takvim seçili değil: Plan ve Bugün'de etkinlik görünmez.");
  assert.equal(selectionNote(1), "1 takvim seçili.");
  assert.equal(selectionNote(3), "3 takvim seçili.");
  assert.equal(selectionNote(MAX_SHOWN_CALENDARS), "En fazla 10 takvim seçilebilir.");
});
