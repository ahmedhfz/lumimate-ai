import assert from "node:assert/strict";
import test from "node:test";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// Push route'ları gerçek haliyle çalışır. Oturumlu Supabase istemcisi, göndericinin anon istemcisi ve web-push
// sahtedir (ağa, veritabanına ve push servisine gidilmez). Doğrulananlar: gönderici sırrı, push yanıtının sonuca
// eşlenmesi, bildirim eyleminin Origin/oturum kontrolü ve uygulamanın tamamlama/erteleme kuralı.
registerRouteHooks({
  "@/lib/supabase/server": SUPABASE_SERVER_STUB,
  "@supabase/supabase-js": "export function createClient(...args) { return globalThis.__dispatchClient(...args); }",
  "web-push": "export default { sendNotification: (...args) => globalThis.__webpushSend(...args) };",
});

const dispatchRoute = await import("../../app/api/push/dispatch/route.ts");
const actionRoute = await import("../../app/api/push/action/route.ts");
const testRoute = await import("../../app/api/push/test/route.ts");
const { dispatchPendingPushes } = await import("../../lib/push/dispatch.ts");
const { addDaysToDateKey, getIstanbulDateKey } = await import("@lumimate/shared");

const SECRET = "s".repeat(48);
const TASK_ID = "91000000-0000-0000-0000-000000000001";
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/device-1";
const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
  PUSH_DISPATCH_SECRET: SECRET,
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: "public-key",
  VAPID_PRIVATE_KEY: "private-key",
  VAPID_SUBJECT: "mailto:ops@example.invalid",
};

function withEnv(values) {
  const previous = {};
  for (const key of Object.keys(ENV)) {
    previous[key] = process.env[key];
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

function delivery(id, overrides = {}) {
  return {
    delivery_id: id,
    kind: "test",
    endpoint: ENDPOINT,
    p256dh: "A".repeat(87),
    auth: "B".repeat(22),
    facts: {},
    ttl_seconds: 600,
    attempt: 1,
    ...overrides,
  };
}

/** Göndericinin anon istemcisi: claim sırayla verilen partileri döner, report sonuçları kaydeder. */
function dispatchClient({ batches = [], claimError = null, reportError = null } = {}) {
  const calls = [];
  const queue = [...batches];
  globalThis.__dispatchClient = (url, key, options) => {
    calls.push({ kind: "create", url, key, options });
    return client;
  };
  const client = {
    rpc: async (name, args) => {
      calls.push({ kind: "rpc", name, args });
      if (name === "claim_push_deliveries") return claimError ? { data: null, error: claimError } : { data: queue.shift() ?? [], error: null };
      if (name === "report_push_deliveries") return reportError ? { data: null, error: reportError } : { data: args.p_results.length, error: null };
      return { data: null, error: null };
    },
  };
  return { calls, client };
}

function webpush(handler) {
  const sends = [];
  globalThis.__webpushSend = async (subscription, payload, options) => {
    sends.push({ subscription, payload: JSON.parse(payload), options });
    return handler(subscription, options);
  };
  return sends;
}

function dispatchRequest(headers = {}) {
  return new Request("https://app.example.test/api/push/dispatch", { method: "POST", headers, body: "{}" });
}

// --- /api/push/dispatch -------------------------------------------------------------------------------------------

test("gönderici env eksikse 503 döner ve veritabanına gitmez", async () => {
  const restore = withEnv({ ...ENV, VAPID_PRIVATE_KEY: undefined });
  const { calls } = dispatchClient();
  try {
    const response = await dispatchRoute.POST(dispatchRequest({ Authorization: `Bearer ${SECRET}` }));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "not_configured" });
    assert.equal(calls.length, 0);
  } finally {
    restore();
  }
});

test("sırsız ya da yanlış sırla gönderici 401 döner ve iş almaz", async () => {
  const restore = withEnv(ENV);
  const { calls } = dispatchClient();
  try {
    for (const headers of [{}, { Authorization: "Bearer yanlis" }, { Authorization: `Basic ${SECRET}` }, { Authorization: `Bearer ${SECRET}x` }]) {
      const response = await dispatchRoute.POST(dispatchRequest(headers));
      assert.equal(response.status, 401, JSON.stringify(headers));
    }
    assert.equal(calls.length, 0);
  } finally {
    restore();
  }
});

test("doğru sırla gönderici işi veritabanından alır, gönderir ve sonuçları yazar", async () => {
  const restore = withEnv(ENV);
  const { calls } = dispatchClient({
    batches: [
      [
        delivery(1, { kind: "task_due", facts: { taskId: TASK_ID, title: "Spor", dueDate: "2027-03-10", time: "09:00" }, ttl_seconds: 1700 }),
        delivery(2, { endpoint: "https://fcm.googleapis.com/fcm/send/gone" }),
        delivery(3, { endpoint: "https://fcm.googleapis.com/fcm/send/busy" }),
        delivery(4, { endpoint: "https://fcm.googleapis.com/fcm/send/bad" }),
      ],
    ],
  });
  const sends = webpush(async (subscription) => {
    if (subscription.endpoint.endsWith("/gone")) throw Object.assign(new Error("gone"), { statusCode: 410 });
    if (subscription.endpoint.endsWith("/busy")) throw Object.assign(new Error("busy"), { statusCode: 503 });
    if (subscription.endpoint.endsWith("/bad")) throw Object.assign(new Error("bad"), { statusCode: 400 });
    return { statusCode: 201 };
  });
  try {
    const response = await dispatchRoute.POST(dispatchRequest({ Authorization: `Bearer ${SECRET}` }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, claimed: 4, sent: 1, gone: 1, retry: 1, failed: 1 });

    const create = calls.find((call) => call.kind === "create");
    assert.equal(create.key, "anon-key", "service-role değil, anon anahtarı");
    assert.equal(create.options.auth.persistSession, false);

    const claim = calls.find((call) => call.name === "claim_push_deliveries");
    assert.deepEqual(claim.args, { p_secret: SECRET, p_limit: 50 });

    const report = calls.find((call) => call.name === "report_push_deliveries");
    assert.equal(report.args.p_secret, SECRET);
    assert.deepEqual(report.args.p_results, [
      { id: 1, outcome: "sent", status: 201 },
      { id: 2, outcome: "gone", status: 410 },
      { id: 3, outcome: "retry", status: 503 },
      { id: 4, outcome: "failed", status: 400 },
    ]);

    const task = sends.find((send) => send.payload.kind === "task_due");
    assert.equal(task.payload.title, "Spor");
    assert.deepEqual(task.payload.actions, ["complete", "postpone"]);
    assert.equal(task.options.TTL, 1700);
    assert.equal(task.options.urgency, "high");
    assert.deepEqual(task.options.vapidDetails, {
      subject: "mailto:ops@example.invalid",
      publicKey: "public-key",
      privateKey: "private-key",
    });
    assert.deepEqual(task.subscription.keys, { p256dh: "A".repeat(87), auth: "B".repeat(22) });
  } finally {
    restore();
  }
});

test("veritabanı sırrı reddederse gönderici yapılandırma hatası döner", async () => {
  const restore = withEnv(ENV);
  dispatchClient({ claimError: { code: "42501", message: "Push dispatch is not authorized" } });
  try {
    const response = await dispatchRoute.POST(dispatchRequest({ Authorization: `Bearer ${SECRET}` }));
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "unauthorized" });
  } finally {
    restore();
  }
});

test("gönderici bilinmeyen servise ve bozuk yüke istek atmaz; ağ hatası yeniden denenir; dolu parti tekrar ister", async () => {
  const fullBatch = Array.from({ length: 50 }, (_, index) => delivery(100 + index));
  fullBatch[0] = delivery(100, { endpoint: "https://evil.example/push" });
  fullBatch[1] = delivery(101, { kind: "daily_summary", facts: { count: 0 } });
  fullBatch[2] = delivery(102, { endpoint: "https://fcm.googleapis.com/fcm/send/offline" });
  const { calls, client } = dispatchClient({ batches: [fullBatch, [delivery(200)]] });
  const sends = webpush(async (subscription) => {
    if (subscription.endpoint.endsWith("/offline")) throw new Error("ECONNRESET");
    return { statusCode: 201 };
  });

  const summary = await dispatchPendingPushes(
    { ...Object.fromEntries([]), supabaseUrl: "u", supabaseAnonKey: "k", dispatchSecret: SECRET, vapidPublicKey: "p", vapidPrivateKey: "q", vapidSubject: "mailto:x@example.invalid" },
    { client },
  );

  assert.deepEqual(summary, { claimed: 51, sent: 48, gone: 0, retry: 1, failed: 2 });
  assert.ok(!sends.some((send) => send.subscription.endpoint.startsWith("https://evil.example")));
  assert.equal(calls.filter((call) => call.name === "claim_push_deliveries").length, 2);
  const firstReport = calls.find((call) => call.name === "report_push_deliveries").args.p_results;
  assert.deepEqual(firstReport.slice(0, 3), [
    { id: 100, outcome: "failed", status: null },
    { id: 101, outcome: "failed", status: null },
    { id: 102, outcome: "retry", status: null },
  ]);
});

// --- /api/push/action ---------------------------------------------------------------------------------------------

function actionRequest(body, headers = {}) {
  return new Request("https://app.example.test/api/push/action", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://app.example.test", Host: "app.example.test", ...headers },
    body: JSON.stringify(body),
  });
}

test("bildirim eylemi başka origin'den, Origin'siz, siteler arası ya da JSON olmayan istekte 403 döner", async () => {
  const calls = fakeSupabase();
  const cases = [
    actionRequest({ action: "complete", taskId: TASK_ID }, { Origin: "https://evil.example" }),
    new Request("https://app.example.test/api/push/action", {
      method: "POST",
      headers: { "Content-Type": "application/json", Host: "app.example.test" },
      body: JSON.stringify({ action: "complete", taskId: TASK_ID }),
    }),
    actionRequest({ action: "complete", taskId: TASK_ID }, { "Sec-Fetch-Site": "cross-site" }),
    actionRequest({ action: "complete", taskId: TASK_ID }, { "Content-Type": "text/plain" }),
    actionRequest({ action: "complete", taskId: TASK_ID }, { Origin: "null" }),
  ];
  for (const request of cases) {
    const response = await actionRoute.POST(request);
    assert.equal(response.status, 403);
  }
  assert.equal(calls.length, 0, "oturuma ve veritabanına gidilmez");
});

test("bildirim eylemi geçersiz gövdeyi reddeder", async () => {
  const calls = fakeSupabase();
  for (const body of [
    { action: "delete", taskId: TASK_ID },
    { action: "complete", taskId: "1" },
    { action: "complete", taskId: TASK_ID, extra: 1 },
    { action: "complete" },
    { action: "water", taskId: TASK_ID },
    { action: "water", amount: 1000 },
    { action: "meal" },
  ]) {
    const response = await actionRoute.POST(actionRequest(body, { "Sec-Fetch-Site": "same-origin" }));
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  assert.equal(calls.length, 0, "oturuma ve veritabanına gidilmez");
});

test("+250 ml bugüne (İstanbul) kullanıcının oturumuyla bir bardak su ekler", async () => {
  const calls = fakeSupabase({ rpc: { add_water_log: () => ({ data: null, error: null }) } });
  const response = await actionRoute.POST(actionRequest({ action: "water" }, { "Sec-Fetch-Site": "same-origin" }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.deepEqual(calls.find((call) => call.kind === "rpc"), {
    kind: "rpc",
    name: "add_water_log",
    args: { p_logged_on: getIstanbulDateKey(), p_amount_ml: 250 },
  });
});

test("su eklenemezse 500 döner (service worker Beslenme'yi açar); oturum yoksa 401", async () => {
  fakeSupabase({ rpc: { add_water_log: () => ({ data: null, error: { code: "08006", message: "down" } }) } });
  assert.equal((await actionRoute.POST(actionRequest({ action: "water" }))).status, 500);
  const calls = fakeSupabase({ user: null });
  assert.equal((await actionRoute.POST(actionRequest({ action: "water" }))).status, 401);
  assert.ok(!calls.some((call) => call.kind === "rpc"));
});

test("gönderici yeni türlerin olgularından bildirim üretir (öğün düğmesi, su düğmesi, günü kapat adresi)", async () => {
  const { client } = dispatchClient({
    batches: [
      [
        delivery(11, { kind: "meal_reminder", facts: { date: "2027-03-18", meal: "breakfast" } }),
        delivery(12, { kind: "water_reminder", facts: { date: "2027-03-18", time: "11:00", threshold: 667 } }),
        delivery(13, { kind: "day_close", facts: { date: "2027-03-18", open: 2, streak: 0 } }),
        delivery(14, { kind: "weekly_review", facts: { date: "2027-03-21", done: 5 } }),
        delivery(15, { kind: "task_due", facts: { taskId: TASK_ID, title: "Spor", dueDate: "2027-03-10", time: "09:00", phase: "repeat", repeat: 1 } }),
      ],
    ],
  });
  const sends = webpush(async () => ({ statusCode: 201 }));
  const summary = await dispatchPendingPushes(
    { supabaseUrl: "u", supabaseAnonKey: "k", dispatchSecret: SECRET, vapidPublicKey: "p", vapidPrivateKey: "q", vapidSubject: "mailto:x@example.invalid" },
    { client },
  );
  assert.equal(summary.sent, 5);
  const byKind = Object.fromEntries(sends.map((send) => [send.payload.kind, send]));
  assert.equal(byKind.meal_reminder.payload.url, "/dashboard/nutrition?add=meal&meal=breakfast");
  assert.deepEqual(byKind.meal_reminder.payload.actions, ["meal"]);
  assert.deepEqual(byKind.water_reminder.payload.actions, ["water"]);
  assert.equal(byKind.water_reminder.options.topic, "water");
  assert.equal(byKind.day_close.payload.url, "/dashboard/today?close=day");
  assert.equal(byKind.weekly_review.payload.url, "/dashboard/progress?review=week");
  assert.equal(byKind.weekly_review.options.urgency, "normal");
  assert.equal(byKind.task_due.payload.renotify, true);
  assert.equal(byKind.task_due.payload.body, "09:00'da başladı · Bitti mi?");
});

test("oturum yoksa bildirim eylemi 401 döner (service worker uygulamayı açar)", async () => {
  const calls = fakeSupabase({ user: null });
  const response = await actionRoute.POST(actionRequest({ action: "complete", taskId: TASK_ID }));
  assert.equal(response.status, 401);
  assert.ok(!calls.some((call) => call.kind === "rpc"));
});

test("Tamamla kullanıcının oturumuyla set_task_completion çağırır", async () => {
  const calls = fakeSupabase({ rpc: { set_task_completion: () => ({ data: null, error: null }) } });
  const response = await actionRoute.POST(
    actionRequest({ action: "complete", taskId: TASK_ID }, { "Sec-Fetch-Site": "same-origin", "X-Forwarded-Host": "app.example.test" }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(calls.find((call) => call.kind === "rpc"), {
    kind: "rpc",
    name: "set_task_completion",
    args: { p_task_id: TASK_ID, p_completed: true },
  });
});

test("Yarına ertele bugünün görevini bütün alanlarıyla Ertele menüsünün ilk seçeneğine (yarın) taşır", async () => {
  const today = getIstanbulDateKey();
  const tomorrow = addDaysToDateKey(today, 1);
  const calls = fakeSupabase({
    tables: { tasks: () => ({ data: { id: TASK_ID, due_date: today, status: "todo" }, error: null }) },
    rpc: {
      list_tasks_in_date_range: (args) => ({
        data:
          args.p_from === today && args.p_to === today
            ? [
                {
                  id: TASK_ID,
                  title: "Spor",
                  description: "Bacak günü",
                  status: "todo",
                  priority: "high",
                  due_date: today,
                  // 09:00 – 10:00 İstanbul.
                  start_time: `${today}T06:00:00+00:00`,
                  end_time: `${today}T07:00:00+00:00`,
                  completed_at: null,
                  created_at: `${today}T03:00:00+00:00`,
                  xp_reward: 20,
                  category: "Sağlık",
                  color: "green",
                },
              ]
            : [],
        error: null,
      }),
      update_task_with_label: () => ({ data: null, error: null }),
    },
  });
  const response = await actionRoute.POST(actionRequest({ action: "postpone", taskId: TASK_ID }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, dueDate: tomorrow });

  const read = calls.find((call) => call.kind === "from");
  assert.equal(read.table, "tasks");
  assert.deepEqual(read.ops.find((op) => op[0] === "eq"), ["eq", "id", TASK_ID]);

  const update = calls.find((call) => call.name === "update_task_with_label");
  assert.deepEqual(update.args, {
    p_task_id: TASK_ID,
    p_title: "Spor",
    p_description: "Bacak günü",
    p_category: "Sağlık",
    p_color: "green",
    p_priority: "high",
    p_due_date: tomorrow,
    p_start_time: "09:00",
    p_end_time: "10:00",
  });
});

test("tamamlanmış görev ertelenmez; bulunamayan görev 404", async () => {
  fakeSupabase({
    tables: { tasks: () => ({ data: { id: TASK_ID, due_date: "2027-03-10", status: "done" }, error: null }) },
    rpc: {
      list_tasks_in_date_range: () => ({
        data: [
          {
            id: TASK_ID,
            title: "Spor",
            description: null,
            status: "done",
            priority: "medium",
            due_date: "2027-03-10",
            start_time: "2027-03-10T06:00:00+00:00",
            end_time: null,
            completed_at: "2027-03-10T06:10:00+00:00",
            created_at: "2027-03-01T10:00:00+00:00",
            xp_reward: 10,
            category: "İş",
            color: "purple",
          },
        ],
        error: null,
      }),
    },
  });
  assert.equal((await actionRoute.POST(actionRequest({ action: "postpone", taskId: TASK_ID }))).status, 409);

  fakeSupabase({ tables: { tasks: () => ({ data: null, error: null }) } });
  assert.equal((await actionRoute.POST(actionRequest({ action: "postpone", taskId: TASK_ID }))).status, 404);
});

// --- /api/push/test -----------------------------------------------------------------------------------------------

function testRequest(body, headers = {}) {
  return new Request("https://app.example.test/api/push/test", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://app.example.test", Host: "app.example.test", ...headers },
    body: JSON.stringify(body),
  });
}

test("deneme bildirimi yalnız aynı origin'den ve geçerli push adresiyle kabul edilir", async () => {
  const restore = withEnv(ENV);
  const calls = fakeSupabase();
  try {
    assert.equal((await testRoute.POST(testRequest({ endpoint: ENDPOINT }, { Origin: "https://evil.example" }))).status, 403);
    assert.equal((await testRoute.POST(testRequest({ endpoint: "https://evil.example/push" }))).status, 400);
    assert.equal(calls.length, 0);
  } finally {
    restore();
  }
});

test("deneme bildirimi kuyruğa eklenir ve hemen gönderilir", async () => {
  const restore = withEnv(ENV);
  const sessionCalls = fakeSupabase({ rpc: { enqueue_test_push: () => ({ data: 1, error: null }) } });
  dispatchClient({ batches: [[delivery(7)]] });
  const sends = webpush(async () => ({ statusCode: 201 }));
  try {
    const response = await testRoute.POST(testRequest({ endpoint: ENDPOINT }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, sent: true });
    assert.deepEqual(sessionCalls.find((call) => call.kind === "rpc").args, { p_endpoint: ENDPOINT });
    assert.equal(sends.length, 1);
    assert.equal(sends[0].payload.body, "Bildirimler bu cihazda açık.");
  } finally {
    restore();
  }
});

test("deneme bildirimi hataları kullanıcı metnine eşlenir", async () => {
  const restore = withEnv(ENV);
  try {
    fakeSupabase({ rpc: { enqueue_test_push: () => ({ data: null, error: { code: "P0002", message: "Push subscription not found" } }) } });
    assert.equal((await testRoute.POST(testRequest({ endpoint: ENDPOINT }))).status, 404);

    fakeSupabase({ rpc: { enqueue_test_push: () => ({ data: null, error: { code: "54000", message: "Too many test notifications" } }) } });
    assert.equal((await testRoute.POST(testRequest({ endpoint: ENDPOINT }))).status, 429);

    fakeSupabase({ rpc: { enqueue_test_push: () => ({ data: 1, error: null }) } });
    dispatchClient({ claimError: { code: "42501", message: "Push dispatch is not authorized" } });
    const notConfigured = await testRoute.POST(testRequest({ endpoint: ENDPOINT }));
    assert.equal(notConfigured.status, 503);
    assert.equal((await notConfigured.json()).code, "not_configured");

    fakeSupabase({ user: null });
    assert.equal((await testRoute.POST(testRequest({ endpoint: ENDPOINT }))).status, 401);
  } finally {
    restore();
  }

  const restoreEmpty = withEnv({});
  try {
    fakeSupabase();
    const response = await testRoute.POST(testRequest({ endpoint: ENDPOINT }));
    assert.equal(response.status, 503);
  } finally {
    restoreEmpty();
  }
});
