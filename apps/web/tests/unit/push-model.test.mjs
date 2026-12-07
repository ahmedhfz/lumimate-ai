import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  classifyPushStatus,
  isAllowedPushEndpoint,
  pushErrorStatus,
  pushSendOptions,
  readBearerToken,
  secretsMatch,
} from "../../lib/push/delivery.ts";
import {
  atClockTime,
  buildPushPayload,
  DAY_CLOSE_URL,
  mealEntryUrl,
  NOTIFICATION_BADGE,
  NOTIFICATION_ICON,
  parsePushPayload,
  PUSH_ACTION_TITLES,
  taskUrl,
  WEEKLY_REVIEW_URL,
} from "../../lib/push/payload.ts";
import { closeDayHref, readQuickAdd } from "../../lib/quick-entry.ts";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  isInQuietHours,
  mapPreferencesRow,
  normalizeWaterTimes,
  preferencesToArgs,
  TASK_LEAD_OPTIONS,
  taskLeadLabel,
  toClockTime,
} from "../../lib/push/preferences.ts";
import {
  inheritedLead,
  leadChoiceValue,
  mapTaskReminderRow,
  shownLead,
  taskReminderHint,
} from "../../lib/push/task-reminder.ts";

// Bildirimlerin saf kuralları: kuyruk olgularından bildirim metni, service worker'ın yük doğrulaması, sır
// karşılaştırması, push servisi yanıtının sonuca eşlenmesi ve tercih modeli.

const TASK_ID = "91000000-0000-0000-0000-000000000001";

function publicPng(path) {
  const bytes = readFileSync(new URL(`../../public${path}`, import.meta.url));
  assert.equal(bytes.subarray(1, 4).toString("ascii"), "PNG", path);
  return { bytes, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), colorType: bytes[25] };
}

test("bildirim ikonu renkli logo; Android rozeti 96 px saydam PNG (durum çubuğu yalnız alfa kanalını kullanır)", () => {
  assert.equal(NOTIFICATION_ICON, "/icons/icon-192.png");
  assert.equal(publicPng(NOTIFICATION_ICON).width, 192);
  assert.equal(NOTIFICATION_BADGE, "/icons/badge-96.png");
  const badge = publicPng(NOTIFICATION_BADGE);
  assert.equal(`${badge.width}x${badge.height}`, "96x96");
  // PNG renk tipi 6 = RGBA (saydam zemin), 4 = gri + alfa.
  assert.ok([4, 6].includes(badge.colorType), `renk tipi ${badge.colorType}`);
  assert.ok(badge.bytes.length < 4096, "rozet küçük kalır");
});

test("görev saati bildirimi başlık, saat, görev adresi ve iki eylem taşır", () => {
  const payload = buildPushPayload("task_due", { taskId: TASK_ID, title: "Spor", dueDate: "2027-03-10", time: "09:00" });
  assert.deepEqual(payload, {
    v: 1,
    kind: "task_due",
    title: "Spor",
    body: "09:00 · Başlama zamanı",
    tag: `task-${TASK_ID}`,
    url: `/dashboard/plan?task=${TASK_ID}&date=2027-03-10`,
    taskId: TASK_ID,
    actions: ["complete", "postpone"],
    renotify: true,
  });
});

test("görev bildiriminin aşaması metni belirler; zaman göreli değil saat olarak yazılır", () => {
  const facts = { taskId: TASK_ID, title: "Dişçi", dueDate: "2027-03-10", time: "09:00" };
  const early = buildPushPayload("task_due", { ...facts, phase: "early", lead: 30 });
  assert.equal(early.body, "09:00'da başlıyor");
  assert.doesNotMatch(early.body, /dk|sonra/, "gecikmeli gelse de yanlış olmasın");
  assert.equal(buildPushPayload("task_due", { ...facts, phase: "start" }).body, "09:00 · Başlama zamanı");
  const repeat = buildPushPayload("task_due", { ...facts, phase: "repeat", repeat: 2 });
  assert.equal(repeat.body, "09:00'da başladı · Bitti mi?");
  // Aynı görevin bütün aşamaları tek bildirimi günceller (yığılma yok) ve telefon yeniden uyarır.
  for (const payload of [early, repeat]) {
    assert.equal(payload.tag, `task-${TASK_ID}`);
    assert.equal(payload.renotify, true);
    assert.deepEqual(payload.actions, ["complete", "postpone"]);
  }
  assert.equal(buildPushPayload("task_due", { ...facts, time: "bozuk", phase: "early" }).body, "Birazdan başlıyor");
});

test("saatin bulunma eki okunuşa göre seçilir", () => {
  const cases = {
    "09:00": "09:00'da",
    "10:00": "10:00'da",
    "12:00": "12:00'de",
    "14:15": "14:15'te",
    "12:40": "12:40'ta",
    "13:30": "13:30'da",
    "20:00": "20:00'de",
    "08:05": "08:05'te",
    "16:00": "16:00'da",
    "23:00": "23:00'te",
    "00:00": "00:00'da",
    "07:50": "07:50'de",
    "18:20": "18:20'de",
  };
  for (const [time, expected] of Object.entries(cases)) assert.equal(atClockTime(time), expected, time);
  assert.equal(atClockTime("25:00"), null);
  assert.equal(atClockTime("9:00"), null);
});

test("günü kapat bildirimi açık görevi sayar, seri risk altındaysa anar ve günü kapat panelini açar", () => {
  const withStreak = buildPushPayload("day_close", { date: "2027-03-12", open: 2, streak: 3 });
  assert.equal(withStreak.title, "Günü kapat");
  assert.equal(withStreak.body, "3 günlük serin var. Bir görev bitir ya da 2 açık görevi yarına taşı.");
  assert.equal(withStreak.url, "/dashboard/today?close=day");
  assert.equal(DAY_CLOSE_URL, closeDayHref, "Bugün ekranının okuduğu adresle aynı");
  assert.equal(withStreak.tag, "day-close");
  assert.equal(withStreak.actions, undefined);
  assert.equal(
    buildPushPayload("day_close", { open: 1, streak: 0 }).body,
    "Bugünden 1 görev açık kaldı. Bitir ya da yarına taşı.",
  );
  assert.equal(
    buildPushPayload("day_close", { open: 1, streak: 2 }).body,
    "2 günlük serin var. Bir görev bitir ya da açık görevi yarına taşı.",
  );
  assert.equal(buildPushPayload("day_close", { open: 0 }), null, "kapatılacak görev yoksa gönderilmez");
});

test("haftalık değerlendirme biten görev sayısını söyler ve değerlendirme adresini açar", () => {
  const payload = buildPushPayload("weekly_review", { date: "2027-03-14", weekStart: "2027-03-08", done: 12 });
  assert.equal(payload.title, "Haftalık değerlendirme");
  assert.equal(payload.body, "Bu hafta 12 görev bitirdin. Haftana bir bak.");
  assert.equal(payload.url, WEEKLY_REVIEW_URL);
  assert.equal(WEEKLY_REVIEW_URL, "/dashboard/progress?review=week");
  assert.equal(buildPushPayload("weekly_review", { done: 0 }).body, "Haftana bir bak, gelecek haftayı planla.");
});

test("su ve öğün hatırlatması miktar ya da kalori yazmaz; tek dokunuşla eylem taşır", () => {
  const water = buildPushPayload("water_reminder", { date: "2027-03-15", time: "11:00", threshold: 667 });
  assert.deepEqual(water.actions, ["water"]);
  assert.equal(PUSH_ACTION_TITLES.water, "+250 ml");
  assert.equal(water.url, "/dashboard/nutrition");
  assert.equal(water.tag, "water");
  assert.equal(water.taskId, undefined);
  assert.doesNotMatch(`${water.title} ${water.body}`, /\d/, "kilit ekranında miktar yok");

  const lunch = buildPushPayload("meal_reminder", { date: "2027-03-18", meal: "lunch" });
  assert.equal(lunch.title, "Öğle yemeği");
  assert.deepEqual(lunch.actions, ["meal"]);
  assert.equal(lunch.url, "/dashboard/nutrition?add=meal&meal=lunch");
  assert.equal(lunch.url, mealEntryUrl("lunch"));
  assert.equal(lunch.tag, "meal-lunch");
  assert.doesNotMatch(`${lunch.title} ${lunch.body}`, /kcal|kalori|\d/i);
  assert.deepEqual(readQuickAdd(new URL(lunch.url, "https://app.example").searchParams), {
    kind: "meal",
    method: null,
    meal: "lunch",
  });
  assert.equal(buildPushPayload("meal_reminder", { meal: "snack" }), null);
  assert.equal(buildPushPayload("meal_reminder", {}), null);
});

test("service worker su ve öğün düğmelerini görev kimliği olmadan kabul eder, görev düğmelerini etmez", () => {
  const water = parsePushPayload({
    v: 1,
    kind: "water_reminder",
    title: "Bir bardak su",
    body: "x",
    tag: "water",
    url: "/dashboard/nutrition",
    actions: ["water", "complete", "water"],
    renotify: true,
  });
  assert.deepEqual(water.actions, ["water"]);
  assert.equal(water.renotify, true);
  const plain = parsePushPayload({ v: 1, kind: "daily_summary", title: "x", tag: "daily-summary", renotify: "yes" });
  assert.equal(plain.renotify, undefined);
  assert.equal(plain.actions, undefined);
});

test("uzun görev başlığı kısalır; kimliksiz ya da başlıksız görev bildirimi üretilmez", () => {
  const long = "a".repeat(120);
  const payload = buildPushPayload("task_due", { taskId: TASK_ID, title: long, dueDate: "2027-03-10", time: "09:00" });
  assert.equal(payload.title.length, 80);
  assert.ok(payload.title.endsWith("…"));
  assert.equal(buildPushPayload("task_due", { taskId: "x", title: "Spor" }), null);
  assert.equal(buildPushPayload("task_due", { taskId: TASK_ID, title: "  " }), null);
  assert.equal(buildPushPayload("unknown", {}), null);
});

test("seri uyarısı seri uzunluğunu söyler ve Bugün'ü açar", () => {
  const payload = buildPushPayload("streak_warning", { date: "2027-03-12", streak: 5 });
  assert.equal(payload.title, "Seri seni bekliyor");
  assert.equal(payload.body, "5 günlük serin var. Bugün bir görev bitir, seri sürsün.");
  assert.equal(payload.url, "/dashboard/today");
  assert.equal(payload.tag, "streak-warning");
  assert.equal(payload.actions, undefined);
});

test("sabah özeti görev sayısını ve ilk işi yazar; açık görev yoksa üretilmez", () => {
  assert.equal(
    buildPushPayload("daily_summary", { count: 4, firstTitle: "Spor", firstTime: "09:30" }).body,
    "Bugün 4 görevin var. İlk iş: 09:30 Spor.",
  );
  assert.equal(
    buildPushPayload("daily_summary", { count: 1, firstTitle: "Rapor", firstTime: null }).body,
    "Bugün 1 görevin var: Rapor.",
  );
  assert.equal(buildPushPayload("daily_summary", { count: 0 }), null);
});

test("deneme bildirimi sabit ve sakin bir metin taşır", () => {
  const payload = buildPushPayload("test", {});
  assert.equal(payload.title, "LumiMate");
  assert.equal(payload.body, "Bildirimler bu cihazda açık.");
  assert.equal(payload.url, "/dashboard/settings");
});

test("bildirim metinleri kilit ekranına sağlık ayrıntısı taşımaz", () => {
  const texts = [
    buildPushPayload("task_due", { taskId: TASK_ID, title: "Spor", dueDate: "2027-03-10", time: "09:00" }),
    buildPushPayload("streak_warning", { streak: 3 }),
    buildPushPayload("daily_summary", { count: 2, firstTitle: "Spor", firstTime: "09:00" }),
    buildPushPayload("test", {}),
  ].map((payload) => `${payload.title} ${payload.body}`);
  for (const text of texts) assert.doesNotMatch(text, /kcal|kalori|kilo|protein|su /i);
});

test("service worker yükü doğrular: bozuk yükte genel bildirim, dış adres ve fazla eylem kabul edilmez", () => {
  assert.equal(parsePushPayload(null).title, "LumiMate");
  assert.equal(parsePushPayload({ v: 2, kind: "test", title: "x" }).body, "Yeni bir hatırlatman var.");

  const parsed = parsePushPayload({
    v: 1,
    kind: "task_due",
    title: "Spor",
    body: "09:00 · Başlama zamanı",
    tag: "task-1",
    url: "https://evil.example/phish",
    taskId: TASK_ID,
    actions: ["complete", "postpone", "delete", "complete"],
  });
  assert.equal(parsed.url, "/dashboard/today");
  assert.deepEqual(parsed.actions, ["complete", "postpone"]);

  const protocolRelative = parsePushPayload({ v: 1, kind: "test", title: "x", url: "//evil.example/x" });
  assert.equal(protocolRelative.url, "/dashboard/today");

  const withoutTask = parsePushPayload({ v: 1, kind: "task_due", title: "x", actions: ["complete"] });
  assert.equal(withoutTask.actions, undefined, "görev kimliği olmadan eylem gösterilmez");
});

test("görev adresi tarihi yalnız geçerliyse taşır", () => {
  assert.equal(taskUrl(TASK_ID, "2027-03-10"), `/dashboard/plan?task=${TASK_ID}&date=2027-03-10`);
  assert.equal(taskUrl(TASK_ID, "bozuk"), `/dashboard/plan?task=${TASK_ID}`);
});

test("push servisi yanıtı sonuca eşlenir", () => {
  assert.equal(classifyPushStatus(201), "sent");
  assert.equal(classifyPushStatus(200), "sent");
  assert.equal(classifyPushStatus(404), "gone");
  assert.equal(classifyPushStatus(410), "gone");
  assert.equal(classifyPushStatus(429), "retry");
  assert.equal(classifyPushStatus(500), "retry");
  assert.equal(classifyPushStatus(503), "retry");
  assert.equal(classifyPushStatus(null), "retry", "ağ hatası yeniden denenir");
  assert.equal(classifyPushStatus(400), "failed");
  assert.equal(classifyPushStatus(401), "failed");
  assert.equal(classifyPushStatus(403), "failed");
  assert.equal(classifyPushStatus(413), "failed");
  assert.equal(pushErrorStatus({ statusCode: 410 }), 410);
  assert.equal(pushErrorStatus(new Error("ECONNRESET")), null);
});

test("yalnız bilinen push servislerine gönderilir", () => {
  assert.ok(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/abc"));
  assert.ok(isAllowedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc"));
  assert.ok(isAllowedPushEndpoint("https://web.push.apple.com/abc"));
  assert.ok(isAllowedPushEndpoint("https://wns2-db5p.notify.windows.com/w/?token=abc"));
  assert.ok(!isAllowedPushEndpoint("http://fcm.googleapis.com/fcm/send/abc"));
  assert.ok(!isAllowedPushEndpoint("https://fcm.googleapis.com.evil.example/x"));
  assert.ok(!isAllowedPushEndpoint("https://evil.example/fcm.googleapis.com/x"));
  assert.ok(!isAllowedPushEndpoint("https://169.254.169.254/latest"));
  assert.ok(!isAllowedPushEndpoint(`https://fcm.googleapis.com/${"a".repeat(1100)}`));
});

test("gönderici sırrı sabit zamanlı karşılaştırılır; kısa ya da eksik sır hiç eşleşmez", () => {
  const secret = "s".repeat(48);
  assert.equal(readBearerToken(`Bearer ${secret}`), secret);
  assert.equal(readBearerToken("bearer abc"), "abc");
  assert.equal(readBearerToken("Basic abc"), null);
  assert.equal(readBearerToken(null), null);
  assert.ok(secretsMatch(secret, secret));
  assert.ok(!secretsMatch("t".repeat(48), secret));
  assert.ok(!secretsMatch(secret.slice(0, 10), secret));
  assert.ok(!secretsMatch(null, secret));
  assert.ok(!secretsMatch("short", "short"), "beklenen sır 32 karakterden kısaysa reddedilir");
});

test("gönderim seçenekleri: görev ve seri anlık, sabah özeti normal ve topic'li; TTL sınırlı", () => {
  assert.deepEqual(pushSendOptions("task_due", 1800), { TTL: 1800, urgency: "high" });
  assert.deepEqual(pushSendOptions("streak_warning", 3600), { TTL: 3600, urgency: "high", topic: "streak-warning" });
  assert.deepEqual(pushSendOptions("daily_summary", 30), { TTL: 60, urgency: "normal", topic: "daily-summary" });
  assert.equal(pushSendOptions("test", 10 ** 9).TTL, 86400);
});

test("yeni türler: saate bağlı olanlar anlık, haftalık değerlendirme normal; her biri kendi topic'iyle", () => {
  assert.deepEqual(pushSendOptions("day_close", 3600), { TTL: 3600, urgency: "high", topic: "day-close" });
  assert.deepEqual(pushSendOptions("weekly_review", 3600), { TTL: 3600, urgency: "normal", topic: "weekly-review" });
  assert.deepEqual(pushSendOptions("water_reminder", 3600), { TTL: 3600, urgency: "high", topic: "water" });
  assert.deepEqual(pushSendOptions("meal_reminder", 3600), { TTL: 3600, urgency: "high", topic: "meal" });
  // Topic başlığı en çok 32 karakter, URL-güvenli base64 alfabesi.
  for (const kind of ["day_close", "weekly_review", "water_reminder", "meal_reminder", "streak_warning", "daily_summary"]) {
    assert.match(pushSendOptions(kind, 60).topic, /^[A-Za-z0-9_-]{1,32}$/);
  }
});

test("görev formunun bildirim seçimi: görev → tekrar → genel ayar; üst düzeyle aynı seçim null olarak kaydedilir", () => {
  const context = mapTaskReminderRow({ active: true, default_lead: 10, task_lead: null, series_lead: 60 });
  assert.deepEqual(context, { active: true, defaultLead: 10, taskLead: null, seriesLead: 60 });
  const instance = { kind: "task", taskId: TASK_ID };
  const rule = { kind: "recurrence", recurrenceId: TASK_ID };
  const fresh = { kind: "new" };

  assert.equal(inheritedLead(context, instance), 60, "tekrarın örneği tekrarın seçimini izler");
  assert.equal(inheritedLead(context, rule), 10, "kural genel ayarı izler");
  assert.equal(inheritedLead(context, fresh), 10);
  assert.equal(shownLead(context, instance, undefined), 60);
  assert.equal(shownLead(context, rule, undefined), 60, "kuralın kendi seçimi");
  assert.equal(shownLead(context, instance, 5), 5);
  assert.equal(shownLead(context, instance, null), 60, "null = üst düzey");
  assert.equal(leadChoiceValue(context, instance, 60), null);
  assert.equal(leadChoiceValue(context, instance, 0), 0);
  assert.equal(leadChoiceValue(context, fresh, 10), null);
  assert.equal(taskReminderHint(context, instance, undefined, false), "Tekrarın seçimi.");
  assert.equal(taskReminderHint(context, instance, 5, false), "Bu göreve özel. Genel ayar: 10 dk önce.");
  assert.equal(taskReminderHint(context, rule, undefined, true), "Bu tekrara özel. Genel ayar: 10 dk önce.");
  assert.equal(taskReminderHint(context, fresh, undefined, false), "Genel ayar: 10 dk önce (Ayarlar > Bildirimler).");

  const plain = mapTaskReminderRow({ active: true, default_lead: 0, task_lead: 7, series_lead: null });
  assert.equal(plain.taskLead, null, "bilinmeyen değer yok sayılır");
  assert.equal(taskReminderHint(plain, fresh, undefined, false), "Genel ayar: saatinde (Ayarlar > Bildirimler).");
  assert.equal(mapTaskReminderRow(null), null);
});

const SETTINGS_ROW = {
  task_reminders: true,
  task_lead_minutes: 10,
  task_repeat: true,
  task_repeat_minutes: 15,
  streak_warning: false,
  day_close: true,
  streak_warning_time: "21:00:00",
  daily_summary: true,
  daily_summary_time: "08:30:00",
  weekly_review: false,
  weekly_review_time: "20:00:00",
  water_reminder: true,
  water_reminder_times: ["19:00:00", "11:00:00"],
  meal_reminder: true,
  meal_breakfast_time: "09:30:00",
  meal_lunch_time: null,
  meal_dinner_time: "19:30:00",
  quiet_hours: true,
  quiet_start: "23:00:00",
  quiet_end: "07:00:00",
  timezone: "Europe/Istanbul",
};

test("tercih satırı ekran modeline çevrilir ve RPC argümanlarına geri döner", () => {
  const mapped = mapPreferencesRow(SETTINGS_ROW);
  assert.deepEqual(mapped, {
    taskReminders: true,
    taskLeadMinutes: 10,
    taskRepeat: true,
    taskRepeatMinutes: 15,
    streakWarning: false,
    dayClose: true,
    streakWarningTime: "21:00",
    dailySummary: true,
    dailySummaryTime: "08:30",
    weeklyReview: false,
    weeklyReviewTime: "20:00",
    waterReminder: true,
    waterReminderTimes: ["11:00", "19:00"],
    mealReminder: true,
    mealTimes: { breakfast: "09:30", lunch: null, dinner: "19:30" },
    quietHours: true,
    quietStart: "23:00",
    quietEnd: "07:00",
  });
  assert.deepEqual(preferencesToArgs(mapped), {
    p_task_reminders: true,
    p_task_lead_minutes: 10,
    p_task_repeat: true,
    p_task_repeat_minutes: 15,
    p_streak_warning: false,
    p_day_close: true,
    p_streak_warning_time: "21:00",
    p_daily_summary: true,
    p_daily_summary_time: "08:30",
    p_weekly_review: false,
    p_weekly_review_time: "20:00",
    p_water_reminder: true,
    p_water_reminder_times: ["11:00", "19:00"],
    p_meal_reminder: true,
    p_meal_breakfast_time: "09:30",
    p_meal_lunch_time: null,
    p_meal_dinner_time: "19:30",
    p_quiet_hours: true,
    p_quiet_start: "23:00",
    p_quiet_end: "07:00",
  });
  assert.equal(mapPreferencesRow({ ...SETTINGS_ROW, quiet_end: "25:00" }), null);
  assert.equal(mapPreferencesRow({ ...SETTINGS_ROW, task_lead_minutes: 7 }), null, "bilinmeyen zaman");
  assert.equal(mapPreferencesRow({ ...SETTINGS_ROW, task_repeat_minutes: 20 }), null, "bilinmeyen aralık");
  assert.equal(mapPreferencesRow({ ...SETTINGS_ROW, water_reminder_times: [] }), null, "su saati olmadan");
  assert.equal(mapPreferencesRow({ ...SETTINGS_ROW, meal_lunch_time: "bozuk" }), null);
  assert.equal(mapPreferencesRow(null), null);
  assert.equal(toClockTime("7:00"), null);
  assert.equal(toClockTime("07:05:30"), "07:05");
});

test("varsayılan tercihler: mevcut üç tür aynı, yeni türlerin hepsi kapalı, görev saatinde", () => {
  assert.deepEqual(
    {
      taskReminders: DEFAULT_NOTIFICATION_PREFERENCES.taskReminders,
      streakWarning: DEFAULT_NOTIFICATION_PREFERENCES.streakWarning,
      streakWarningTime: DEFAULT_NOTIFICATION_PREFERENCES.streakWarningTime,
      dailySummary: DEFAULT_NOTIFICATION_PREFERENCES.dailySummary,
      dailySummaryTime: DEFAULT_NOTIFICATION_PREFERENCES.dailySummaryTime,
    },
    { taskReminders: true, streakWarning: true, streakWarningTime: "21:00", dailySummary: true, dailySummaryTime: "08:00" },
  );
  assert.equal(DEFAULT_NOTIFICATION_PREFERENCES.taskLeadMinutes, 0);
  for (const key of ["taskRepeat", "dayClose", "weeklyReview", "waterReminder", "mealReminder"]) {
    assert.equal(DEFAULT_NOTIFICATION_PREFERENCES[key], false, key);
  }
  assert.equal(DEFAULT_NOTIFICATION_PREFERENCES.mealTimes.dinner, null, "akşam öğünü hatırlatması varsayılan kapalı");
});

test("su saatleri tekilleşir ve sıralanır; görev zamanı kısa adıyla yazılır", () => {
  assert.deepEqual(normalizeWaterTimes(["19:00", "11:00:00", "11:00", "bozuk"]), ["11:00", "19:00"]);
  assert.deepEqual(TASK_LEAD_OPTIONS, [0, 5, 10, 15, 30, 60]);
  assert.deepEqual(TASK_LEAD_OPTIONS.map(taskLeadLabel), ["Saatinde", "5 dk önce", "10 dk önce", "15 dk önce", "30 dk önce", "1 saat önce"]);
});

test("sessiz saatler veritabanıyla aynı kuralla hesaplanır (gece yarısını aşan aralık dahil)", () => {
  const { quietStart, quietEnd } = DEFAULT_NOTIFICATION_PREFERENCES;
  assert.ok(isInQuietHours("23:30", quietStart, quietEnd));
  assert.ok(isInQuietHours("06:59", quietStart, quietEnd));
  assert.ok(!isInQuietHours("07:00", quietStart, quietEnd));
  assert.ok(!isInQuietHours("21:00", quietStart, quietEnd));
  assert.ok(isInQuietHours("13:00", "12:00", "14:00"));
  assert.ok(!isInQuietHours("14:00", "12:00", "14:00"));
  assert.ok(!isInQuietHours("10:00", "10:00", "10:00"), "başlangıç = bitiş boş aralıktır");
});
