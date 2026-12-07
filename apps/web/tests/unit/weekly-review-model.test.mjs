import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";
import { TODAY, WEEK, fullWeek, rpcPayload, thinWeek } from "./helpers/weekly-review-fixtures.mjs";

// Haftalık değerlendirme: hafta penceresi, sayılar (stats), model girdisi ve parmak izi, kural tabanlı metin, panel
// satırları, metnin kaynağı kararı ve modelin cevabındaki sayı denetimi (saf fonksiyonlar). Modüller @lumimate/shared'i
// uzantısız içe aktardığı için kancalar yüklenir.
registerRouteHooks();

const week = await import("../../lib/features/weekly-review/week.ts");
const stats = await import("../../lib/features/weekly-review/stats.ts");
const rules = await import("../../lib/features/weekly-review/rule-based.ts");
const viewModel = await import("../../lib/features/weekly-review/view-model.ts");
const ai = await import("../../lib/ai/weekly-review.ts");

function statsOf(payload) {
  return stats.buildWeeklyStats(stats.parseWeeklyReviewPayload(payload));
}

// ---------- Hafta penceresi -----------------------------------------------------------------------------------------

test("latest reviewable week is last week on weekdays and this week on Sunday", () => {
  assert.equal(week.latestReviewWeek("2026-11-16"), "2026-11-09"); // Pazartesi
  assert.equal(week.latestReviewWeek("2026-11-21"), "2026-11-09"); // Cumartesi
  assert.equal(week.latestReviewWeek("2026-11-22"), "2026-11-16"); // Pazar: bu hafta
});

test("review window spans 12 weeks back and rejects unfinished or non-Monday weeks", () => {
  assert.equal(week.oldestReviewWeek(TODAY), "2026-08-24");
  assert.equal(week.isReviewableWeek(WEEK, TODAY), true);
  assert.equal(week.isReviewableWeek("2026-11-16", TODAY), false, "current week before Sunday");
  assert.equal(week.isReviewableWeek("2026-11-16", "2026-11-22"), true, "current week on Sunday");
  assert.equal(week.isReviewableWeek("2026-11-10", TODAY), false, "not a Monday");
  assert.equal(week.isReviewableWeek("2026-08-17", TODAY), false, "older than 12 weeks");
  assert.equal(week.clampReviewWeek("2026-11-12", TODAY), WEEK, "any day snaps to its Monday");
  assert.equal(week.clampReviewWeek("2027-01-01", TODAY), WEEK, "future snaps to the latest");
  assert.equal(week.clampReviewWeek("2025-01-01", TODAY), "2026-08-24");
  assert.deepEqual(week.reviewWeekNav(WEEK, TODAY), { isLatest: true, canGoBack: true, canGoForward: false });
  assert.deepEqual(week.reviewWeekNav("2026-08-24", TODAY), { isLatest: false, canGoBack: false, canGoForward: true });
  assert.equal(week.shiftReviewWeek(WEEK, -1, TODAY), "2026-11-02");
  assert.equal(week.shiftReviewWeek(WEEK, 1, TODAY), WEEK);
});

test("week labels name the week relative to today", () => {
  // Aralıkta gün ve ay bölünmez boşlukla yazılır (Beslenme'nin hafta başlığıyla aynı biçim).
  const plain = (label) => Object.fromEntries(Object.entries(label).map(([key, value]) => [key, value.replaceAll(" ", " ")]));
  assert.deepEqual(plain(week.reviewWeekLabel(WEEK, TODAY)), {
    range: "9 – 15 Kas",
    relative: "Geçen hafta",
    spoken: "Geçen hafta, 9 – 15 Kasım",
  });
  assert.equal(plain(week.reviewWeekLabel("2026-10-26", TODAY)).range, "26 Eki – 1 Kas");
  assert.equal(week.reviewWeekLabel("2026-10-26", TODAY).relative, "3 hafta önce");
  assert.equal(week.reviewWeekLabel("2026-11-16", "2026-11-22").relative, "Bu hafta");
});

test("deep link opens the latest or the given week and is removed from the address", () => {
  const params = (query) => new URLSearchParams(query);
  assert.equal(week.readReviewDeepLink(params(""), TODAY), null);
  assert.equal(week.readReviewDeepLink(params("review=month"), TODAY), null);
  assert.deepEqual(week.readReviewDeepLink(params("review=week"), TODAY), { weekStart: WEEK });
  assert.deepEqual(week.readReviewDeepLink(params("review=week&week=2026-10-29"), TODAY), { weekStart: "2026-10-26" });
  assert.deepEqual(week.readReviewDeepLink(params("review=week&week=bozuk"), TODAY), { weekStart: WEEK });
  assert.equal(week.withoutReviewDeepLink("?review=week&week=2026-11-02&x=1"), "?x=1");
  assert.equal(week.withoutReviewDeepLink("?review=week"), "");
  assert.equal(week.withoutReviewDeepLink("?tab=ai"), "?tab=ai");
  assert.equal(week.WEEKLY_REVIEW_HREF, "/dashboard/progress?review=week");
});

// ---------- RPC cevabı ve sayılar -----------------------------------------------------------------------------------

test("payload parser rejects malformed rows instead of inventing numbers", () => {
  assert.equal(stats.parseWeeklyReviewPayload(null), null);
  const payload = fullWeek();
  assert.ok(stats.parseWeeklyReviewPayload(payload));
  assert.equal(stats.parseWeeklyReviewPayload({ ...payload, days: payload.days.slice(1) }), null, "13 days");
  const shuffled = [...payload.days];
  [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
  assert.equal(stats.parseWeeklyReviewPayload({ ...payload, days: shuffled }), null, "days out of order");
  const negative = payload.days.map((day, index) => (index === 9 ? { ...day, kcal: -5 } : day));
  assert.equal(stats.parseWeeklyReviewPayload({ ...payload, days: negative }), null, "negative value");
  const badReview = stats.parseWeeklyReviewPayload({
    ...payload,
    review: { generation_count: 1, observations: [{ topic: "mood", text: "x" }], suggestion: "Öneri", input_hash: "abcdef12" },
  });
  assert.equal(badReview.review.observations, null, "unknown topic: stored text is ignored");
});

test("full week: task, nutrition, water and weight numbers", () => {
  const result = statsOf(fullWeek());
  assert.equal(result.inProgress, false);
  assert.deepEqual(
    {
      planned: result.tasks.planned,
      completed: result.tasks.completed,
      rate: result.tasks.rate,
      activeDays: result.tasks.activeDays,
      best: result.tasks.bestDay,
      longestRun: result.tasks.longestRun,
      streak: result.tasks.streakDays,
      previous: result.tasks.previous,
      coverage: result.tasks.coverage,
    },
    {
      planned: 24,
      completed: 18,
      rate: 75,
      activeDays: 7,
      best: { day: "2026-11-10", name: "Salı", completed: 5 },
      longestRun: 7,
      streak: 9,
      previous: { planned: 24, completed: 12, rate: 50 },
      coverage: "ok",
    },
  );

  // Cuma kayıtsız: ortalamaya sıfır olarak girmez (6 günün ortalaması).
  assert.equal(result.nutrition.loggedDays, 6);
  assert.equal(result.nutrition.averagedDays, 6);
  assert.equal(result.nutrition.averageKcal, 1892);
  assert.equal(result.nutrition.position, "near");
  assert.equal(result.nutrition.tone, "good");
  assert.equal(result.nutrition.weekdayAverageKcal, 1725);
  assert.equal(result.nutrition.weekendAverageKcal, 2225);
  assert.equal(result.nutrition.weekendDiff, 500);
  assert.equal(result.nutrition.averageProteinG, 101);
  assert.equal(result.nutrition.proteinTargetDays, 1);
  assert.deepEqual(result.nutrition.previous, { loggedDays: 3, averageKcal: 1900 });
  assert.equal(result.nutrition.coverage, "ok");

  assert.deepEqual(
    { loggedDays: result.water.loggedDays, averageMl: result.water.averageMl, targetDays: result.water.targetDays },
    { loggedDays: 6, averageMl: 1625, targetDays: 2 },
  );
  assert.deepEqual(
    { averageKg: result.weight.averageKg, previous: result.weight.previousAverageKg, diff: result.weight.diffKg, tone: result.weight.tone },
    { averageKg: 72.4, previous: 73, diff: -0.6, tone: "good" },
  );
});

test("Sunday review of the current week leaves today out of the averages", () => {
  const sunday = rpcPayload({
    weekStart: "2026-11-16",
    today: "2026-11-22",
    week: {
      0: { meal_entries: 3, kcal: 1800, tasks_total: 2, tasks_done: 2 },
      1: { meal_entries: 3, kcal: 2000 },
      6: { meal_entries: 1, kcal: 400, tasks_total: 3, tasks_done: 0 },
    },
  });
  const result = statsOf(sunday);
  assert.equal(result.inProgress, true);
  assert.equal(result.nutrition.loggedDays, 3, "today counts as a logged day");
  assert.equal(result.nutrition.averagedDays, 2, "but is not averaged");
  assert.equal(result.nutrition.averageKcal, 1900);
  assert.equal(result.nutrition.countedDays, 6);
  assert.equal(result.tasks.planned, 5, "tasks count up to today");
});

test("thin and empty weeks report their coverage honestly", () => {
  const thin = statsOf(thinWeek());
  assert.equal(thin.tasks.coverage, "low");
  assert.equal(thin.nutrition.coverage, "low");
  assert.equal(thin.nutrition.averageKcal, 1350);
  assert.equal(thin.water.coverage, "none");
  assert.equal(thin.tasks.bestDay, null, "a single active day is not a 'best day'");

  const empty = statsOf(rpcPayload());
  assert.equal(empty.hasAnyData, false);
  assert.equal(empty.tasks.rate, null);
  assert.equal(empty.nutrition.averageKcal, null);

  const noProfile = statsOf(rpcPayload({ nutrition: null, week: { 0: { tasks_total: 3, tasks_done: 3 } } }));
  assert.equal(noProfile.nutrition.hasProfile, false);
  assert.equal(noProfile.nutrition.kcalTarget, null);
});

// ---------- En verimli gün: İlerleme ile tek kural -------------------------------------------------------------------

const bestDayRule = await import("../../lib/features/analytics/best-day.ts");
const progress = await import("../../components/progress/progress-model.ts");

/** Görev yalnız bu haftada; beslenme hedefi yok (öneri zinciri en verimli gün dalına kadar insin). */
function taskWeek(done) {
  const week = Object.fromEntries(done.map((count, index) => [index, { tasks_total: Math.max(count, 1), tasks_done: count }]));
  return rpcPayload({ nutrition: null, week });
}

test("pickBestDay: açık ara önde gün yoksa (eşitlik, tek aktif gün, bir görevlik fark) null", () => {
  const pick = (counts) => bestDayRule.pickBestDay(counts, (count) => count);
  assert.equal(bestDayRule.BEST_DAY_MIN_LEAD, 2);
  assert.equal(pick([1, 1, 1]), null, "tie");
  assert.equal(pick([3, 0, 3, 1]), null, "tie at the top");
  assert.equal(pick([0, 5, 0]), null, "single active day");
  assert.equal(pick([2, 1]), null, "lead of one");
  assert.equal(pick([4, 3]), null, "lead of one");
  assert.equal(pick([0, 3, 1]), 3, "lead of two");
  assert.equal(pick([5, 3, 1, 5 - 2]), 5);
  assert.equal(pick([]), null);
});

test("weekly review makes no 'best day' claim on a tie: stats, model input, rule-based text and panel row", () => {
  // Pazartesi 2, Salı 2, Çarşamba 1: eskiden en erken gün (Pazartesi) "en verimli" sayılıyordu.
  const tie = statsOf(taskWeek([2, 2, 1]));
  assert.equal(tie.tasks.coverage, "ok");
  assert.equal(tie.tasks.bestDay, null);

  const input = stats.buildWeeklyReviewInput(tie);
  assert.equal("bestDay" in input.tasks, false, "the field is left out of WEEK_STATS");

  const review = rules.buildRuleBasedReview(tie);
  assert.deepEqual(review.observations, [{ topic: "tasks", text: "7 günün 3'ünde görev tamamladın." }]);
  assert.equal(review.suggestion, "Bu ritmi koru; gelecek hafta için tek bir küçük hedef seç.");
  for (const text of [...review.observations.map((item) => item.text), review.suggestion]) {
    assert.doesNotMatch(text, /verimli|En çok görevi/, text);
  }

  const row = viewModel.buildStatRows(tie).find((item) => item.key === "tasks");
  assert.deepEqual(row.detail, [], "no 'En verimli …' part");
  assert.doesNotMatch(row.spoken, /verimli/);

  // Bir görevlik fark (4, 3) da iddia değil.
  assert.equal(statsOf(taskWeek([4, 3])).tasks.bestDay, null);
});

test("weekly review names a clearly leading day everywhere it is used", () => {
  // Salı 3, Perşembe 1: iki görev fark.
  const lead = statsOf(taskWeek([0, 3, 0, 1]));
  assert.deepEqual(lead.tasks.bestDay, { day: "2026-11-10", name: "Salı", completed: 3 });
  assert.deepEqual(stats.buildWeeklyReviewInput(lead).tasks.bestDay, { weekday: "Salı", completed: 3 });
  const review = rules.buildRuleBasedReview(lead);
  assert.deepEqual(review.observations, [{ topic: "tasks", text: "En çok görevi Salı günü bitirdin: 3 görev." }]);
  assert.equal(review.suggestion, "Zor işleri Salı gününe koymayı dene; bu hafta en verimli günün oydu.");
  assert.deepEqual(
    viewModel.buildStatRows(lead).find((item) => item.key === "tasks").detail.map((part) => part.text),
    ["En verimli Salı"],
  );
});

test("İlerleme's 'Son 7 gün' and the weekly review agree on the best day for the same daily counts", () => {
  // Haftanın günleri (9–15 Kasım) hem haftalık değerlendirmenin haftası hem 15 Kasım'dan geriye son 7 gün.
  const patterns = [[1, 1, 1], [2, 2, 1], [0, 5], [2, 1], [3, 0, 1], [5, 3, 1, 0, 2], [0, 0, 0, 0, 0, 4, 1]];
  for (const done of patterns) {
    const weekly = statsOf(taskWeek(done)).tasks.bestDay?.day ?? null;
    const daily = done.map((count, index) => ({
      date: `2026-11-${String(9 + index).padStart(2, "0")}`,
      completedCount: count,
      totalCount: Math.max(count, 1),
      xp: count * 10,
    }));
    const lastSeven = progress.summarizeLastSevenDays(daily, "2026-11-15").best?.date ?? null;
    assert.equal(lastSeven, weekly, JSON.stringify(done));
  }
});

test("the model is told that a missing bestDay means no 'best day' claim", () => {
  assert.match(ai.WEEKLY_REVIEW_SYSTEM_PROMPT, /bestDay \(açık ara en çok görev tamamlanan gün/);
  assert.match(ai.WEEKLY_REVIEW_SYSTEM_PROMPT, /bestDay yoksa en verimli günden söz etme/);
  assert.equal(ai.WEEKLY_REVIEW_PROMPT_VERSION, "weekly-review-v2");
});

// ---------- Model girdisi -------------------------------------------------------------------------------------------

test("model input carries only aggregates, no dates or raw records", () => {
  const input = stats.buildWeeklyReviewInput(statsOf(fullWeek()));
  const text = JSON.stringify(input);
  assert.doesNotMatch(text, /2026-/, "no dates");
  assert.doesNotMatch(text, /title|name|meal_entries|user/i, "no raw record fields");
  assert.equal(input.tasks.completionRatePercent, 75);
  assert.deepEqual(input.tasks.bestDay, { weekday: "Salı", completed: 5 });
  assert.deepEqual(input.tasks.previousWeek, { planned: 24, completed: 12, completionRatePercent: 50 });
  assert.equal(input.nutrition.position, "near_target");
  assert.equal(input.nutrition.differenceFromTargetKcal, undefined, "near target: no difference to quote");
  assert.deepEqual(input.nutrition.weekendVsWeekday, { direction: "higher", differenceKcal: 500 });
  assert.equal(input.water.averageLitres, 1.6);
  assert.equal(input.water.targetLitres, 2);
  assert.deepEqual(input.weight.change, { direction: "down", amountKg: 0.6 });
});

test("input hash is stable for the same numbers and changes when data changes", () => {
  const hash = (payload) => stats.weeklyReviewInputHash(stats.buildWeeklyReviewInput(statsOf(payload)));
  assert.match(hash(fullWeek()), /^[0-9a-f]{16}$/);
  assert.equal(hash(fullWeek()), hash(fullWeek()));
  const edited = fullWeek();
  edited.days[11] = { ...edited.days[11], meal_entries: 2, kcal: 1500, protein_g: 70 };
  assert.notEqual(hash(edited), hash(fullWeek()), "a late meal entry changes the input");
  const review = { generationCount: 1, observations: [{ topic: "tasks", text: "x" }], suggestion: "y", inputHash: hash(fullWeek()), generatedAt: null };
  assert.equal(stats.isStoredReviewCurrent(review, hash(fullWeek())), true);
  assert.equal(stats.isStoredReviewCurrent(review, hash(edited)), false);
  assert.equal(stats.isStoredReviewCurrent({ ...review, observations: null }, hash(fullWeek())), false);
});

// ---------- Kural tabanlı metin -------------------------------------------------------------------------------------

test("rule-based review picks distinct, data-driven observations and one suggestion", () => {
  const review = rules.buildRuleBasedReview(statsOf(fullWeek()));
  assert.deepEqual(review.observations, [
    { topic: "tasks", text: "Tamamlama oranın geçen hafta %50, bu hafta %75." },
    { topic: "nutrition", text: "Hafta sonu kalori ortalaman hafta içinden 500 kcal daha yüksek." },
    { topic: "water", text: "Su hedefine 6 günün 2'sinde ulaştın." },
  ]);
  assert.equal(review.suggestion, "Protein için kahvaltıya yumurta, yoğurt ya da peynir eklemeyi dene.");
});

test("rule-based review says plainly when data is thin and does not draw trends", () => {
  const review = rules.buildRuleBasedReview(statsOf(thinWeek()));
  assert.deepEqual(review.observations, [
    { topic: "nutrition", text: "Öğün kaydı 7 günün 2'sinde var; kalori ortalaması yalnız bu günlere dayanıyor." },
    { topic: "tasks", text: "Bu hafta 2 görev planlandı; görev tarafında yorum için veri az." },
  ]);
  assert.match(review.suggestion, /öğünlerini her gün kaydetmeyi dene/);

  const empty = rules.buildRuleBasedReview(statsOf(rpcPayload()));
  assert.deepEqual(empty.observations, [{ topic: "general", text: "Bu hafta görev ya da öğün kaydı görünmüyor." }]);
  assert.equal(empty.suggestion, "Gelecek hafta her güne tek bir küçük görev koyarak başla.");
});

test("rule-based language stays non-judgmental", () => {
  const scenarios = [fullWeek(), thinWeek(), rpcPayload()];
  const over = fullWeek();
  over.days = over.days.map((day, index) => (index >= 7 && day.meal_entries ? { ...day, kcal: day.kcal + 600 } : day));
  scenarios.push(over);
  for (const payload of scenarios) {
    const review = rules.buildRuleBasedReview(statsOf(payload));
    for (const text of [...review.observations.map((item) => item.text), review.suggestion]) {
      assert.doesNotMatch(text, /!|başarısız|maalesef|yetersiz|kötü|kaçırdın|telafi/i, text);
    }
  }
  const overReview = rules.buildRuleBasedReview(statsOf(over));
  assert.ok(overReview.observations.some((item) => /hafta sonu/i.test(item.text)));
});

test("Turkish locative suffix follows the number's pronunciation", () => {
  const cases = { 0: "ında", 1: "inde", 2: "sinde", 3: "ünde", 4: "ünde", 5: "inde", 6: "sında", 7: "sinde", 9: "unda", 10: "unda", 20: "sinde", 40: "ında", 100: "ünde" };
  for (const [value, suffix] of Object.entries(cases)) assert.equal(rules.numberLocativeSuffix(Number(value)), suffix, value);
});

// ---------- Panel satırları ve metnin kaynağı -----------------------------------------------------------------------

test("stat rows show each number once with its vessel tone", () => {
  const rows = viewModel.buildStatRows(statsOf(fullWeek()));
  assert.deepEqual(
    rows.map((row) => [row.key, row.value, row.tone, row.detail.map((part) => part.text)]),
    [
      ["tasks", "18 / 24", "pri", ["En verimli Salı", "9 günlük seri"]],
      ["kcal", "1.892 kcal", "ok", ["Hedef 1.900", "Hedefe yakın", "6/7 gün kayıt"]],
      ["protein", "101 g", "pri", ["Hedef 120 g", "1 gün hedefte"]],
      ["water", "1,6 L", "help", ["Hedef 2 L", "2 gün hedefte"]],
      ["weight", "72,4 kg", null, ["Geçen haftaya göre −0,6 kg"]],
    ],
  );
  assert.equal(rows.find((row) => row.key === "weight").detail[0].tone, "good");
  assert.equal(rows.find((row) => row.key === "kcal").detail[1].tone, "good", "position is coloured by the goal");

  const thinRows = viewModel.buildStatRows(statsOf(thinWeek()));
  assert.deepEqual(
    thinRows.find((row) => row.key === "kcal").detail.map((part) => part.text),
    ["Hedef 1.900", "Hedefin 550 kcal altında", "2/7 gün kayıt"],
  );
  assert.equal(thinRows.find((row) => row.key === "kcal").detail[1].tone, undefined, "thin data: position is not coloured");
  assert.deepEqual(
    thinRows.find((row) => row.key === "protein").detail.map((part) => part.text),
    ["Hedef 120 g"],
    "no '0 gün hedefte'",
  );
  assert.ok(rows.every((row) => row.percent === null || (row.percent >= 0 && row.percent <= 94)), "liquid never fills to the brim");

  const noNutrition = viewModel.buildStatRows(statsOf(rpcPayload({ nutrition: null, week: { 0: { tasks_total: 2, tasks_done: 1 } } })));
  assert.deepEqual(noNutrition.map((row) => row.key), ["tasks"], "unused nutrition is not shown");
  const noMeals = viewModel.buildStatRows(statsOf(rpcPayload({ week: { 0: { tasks_total: 2, tasks_done: 1 } } })));
  assert.equal(noMeals.find((row) => row.key === "kcal").value, "Kayıt yok");
});

test("narrative decision: stored text, generation, limit, offline and failures", () => {
  const result = statsOf(fullWeek());
  const inputHash = stats.weeklyReviewInputHash(stats.buildWeeklyReviewInput(result));
  const stored = { generationCount: 1, observations: [{ topic: "tasks", text: "x" }], suggestion: "y", inputHash, generatedAt: null };
  const decide = (overrides) =>
    viewModel.decideNarrative({ stats: result, review: null, generationLimit: 3, inputHash, online: true, failure: null, ...overrides });

  assert.deepEqual(decide({ review: stored }), { action: "stored" });
  assert.deepEqual(decide({}), { action: "generate" });
  assert.deepEqual(decide({ review: { ...stored, inputHash: "ffffffff" } }), { action: "generate" }, "stale text is rewritten");
  assert.deepEqual(decide({ review: { ...stored, inputHash: "ffffffff", generationCount: 3 } }), { action: "rule", reason: "limit" });
  assert.deepEqual(decide({ online: false }), { action: "rule", reason: "offline" });
  assert.deepEqual(decide({ failure: "unavailable" }), { action: "rule", reason: "unavailable" });
  assert.deepEqual(
    viewModel.decideNarrative({ stats: statsOf(rpcPayload()), review: null, generationLimit: 3, inputHash, online: true, failure: null }),
    { action: "rule", reason: null },
    "empty week never calls the model",
  );
});

// ---------- Modelin cevabı: sayı denetimi ---------------------------------------------------------------------------

test("numbers are extracted in Turkish formats", () => {
  assert.deepEqual(ai.extractNumbers("Ortalama 1.840 kcal, hedef 1.900."), [1840, 1900]);
  assert.deepEqual(ai.extractNumbers("−0,4 kg azaldı; su 1,6 litre."), [0.4, 1.6]);
  assert.deepEqual(ai.extractNumbers("%75 ve 7 günün 5'inde"), [75, 7, 5]);
  assert.deepEqual(ai.extractNumbers("12.500,5 ve 1.6"), [12500.5, 1.6]);
  assert.deepEqual(ai.extractNumbers("Sayı yok."), []);
});

test("reply validation keeps grounded observations and drops invented numbers", () => {
  const input = stats.buildWeeklyReviewInput(statsOf(fullWeek()));
  const reply = {
    observations: [
      { topic: "tasks", text: "Tamamlama oranın %50'den %75'e çıktı!" },
      { topic: "nutrition", text: "Hafta sonu ortalaman hafta içinden 500 kcal yüksek." },
      { topic: "nutrition", text: "Hafta sonu yaklaşık 450 kcal fazla yedin." },
      { topic: "water", text: "**Su** hedefine 6 günün 2'sinde ulaştın." },
      { topic: "weight", text: "Kilon 0,6 kg azaldı." },
    ],
    suggestion: "Kahvaltıya 2 yumurta ekle.",
  };
  const result = ai.validateWeeklyReviewReply(reply, input);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.observations, [
    { topic: "tasks", text: "Tamamlama oranın %50'den %75'e çıktı." },
    { topic: "nutrition", text: "Hafta sonu ortalaman hafta içinden 500 kcal yüksek." },
    { topic: "water", text: "Su hedefine 6 günün 2'sinde ulaştın." },
  ]);
  assert.equal(result.value.dropped, 2, "invented 450 and the fourth valid one (max 3)");
  assert.equal(result.value.suggestion, "Kahvaltıya 2 yumurta ekle.", "small counts are allowed in the suggestion");
});

test("reply validation rejects ungrounded suggestions, judgmental text and empty results", () => {
  const input = stats.buildWeeklyReviewInput(statsOf(fullWeek()));
  const ok = { topic: "tasks", text: "Tamamlama oranın %75." };
  assert.deepEqual(ai.validateWeeklyReviewReply({ observations: [ok], suggestion: "Günde 300 kcal azalt." }, input), {
    ok: false,
    reason: "suggestion:ungrounded",
  });
  assert.deepEqual(
    ai.validateWeeklyReviewReply({ observations: [{ topic: "tasks", text: "Bu hafta başarısız oldun." }], suggestion: "Dene." }, input),
    { ok: false, reason: "observations:none_valid" },
  );
  assert.deepEqual(ai.validateWeeklyReviewReply({ observations: [ok], suggestion: "Maalesef olmadı." }, input), {
    ok: false,
    reason: "suggestion:invalid",
  });
  assert.deepEqual(ai.validateWeeklyReviewReply({ observations: "x", suggestion: "y" }, input), { ok: false, reason: "shape:invalid" });
  const long = { topic: "tasks", text: "a".repeat(281) };
  assert.equal(ai.validateWeeklyReviewReply({ observations: [long], suggestion: "Dene." }, input).ok, false);
});

test("request uses the chat model, structured output and no fallback on Haiku", () => {
  const input = stats.buildWeeklyReviewInput(statsOf(fullWeek()));
  assert.equal(ai.getWeeklyReviewModel({}), "claude-haiku-5-5");
  assert.equal(ai.getWeeklyReviewModel({ ANTHROPIC_MODEL: " claude-sonnet-5-5 " }), "claude-sonnet-5-5");
  const haiku = ai.buildWeeklyReviewRequest("claude-haiku-5-5", input);
  assert.equal(haiku.fallbacks, undefined);
  assert.equal(haiku.betas, undefined);
  assert.deepEqual(haiku.thinking, { type: "adaptive" });
  assert.equal(haiku.output_config.effort, "medium");
  assert.equal(haiku.output_config.format.type, "json_schema");
  assert.equal(haiku.messages[0].content[0].text, `WEEK_STATS:\n${JSON.stringify(input)}`);
  const sonnet = ai.buildWeeklyReviewRequest("claude-sonnet-5-5", input);
  assert.equal(sonnet.fallbacks, "default");
});
