import assert from "node:assert/strict";
import test from "node:test";
import { fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// "@/..." yolları için modül kancaları; Supabase sahtedir (ağa ve veritabanına gidilmez).
registerRouteHooks();

const { buildUserAIContext } = await import("../../lib/ai/context-builder.ts");

const DATE = "2026-10-29";

function contextSupabase({ analytics } = {}) {
  const calls = fakeSupabase({
    tables: {
      tasks: () => ({ data: [{ title: "Rapor", status: "todo", priority: "high", due_date: DATE }], error: null }),
      habits: () => ({ data: [], error: null }),
      goals: () => ({ data: [], error: null }),
      profiles: () => ({ data: { total_xp: 120, current_rank_id: null }, error: null }),
      user_preferences: () => ({ data: null, error: null }),
      streaks: () => ({ data: { current_count: 9 }, error: null }),
    },
    rpc: {
      get_task_dashboard_analytics:
        analytics ?? (() => ({ data: [{ total_xp: 120, current_streak: 3, best_streak: 7, week_days: [], recent_days: [] }], error: null })),
    },
  });
  return { calls, supabase: globalThis.__routeSupabase() };
}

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
