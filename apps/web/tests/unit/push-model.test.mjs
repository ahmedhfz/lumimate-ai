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
  buildPushPayload,
  NOTIFICATION_BADGE,
  NOTIFICATION_ICON,
  parsePushPayload,
  taskUrl,
} from "../../lib/push/payload.ts";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  isInQuietHours,
  mapPreferencesRow,
  preferencesToArgs,
  toClockTime,
} from "../../lib/push/preferences.ts";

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
  });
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

test("tercih satırı ekran modeline çevrilir ve RPC argümanlarına geri döner", () => {
  const row = {
    task_reminders: true,
    streak_warning: false,
    streak_warning_time: "21:00:00",
    daily_summary: true,
    daily_summary_time: "08:30:00",
    quiet_hours: true,
    quiet_start: "23:00:00",
    quiet_end: "07:00:00",
    timezone: "Europe/Istanbul",
  };
  const mapped = mapPreferencesRow(row);
  assert.deepEqual(mapped, {
    taskReminders: true,
    streakWarning: false,
    streakWarningTime: "21:00",
    dailySummary: true,
    dailySummaryTime: "08:30",
    quietHours: true,
    quietStart: "23:00",
    quietEnd: "07:00",
  });
  assert.deepEqual(preferencesToArgs(mapped), {
    p_task_reminders: true,
    p_streak_warning: false,
    p_streak_warning_time: "21:00",
    p_daily_summary: true,
    p_daily_summary_time: "08:30",
    p_quiet_hours: true,
    p_quiet_start: "23:00",
    p_quiet_end: "07:00",
  });
  assert.equal(mapPreferencesRow({ ...row, quiet_end: "25:00" }), null);
  assert.equal(mapPreferencesRow(null), null);
  assert.equal(toClockTime("7:00"), null);
  assert.equal(toClockTime("07:05:30"), "07:05");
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
