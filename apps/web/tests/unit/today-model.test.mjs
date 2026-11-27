import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Bugün / Gün Akışı odak sırası, kaçırılanlar, Lumi önerisi eylemleri, komut paleti sıralaması ve klavye kısayolları:
// saf modeller. Dosyalar "@/..." içe aktardığı için kancalar yüklenir; ağ ve veritabanına gidilmez.
registerRouteHooks();

const {
  breakSlot,
  dayNowMinutes,
  etaLabel,
  flowCardLabel,
  flowLegendItems,
  flowLiquidRuns,
  flowStates,
  isTaskInProgress,
  isTaskMissed,
  missedTasks,
  pickFocusTask,
  pickPostponeCandidate,
} = await import("../../components/dashboard/today/today-model.ts");
const { defaultTaskTimes } = await import("../../components/tasks/task-visuals.ts");
const { mapTaskListRows } = await import("../../lib/features/tasks/mappers.ts");
const { buildSuggestions } = await import("../../lib/dashboard-data.ts");
const { getTodayDateKey } = await import("../../lib/features/date/today-key.ts");
const { buildPaletteGroups, matchScore } = await import("../../components/layout/command-palette-model.ts");
const { goShortcutHint, goShortcutTarget, shortcutLetter } = await import("../../components/layout/shortcuts.ts");

const at = (clock) => {
  const [hours, minutes] = clock.split(":").map(Number);
  return hours * 60 + minutes;
};

let seq = 0;
function task(start, end, overrides = {}) {
  seq += 1;
  return {
    id: `t${seq}`,
    title: `Görev ${seq}`,
    description: "",
    category: "İş",
    color: "blue",
    scope: "task",
    priority: "medium",
    dueDate: "2026-11-02",
    startTime: start,
    endTime: end ?? "10:00",
    hasEndTime: end !== null,
    status: "todo",
    createdAt: "2026-11-01T08:00:00Z",
    xpReward: 20,
    ...overrides,
  };
}

// --- Odak sırası ----------------------------------------------------------------

test("pickFocusTask süresi geçmiş göreve takılmaz: önce şu an süren görev", () => {
  const overdue = task("13:00", "13:30");
  const running = task("16:30", "17:45");
  const later = task("18:30", "19:00");
  assert.equal(pickFocusTask([overdue, running, later], at("17:10")).id, running.id);
});

test("pickFocusTask süren görev yoksa en yakın gelecek görevi seçer", () => {
  const overdue = task("13:00", "13:30");
  const later = task("20:00", "21:00");
  const next = task("18:30", "19:00");
  // Liste saat sırasında olmasa da en yakın başlangıç seçilir.
  assert.equal(pickFocusTask([overdue, later, next], at("17:50")).id, next.id);
});

test("pickFocusTask iç içe süren görevlerde en erken biteni seçer", () => {
  const long = task("09:00", "18:00");
  const short = task("16:30", "17:00");
  assert.equal(pickFocusTask([long, short], at("16:45")).id, short.id);
});

test("pickFocusTask tamamlanan görevi ve yalnız kaçırılan kalmışsa hiçbirini seçmez", () => {
  const done = task("17:00", "18:00", { status: "done" });
  const overdue = task("09:00", "10:00");
  assert.equal(pickFocusTask([done, overdue], at("17:30")), null);
  assert.equal(pickFocusTask([], at("12:00")), null);
});

test("pickFocusTask saat bilinmiyorken (null) ilk açık görevi verir", () => {
  const done = task("08:00", "08:30", { status: "done" });
  const first = task("09:00", "10:00");
  assert.equal(pickFocusTask([done, first, task("11:00", "12:00")], null).id, first.id);
});

test("bitişsiz görev başlangıç dakikasında sürer, sonra kaçırılır", () => {
  const noEnd = task("22:00", null);
  assert.equal(isTaskInProgress(noEnd, at("22:00")), true);
  assert.equal(isTaskMissed(noEnd, at("22:00")), false);
  assert.equal(isTaskMissed(noEnd, at("22:01")), true);
  assert.equal(pickFocusTask([noEnd], at("21:00")).id, noEnd.id);
});

test("23:59'da biten görev gün sonuna kadar sürer: 23:59'da da 'Şimdi', geçmiş günde kaçırılmış", () => {
  const night = task("23:30", "23:59");
  assert.equal(isTaskInProgress(night, at("23:59")), true);
  assert.equal(isTaskMissed(night, at("23:59")), false);
  assert.equal(pickFocusTask([night], at("23:59")).id, night.id);
  assert.equal(etaLabel(night, at("23:59")), "Şimdi");
  // Ertesi gün (seçili gün geçmişte) kaçırılmıştır.
  assert.equal(isTaskMissed(night, dayNowMinutes("2026-11-02", "2026-11-03", at("00:05"))), true);
  // 23:59'dan önce biten görevin kuralı değişmedi.
  const late = task("23:00", "23:45");
  assert.equal(isTaskMissed(late, at("23:45")), true);
  assert.equal(isTaskMissed(late, at("23:44")), false);
});

test("Bugün'den eklenen görev (varsayılan saat) günün hiçbir dakikasında doğar doğmaz kaçırılmış sayılmaz", () => {
  const today = "2026-11-02";
  for (let minute = 0; minute < 24 * 60; minute += 1) {
    const times = defaultTaskTimes(today, today, minute);
    const created = task(times.startTime, times.endTime);
    const label = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
    assert.equal(isTaskMissed(created, minute), false, `${label} → ${times.startTime}–${times.endTime}`);
    // Bugün'de "Sıradaki" kartına gelir (önce şu an süren, yoksa en yakın gelecek görev).
    assert.equal(pickFocusTask([created], minute)?.id, created.id, label);
  }
  // Sınırlar: 23:40 / 23:46 / 23:59 şimdi süren görev, 00:00 yarım saat sonra.
  for (const clock of ["23:40", "23:46", "23:59"]) {
    const times = defaultTaskTimes(today, today, at(clock));
    assert.equal(isTaskInProgress(task(times.startTime, times.endTime), at(clock)), true, clock);
  }
  const midnight = defaultTaskTimes(today, today, at("00:00"));
  assert.equal(etaLabel(task(midnight.startTime, midnight.endTime), at("00:00")), "30 dk sonra");
});

test("missedTasks yalnız süresi geçmiş açık görevleri saat sırasıyla verir", () => {
  const a = task("08:00", "08:30");
  const b = task("09:00", "09:30", { status: "done" });
  const c = task("13:00", "13:30");
  const running = task("16:30", "17:45");
  assert.deepEqual(
    missedTasks([a, b, c, running], at("17:10")).map((item) => item.id),
    [a.id, c.id],
  );
  assert.deepEqual(missedTasks([a, c], null), []);
});

test("dayNowMinutes geçmiş günde her şeyi kaçırılmış, gelecek günde ileride sayar", () => {
  const overdue = task("09:00", "10:00");
  const evening = task("20:00", "21:00");
  const past = dayNowMinutes("2026-11-01", "2026-11-02", at("12:00"));
  const future = dayNowMinutes("2026-11-03", "2026-11-02", at("12:00"));
  assert.equal(dayNowMinutes("2026-11-02", "2026-11-02", at("12:00")), at("12:00"));
  assert.equal(pickFocusTask([overdue, evening], past), null);
  assert.equal(missedTasks([overdue, evening], past).length, 2);
  assert.equal(pickFocusTask([overdue, evening], future).id, overdue.id);
  assert.equal(missedTasks([overdue, evening], future).length, 0);
});

// --- Gün Akışı: durumlar, etiketler ve yoldaki sıvı -------------------------------------------------------------

/** Gün Akışı'nın sayfada yaptığı hesap: seçili günün saat kuralı, odak ve durumlar. */
function flowOf(list, dateKey, todayKey, nowMinutes) {
  const dayNow = dayNowMinutes(dateKey, todayKey, nowMinutes);
  const focus = pickFocusTask(list, dayNow);
  return { dayNow, focus, states: flowStates(list, focus?.id ?? null, dayNow) };
}

test("flowStates mavi vurguyu odak görevine verir; süresi geçmiş açık görev 'missed' olur", () => {
  const done = task("08:00", "08:30", { status: "done" });
  const overdue = task("13:00", "13:30");
  const running = task("16:30", "17:45");
  const later = task("18:30", "19:00");
  const goal = task("22:00", null);
  const list = [done, overdue, running, later, goal];
  assert.deepEqual(flowStates(list, running.id, at("17:10")), ["done", "missed", "current", "upcoming", "target"]);
  // Saat bilinmiyorken (hidrasyon karesi) kaçırılan yok: Bugün'deki missedTasks de boş döner.
  assert.deepEqual(flowStates(list, running.id, null), ["done", "upcoming", "current", "upcoming", "target"]);
});

test("Gün Akışı ile Bugün aynı gerçeği söyler: 'Kaçırılanlar 4' iken akışta 4 kaçırılan düğüm, odak yok", () => {
  // Canlıda görülen gün (16:05): yalnız Vitamin tamamlandı, açık görevlerin hepsinin saati geçti; son görev hedefti.
  const walk = task("07:30", "08:00", { title: "Sabah yürüyüşü" });
  const vitamin = task("09:00", null, { title: "Vitamin al", status: "done" });
  const market = task("09:00", null, { title: "Market alışverişi" });
  const report = task("10:00", "11:00", { title: "Haftalık raporu gönder" });
  const water = task("11:00", null, { title: "Su iç ve esne" });
  const list = [walk, vitamin, market, report, water];
  const now = at("16:05");
  const { focus, states } = flowOf(list, "2026-11-02", "2026-11-02", now);

  assert.equal(focus, null);
  assert.deepEqual(states, ["missed", "done", "missed", "missed", "missed"]);
  assert.equal(states.filter((state) => state === "missed").length, missedTasks(list, now).length);
  list.forEach((item, index) => assert.equal(states[index] === "missed", isTaskMissed(item, now), item.title));
  // Hedef de geçtiyse "Hedef" değil "Kaçırıldı" yazar.
  assert.equal(flowCardLabel(water, states[4], true, false), "Kaçırıldı · İş");
});

test("flowStates geçmiş günde açık görevlerin hepsini kaçırılmış, gelecek günde hiçbirini sayar", () => {
  const done = task("08:00", "08:30", { status: "done" });
  const morning = task("09:00", "10:00");
  const evening = task("20:00", "21:00");
  const goal = task("22:00", null);
  const list = [done, morning, evening, goal];

  const past = flowOf(list, "2026-11-01", "2026-11-02", at("12:00"));
  assert.equal(past.focus, null);
  assert.deepEqual(past.states, ["done", "missed", "missed", "missed"]);
  assert.equal(past.states.filter((state) => state === "missed").length, missedTasks(list, past.dayNow).length);

  const future = flowOf(list, "2026-11-03", "2026-11-02", at("12:00"));
  assert.equal(future.focus.id, morning.id);
  assert.deepEqual(future.states, ["done", "current", "upcoming", "target"]);
  assert.equal(missedTasks(list, future.dayNow).length, 0);
});

test("saatsiz görev (start_time null) Bugün'deki gibi 09:00'da sayılır: iki ekran aynı durumu verir", () => {
  // Web arayüzünde saatsiz görev yok: veri katmanı başlangıcı olmayan satırı 09:00'da, bitişsiz gösterir.
  const [untimed, timed] = mapTaskListRows([
    { id: "u1", title: "Market alışverişi", description: null, status: "todo", priority: "low", due_date: "2026-11-02", start_time: null, end_time: null, completed_at: null, created_at: "2026-11-01T08:00:00Z", xp_reward: 10, category: "Ev", color: "orange" },
    { id: "t1", title: "Rapor", description: null, status: "todo", priority: "high", due_date: "2026-11-02", start_time: "2026-11-02T15:00:00Z", end_time: "2026-11-02T16:00:00Z", completed_at: null, created_at: "2026-11-01T08:00:00Z", xp_reward: 20, category: "İş", color: "purple" },
  ]);
  assert.equal(untimed.startTime, "09:00");
  assert.equal(untimed.hasEndTime, false);

  const morning = flowOf([untimed, timed], "2026-11-02", "2026-11-02", at("08:30"));
  assert.deepEqual(morning.states, ["current", "target"]);
  // 16:05: saatsiz görev Bugün'de "Kaçırılanlar"da, akışta "missed"; 18:00'deki görev hâlâ günün hedefi.
  const afternoon = flowOf([untimed, timed], "2026-11-02", "2026-11-02", at("16:05"));
  assert.deepEqual(afternoon.states, ["missed", "target"]);
  assert.deepEqual(missedTasks([untimed, timed], at("16:05")).map((item) => item.id), ["u1"]);
});

test("flowCardLabel kaçırılan görevi 'Kaçırıldı' diye adlandırır; dar alanda kategori düşer", () => {
  const overdue = task("13:00", "13:30", { category: "Ev" });
  assert.equal(flowCardLabel(overdue, "missed", false, false), "Kaçırıldı · Ev");
  assert.equal(flowCardLabel(overdue, "missed", false, false, true), "Kaçırıldı");
  // Diğer durumlar değişmedi.
  assert.equal(flowCardLabel(overdue, "current", false, true), "Şimdi · Ev");
  assert.equal(flowCardLabel(overdue, "current", false, false), "Sıradaki · Ev");
  assert.equal(flowCardLabel(overdue, "target", true, false), "Hedef · Ev");
  assert.equal(flowCardLabel(overdue, "upcoming", false, false), "Ev");
});

test("flowLegendItems 'Kaçırıldı'yı yalnız haritada kaçırılan varken, zaman sırasında gösterir", () => {
  const labels = (items) => items.map((item) => `${item.label}:${item.state}`);
  assert.deepEqual(labels(flowLegendItems(false, false)), ["Tamamlandı:done", "Sıradaki:current", "Sonra:upcoming", "Hedef:target"]);
  assert.deepEqual(labels(flowLegendItems(true, true)), [
    "Tamamlandı:done",
    "Kaçırıldı:missed",
    "Şimdi:current",
    "Sonra:upcoming",
    "Hedef:target",
  ]);
});

test("flowLiquidRuns: mor sıvı yalnız art arda iki tamamlanan düğüm arasından akar, tamamlanmayanın üstünden geçmez", () => {
  // Canlıda görülen gün: 1. düğüm kaçırıldı, 2. tamamlandı. Eski yol 0→1 arasını mor boyuyordu.
  assert.deepEqual(flowLiquidRuns(["missed", "done", "missed", "missed", "missed"], -1), []);
  // Olağan sabah: tamamlananlar mor, odak görevine önceki düğümden mavi (eski görünümle aynı).
  assert.deepEqual(flowLiquidRuns(["done", "done", "current", "upcoming", "target"], 2), [
    { from: 0, to: 1, tone: "done" },
    { from: 1, to: 2, tone: "current" },
  ]);
  // Araya kaçırılan girince mor parçalanır; mavi odak düğümüne yalnız bir önceki düğümden girer.
  assert.deepEqual(flowLiquidRuns(["done", "done", "missed", "done", "done", "current", "target"], 5), [
    { from: 0, to: 1, tone: "done" },
    { from: 3, to: 4, tone: "done" },
    { from: 4, to: 5, tone: "current" },
  ]);
  // Erken tamamlanan ileri görev: mor odak ve sonraki görevin üstünden akmaz.
  assert.deepEqual(flowLiquidRuns(["done", "current", "upcoming", "done", "target"], 1), [{ from: 0, to: 1, tone: "current" }]);
  // Geçmiş gün: hepsi tamamlandıysa yol baştan sona mor.
  assert.deepEqual(flowLiquidRuns(["done", "done", "done"], -1), [{ from: 0, to: 2, tone: "done" }]);
});

test("flowLiquidRuns dalganın girişini (-1) yalnız ilk düğüm ve öncesi tamamlandıysa mor boyar", () => {
  const states = ["done", "done", "current", "upcoming", "target"];
  assert.deepEqual(flowLiquidRuns(states, 2, { leadIn: true }), [
    { from: -1, to: 1, tone: "done" },
    { from: 1, to: 2, tone: "current" },
  ]);
  // Haritanın öncesinde tamamlanmamış görev var: giriş boş cam.
  assert.deepEqual(flowLiquidRuns(states, 2, { leadIn: true, earlierDone: false }), [
    { from: 0, to: 1, tone: "done" },
    { from: 1, to: 2, tone: "current" },
  ]);
  // Odak ilk düğümse mavi girişten akar; girişi olmayan yılanda (telefon) akacak yol yok.
  assert.deepEqual(flowLiquidRuns(["current", "upcoming", "target"], 0, { leadIn: true }), [{ from: -1, to: 0, tone: "current" }]);
  assert.deepEqual(flowLiquidRuns(["current", "upcoming", "target"], 0), []);
});

// --- Lumi önerileri ----------------------------------------------------------------

test("pickPostponeCandidate süren görevi taşımaz; en düşük öncelikli, eşitlikte en geç olanı seçer", () => {
  const runningLow = task("16:00", "18:00", { priority: "low" });
  const lowEarly = task("18:30", "19:00", { priority: "low" });
  const lowLate = task("21:00", "21:30", { priority: "low" });
  const high = task("19:00", "20:00", { priority: "high" });
  assert.equal(pickPostponeCandidate([runningLow, lowEarly, high, lowLate], at("17:00")).id, lowLate.id);
  assert.equal(pickPostponeCandidate([runningLow], at("17:00")), null);
});

test("breakSlot şimdiden sonraki ilk 5 dakikalık dilimde 10 dakika verir, gün sonunda yok", () => {
  assert.deepEqual(breakSlot(at("17:12")), { startTime: "17:15", endTime: "17:25" });
  assert.deepEqual(breakSlot(at("17:10")), { startTime: "17:10", endTime: "17:20" });
  assert.equal(breakSlot(at("23:52")), null);
  assert.equal(breakSlot(null), null);
});

test("buildSuggestions her öneriye uygun tek dokunuşluk eylemi bağlar", () => {
  const today = getTodayDateKey();
  const list = [
    task("08:00", "08:30", { dueDate: today, priority: "high" }),
    task("10:00", "11:00", { dueDate: today, priority: "low", title: "Market" }),
    task("18:00", "19:00", { dueDate: today }),
    task("20:00", "21:00", { dueDate: today }),
  ];
  const suggestions = buildSuggestions(list, { nowMinutes: at("12:00") });
  const byId = Object.fromEntries(suggestions.map((item) => [item.id, item]));
  assert.equal(byId["simplify-today"].action.kind, "postpone");
  assert.equal(byId["simplify-today"].action.task.title, "Market");
  assert.equal(byId["start-streak"].action.kind, "open-next");
  assert.equal(byId["start-streak"].action.task.startTime, "18:00");
  assert.equal(byId["energy-break"].action.kind, "add-break");
  assert.equal(byId["energy-break"].action.startTime, "12:00");
  assert.equal(byId["energy-break"].action.dueDate, today);
});

test("buildSuggestions saat bilinmiyorken saate bağlı eylem üretmez", () => {
  const today = getTodayDateKey();
  const suggestions = buildSuggestions([task("18:00", "19:00", { dueDate: today })]);
  assert.ok(suggestions.length > 0);
  for (const item of suggestions) {
    assert.ok(!item.action || item.action.kind === "postpone", `${item.id} saatsiz eylem taşımamalı`);
  }
});

// --- Komut paleti ----------------------------------------------------------------

const paletteBase = { tasks: [], todayRangeTasks: [], todayReady: true, todayKey: "2026-11-02" };
const flatLabels = (groups) => groups.flatMap((group) => group.items.map((item) => item.label));

test("matchScore başlığı açıklamanın önüne koyar", () => {
  assert.equal(matchScore("rap", "Rapor taslağı"), 3);
  assert.equal(matchScore("tas", "Rapor taslağı"), 3);
  assert.equal(matchScore("por", "Rapor taslağı"), 2);
  assert.equal(matchScore("rapor", "İlerleme", "Seri, XP ve haftalık rapor"), 1);
  assert.equal(matchScore("yok", "İlerleme", "Seri"), 0);
});

test("palette: görev başlığı eşleşmesi sayfa açıklaması eşleşmesinin önüne geçer", () => {
  const report = task("16:30", "17:45", { title: "Rapor taslağını bitir", dueDate: "2026-11-02" });
  const groups = buildPaletteGroups({ ...paletteBase, query: "rapor", tasks: [report], todayRangeTasks: [report] });
  assert.equal(groups[0].key, "tasks");
  assert.equal(groups[0].items[0].command.taskId, report.id);
  // "İlerleme" sayfası açıklamasıyla ("haftalık rapor") eşleşir ama görevden sonra gelir.
  assert.ok(groups.some((group) => group.key === "pages" && group.items.some((item) => item.label === "İlerleme")));
  // Başlık eşleşmesi varken "+ Görev ekle" en sondadır.
  const last = groups.at(-1).items.at(-1);
  assert.equal(last.command.type, "create-task");
  assert.equal(last.command.title, "rapor");
});

test("palette: başlık eşleşmesi yoksa '+ Görev ekle: “…”' en üsttedir", () => {
  const groups = buildPaletteGroups({ ...paletteBase, query: "  Fatura öde " });
  const first = groups[0].items[0];
  assert.equal(first.label, "+ Görev ekle: “Fatura öde”");
  assert.deepEqual(first.command, { type: "create-task", title: "Fatura öde" });
});

test("palette: sorgu yokken eylemler, sayfalar ve bugünün açık görevleri", () => {
  const open = task("18:00", "19:00", { dueDate: "2026-11-02", title: "Açık" });
  const done = task("08:00", "09:00", { dueDate: "2026-11-02", status: "done", title: "Bitti" });
  const groups = buildPaletteGroups({ ...paletteBase, query: "", todayRangeTasks: [open, done] });
  assert.deepEqual(
    groups.map((group) => group.key),
    ["actions", "pages", "tasks"],
  );
  assert.deepEqual(flatLabels(groups.slice(0, 1)), ["Görev ekle", "Öğün ekle", "Klavye kısayolları"]);
  assert.deepEqual(flatLabels(groups.slice(2)), ["Açık"]);
  const today = groups[1].items.find((item) => item.label === "Bugün");
  assert.equal(today.hint, "G T");
});

// --- Klavye kısayolları --------------------------------------------------------------

test("G kısayolları Türkçe harfleri eşler (İ ve ı İlerleme'ye gider)", () => {
  assert.equal(goShortcutTarget("t"), "/dashboard/today");
  assert.equal(goShortcutTarget("T"), "/dashboard/today");
  assert.equal(goShortcutTarget("İ"), "/dashboard/progress");
  assert.equal(goShortcutTarget("i"), "/dashboard/progress");
  assert.equal(goShortcutTarget("ı"), "/dashboard/progress");
  assert.equal(goShortcutTarget("x"), null);
  assert.equal(shortcutLetter("N"), "n");
  assert.equal(goShortcutHint("/dashboard/progress"), "G İ");
  assert.equal(goShortcutHint("/dashboard/settings"), null);
});

test("etaLabel tek başına duran etiket olarak büyük harfle başlar ('Şimdi', takvim hapıyla aynı)", () => {
  const laundry = task("18:00", "18:30");
  assert.equal(etaLabel(laundry, 17 * 60 + 12), "48 dk sonra");
  assert.equal(etaLabel(laundry, 14 * 60 + 42), "3 sa 18 dk sonra");
  assert.equal(etaLabel(laundry, 18 * 60 + 10), "Şimdi");
  assert.equal(etaLabel(laundry, 18 * 60 + 45), "Süresi geçti");
});

// --- Tarih biçimi (Bugün, Gün Akışı, Plan) ----------------------------------------------

const { longDateLabel, relativeLongDateLabel } = await import("../../components/tasks/task-visuals.ts");
const { agendaTitleLabel, dayAriaLabel } = await import("../../components/dashboard/plan/plan-dates.ts");
const { withRelativeDay } = await import("../../lib/features/date/relative-day.ts");
const NBSP = " ";

test("tam tarih her ekranda tek biçimde: gün ay haftanın günü (başka yılda yıl da)", () => {
  // Bugün üst satırı ve Gün Akışı bu biçimi kullanır; Plan, görev ve etkinlik panelleriyle aynı.
  assert.equal(longDateLabel("2026-11-23", "2026-11-23"), "23 Kasım Pazartesi");
  assert.equal(longDateLabel("2026-11-22", "2026-11-23"), "22 Kasım Pazar");
  assert.equal(longDateLabel("2027-01-04", "2026-11-23"), "4 Ocak 2027 Pazartesi");
  assert.equal(longDateLabel("geçersiz", "2026-11-23"), "geçersiz");
});

test("göreli gün tarihle ' · ' ayracıyla yazılır; ayraçtan önce satır kırılmaz", () => {
  assert.equal(withRelativeDay("Yarın", "24 Kasım Salı"), `Yarın${NBSP}· 24 Kasım Salı`);
  // Dar ekranda satır yalnız ayraçtan sonra kırılabilir: alt satır "·" ile başlamaz.
  assert.doesNotMatch(withRelativeDay("Bugün", "23 Kasım Pazartesi"), / ·/);
});

test("Plan ajanda başlığı ve Gün Akışı göreli günde aynı yazım: göreli gün · tam tarih", () => {
  const today = "2026-11-23";
  assert.equal(agendaTitleLabel(today, today), `Bugün${NBSP}· 23 Kasım Pazartesi`);
  assert.equal(agendaTitleLabel("2026-11-24", today), `Yarın${NBSP}· 24 Kasım Salı`);
  assert.equal(agendaTitleLabel("2026-11-22", today), `Dün${NBSP}· 22 Kasım Pazar`);
  // Gün Akışı (bugün dışında) aynı yardımcıyı kullanır.
  assert.equal(relativeLongDateLabel("2026-11-24", today), agendaTitleLabel("2026-11-24", today));
  // Göreli olmayan gün yalnız tam tarih (Bugün üst satırıyla aynı); yıl dönümünde yarın yılıyla yazılır.
  assert.equal(agendaTitleLabel("2026-11-25", today), longDateLabel("2026-11-25", today));
  assert.equal(agendaTitleLabel("2026-11-25", today), "25 Kasım Çarşamba");
  assert.equal(agendaTitleLabel("2027-01-01", "2026-12-31"), `Yarın${NBSP}· 1 Ocak 2027 Cuma`);
});

test("Plan gün düğmesinin adı aynı tam tarihle başlar", () => {
  const today = "2026-11-23";
  assert.equal(dayAriaLabel({ key: today, tasks: [] }, today), "23 Kasım Pazartesi, bugün, görev yok");
  assert.equal(dayAriaLabel({ key: "2026-11-25", tasks: null }, today), "25 Kasım Çarşamba");
  const tasks = [task("09:00", "10:00", { status: "done" }), task("11:00", "12:00")];
  assert.equal(dayAriaLabel({ key: "2026-11-26", tasks }, today), "26 Kasım Perşembe, 2 görev, 1 tamamlandı");
});
