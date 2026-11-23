import assert from "node:assert/strict";
import test from "node:test";

// Ayarlar › Bağlantılar › "Plan ve Bugün": takvim seçimi panelinin saf modeli. Bütün Google hesaplarının takvimleri hesap
// başlıklarıyla gruplanır; seçim bütün hesaplarda toplam en çok 10; Kaydet tek istekle bütün hesapları yazar.
const {
  accountGroupNote,
  displaySaveFailure,
  displaySelectionCount,
  initialChoices,
  isSelectionFull,
  lockedSelectionCount,
  MAX_SHOWN_CALENDARS,
  mergeChoices,
  parseCalendarDisplayList,
  sameChoices,
  sameSelection,
  selectionNote,
  selectionToSave,
  selectionsToSave,
  toggleChoice,
  totalChosen,
} = await import("../../components/settings/calendar-display-model.ts");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

const CALENDARS = [
  { id: "ali@example.com", name: "Kişisel", primary: true, shown: true },
  { id: "is@group.calendar.google.com", name: "İş", primary: false, shown: false },
  { id: "aile@group.calendar.google.com", name: "Aile", primary: false, shown: false },
];

function rawAccount(overrides = {}) {
  return { id: A, email: "ali@gmail.com", status: "active", isDefault: true, calendars: CALENDARS, selection: null, error: null, ...overrides };
}

function calendars(prefix, count, shown = 0) {
  return Array.from({ length: count }, (_, index) => ({ id: `${prefix}-${index}`, name: `${prefix} ${index}`, primary: index === 0, shown: index < shown }));
}

function ready(id, list, overrides = {}) {
  return { id, email: `${id}@gmail.com`, isDefault: false, state: "ready", calendars: list, selection: null, ...overrides };
}

test("liste cevabı: özellik kapalı, hesap durumları, bozuk satırlar atılır, biçimsiz cevap null", () => {
  assert.deepEqual(parseCalendarDisplayList({ enabled: false }), { status: "disabled" });
  assert.equal(parseCalendarDisplayList({ enabled: true }), null, "accounts dizisi zorunlu");
  assert.equal(parseCalendarDisplayList({ enabled: true, status: "active", calendars: CALENDARS }), null, "eski tek hesap biçimi okunmaz");
  assert.equal(parseCalendarDisplayList("x"), null);

  const parsed = parseCalendarDisplayList({
    enabled: true,
    maxDisplayCalendars: 10,
    accounts: [
      rawAccount({ calendars: [...CALENDARS, { id: 4 }, { id: "x" }, { ...CALENDARS[0] }] }),
      rawAccount({ id: B, email: "is@sirket.com", isDefault: false, calendars: [], selection: ["a", "b"], status: "needs_reauth" }),
      rawAccount({ id: C, email: " ", isDefault: false, calendars: CALENDARS, selection: [], error: "rate_limited" }),
      { id: "", status: "active" },
      rawAccount({ id: "bozuk", status: "connected" }),
    ],
  });
  assert.equal(parsed.status, "ready");
  assert.equal(parsed.maxTotal, 10);
  assert.deepEqual(parsed.accounts, [
    { id: A, email: "ali@gmail.com", isDefault: true, state: "ready", calendars: CALENDARS, selection: null },
    { id: B, email: "is@sirket.com", isDefault: false, state: "needs_reauth", calendars: [], selection: ["a", "b"] },
    // Okunamayan hesabın takvimleri gösterilmez (seçilemez); kayıtlı seçimi korunur.
    { id: C, email: "Google hesabı", isDefault: false, state: "unavailable", calendars: [], selection: [] },
  ]);
  assert.equal(parseCalendarDisplayList({ enabled: true, accounts: [] }).maxTotal, MAX_SHOWN_CALENDARS, "sınır yedeği 10");
});

test("seçim sayımı veritabanıyla aynı: null = birincil (1), [] = 0, dizi = uzunluğu", () => {
  assert.equal(displaySelectionCount(null), 1);
  assert.equal(displaySelectionCount([]), 0);
  assert.equal(displaySelectionCount(["a", "b", "c"]), 3);
  const accounts = [
    ready(A, calendars("a", 3, 2)),
    { ...ready(B, []), state: "needs_reauth", selection: null },
    { ...ready(C, []), state: "unavailable", selection: ["x", "y"] },
  ];
  assert.equal(lockedSelectionCount(accounts), 3);
  const choices = initialChoices(accounts);
  assert.deepEqual([...choices.keys()], [A], "yalnız seçilebilir hesaplar");
  assert.equal(totalChosen(accounts, choices), 5);
});

test("toplam 10: bir hesapta 6, diğerinde 4 seçiliyken başka takvim eklenemez; kaldırınca yine eklenir", () => {
  const accounts = [ready(A, calendars("a", 8, 6)), ready(B, calendars("b", 5, 4))];
  let choices = initialChoices(accounts);
  assert.equal(totalChosen(accounts, choices), 10);
  assert.equal(isSelectionFull(accounts, choices, 10), true);

  const blocked = toggleChoice(accounts, choices, A, "a-7", 10);
  assert.equal(blocked, choices, "dolu: seçim aynen döner");
  const blockedOther = toggleChoice(accounts, choices, B, "b-4", 10);
  assert.equal(blockedOther, choices, "sınır hesap başına değil, toplam");

  choices = toggleChoice(accounts, choices, B, "b-1", 10);
  assert.equal(totalChosen(accounts, choices), 9);
  choices = toggleChoice(accounts, choices, A, "a-7", 10);
  assert.equal(totalChosen(accounts, choices), 10);
  assert.ok(choices.get(A).has("a-7"));
});

test("toplam 10: seçilemeyen hesabın kayıtlı seçimi de sayılır; o hesapta ve listede olmayan takvimde değişiklik yok", () => {
  const accounts = [ready(A, calendars("a", 10, 7)), { ...ready(B, []), state: "needs_reauth", selection: ["b-0", "b-1", "b-2"] }];
  let choices = initialChoices(accounts);
  assert.equal(totalChosen(accounts, choices), 10);
  assert.equal(toggleChoice(accounts, choices, A, "a-8", 10), choices);
  assert.equal(toggleChoice(accounts, choices, B, "b-0", 10), choices, "yeniden bağlanmalı hesap seçilemez");
  assert.equal(toggleChoice(accounts, choices, A, "olmayan", 10), choices);
  assert.equal(toggleChoice(accounts, choices, "yok", "a-0", 10), choices);
  choices = toggleChoice(accounts, choices, A, "a-0", 10);
  assert.equal(totalChosen(accounts, choices), 9);
});

test("kaydedilecek seçim (hesap başına): yalnız birincil → varsayılan (null), hiçbiri → boş dizi, diğerleri liste sırasıyla", () => {
  assert.equal(selectionToSave(CALENDARS, new Set(["ali@example.com"])), null);
  assert.deepEqual(selectionToSave(CALENDARS, new Set()), []);
  assert.deepEqual(selectionToSave(CALENDARS, new Set(["aile@group.calendar.google.com", "ali@example.com"])), [
    "ali@example.com",
    "aile@group.calendar.google.com",
  ]);
  assert.deepEqual(selectionToSave(CALENDARS, new Set(["is@group.calendar.google.com", "silinmis"])), ["is@group.calendar.google.com"]);
});

test("tek PUT gövdesi: seçilebilir bütün hesaplar birlikte; seçilemeyenler gönderilmez (seçimleri korunur)", () => {
  const accounts = [
    ready(A, calendars("a", 3, 1)),
    ready(B, calendars("b", 3, 0)),
    { ...ready(C, []), state: "unavailable", selection: ["c-1"] },
  ];
  let choices = initialChoices(accounts);
  // A'dan B'ye taşıma: ara toplam 10'u aşmasın diye iki hesap aynı istekte.
  choices = toggleChoice(accounts, choices, A, "a-0", 10);
  choices = toggleChoice(accounts, choices, B, "b-2", 10);
  assert.deepEqual(selectionsToSave(accounts, choices), [
    { accountId: A, calendarIds: [] },
    { accountId: B, calendarIds: ["b-2"] },
  ]);
  assert.deepEqual(selectionsToSave(accounts, initialChoices(accounts)), [
    { accountId: A, calendarIds: null },
    { accountId: B, calendarIds: [] },
  ]);
});

test("değişiklik denetimi bütün hesaplarda", () => {
  const accounts = [ready(A, calendars("a", 3, 1)), ready(B, calendars("b", 3, 1))];
  const initial = initialChoices(accounts);
  assert.equal(sameChoices(initial, initialChoices(accounts)), true);
  const changed = toggleChoice(accounts, initial, B, "b-2", 10);
  assert.equal(sameChoices(initial, changed), false);
  assert.equal(sameChoices(initial, toggleChoice(accounts, changed, B, "b-2", 10)), true, "geri alınan değişiklik değişiklik değildir");
  assert.equal(sameSelection(new Set(["a"]), new Set(["a"])), true);
  assert.equal(sameSelection(new Set(["a"]), new Set(["a", "b"])), false);
});

test("yeniden okuma: kaydedilmemiş seçim korunur, listeden düşen takvim atılır, yeni okunabilen hesap sunucuyla başlar", () => {
  const before = [ready(A, calendars("a", 4, 1)), { ...ready(B, []), state: "unavailable", selection: ["b-1"] }];
  let choices = initialChoices(before);
  choices = toggleChoice(before, choices, A, "a-2", 10);
  choices = toggleChoice(before, choices, A, "a-3", 10);
  const after = [
    ready(A, calendars("a", 3, 1)), // a-3 artık listede yok
    ready(B, calendars("b", 3).map((calendar) => ({ ...calendar, shown: calendar.id === "b-1" }))), // artık okunabiliyor
  ];
  const merged = mergeChoices(before, choices, after);
  assert.deepEqual([...merged.get(A)].sort(), ["a-0", "a-2"]);
  assert.deepEqual([...merged.get(B)], ["b-1"]);
});

test("notlar: seçim sayısı, toplam sınırı ve seçilemeyen hesabın grubu", () => {
  assert.equal(selectionNote(0), "Hiçbir takvim seçili değil: Plan ve Bugün'de etkinlik görünmez.");
  assert.equal(selectionNote(1), "1 takvim seçili.");
  assert.equal(selectionNote(3), "3 takvim seçili.");
  assert.equal(selectionNote(MAX_SHOWN_CALENDARS), "En fazla 10 takvim seçilebilir.");
  assert.equal(selectionNote(10, 10, true), "Bütün hesaplarda toplam en fazla 10 takvim seçilebilir.");

  assert.equal(accountGroupNote(ready(A, CALENDARS)), null);
  assert.equal(accountGroupNote(ready(A, [])), "Bu hesapta gösterilebilecek takvim yok.");
  assert.equal(
    accountGroupNote({ ...ready(B, []), state: "needs_reauth", selection: null }),
    "Bu hesap yeniden bağlanana kadar takvimleri seçilemez. Önceki seçimi (1 takvim) korunur.",
  );
  assert.equal(accountGroupNote({ ...ready(B, []), state: "needs_reauth", selection: [] }), "Bu hesap yeniden bağlanana kadar takvimleri seçilemez.");
  assert.equal(
    accountGroupNote({ ...ready(C, []), state: "unavailable", selection: ["x", "y"] }),
    "Bu hesabın takvimleri şu an okunamadı. Önceki seçimi (2 takvim) korunur.",
  );
});

test("kaydetme reddi: sınır ve artık olmayan hesap listeyi yeniden okutur; diğerleri yalnız mesaj", () => {
  assert.deepEqual(displaySaveFailure(409, { code: "display_limit" }), {
    message: "Seçim 10 takvimi aşıyor. Birkaç takvimi kaldırıp tekrar kaydet.",
    reload: true,
  });
  assert.equal(displaySaveFailure(404, { code: "account_not_found" }).reload, true);
  assert.deepEqual(displaySaveFailure(404, { error: "Bulunamadı." }), { message: "Google Takvim şu an kullanılamıyor.", reload: false });
  assert.deepEqual(displaySaveFailure(500, null), { message: "Seçim kaydedilemedi. Tekrar dene.", reload: false });
  assert.deepEqual(displaySaveFailure(400, { error: "x" }).reload, false);
});
