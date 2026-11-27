import assert from "node:assert/strict";
import test from "node:test";
import { fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// "@/..." yolları için modül kancaları; Supabase sahtedir (ağa ve veritabanına gidilmez).
registerRouteHooks();

const { buildActionLedger, buildUserAIContext } = await import("../../lib/ai/context-builder.ts");
const { createRefTable, resolveRef } = await import("../../lib/ai/tools/refs.ts");

const DATE = "2026-10-29";
const TASK_ROW = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", title: "Rapor", status: "todo", priority: "high", due_date: DATE, start_time: null, end_time: null };

function contextSupabase({ analytics, tasks = [TASK_ROW], calendarAccounts, toolCalls } = {}) {
  const calls = fakeSupabase({
    tables: {
      tasks: () => ({ data: tasks, error: null }),
      habits: () => ({ data: [], error: null }),
      goals: () => ({ data: [], error: null }),
      profiles: () => ({ data: { total_xp: 120, current_rank_id: null }, error: null }),
      user_preferences: () => ({ data: null, error: null }),
      streaks: () => ({ data: { current_count: 9 }, error: null }),
      ai_tool_calls: () => toolCalls ?? { data: [], error: null },
    },
    rpc: {
      get_task_dashboard_analytics:
        analytics ?? (() => ({ data: [{ total_xp: 120, current_streak: 3, best_streak: 7, week_days: [], recent_days: [] }], error: null })),
      ...(calendarAccounts ? { list_google_calendar_accounts: calendarAccounts } : {}),
    },
  });
  return { calls, supabase: globalThis.__routeSupabase() };
}

/** `ai_tool_calls` satırı (yalnız defterin okuduğu alanlar anlamlı). */
function toolCallRow(overrides) {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    user_id: "user-1",
    thread_id: "thread-1",
    user_message_id: "msg-1",
    assistant_message_id: null,
    provider_tool_use_id: "toolu_1",
    tool_name: "add_task",
    tool_version: 1,
    risk: "direct",
    status: "applied",
    fingerprint: "f",
    args: { title: "GİZLİ_ARG" },
    preview: { title: "Görev ekle: Su iç", lines: [], warnings: [], undoable: true, domain: "tasks" },
    result: null,
    undo: null,
    error_code: null,
    expires_at: null,
    undo_expires_at: null,
    created_at: "2026-11-11T08:00:00.000Z",
    decided_at: null,
    applied_at: null,
    undone_at: null,
    ...overrides,
  };
}

test("bugünkü görevler takma kimlik, saat ve durumla verilir; sıra saat → öncelik; gerçek kimlik modele gitmez", async () => {
  const { supabase } = contextSupabase({
    tasks: [
      // timestamptz, PostgREST'in döndürdüğü biçimde (UTC): İstanbul saatine çevrilir.
      { ...TASK_ROW, id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", title: "Öğle yürüyüşü", start_time: "2026-10-29T09:30:00+00:00", end_time: "2026-10-29T10:00:00+00:00", priority: "low" },
      { ...TASK_ROW, id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", title: "Sabah raporu", start_time: "2026-10-29T06:00:00+00:00", status: "done" },
      TASK_ROW,
      { ...TASK_ROW, id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", title: "Arşiv", status: "archived" },
    ],
  });
  const refs = createRefTable();
  const context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, refs, now: new Date("2026-10-29T07:15:00.000Z"), calendarEnabled: false });

  assert.deepEqual(context.today.tasks, [
    { ref: "t1", title: "Sabah raporu", status: "done", time: "09:00", priority: "high" },
    { ref: "t2", title: "Öğle yürüyüşü", status: "todo", time: "12:30-13:00", priority: "low" },
    { ref: "t3", title: "Rapor", status: "todo", time: null, priority: "high" },
  ]);
  // Araçlar aynı turda aynı takma adı aynı kayda çözer.
  assert.deepEqual(resolveRef(refs, "task", "t2"), { ok: true, value: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
  assert.doesNotMatch(JSON.stringify(context), /[0-9a-f]{8}-[0-9a-f]{4}-/);
  assert.equal(context.today.totalTasks, 3);

  // Takma ad tablosu verilmezse liste eklenmez (eski sözleşme).
  const plain = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, calendarEnabled: false });
  assert.equal("tasks" in plain.today, false);
});

test("görev saati UTC günü farklı olsa da İstanbul saatiyle verilir; bozuk saat boş kalır", async () => {
  const { supabase } = contextSupabase({
    tasks: [
      // 23:30-00:30 (İstanbul): başlangıç ve bitişin UTC günleri farklı değil ama bitiş ertesi güne taşar.
      { ...TASK_ROW, id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", title: "Gece nöbeti", start_time: "2026-10-29T20:30:00+00:00", end_time: "2026-10-29T21:30:00+00:00" },
      // 01:00 (İstanbul) = önceki günün 22:00 UTC'si.
      { ...TASK_ROW, id: "ffffffff-ffff-4fff-8fff-ffffffffffff", title: "Erken uçuş", start_time: "2026-10-28T22:00:00Z", end_time: null },
      { ...TASK_ROW, id: "abababab-abab-4bab-8bab-abababababab", title: "Bozuk", start_time: "saat yok", end_time: null },
    ],
  });
  const context = await buildUserAIContext({
    supabase,
    userId: "user-1",
    date: DATE,
    refs: createRefTable(),
    now: new Date("2026-10-29T07:15:00.000Z"),
    calendarEnabled: false,
  });

  const times = Object.fromEntries(context.today.tasks.map((task) => [task.title, task.time]));
  assert.deepEqual(times, { "Gece nöbeti": "23:30-00:30", "Erken uçuş": "01:00", Bozuk: null });
});

test("clock İstanbul saatine göre bugünün tarihini, haftanın gününü ve saatini verir", async () => {
  const { supabase } = contextSupabase();
  // UTC 21:30 → İstanbul ertesi gün 00:30 (Cuma).
  const context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, now: new Date("2026-10-29T21:30:00.000Z"), calendarEnabled: false });
  assert.deepEqual(context.clock, { today: "2026-10-30", weekday: "Cuma", time: "00:30", timeZone: "Europe/Istanbul" });
  assert.equal(context.date, DATE);
});

const ACCOUNT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const ACCOUNT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const CALENDAR_SCOPES = ["https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar.calendarlist.readonly"];
const TASKS_SCOPE = "https://www.googleapis.com/auth/tasks";

/** `list_google_calendar_accounts` satırı (RPC biçimi). */
function accountRow(id, email, { isDefault = false, status = "active", tasks = false, createdAt = "2026-01-01T00:00:00.000Z" } = {}) {
  return {
    id,
    google_sub: `sub-${id.slice(0, 4)}`,
    google_email: email,
    status,
    last_error: status === "needs_reauth" ? "invalid_grant" : null,
    is_default: isDefault,
    scopes: tasks ? [...CALENDAR_SCOPES, TASKS_SCOPE] : CALENDAR_SCOPES,
    calendar_ids: null,
    connected_at: createdAt,
    created_at: createdAt,
  };
}

/** Sunucu içi hesap (store.ts `GoogleCalendarAccount`): tur okumasını taklit eden testler için. */
function accountObject(id, email, { isDefault = false, status = "active", tasks = false } = {}) {
  return {
    id,
    googleSub: `sub-${id.slice(0, 4)}`,
    email,
    status,
    lastError: null,
    isDefault,
    scopes: [],
    capabilities: { calendar: true, tasks },
    calendarIds: null,
    connectedAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

test("Google hesapları bölümü: bağlı değilse not; bağlıysa hesaplar takma ad ve e-postayla, yenilenmeli ve Görevler izni; kapalıysa yok", async () => {
  const rows = (list) => () => ({ data: list, error: null });

  let { supabase } = contextSupabase({ calendarAccounts: rows([]) });
  let context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, calendarEnabled: true });
  assert.equal(context.calendar.status, "not_connected");
  assert.match(context.calendar.note, /bağlı değil/);
  assert.equal(context.calendar.accounts, undefined);

  // Tek hesap, Görevler izni yok: e-posta modele gider (kullanıcı kararı), hesap kimliği gitmez.
  ({ supabase } = contextSupabase({ calendarAccounts: rows([accountRow(ACCOUNT_A, "a@b.c", { isDefault: true })]) }));
  let refs = createRefTable();
  context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, refs, calendarEnabled: true });
  assert.equal(context.calendar.status, "connected");
  assert.deepEqual(context.calendar.accounts, [{ id: "a1", email: "a@b.c", default: true, tasks: false }]);
  assert.match(context.calendar.note, /varsayılan hesapta \(default\)/);
  assert.match(context.calendar.note, /Google Görevler izni yok/);
  assert.match(context.calendar.note, /Yeniden bağla/);
  assert.doesNotMatch(JSON.stringify(context), new RegExp(ACCOUNT_A));
  assert.deepEqual(resolveRef(refs, "google_account", "a1"), { ok: true, value: ACCOUNT_A });

  // İki hesap: varsayılan (en eski olmasa da) a1; yenilenmeli hesap işaretli; Görevler izni hesap başına.
  ({ supabase } = contextSupabase({
    calendarAccounts: rows([
      accountRow(ACCOUNT_A, "a@b.c", { status: "needs_reauth", tasks: true }),
      accountRow(ACCOUNT_B, "is@b.c", { isDefault: true, tasks: true, createdAt: "2026-02-01T00:00:00.000Z" }),
    ]),
  }));
  refs = createRefTable();
  context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, refs, calendarEnabled: true });
  assert.equal(context.calendar.status, "connected");
  assert.deepEqual(context.calendar.accounts, [
    { id: "a1", email: "is@b.c", default: true, tasks: true },
    { id: "a2", email: "a@b.c", needsReauth: true, tasks: true },
  ]);
  assert.match(context.calendar.note, /needsReauth işaretli hesap/);
  assert.doesNotMatch(context.calendar.note, /Google Görevler izni yok/);
  assert.deepEqual(resolveRef(refs, "google_account", "a1"), { ok: true, value: ACCOUNT_B });

  // Hepsi yenilenmeli: takvim ve görev işlemleri yapılamaz.
  ({ supabase } = contextSupabase({ calendarAccounts: rows([accountRow(ACCOUNT_A, "a@b.c", { isDefault: true, status: "needs_reauth" })]) }));
  context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, calendarEnabled: true });
  assert.equal(context.calendar.status, "needs_reauth");
  assert.match(context.calendar.note, /yenilenmesi gerekiyor/);

  // Özellik kapalı: veritabanına gidilmez.
  let calls;
  ({ supabase, calls } = contextSupabase({ calendarAccounts: rows([]) }));
  context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, calendarEnabled: false });
  assert.equal(context.calendar, undefined);
  assert.equal(calls.some((call) => String(call.name).includes("google_calendar")), false);

  // Okunamadı: bölüm eksik işaretlenir. Eski parametresiz durum RPC'si hiç çağrılmaz.
  ({ supabase, calls } = contextSupabase({ calendarAccounts: () => ({ data: null, error: { code: "PGRST202" } }) }));
  context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, calendarEnabled: true });
  assert.equal(context.calendar, undefined);
  assert.ok(context.unavailableSections.includes("calendar_status_unavailable"));
  assert.equal(calls.some((call) => call.name === "get_google_calendar_status"), false);
});

test("Google hesapları notu turun okumasını kullanır (araçlarla tek okuma): verilince veritabanına ayrıca gidilmez", async () => {
  const cases = [
    [{ status: "ready", accounts: [] }, "not_connected", false],
    [{ status: "ready", accounts: [accountObject(ACCOUNT_A, "a@b.c", { isDefault: true, status: "needs_reauth" })] }, "needs_reauth", false],
    [{ status: "ready", accounts: [accountObject(ACCOUNT_A, "a@b.c", { isDefault: true, tasks: true })] }, "connected", false],
    [{ status: "disabled" }, undefined, false],
    [{ status: "unreadable" }, undefined, true],
  ];
  for (const [snapshot, expectedStatus, unavailable] of cases) {
    const { supabase, calls } = contextSupabase({ calendarAccounts: () => ({ data: [], error: null }) });
    let reads = 0;
    const context = await buildUserAIContext({
      supabase,
      userId: "user-1",
      date: DATE,
      refs: createRefTable(),
      calendarEnabled: true,
      googleAccounts: async () => {
        reads += 1;
        return snapshot;
      },
    });
    assert.equal(context.calendar?.status, expectedStatus, snapshot.status);
    assert.equal(context.unavailableSections.includes("calendar_status_unavailable"), unavailable, snapshot.status);
    assert.equal(reads, 1);
    assert.equal(calls.some((call) => call.name === "list_google_calendar_accounts"), false, "ayrı hesap okuması yok");
  }

  // Tur okuması fırlatırsa bağlam düşmez: bölüm eksik işaretlenir.
  const { supabase } = contextSupabase();
  const context = await buildUserAIContext({
    supabase,
    userId: "user-1",
    date: DATE,
    googleAccounts: async () => {
      throw new Error("boom");
    },
  });
  assert.equal(context.calendar, undefined);
  assert.ok(context.unavailableSections.includes("calendar_status_unavailable"));
});

test("ACTION_LEDGER: sohbetin son eylemleri eskiden yeniye, güncel durumla; ham args ve kimlik yok", async () => {
  const later = new Date("2026-11-11T09:00:00.000Z");
  const { supabase, calls } = contextSupabase({
    toolCalls: {
      data: [
        // Sorgu yeniden eskiye döner; defter eskiden yeniye çevirir.
        // WhatsApp taslağı: "uygulandı" değil, gönderilmedi (model sonraki turda "gönderdim" demesin).
        toolCallRow({ id: "00000000-0000-4000-8000-000000000005", tool_name: "draft_whatsapp_message", status: "applied", created_at: "2026-11-11T08:05:00.000Z", preview: { title: "WhatsApp taslağı", lines: ["Alıcı: +90 532 123 45 67"], warnings: [], undoable: false, domain: "messaging", clientLink: { kind: "whatsapp", phone: "905321234567", text: "Geliyorum" } } }),
        toolCallRow({ id: "00000000-0000-4000-8000-000000000004", tool_name: "delete_task", risk: "approval", status: "pending", expires_at: "2026-11-11T08:30:00.000Z", preview: { title: "Görevi sil: Rapor", lines: [], warnings: [], undoable: false, domain: "tasks" }, created_at: "2026-11-11T08:04:00.000Z" }),
        toolCallRow({ id: "00000000-0000-4000-8000-000000000003", tool_name: "delete_task", risk: "approval", status: "applied", created_at: "2026-11-11T08:03:00.000Z", preview: { title: "Görevi sil: Eski", lines: [], warnings: [], undoable: false, domain: "tasks" } }),
        toolCallRow({ id: "00000000-0000-4000-8000-000000000002", status: "undone", created_at: "2026-11-11T08:02:00.000Z" }),
        toolCallRow({ id: "00000000-0000-4000-8000-000000000001", tool_name: "delete_task", risk: "approval", status: "rejected", created_at: "2026-11-11T08:01:00.000Z", preview: { title: "Görevi sil: Su iç", lines: [], warnings: [], undoable: false, domain: "tasks" } }),
      ],
      error: null,
    },
  });
  const ledger = await buildActionLedger({ supabase, userId: "user-1", threadId: "thread-1", now: later });

  assert.deepEqual(ledger, [
    { tool: "delete_task", title: "Görevi sil: Su iç", status: "reddedildi (yapılmadı)" },
    { tool: "add_task", title: "Görev ekle: Su iç", status: "geri alındı" },
    { tool: "delete_task", title: "Görevi sil: Eski", status: "onaylandı ve uygulandı" },
    { tool: "delete_task", title: "Görevi sil: Rapor", status: "onay süresi doldu (yapılmadı)" },
    {
      tool: "draft_whatsapp_message",
      title: "WhatsApp taslağı",
      status: "taslak hazırlandı (Lumi göndermedi; kullanıcı WhatsApp'ta kendisi gönderir)",
    },
  ]);
  // Defter taslağın metnini ve numarasını modele yeniden taşımaz (yalnız başlık ve durum).
  assert.doesNotMatch(JSON.stringify(ledger), /Geliyorum|905321234567/);
  assert.doesNotMatch(JSON.stringify(ledger), /GİZLİ_ARG|00000000-/);
  const query = calls.find((call) => call.table === "ai_tool_calls");
  assert.deepEqual(query.ops.filter(([op]) => op === "eq"), [["eq", "user_id", "user-1"], ["eq", "thread_id", "thread-1"]]);
  assert.deepEqual(query.ops.find(([op]) => op === "limit"), ["limit", 10]);

  const failing = contextSupabase({ toolCalls: { data: null, error: { code: "08006" } } });
  assert.equal(await buildActionLedger({ supabase: failing.supabase, userId: "user-1", threadId: "thread-1" }), null);
});

test("AI bağlamındaki seri bağlam gününden canlı hesaplanır, bayat streaks.current_count okunmaz", async () => {
  const { calls, supabase } = contextSupabase();
  const context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE });

  assert.equal(context.gamification.taskStreak, 3);
  assert.equal(context.gamification.xp, 120);
  assert.deepEqual(
    calls.filter((call) => call.kind === "rpc"),
    [{ kind: "rpc", name: "get_task_dashboard_analytics", args: { p_today: DATE } }],
  );
  assert.equal(calls.some((call) => call.table === "streaks"), false);
  assert.equal(context.unavailableSections.includes("streak_context_unavailable"), false);
});

test("seri okunamazsa yalnız seri bölümü eksik işaretlenir", async () => {
  const { supabase } = contextSupabase({ analytics: () => ({ data: null, error: { message: "boom" } }) });
  const context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE });

  assert.equal(context.gamification.taskStreak, null);
  assert.equal(context.gamification.xp, 120);
  assert.deepEqual(context.unavailableSections, ["streak_context_unavailable"]);
  assert.equal(context.today.totalTasks, 1);
});

test("analytics satırı yoksa seri bilinmiyor kalır", async () => {
  const { supabase } = contextSupabase({ analytics: () => ({ data: [], error: null }) });
  const context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE });

  assert.equal(context.gamification.taskStreak, null);
  assert.equal(context.unavailableSections.includes("streak_context_unavailable"), false);
});

/** Haftalık eğilim okuması (`due_date` aralıklı sorgu) bu satırları alır; bugünkü görev okuması TASK_ROW'u. */
function weeklySupabase(days) {
  const rows = Object.entries(days).flatMap(([date, { done = 0, todo = 0 }]) => [
    ...Array.from({ length: done }, () => ({ due_date: date, status: "done" })),
    ...Array.from({ length: todo }, () => ({ due_date: date, status: "todo" })),
  ]);
  fakeSupabase({
    tables: {
      tasks: (chain) =>
        chain.ops.some(([op, column]) => op === "gte" && column === "due_date")
          ? { data: rows, error: null }
          : { data: [TASK_ROW], error: null },
      habits: () => ({ data: [], error: null }),
      goals: () => ({ data: [], error: null }),
      profiles: () => ({ data: { total_xp: 120, current_rank_id: null }, error: null }),
      user_preferences: () => ({ data: null, error: null }),
    },
    rpc: {
      get_task_dashboard_analytics: () => ({ data: [{ total_xp: 120, current_streak: 3, best_streak: 7, week_days: [], recent_days: [] }], error: null }),
    },
  });
  return globalThis.__routeSupabase();
}

test("weeklyTrend.bestDay ortak 'en verimli gün' kuralıyla: eşitlikte, tek aktif günde ve bir görevlik farkta yok", async () => {
  const bestDayOf = async (days) => {
    const context = await buildUserAIContext({ supabase: weeklySupabase(days), userId: "user-1", date: DATE, calendarEnabled: false });
    return context.weeklyTrend;
  };

  // Eşitlik (2-2): eskiden ilk gün "en iyi" seçiliyordu.
  let trend = await bestDayOf({ "2026-10-27": { done: 2 }, "2026-10-28": { done: 2 } });
  assert.equal(trend.bestDay, null);
  assert.match(JSON.stringify(trend), /"bestDay":null/);
  // Tek aktif gün: kıyas yok.
  trend = await bestDayOf({ "2026-10-28": { done: 5, todo: 1 } });
  assert.equal(trend.bestDay, null);
  // Bir görevlik fark (3-2) açık ara sayılmaz.
  trend = await bestDayOf({ "2026-10-27": { done: 3 }, "2026-10-28": { done: 2 } });
  assert.equal(trend.bestDay, null);
  // Hiç tamamlanan yok.
  trend = await bestDayOf({ "2026-10-27": { todo: 2 }, "2026-10-28": { todo: 1 } });
  assert.equal(trend.bestDay, null);

  // Açık ara önde gün (4-1): tamamlanan görev sayısına göre; oranı daha düşük olsa da (%80 < %100) o gün.
  trend = await bestDayOf({ "2026-10-27": { done: 1 }, "2026-10-28": { done: 4, todo: 1 } });
  assert.deepEqual(trend.bestDay, { date: "2026-10-28", completedTasks: 4, completionRate: 80 });
  assert.equal(trend.completedTasks, 5);
});

test("haftalık eğilim aralığı sunucunun saat diliminden bağımsızdır (ay sınırı ve yaz saati geçişi dahil)", async () => {
  const cases = [
    ["2026-10-29", "2026-10-23"],
    ["2026-03-02", "2026-02-24"],
    ["2026-03-29", "2026-03-23"],
    ["2026-11-01", "2026-10-26"],
  ];
  const previousTz = process.env.TZ;
  try {
    for (const timeZone of ["UTC", "Pacific/Kiritimati", "Etc/GMT+12", "America/Los_Angeles", "Europe/Istanbul"]) {
      process.env.TZ = timeZone;
      for (const [date, start] of cases) {
        const { calls, supabase } = contextSupabase();
        const context = await buildUserAIContext({ supabase, userId: "user-1", date, calendarEnabled: false });
        const weekly = calls.find((call) => call.table === "tasks" && call.ops.some(([op, column]) => op === "gte" && column === "due_date"));
        const range = weekly.ops.filter(([op]) => op === "gte" || op === "lte");
        assert.deepEqual(range, [["gte", "due_date", start], ["lte", "due_date", date]], `${timeZone} ${date}`);
        assert.equal(context.weeklyTrend.daysAnalyzed, 7);
      }
    }
  } finally {
    if (previousTz === undefined) delete process.env.TZ;
    else process.env.TZ = previousTz;
  }
});
