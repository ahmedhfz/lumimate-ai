import assert from "node:assert/strict";
import test from "node:test";
import { fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// "@/..." yolları için modül kancaları; Supabase sahtedir (ağa ve veritabanına gidilmez).
registerRouteHooks();

const { buildActionLedger, buildUserAIContext } = await import("../../lib/ai/context-builder.ts");
const { createRefTable, resolveRef } = await import("../../lib/ai/tools/refs.ts");

const DATE = "2026-10-29";
const TASK_ROW = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", title: "Rapor", status: "todo", priority: "high", due_date: DATE, start_time: null, end_time: null };

function contextSupabase({ analytics, tasks = [TASK_ROW], calendarStatus, toolCalls } = {}) {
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
      ...(calendarStatus ? { get_google_calendar_status: calendarStatus } : {}),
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

test("takvim durum satırı: özellik açık ama bağlı değilse ya da yenilenmeliyse not; bağlıysa ya da kapalıysa yok", async () => {
  const status = (row) => () => ({ data: row, error: null });

  let { supabase } = contextSupabase({ calendarStatus: status({ connected: false }) });
  let context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, calendarEnabled: true });
  assert.equal(context.calendar.status, "not_connected");
  assert.match(context.calendar.note, /bağlı değil/);

  ({ supabase } = contextSupabase({ calendarStatus: status({ connected: true, status: "needs_reauth", last_error: "invalid_grant" }) }));
  context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, calendarEnabled: true });
  assert.equal(context.calendar.status, "needs_reauth");
  assert.match(context.calendar.note, /yenilenmesi gerekiyor/);

  ({ supabase } = contextSupabase({ calendarStatus: status({ connected: true, status: "active", email: "a@b.c" }) }));
  context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, calendarEnabled: true });
  assert.equal(context.calendar, undefined);
  assert.doesNotMatch(JSON.stringify(context), /a@b\.c/);

  let calls;
  ({ supabase, calls } = contextSupabase({ calendarStatus: status({ connected: false }) }));
  context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, calendarEnabled: false });
  assert.equal(context.calendar, undefined);
  assert.equal(calls.some((call) => call.name === "get_google_calendar_status"), false);

  ({ supabase } = contextSupabase({ calendarStatus: () => ({ data: null, error: { code: "PGRST202" } }) }));
  context = await buildUserAIContext({ supabase, userId: "user-1", date: DATE, calendarEnabled: true });
  assert.equal(context.calendar, undefined);
  assert.ok(context.unavailableSections.includes("calendar_status_unavailable"));
});

test("takvim notu turun takvim durumunu kullanır (araçlarla tek okuma): verilince veritabanına ayrıca gidilmez", async () => {
  const cases = [
    ["not_connected", "not_connected", false],
    ["needs_reauth", "needs_reauth", false],
    ["active", undefined, false],
    ["disabled", undefined, false],
    ["unreadable", undefined, true],
  ];
  for (const [availability, expectedStatus, unavailable] of cases) {
    const { supabase, calls } = contextSupabase({ calendarStatus: () => ({ data: { connected: false }, error: null }) });
    let reads = 0;
    const context = await buildUserAIContext({
      supabase,
      userId: "user-1",
      date: DATE,
      calendarEnabled: true,
      calendarStatus: async () => {
        reads += 1;
        return availability;
      },
    });
    assert.equal(context.calendar?.status, expectedStatus, availability);
    assert.equal(context.unavailableSections.includes("calendar_status_unavailable"), unavailable, availability);
    assert.equal(reads, 1);
    assert.equal(calls.some((call) => call.name === "get_google_calendar_status"), false, "ayrı durum okuması yok");
  }

  // Tur okuması fırlatırsa bağlam düşmez: bölüm eksik işaretlenir.
  const { supabase } = contextSupabase();
  const context = await buildUserAIContext({
    supabase,
    userId: "user-1",
    date: DATE,
    calendarStatus: async () => {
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
