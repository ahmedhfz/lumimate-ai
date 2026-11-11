import assert from "node:assert/strict";
import test from "node:test";
import { fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// Tekrarlayan görevler: özet metinleri, form yardımcıları, liste eşlemesi, iyimser oluşturma, durdurma ve servis
// parametreleri. Ağ yoktur; sunucu davranışı supabase/tests/recurring_tasks.test.sql içinde test edilir.
registerRouteHooks();

const {
  monthDayOrdinal,
  plannedRecurrence,
  recurrenceA11yLabel,
  recurrenceDetailLabel,
  recurrenceSummary,
  ruleForChoice,
  taskSavedToastText,
  toggleRecurrenceWeekday,
} = await import("../../lib/features/tasks/recurrence.ts");
const { mapTaskListRows } = await import("../../lib/features/tasks/mappers.ts");
const { buildOptimisticTask, createOptimisticJournal, createTaskIdRegistry, endRecurrence } = await import(
  "../../lib/features/tasks/optimistic.ts"
);
const { createTaskMutationController } = await import("../../lib/features/tasks/mutation-controller.ts");
const { createSerialQueue } = await import("../../lib/features/tasks/mutation-queue.ts");
const { createTask, mapRecurrenceTemplate, stopTaskRecurrence, updateTaskRecurrence } = await import(
  "../../lib/features/tasks/services/client.ts"
);
const { pickPostponeCandidate } = await import("../../components/dashboard/today/today-model.ts");

const TODAY = "2026-11-11"; // Çarşamba
const RANGE = { from: "2026-10-26", to: "2026-12-06" };
const rule = (overrides = {}) => ({ kind: "daily", weekdays: [], monthDay: null, endsOn: null, ...overrides });

function row(overrides = {}) {
  return {
    id: "task-1",
    title: "Sabah yürüyüşü",
    description: null,
    status: "todo",
    priority: "medium",
    due_date: TODAY,
    start_time: "2026-11-11T04:00:00+00:00",
    end_time: "2026-11-11T04:30:00+00:00",
    completed_at: null,
    created_at: "2026-11-10T08:00:00+00:00",
    xp_reward: 10,
    category: "Sağlık",
    color: "green",
    ...overrides,
  };
}

const recurringRow = (overrides = {}) =>
  row({
    recurrence_id: "rec-1",
    occurrence_date: overrides.due_date ?? TODAY,
    recurrence_kind: "daily",
    recurrence_weekdays: null,
    recurrence_month_day: null,
    recurrence_ends_on: null,
    recurrence_active: true,
    ...overrides,
  });

// --- Özet metinleri ----------------------------------------------------------------------------------------------

test("ayın günü iyelik eki son okunan sözcüğe uyar", () => {
  const expected = {
    1: "1’i",
    2: "2’si",
    3: "3’ü",
    4: "4’ü",
    5: "5’i",
    6: "6’sı",
    7: "7’si",
    8: "8’i",
    9: "9’u",
    10: "10’u",
    15: "15’i",
    16: "16’sı",
    20: "20’si",
    23: "23’ü",
    29: "29’u",
    30: "30’u",
    31: "31’i",
  };
  for (const [day, label] of Object.entries(expected)) assert.equal(monthDayOrdinal(Number(day)), label);
});

test("kural özeti okunur metindir; seçili günler bir türe denk gelirse o türün adı yazılır", () => {
  assert.equal(recurrenceSummary(rule()), "Her gün");
  assert.equal(recurrenceSummary(rule({ kind: "weekdays" })), "Hafta içi");
  assert.equal(recurrenceSummary(rule({ kind: "weekly", weekdays: [5, 1, 3] })), "Pzt, Çar, Cum");
  assert.equal(recurrenceSummary(rule({ kind: "weekly", weekdays: [1] })), "Her pazartesi");
  assert.equal(recurrenceSummary(rule({ kind: "weekly", weekdays: [6, 7] })), "Hafta sonu");
  assert.equal(recurrenceSummary(rule({ kind: "weekly", weekdays: [1, 2, 3, 4, 5] })), "Hafta içi");
  assert.equal(recurrenceSummary(rule({ kind: "weekly", weekdays: [1, 2, 3, 4, 5, 6, 7] })), "Her gün");
  assert.equal(recurrenceSummary(rule({ kind: "monthly", monthDay: 15 })), "Her ayın 15’i");
});

test("detay etiketi bitişi ve durdurulmayı söyler", () => {
  assert.equal(recurrenceDetailLabel(rule({ endsOn: "2026-11-30" }), TODAY), "Her gün · 30 Kasım’a kadar");
  assert.equal(recurrenceDetailLabel(rule({ endsOn: "2026-11-12" }), TODAY), "Her gün · yarına kadar");
  assert.equal(recurrenceDetailLabel(rule({ endsOn: "2026-11-30" }), TODAY, { active: false }), "Her gün · durduruldu");
  assert.equal(recurrenceA11yLabel({ recurrence: rule() }), ", tekrarlayan");
  assert.equal(recurrenceA11yLabel({}), "");
});

test("kaydetme toast'ı tekrarlı görevde ilk günü söyler", () => {
  assert.equal(taskSavedToastText({ dueDate: TODAY, recurrence: rule() }, false, TODAY), "Tekrarlayan görev eklendi");
  assert.equal(
    taskSavedToastText({ dueDate: "2026-11-12", recurrence: rule() }, false, TODAY),
    "Tekrarlayan görev eklendi · ilki yarın",
  );
  assert.equal(
    taskSavedToastText({ dueDate: "2026-11-16", recurrence: rule({ kind: "weekly", weekdays: [1] }) }, false, TODAY),
    "Tekrarlayan görev eklendi · ilki 16 Kasım",
  );
  assert.equal(taskSavedToastText({ dueDate: TODAY }, false, TODAY), "Görev eklendi");
  assert.equal(taskSavedToastText({ dueDate: "2026-11-12" }, false, TODAY), "Görev yarına eklendi");
  assert.equal(taskSavedToastText({ dueDate: TODAY, recurrence: rule() }, true, TODAY), "Görev güncellendi");
});

// --- Form yardımcıları -------------------------------------------------------------------------------------------

test("tür seçimi varsayılanları bağlam gününden alır ve bitişi korur", () => {
  assert.equal(ruleForChoice("none", rule(), TODAY), null);
  assert.deepEqual(ruleForChoice("weekly", rule({ endsOn: "2026-12-31" }), TODAY), {
    kind: "weekly",
    weekdays: [3],
    monthDay: null,
    endsOn: "2026-12-31",
  });
  assert.deepEqual(ruleForChoice("monthly", null, TODAY), { kind: "monthly", weekdays: [], monthDay: 11, endsOn: null });
  // Seçili günler korunur (tür içinde yeniden seçim).
  assert.deepEqual(ruleForChoice("weekly", rule({ kind: "weekly", weekdays: [1, 5] }), TODAY).weekdays, [1, 5]);
  assert.deepEqual(toggleRecurrenceWeekday(rule({ kind: "weekly", weekdays: [5] }), 1).weekdays, [1, 5]);
  assert.deepEqual(toggleRecurrenceWeekday(rule({ kind: "weekly", weekdays: [1, 5] }), 5).weekdays, [1]);
});

test("planlanan tekrar ilk günü bugünden önce başlatmaz, aylık günü başlangıçtan alır", () => {
  // Çarşamba başlangıç, Pzt/Cum kuralı → ilk gün Cuma.
  assert.equal(plannedRecurrence(rule({ kind: "weekly", weekdays: [1, 5] }), TODAY, TODAY).firstDate, "2026-11-13");
  // Geçmiş başlangıç bugüne çekilir.
  assert.equal(plannedRecurrence(rule(), "2026-11-01", TODAY).firstDate, TODAY);
  // Aylık gün, formdaki eski değer ne olursa olsun başlangıç gününden gelir.
  const monthly = plannedRecurrence(rule({ kind: "monthly", monthDay: 3 }), "2026-11-30", TODAY);
  assert.equal(monthly.rule.monthDay, 30);
  assert.equal(monthly.firstDate, "2026-11-30");
  // Bitiş ilk örnekten önceyse ilk gün yoktur.
  assert.equal(
    plannedRecurrence(rule({ kind: "weekly", weekdays: [5], endsOn: "2026-11-12" }), TODAY, TODAY).firstDate,
    null,
  );
  assert.equal(plannedRecurrence(rule({ kind: "weekly", weekdays: [] }), TODAY, TODAY).firstDate, null);
});

// --- Liste ve iyimser durum --------------------------------------------------------------------------------------

test("liste satırı tekrar özetine eşlenir; normal görevin biçimi değişmez", () => {
  const [plain] = mapTaskListRows([row()]);
  assert.equal("recurrence" in plain, false);

  const [recurring] = mapTaskListRows([
    recurringRow({ recurrence_kind: "weekly", recurrence_weekdays: [5, 1], recurrence_ends_on: "2026-12-31" }),
  ]);
  assert.deepEqual(recurring.recurrence, {
    kind: "weekly",
    weekdays: [1, 5],
    monthDay: null,
    endsOn: "2026-12-31",
    id: "rec-1",
    active: true,
    occurrenceDate: TODAY,
  });

  const [stopped] = mapTaskListRows([recurringRow({ recurrence_active: false })]);
  assert.equal(stopped.recurrence.active, false);
  // Tanınmayan tür işaretsiz normal görev olarak gösterilir.
  const [unknown] = mapTaskListRows([recurringRow({ recurrence_kind: "yearly" })]);
  assert.equal(unknown.recurrence, undefined);
});

test("iyimser tekrarlı görev işaretiyle hemen görünür; kural kimliği sunucudan gelene kadar yoktur", () => {
  const values = {
    title: "Sabah yürüyüşü",
    description: "",
    category: "Sağlık",
    color: "green",
    priority: "medium",
    dueDate: TODAY,
    startTime: "07:00",
    endTime: "07:30",
    recurrence: rule({ kind: "weekly", weekdays: [3, 1] }),
  };
  const created = buildOptimisticTask(values, "tmp-1", "2026-11-11T05:00:00Z");
  assert.deepEqual(created.recurrence, {
    kind: "weekly",
    weekdays: [1, 3],
    monthDay: null,
    endsOn: null,
    id: null,
    active: true,
    occurrenceDate: TODAY,
  });
  assert.equal("recurrence" in buildOptimisticTask({ ...values, recurrence: undefined }, "tmp-2", ""), false);
});

test("durdurma dönüşümü yarından itibaren açık örnekleri kaldırır, diğerlerini durmuş işaretler", () => {
  const tasks = mapTaskListRows([
    recurringRow({ id: "today", due_date: TODAY }),
    recurringRow({ id: "done", due_date: "2026-11-12", status: "done" }),
    recurringRow({ id: "future", due_date: "2026-11-13" }),
    recurringRow({ id: "moved", due_date: "2026-11-20", occurrence_date: "2026-11-14" }),
    recurringRow({ id: "other", due_date: "2026-11-13", recurrence_id: "rec-2" }),
    row({ id: "plain", due_date: "2026-11-13" }),
  ]);
  const next = endRecurrence("rec-1", TODAY)(tasks, RANGE);
  assert.deepEqual(
    next.map((item) => item.id).sort(),
    ["done", "moved", "other", "plain", "today"],
  );
  assert.equal(next.find((item) => item.id === "today").recurrence.active, false);
  assert.equal(next.find((item) => item.id === "other").recurrence.active, true);
  // Kuralın görevi yoksa aynı dizi döner.
  assert.equal(endRecurrence("rec-9", TODAY)(tasks, RANGE), tasks);
});

test("bugünü sadeleştir önerisi tekrarlayan görevi taşımaz", () => {
  const tasks = mapTaskListRows([
    recurringRow({ id: "walk", priority: "low", start_time: "2026-11-11T15:00:00+00:00" }),
    row({ id: "report", priority: "medium", start_time: "2026-11-11T14:00:00+00:00" }),
  ]);
  assert.equal(pickPostponeCandidate(tasks, 9 * 60)?.id, "report");
});

// --- Denetleyici -------------------------------------------------------------------------------------------------

function deferred() {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

function harness(initial) {
  const calls = [];
  const call = (name, args) => {
    const response = deferred();
    calls.push({ name, args, respond: response.resolve });
    return response.promise;
  };
  const state = { tasks: initial, settled: [] };
  const controller = createTaskMutationController({
    queue: createSerialQueue(),
    api: {
      create: (values) => call("create", values),
      update: (id, values) => call("update", { id, values }),
      setCompletion: (target) => call("setCompletion", target),
      archive: (id) => call("archive", id),
      restore: (target) => call("restore", target),
      stopRecurrence: (id) => call("stopRecurrence", id),
      updateRecurrence: (id, values) => call("updateRecurrence", { id, values }),
    },
    ids: createTaskIdRegistry(),
    journal: createOptimisticJournal(),
    hooks: {
      apply: (transform) => {
        state.tasks = transform(state.tasks, RANGE);
      },
      find: (id) => state.tasks.find((item) => item.id === id) ?? null,
      settled: (info) => state.settled.push(info),
    },
    createId: () => "tmp-1",
  });
  return { state, calls, controller };
}

test("tekrarı durdurma sunucu onayından sonra uygulanır; hata listeyi değiştirmez", async () => {
  const initial = mapTaskListRows([
    recurringRow({ id: "today", due_date: TODAY }),
    recurringRow({ id: "future", due_date: "2026-11-13" }),
  ]);
  const { state, calls, controller } = harness(initial);

  const failed = controller.stopRecurrence("rec-1", TODAY);
  await flush();
  assert.equal(calls[0].name, "stopRecurrence");
  assert.equal(state.tasks.length, 2, "onaydan önce değişiklik yok");
  calls[0].respond({ ok: false, error: "Tekrar durdurulamadı." });
  assert.deepEqual(await failed.settled, { ok: false, error: "Tekrar durdurulamadı." });
  assert.equal(state.tasks.length, 2);

  const stopped = controller.stopRecurrence("rec-1", TODAY);
  await flush();
  calls[1].respond({ ok: true, data: 1 });
  assert.deepEqual(await stopped.settled, { ok: true, data: 1 });
  assert.deepEqual(state.tasks.map((item) => item.id), ["today"]);
  assert.equal(state.tasks[0].recurrence.active, false);
  assert.deepEqual(state.settled.at(-1), { ok: true, idle: true });
});

test("kural güncellemesi sırayla gider ve sonucu döner", async () => {
  const { calls, controller, state } = harness(mapTaskListRows([recurringRow()]));
  const values = { title: "Akşam yürüyüşü", recurrence: rule() };
  const { settled } = controller.updateRecurrence("rec-1", values);
  await flush();
  assert.deepEqual(calls[0].args, { id: "rec-1", values });
  calls[0].respond({ ok: true, data: undefined });
  assert.deepEqual(await settled, { ok: true, data: undefined });
  assert.deepEqual(state.settled, [{ ok: true, idle: true }]);
});

// --- Servisler ---------------------------------------------------------------------------------------------------

/** fakeSupabase çağrı listesini döner; istemci globalThis.__routeSupabase üzerindedir. */
function fakeClient(options) {
  const calls = fakeSupabase(options);
  return Object.assign(globalThis.__routeSupabase(), { calls });
}

const formValues = (overrides = {}) => ({
  title: "Sabah yürüyüşü",
  description: "",
  category: "Sağlık",
  color: "green",
  priority: "medium",
  dueDate: TODAY,
  startTime: "07:00",
  endTime: "",
  ...overrides,
});

test("tekrarlı görev create_recurring_task ile oluşturulur ve ilk örneğin kimliği döner", async () => {
  const supabase = fakeClient({
    rpc: {
      create_recurring_task: () => ({
        data: [{ recurrence_id: "rec-1", task_id: "task-9", occurrence_date: TODAY }],
        error: null,
      }),
    },
  });
  const result = await createTask(supabase, formValues({ recurrence: rule({ kind: "weekly", weekdays: [3, 1, 3] }) }));
  assert.deepEqual(result, { ok: true, data: "task-9" });
  assert.deepEqual(supabase.calls[0], {
    kind: "rpc",
    name: "create_recurring_task",
    args: {
      p_title: "Sabah yürüyüşü",
      p_description: null,
      p_category: "Sağlık",
      p_color: "green",
      p_priority: "medium",
      p_start_date: TODAY,
      p_start_time: "07:00",
      p_end_time: null,
      p_kind: "weekly",
      p_weekdays: [1, 3],
      p_month_day: null,
      p_ends_on: null,
    },
  });
});

test("tekrarsız görev eski RPC'yle oluşturulur; geçersiz kural sunucuya gitmez", async () => {
  const supabase = fakeClient({ rpc: { create_task_with_label: () => ({ data: "task-1", error: null }) } });
  assert.deepEqual(await createTask(supabase, formValues()), { ok: true, data: "task-1" });
  assert.equal(supabase.calls[0].name, "create_task_with_label");

  const invalid = await createTask(supabase, formValues({ recurrence: rule({ kind: "weekly", weekdays: [] }) }));
  assert.equal(invalid.ok, false);
  assert.equal(supabase.calls.length, 1);
});

test("durdurma ve kural güncelleme RPC parametreleri", async () => {
  const supabase = fakeClient({
    rpc: {
      stop_task_recurrence: () => ({ data: 4, error: null }),
      update_task_recurrence: () => ({ data: null, error: null }),
    },
  });
  assert.deepEqual(await stopTaskRecurrence(supabase, "rec-1"), { ok: true, data: 4 });
  assert.deepEqual(
    await updateTaskRecurrence(
      supabase,
      "rec-1",
      formValues({ recurrence: rule({ kind: "monthly", monthDay: 31, endsOn: "2027-01-31" }) }),
    ),
    { ok: true, data: undefined },
  );
  assert.deepEqual(supabase.calls[1].args, {
    p_recurrence_id: "rec-1",
    p_title: "Sabah yürüyüşü",
    p_description: null,
    p_category: "Sağlık",
    p_color: "green",
    p_priority: "medium",
    p_start_time: "07:00",
    p_end_time: null,
    p_kind: "monthly",
    p_weekdays: null,
    p_month_day: 31,
    p_ends_on: "2027-01-31",
  });
});

test("kural satırı form değerlerine eşlenir", () => {
  const template = mapRecurrenceTemplate({
    id: "rec-1",
    user_id: "user-1",
    kind: "weekly",
    weekdays: [5, 1],
    month_day: null,
    starts_on: "2026-11-09",
    ends_on: null,
    timezone: "Europe/Istanbul",
    title: "Takım toplantısı",
    description: null,
    category: "İş",
    color: "blue",
    priority: "high",
    start_time: "10:00:00",
    end_time: null,
    stopped_at: null,
    created_at: "",
    updated_at: "",
  });
  assert.equal(template.active, true);
  assert.deepEqual(template.rule, { kind: "weekly", weekdays: [1, 5], monthDay: null, endsOn: null });
  assert.equal(template.values.startTime, "10:00");
  assert.equal(template.values.endTime, "");
  assert.equal(template.values.dueDate, "2026-11-09");
  assert.equal(template.values.priority, "high");
});
