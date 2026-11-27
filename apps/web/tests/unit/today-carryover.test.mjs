import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// "Dünden kalanlar" ve "Günü kapat" (Bugün): pencere, seçici, "bugüne al" saatleri, kapanış modeli, toast metinleri ve
// görev listesinin okunan aralığı. Saf modeller; ağ ve veritabanına gidilmez.
registerRouteHooks();

const {
  CLOSE_DAY_FROM_MINUTES,
  carryoverDayLabel,
  carryoverTitle,
  carryoverWindow,
  closeDayModel,
  closeDayPreselected,
  coversCarryover,
  moveToastText,
  previewTitles,
  selectCarryoverTasks,
  shouldOfferCloseDay,
  todaySlots,
} = await import("../../components/dashboard/today/carryover-model.ts");
const { isTaskMissed } = await import("../../components/dashboard/today/today-model.ts");
const { CARRYOVER_DAYS, getMonthGridRange, getTaskListRange } = await import("../../lib/features/date/range.ts");
const { readCloseDay } = await import("../../lib/quick-entry.ts");

const TODAY = "2026-11-16"; // Pazartesi

const at = (clock) => {
  const [hours, minutes] = clock.split(":").map(Number);
  return hours * 60 + minutes;
};

let seq = 0;
function task(dueDate, start, end, overrides = {}) {
  seq += 1;
  return {
    id: `t${seq}`,
    title: `Görev ${seq}`,
    description: "",
    category: "İş",
    color: "blue",
    scope: "task",
    priority: "medium",
    dueDate,
    startTime: start,
    endTime: end ?? "10:00",
    hasEndTime: end !== null,
    status: "todo",
    createdAt: "2026-11-01T08:00:00Z",
    xpReward: 20,
    ...overrides,
  };
}

const recurrence = (occurrenceDate) => ({
  kind: "daily",
  weekdays: [],
  monthDay: null,
  endsOn: null,
  id: "r1",
  active: true,
  occurrenceDate,
});

// --- Pencere ve seçici ----------------------------------------------------------------

test("carryoverWindow bugünden önceki 7 günü kapsar, bugünü kapsamaz", () => {
  assert.equal(CARRYOVER_DAYS, 7);
  assert.deepEqual(carryoverWindow(TODAY), { from: "2026-11-09", to: "2026-11-15" });
});

test("selectCarryoverTasks açık, tekrarsız ve penceredeki görevleri en yakın gün önce verir", () => {
  const yesterdayLate = task("2026-11-15", "18:00", "19:00");
  const yesterdayEarly = task("2026-11-15", "09:00", "10:00");
  const friday = task("2026-11-13", "14:00", null);
  const done = task("2026-11-15", "08:00", "08:30", { status: "done" });
  const inProgress = task("2026-11-14", "11:00", "12:00", { status: "in_progress" });
  const recurring = task("2026-11-15", "07:00", "07:30", { recurrence: recurrence("2026-11-15") });
  // Ertelenmiş tekrar örneği de birikmez.
  const movedRecurring = task("2026-11-14", "07:00", "07:30", { recurrence: recurrence("2026-11-12") });
  const tooOld = task("2026-11-08", "10:00", "11:00");
  const todays = task(TODAY, "10:00", "11:00");
  const future = task("2026-11-17", "10:00", "11:00");

  const result = selectCarryoverTasks(
    [tooOld, friday, yesterdayLate, done, recurring, movedRecurring, todays, future, yesterdayEarly, inProgress],
    TODAY,
  );
  assert.deepEqual(
    result.map((item) => item.id),
    [yesterdayEarly.id, yesterdayLate.id, inProgress.id, friday.id],
  );
  assert.deepEqual(selectCarryoverTasks([yesterdayLate], "geçersiz"), []);
});

test("coversCarryover pencereyi tam kapsamayan listede false (eksik liste 'kalan yok' sanılmaz)", () => {
  assert.equal(coversCarryover({ from: "2026-11-09", to: "2026-12-20" }, TODAY), true);
  assert.equal(coversCarryover({ from: "2026-11-10", to: "2026-12-20" }, TODAY), false);
  assert.equal(coversCarryover({ from: "2026-11-01", to: "2026-11-14" }, TODAY), false);
  assert.equal(coversCarryover(null, TODAY), false);
});

test("carryoverTitle ve gün etiketi: dün, hafta içi gün adı, daha eskisi tarih", () => {
  const yesterday = task("2026-11-15", "09:00", "10:00");
  const older = task("2026-11-12", "09:00", "10:00");
  assert.equal(carryoverTitle([yesterday], TODAY), "Dünden kalanlar");
  assert.equal(carryoverTitle([yesterday, older], TODAY), "Önceki günlerden kalanlar");
  assert.equal(carryoverDayLabel("2026-11-15", TODAY), "Dün");
  assert.equal(carryoverDayLabel("2026-11-13", TODAY), "Cuma");
  assert.equal(carryoverDayLabel("2026-11-10", TODAY), "Salı");
  assert.equal(carryoverDayLabel("2026-11-09", TODAY), "9 Kasım");
});

test("previewTitles iki göreve kadar adları, daha çoğunda ilk adı ve 've N görev daha'yı yazar", () => {
  const list = [
    task("2026-11-15", "09:00", "10:00", { title: "Faturayı öde" }),
    task("2026-11-15", "10:00", "11:00", { title: "Kitap iadesi" }),
    task("2026-11-14", "10:00", "11:00", { title: "Oda" }),
    task("2026-11-14", "12:00", "13:00", { title: "Mutfak" }),
  ];
  assert.equal(previewTitles(list.slice(0, 1)), "Faturayı öde");
  assert.equal(previewTitles(list.slice(0, 2)), "Faturayı öde, Kitap iadesi");
  assert.equal(previewTitles(list.slice(0, 3)), "Faturayı öde ve 2 görev daha");
  assert.equal(previewTitles(list), "Faturayı öde ve 3 görev daha");
});

// --- Bugüne al: saatler ----------------------------------------------------------------

test("todaySlots saati geçmemiş ya da süren görevin saatine dokunmaz", () => {
  const later = task("2026-11-15", "18:00", "19:00");
  const running = task("2026-11-15", "15:30", "17:00");
  const slots = todaySlots([later, running], at("16:10"));
  assert.equal(slots.size, 0);
});

test("todaySlots saati geçmiş görevleri sıradaki yarım saatten art arda dizer, süreyi korur", () => {
  const morning = task("2026-11-15", "09:00", "10:00");
  const noon = task("2026-11-14", "12:00", "12:45");
  const noEnd = task("2026-11-15", "08:00", null);
  const slots = todaySlots([morning, noon, noEnd], at("16:10"));
  // Eski saat sırası: 08:00 (bitişsiz, yarım saat yer), 09:00 (1 sa), 12:00 (45 dk).
  assert.deepEqual(slots.get(noEnd.id), { startTime: "16:30", endTime: "" });
  assert.deepEqual(slots.get(morning.id), { startTime: "17:00", endTime: "18:00" });
  assert.deepEqual(slots.get(noon.id), { startTime: "18:00", endTime: "18:45" });
});

test("todaySlots gece geç saatte 23:30'u aşmaz, bitişi gün sonunda (23:59) keser; saat bilinmiyorsa dokunmaz", () => {
  const long = task("2026-11-15", "09:00", "11:00");
  const short = task("2026-11-15", "12:00", "12:15");
  const slots = todaySlots([long, short], at("23:20"));
  assert.deepEqual(slots.get(long.id), { startTime: "23:30", endTime: "23:59" });
  // Kısa görev süresini korur (henüz başlamadı).
  assert.deepEqual(slots.get(short.id), { startTime: "23:30", endTime: "23:45" });
  assert.equal(todaySlots([long], null).size, 0);
});

test("todaySlots günde yer kalmadıysa saatli görevi gün sonuna kadar sürdürür: bugüne alınan görev hemen kaçmaz", () => {
  const long = task("2026-11-15", "09:00", "11:00");
  const short = task("2026-11-15", "12:00", "12:15");
  const noEnd = task("2026-11-15", "08:00", null);
  for (const clock of ["23:46", "23:59"]) {
    const slots = todaySlots([long, short, noEnd], at(clock));
    assert.deepEqual(slots.get(long.id), { startTime: "23:30", endTime: "23:59" }, clock);
    assert.deepEqual(slots.get(short.id), { startTime: "23:30", endTime: "23:59" }, clock);
    for (const moved of [long, short]) {
      const placed = { ...moved, ...slots.get(moved.id), dueDate: TODAY };
      assert.equal(isTaskMissed(placed, at(clock)), false, `${clock} ${moved.title}`);
    }
    // Bitişsiz görev bir andır, bitişsiz kalır (23:30'dan sonra alınınca saati geçmiş kalır).
    assert.deepEqual(slots.get(noEnd.id), { startTime: "23:30", endTime: "" }, clock);
  }
  // 23:40'ta kısa görev süresini korur ve şu an sürer.
  assert.deepEqual(todaySlots([short], at("23:40")).get(short.id), { startTime: "23:30", endTime: "23:45" });
});

// --- Günü kapat ----------------------------------------------------------------

test("closeDayModel tekrarlıları taşımaz, biten ve toplam görevi sayar", () => {
  const done = task(TODAY, "08:00", "09:00", { status: "done" });
  const open = task(TODAY, "14:00", "15:00");
  const late = task(TODAY, "21:00", null);
  const recurring = task(TODAY, "07:00", "07:30", { recurrence: recurrence(TODAY) });
  const model = closeDayModel([done, recurring, open, late]);
  assert.deepEqual(
    model.movable.map((item) => item.id),
    [open.id, late.id],
  );
  assert.equal(model.recurringCount, 1);
  assert.equal(model.doneCount, 1);
  assert.equal(model.totalCount, 4);
});

test("shouldOfferCloseDay yalnız akşam, saati gelmiş taşınacak görev varken ve gün kapatılmadıysa", () => {
  const model = closeDayModel([task(TODAY, "14:00", "15:00")]);
  const empty = closeDayModel([task(TODAY, "14:00", "15:00", { status: "done" })]);
  const laterTonight = closeDayModel([task(TODAY, "22:30", null)]);
  assert.equal(CLOSE_DAY_FROM_MINUTES, at("20:00"));
  assert.equal(shouldOfferCloseDay(model, at("19:59"), false), false);
  assert.equal(shouldOfferCloseDay(model, at("20:00"), false), true);
  assert.equal(shouldOfferCloseDay(model, at("23:30"), true), false);
  assert.equal(shouldOfferCloseDay(empty, at("21:00"), false), false);
  assert.equal(shouldOfferCloseDay(model, null, false), false);
  // Kalan tek görev akşamın ilerisindeyse giriş çıkmaz; saati gelince çıkar.
  assert.equal(shouldOfferCloseDay(laterTonight, at("21:00"), false), false);
  assert.equal(shouldOfferCloseDay(laterTonight, at("22:30"), false), true);
});

test("closeDayPreselected saati gelmiş (kaçırılan ya da süren) görevleri seçer, akşamın ilerisini seçmez", () => {
  const missed = task(TODAY, "14:00", "15:00");
  const running = task(TODAY, "20:45", "22:00");
  const later = task(TODAY, "22:30", null);
  assert.deepEqual(
    closeDayPreselected([missed, running, later], at("21:10")).map((item) => item.id),
    [missed.id, running.id],
  );
  assert.equal(closeDayPreselected([missed, later], null).length, 2);
});

test("moveToastText bugüne 'alındı', başka güne ertelemeyle aynı dili kullanır", () => {
  assert.equal(moveToastText(TODAY, TODAY, 1, 1), "Görev bugüne alındı");
  assert.equal(moveToastText(TODAY, TODAY, 3, 3), "3 görev bugüne alındı");
  assert.equal(moveToastText(TODAY, TODAY, 2, 3), "2 görev bugüne alındı, 1 görev alınamadı");
  assert.equal(moveToastText("2026-11-17", TODAY, 1, 1), "Görev yarına ertelendi");
  assert.equal(moveToastText("2026-11-17", TODAY, 3, 3), "3 görev yarına taşındı");
  assert.equal(moveToastText("2026-11-17", TODAY, 2, 3), "2 görev yarına taşındı, 1 görev taşınamadı");
});

test("readCloseDay yalnız ?close=day'i kabul eder", () => {
  assert.equal(readCloseDay(new URLSearchParams("close=day")), true);
  assert.equal(readCloseDay(new URLSearchParams("close=week")), false);
  assert.equal(readCloseDay(new URLSearchParams("")), false);
});

// --- Görev listesinin aralığı ----------------------------------------------------------------

test("getTaskListRange bugünü içeren ızgarayı 'Dünden kalanlar' penceresi kadar geriye uzatır", () => {
  // 1 Aralık 2026 salı: ızgara 30 Kasım pazartesi başlar; pencere 24 Kasım'a uzanır.
  assert.deepEqual(getMonthGridRange("2026-12-01"), { from: "2026-11-30", to: "2027-01-10" });
  assert.deepEqual(getTaskListRange("2026-12-01", "2026-12-01"), { from: "2026-11-24", to: "2027-01-10" });
  // Ayın ortasında ızgara pencereyi zaten kapsar: aralık değişmez (Plan ile aynı istek).
  assert.deepEqual(getTaskListRange(TODAY, TODAY), getMonthGridRange(TODAY));
  // Bugünü içermeyen ay (Plan'da başka ay) olduğu gibi kalır.
  assert.deepEqual(getTaskListRange("2027-02-10", TODAY), getMonthGridRange("2027-02-10"));
  // Aynı ayın başka günü bugünkü aralıkla aynıdır (Bugün ⇄ Plan geçişinde istek atılmaz).
  assert.deepEqual(getTaskListRange("2026-12-20", "2026-12-01"), getTaskListRange("2026-12-01", "2026-12-01"));
});

test("getTaskListRange her ay için RPC sınırında (≤ 63 gün) kalır", () => {
  const dayMs = 86_400_000;
  for (let month = 0; month < 24; month += 1) {
    const year = 2026 + Math.floor(month / 12);
    const first = `${year}-${String((month % 12) + 1).padStart(2, "0")}-01`;
    for (let offset = 0; offset < 7; offset += 1) {
      const today = new Date(Date.parse(`${first}T00:00:00Z`) + offset * dayMs).toISOString().slice(0, 10);
      const range = getTaskListRange(today, today);
      const days = (Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / dayMs + 1;
      assert.ok(days <= 63, `${today}: ${days} gün`);
      assert.ok(coversCarryover(range, today), `${today}: pencere kapsanmalı`);
    }
  }
});
