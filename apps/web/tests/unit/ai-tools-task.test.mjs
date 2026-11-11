import assert from "node:assert/strict";
import test from "node:test";
import { createToolCallsDb, UUID_IN_TEXT } from "./helpers/ai-tools-fakes.mjs";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Görev araçları uçtan uca: gerçek yürütücü + kayıt defteri, bellek içi `ai_tool_calls` sahtesi ve görev RPC'lerini
// taklit eden bellek içi görev deposu (gerçek veritabanı ve model yok). Depo, migration 20260714173000'deki davranışı
// taklit eder; özellikle create/update_task_with_label etiket rengini `p_color` ile EZER (aracın mevcut rengi geçirmesi
// gerektiğini bu yakalar).
registerRouteHooks();

const { TASK_TOOLS, FIND_TASKS_LIMIT } = await import("../../lib/ai/tools/task-tools.ts");
const { clockFromTimestamp, dateKeyIn, dayLabel, matchesQuery, whenLabel } = await import("../../lib/ai/tools/task-format.ts");
const { approveAction, runToolCall, undoAction } = await import("../../lib/ai/tools/executor.ts");
const { checkToolDefinitions, createToolRegistry, strictBudget, toAnthropicTool } = await import("../../lib/ai/tools/registry.ts");
const { createTurnState } = await import("../../lib/ai/tools/policy.ts");

const logs = [];
console.error = (...args) => logs.push(args.map(String).join(" "));

const USER = "user-1";
const NOW = new Date("2026-11-11T09:00:00.000Z"); // İstanbul 12:00, Çarşamba
const TODAY = "2026-11-11";
const TOMORROW = "2026-11-12";
const FRIDAY = "2026-11-13";
const at = (minutes) => new Date(NOW.getTime() + minutes * 60_000);
const body = (outcome) => JSON.parse(outcome.toolResult.content);
const clone = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));

/** RPC'nin yaptığı gibi: (gün + saat) at time zone 'Europe/Istanbul' (Türkiye'de yaz saati yok, +03:00). */
const toTimestamp = (date, time) => (date && time ? new Date(`${date}T${time}:00+03:00`).toISOString() : null);

// ---------------------------------------------------------------------------------------------------------------------
// Bellek içi görev deposu
// ---------------------------------------------------------------------------------------------------------------------

function createTaskStore() {
  const tasks = new Map();
  const labels = new Map();
  let links = [];
  const snapshots = new Map();
  const rpcLog = [];
  const failRpc = new Map();
  const failReads = new Set();
  const ensureHook = { current: null };
  let sequence = 0;
  let clock = Date.parse("2026-11-11T08:00:00.000Z");

  const newId = (hex) => `${hex.repeat(8)}-0000-4000-8000-${String((sequence += 1)).padStart(12, "0")}`;
  const stamp = () => new Date((clock += 1_000)).toISOString();
  const lower = (text) => text.toLocaleLowerCase("tr-TR");
  const findLabel = (name) => [...labels.values()].find((label) => lower(label.name) === lower(name));

  function addLabel(name, color) {
    const id = newId("b");
    labels.set(id, { id, user_id: USER, name, color, created_at: stamp() });
    return labels.get(id);
  }

  /** create/update_task_with_label'daki upsert: boş renk 'purple', çakışmada renk EZİLİR. */
  function upsertLabel(category, color) {
    const raw = (category ?? "").trim() || "İş";
    const name = raw === "Is" ? "İş" : raw;
    const cleanColor = (color ?? "").trim() || "purple";
    const existing = findLabel(name);
    if (existing) {
      existing.color = cleanColor;
      return existing.id;
    }
    return addLabel(name, cleanColor).id;
  }

  function link(taskId, labelId) {
    links = links.filter((entry) => entry.task_id !== taskId);
    links.push({ user_id: USER, task_id: taskId, label_id: labelId, created_at: stamp() });
  }

  function labelOf(taskId) {
    const first = links
      .filter((entry) => entry.task_id === taskId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.label_id.localeCompare(b.label_id))[0];
    return first ? labels.get(first.label_id) : undefined;
  }

  function addTask({
    title,
    date = TODAY,
    start = null,
    end = null,
    status = "todo",
    priority = "medium",
    category = "İş",
    description = null,
    recurrenceId = null,
  }) {
    const id = newId("a");
    tasks.set(id, {
      id,
      user_id: USER,
      title,
      description,
      status,
      priority,
      due_date: date,
      start_time: toTimestamp(date, start),
      end_time: toTimestamp(date, end),
      completed_at: status === "done" ? stamp() : null,
      created_at: stamp(),
      updated_at: stamp(),
      xp_reward: 10,
      // Tekrarlı örnek (migration 20261111120000): kural kimliği ve kuraldaki günü.
      recurrence_id: recurrenceId,
      occurrence_date: recurrenceId ? date : null,
    });
    link(id, (findLabel(category) ?? addLabel(category, "purple")).id);
    return id;
  }

  /** Kullanıcının uygulamadan yaptığı değişiklik (tetikleyici `updated_at`'i ilerletir). */
  function touch(id, patch = {}) {
    Object.assign(tasks.get(id), patch, { updated_at: stamp() });
  }

  const notFound = { data: null, error: { code: "P0001", message: "Task not found" } };

  const rpcs = {
    create_task_with_label(args) {
      if (!args.p_title?.trim()) return { data: null, error: { code: "P0001", message: "Task title is required" } };
      const labelId = upsertLabel(args.p_category, args.p_color);
      const id = newId("a");
      tasks.set(id, {
        id,
        user_id: USER,
        title: args.p_title.trim(),
        description: args.p_description?.trim() || null,
        status: "todo",
        priority: args.p_priority || "medium",
        due_date: args.p_due_date,
        start_time: toTimestamp(args.p_due_date, args.p_start_time),
        end_time: toTimestamp(args.p_due_date, args.p_end_time),
        completed_at: null,
        created_at: stamp(),
        updated_at: stamp(),
        xp_reward: 10,
      });
      link(id, labelId);
      return { data: id, error: null };
    },
    update_task_with_label(args) {
      const task = tasks.get(args.p_task_id);
      if (!task || task.status === "archived") return notFound;
      const labelId = upsertLabel(args.p_category, args.p_color);
      Object.assign(task, {
        title: args.p_title.trim(),
        description: args.p_description?.trim() || null,
        priority: args.p_priority || "medium",
        due_date: args.p_due_date,
        start_time: toTimestamp(args.p_due_date, args.p_start_time),
        end_time: toTimestamp(args.p_due_date, args.p_end_time),
        updated_at: stamp(),
      });
      link(task.id, labelId);
      return { data: null, error: null };
    },
    set_task_completion(args) {
      const task = tasks.get(args.p_task_id);
      if (!task || task.status === "archived") return notFound;
      Object.assign(task, {
        status: args.p_completed ? "done" : "todo",
        completed_at: args.p_completed ? (task.completed_at ?? stamp()) : null,
        updated_at: stamp(),
      });
      return { data: null, error: null };
    },
    archive_task_with_progress(args) {
      const task = tasks.get(args.p_task_id);
      if (!task || task.status === "archived") return notFound;
      snapshots.set(task.id, { status: task.status, completed_at: task.completed_at });
      Object.assign(task, { status: "archived", completed_at: null, updated_at: stamp() });
      return { data: task.id, error: null };
    },
    restore_task_with_progress(args) {
      const task = tasks.get(args.p_task_id);
      const snapshot = snapshots.get(args.p_task_id);
      if (!task || task.status !== "archived" || !snapshot) return { data: null, error: { code: "P0001", message: "Archived task not found" } };
      Object.assign(task, { status: snapshot.status, completed_at: snapshot.completed_at, updated_at: stamp() });
      snapshots.delete(task.id);
      return { data: task.id, error: null };
    },
    list_tasks_in_date_range(args) {
      const span = (Date.parse(args.p_to) - Date.parse(args.p_from)) / 86_400_000;
      if (!args.p_from || !args.p_to || span < 0 || span > 62) {
        return { data: null, error: { code: "P0001", message: "Task date range must be between 1 and 63 days" } };
      }
      if (!(args.p_limit >= 1 && args.p_limit <= 500)) return { data: null, error: { code: "P0001", message: "limit" } };
      if ((args.p_cursor_due_date === null) !== (args.p_cursor_id === null)) {
        return { data: null, error: { code: "P0001", message: "cursor" } };
      }
      const afterCursor = (task) =>
        args.p_cursor_due_date === null ||
        task.due_date > args.p_cursor_due_date ||
        (task.due_date === args.p_cursor_due_date && task.id > args.p_cursor_id);
      const rows = [...tasks.values()]
        .filter((task) => task.status !== "archived" && task.due_date >= args.p_from && task.due_date <= args.p_to && afterCursor(task))
        .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id.localeCompare(b.id))
        .slice(0, args.p_limit)
        .map((task) => {
          const label = labelOf(task.id);
          // RPC'nin döndürdüğü sütunlar (user_id ve updated_at yok; tekrar sütunları sonda).
          const columns = ["id", "title", "description", "status", "priority", "due_date", "start_time", "end_time", "completed_at", "created_at", "xp_reward"];
          return {
            ...Object.fromEntries(columns.map((column) => [column, task[column]])),
            category: label?.name ?? "İş",
            color: label?.color ?? null,
            recurrence_id: task.recurrence_id ?? null,
            occurrence_date: task.occurrence_date ?? null,
          };
        });
      return { data: rows, error: null };
    },
    /** Tekrar örneklerini üretir: testin verdiği üretici (`onEnsure`) aralığa örnek ekleyebilir; eklenen sayıyı döner. */
    ensure_recurring_tasks(args) {
      const span = (Date.parse(args.p_to) - Date.parse(args.p_from)) / 86_400_000;
      if (!args.p_from || !args.p_to || span < 0 || span > 62) {
        return { data: null, error: { code: "22023", message: "Recurrence range must be between 1 and 63 days" } };
      }
      return { data: ensureHook.current ? ensureHook.current(args) : 0, error: null };
    },
  };

  function rpc(name, args) {
    rpcLog.push({ name, args: clone(args) });
    const injected = failRpc.get(name)?.(args);
    const result = injected
      ? { data: null, error: injected }
      : rpcs[name]
        ? rpcs[name](args)
        : { data: null, error: { code: "PGRST202", message: `unknown rpc ${name}` } };
    const builder = {
      abortSignal: () => builder,
      then: (resolve, reject) => Promise.resolve(clone(result)).then(resolve, reject),
    };
    return builder;
  }

  function from(table) {
    const filters = [];
    let limit = null;
    const source = () =>
      table === "tasks" ? [...tasks.values()] : table === "task_labels" ? [...labels.values()] : table === "task_label_links" ? links : [];
    const run = () => {
      if (failReads.has(table)) return { data: null, error: { code: "08006", message: "connection lost: secret detail" } };
      let rows = source().filter((row) => filters.every((matches) => matches(row)));
      if (limit !== null) rows = rows.slice(0, limit);
      return { data: clone(rows), error: null };
    };
    const builder = {
      select: () => builder,
      eq(column, value) {
        filters.push((row) => row[column] === value);
        return builder;
      },
      in(column, values) {
        filters.push((row) => values.includes(row[column]));
        return builder;
      },
      order: () => builder,
      limit(count) {
        limit = count;
        return builder;
      },
      abortSignal: () => builder,
      then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
    };
    return builder;
  }

  return {
    tasks,
    labels,
    rpcLog,
    failRpc,
    failReads,
    ensureHook,
    addLabel,
    addTask,
    touch,
    labelOf,
    findLabel,
    rpc,
    from,
    calls: (name) => rpcLog.filter((entry) => entry.name === name).map((entry) => entry.args),
    clock: () => clock,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Kurulum
// ---------------------------------------------------------------------------------------------------------------------

let toolUseSequence = 0;
let messageSequence = 0;

function setup() {
  const store = createTaskStore();
  const actions = createToolCallsDb({ userId: USER, now: NOW });
  const db = {
    rpc: (name, args) => (name.startsWith("ai_") ? actions.db.rpc(name, args) : store.rpc(name, args)),
    from: (table) => (table === "ai_tool_calls" ? actions.db.from(table) : store.from(table)),
  };
  const registry = createToolRegistry(TASK_TOOLS);
  const options = { registry };

  /** Yeni kullanıcı mesajı (tur): takma adlar, bütçe ve tekrar önleme tura özeldir. */
  function turn() {
    messageSequence += 1;
    const ctx = { db, userId: USER, now: NOW, timeZone: "Europe/Istanbul", origin: "chat", turn: createTurnState() };
    const anchors = { threadId: "thread-1", userMessageId: `msg-${messageSequence}` };
    const run = (name, input) => runToolCall({ toolUseId: `toolu_${(toolUseSequence += 1)}`, name, input }, ctx, anchors, options);
    const find = async (input) => {
      const outcome = await run("find_tasks", input);
      assert.equal(outcome.toolResult.is_error, undefined, outcome.toolResult.content);
      return body(outcome).result;
    };
    return { ctx, run, find };
  }

  const actionCtx = (now = NOW) => ({ db, userId: USER, now, timeZone: "Europe/Istanbul" });
  return { store, actions, rows: actions.rows, turn, actionCtx, options };
}

function assertError(outcome, code, messagePattern) {
  assert.equal(outcome.toolResult.is_error, true, outcome.toolResult.content);
  const payload = body(outcome);
  assert.equal(payload.error, code, outcome.toolResult.content);
  if (messagePattern) assert.match(payload.message, messagePattern);
  assert.doesNotMatch(outcome.toolResult.content, UUID_IN_TEXT);
}

/** "Yapacak bir şey yok": is_error olmayan `no_change`, kart yok. */
function assertNoChange(outcome, messagePattern) {
  assert.equal(outcome.toolResult.is_error, undefined, outcome.toolResult.content);
  const payload = body(outcome);
  assert.equal(payload.status, "no_change", outcome.toolResult.content);
  if (messagePattern) assert.match(payload.message, messagePattern);
  assert.equal(outcome.action, null);
  assert.doesNotMatch(outcome.toolResult.content, UUID_IN_TEXT);
}

function assertApplied(outcome) {
  assert.equal(outcome.toolResult.is_error, undefined, outcome.toolResult.content);
  const payload = body(outcome);
  assert.equal(payload.status, "applied", outcome.toolResult.content);
  assert.doesNotMatch(outcome.toolResult.content, UUID_IN_TEXT);
  return payload;
}

// ---------------------------------------------------------------------------------------------------------------------
// Tanımlar ve biçim yardımcıları
// ---------------------------------------------------------------------------------------------------------------------

test("görev araçları kayıt defteri kurallarından geçer; strict bütçesi 13 opsiyonel parametre, birleşik tip yok", () => {
  assert.deepEqual(checkToolDefinitions(TASK_TOOLS), []);
  assert.deepEqual(
    TASK_TOOLS.map((tool) => [tool.name, tool.kind, tool.risk ?? null, tool.strict === true]),
    [
      ["find_tasks", "read", null, false],
      ["create_task", "write", "direct", true],
      ["set_task_done", "write", "direct", true],
      ["update_task", "write", "direct", true],
      ["delete_task", "write", "approval", false],
      ["move_tasks", "write", "approval", false],
    ],
  );
  assert.deepEqual(strictBudget(TASK_TOOLS), { tools: 3, optionalParams: 13, unionParams: 0 });
  for (const tool of TASK_TOOLS) {
    assert.equal(tool.domain, "tasks");
    assert.equal(tool.effect, "internal");
    if (tool.kind === "write") assert.equal(typeof tool.undo, "function", `${tool.name} geri alınabilir olmalı`);
  }

  const create = toAnthropicTool(TASK_TOOLS.find((tool) => tool.name === "create_task"));
  assert.equal(create.strict, true);
  assert.deepEqual(create.input_schema.required, ["title", "date"]);
  assert.equal(create.input_schema.additionalProperties, false);
  assert.deepEqual(create.input_schema.properties.category.enum, ["İş", "Kişisel", "Sağlık", "Öğrenme", "Ev", "Sosyal"]);
  const update = toAnthropicTool(TASK_TOOLS.find((tool) => tool.name === "update_task"));
  assert.deepEqual(update.input_schema.required, ["task"]);
  assert.equal(update.input_schema.properties.task.pattern, "^t[1-9][0-9]*$");
});

test("tarih ve saat etiketleri okunur Türkçe biçimdedir", () => {
  assert.equal(dayLabel(TODAY, TODAY), "Bugün");
  assert.equal(dayLabel(TOMORROW, TODAY), "Yarın");
  assert.equal(dayLabel("2026-11-10", TODAY), "Dün");
  assert.equal(dayLabel(FRIDAY, TODAY), "13 Kasım Cuma");
  assert.equal(dayLabel("2026-11-12", "2026-11-01"), "12 Kasım Perşembe");
  assert.equal(dayLabel("2027-01-05", TODAY), "5 Ocak 2027 Salı");
  assert.equal(whenLabel(TOMORROW, "10:00", "11:00", TODAY), "Yarın 10:00-11:00");
  assert.equal(whenLabel(FRIDAY, "09:30", null, TODAY), "13 Kasım Cuma 09:30");
  assert.equal(whenLabel(TODAY, "10:00", "10:00", TODAY), "Bugün 10:00");
  assert.equal(whenLabel(TODAY, null, null, TODAY), "Bugün");
  assert.equal(clockFromTimestamp("2026-11-12T07:00:00+00:00"), "10:00");
  assert.equal(clockFromTimestamp("2026-11-12T20:59:00.000Z"), "23:59");
  assert.equal(clockFromTimestamp(null), null);
  assert.equal(dateKeyIn(new Date("2026-11-11T21:30:00.000Z"), "Europe/Istanbul"), "2026-11-12");
  assert.equal(matchesQuery("ISIK", ["Işık faturası"]), true);
  assert.equal(matchesQuery("ilac", ["İLAÇ AL"]), true);
  assert.equal(matchesQuery("fatura öde", ["Işık faturasını ÖDE"]), true);
  assert.equal(matchesQuery("fatura su", ["Işık faturası"]), false);
});

// ---------------------------------------------------------------------------------------------------------------------
// find_tasks
// ---------------------------------------------------------------------------------------------------------------------

test("find_tasks: açık görevler gün ve saate göre, takma adla döner; arşivlenmiş ve tamamlanmış (varsayılan) dönmez", async () => {
  const env = setup();
  env.store.addTask({ title: "Raporu bitir", start: "10:00", end: "11:00", priority: "high" });
  env.store.addTask({ title: "Spor", date: TOMORROW, category: "Sağlık" });
  env.store.addTask({ title: "Market", start: "08:30" });
  env.store.addTask({ title: "Eski", status: "archived" });
  env.store.addTask({ title: "Bitmiş iş", status: "done" });
  env.store.addTask({ title: "Sürüyor", date: TOMORROW, status: "in_progress", start: "09:00" });

  const t = env.turn();
  const outcome = await t.run("find_tasks", { from: TODAY, to: TOMORROW });
  assert.doesNotMatch(outcome.toolResult.content, UUID_IN_TEXT);
  const result = body(outcome).result;
  assert.deepEqual(result, {
    range: { from: TODAY, to: TOMORROW },
    total: 4,
    tasks: [
      { id: "t1", title: "Market", date: TODAY, day: "Bugün", time: "08:30", status: "todo", priority: "medium", category: "İş" },
      { id: "t2", title: "Raporu bitir", date: TODAY, day: "Bugün", time: "10:00-11:00", status: "todo", priority: "high", category: "İş" },
      { id: "t3", title: "Sürüyor", date: TOMORROW, day: "Yarın", time: "09:00", status: "in_progress", priority: "medium", category: "İş" },
      { id: "t4", title: "Spor", date: TOMORROW, day: "Yarın", status: "todo", priority: "medium", category: "Sağlık" },
    ],
  });

  const done = await t.find({ from: TODAY, status: "done" });
  assert.deepEqual(done.tasks.map((task) => [task.id, task.title, task.status]), [["t5", "Bitmiş iş", "done"]]);
  const all = await t.find({ from: TODAY, to: TOMORROW, status: "all" });
  assert.equal(all.total, 5);
  // Aynı görev aynı turda hep aynı takma adı alır.
  assert.equal(all.tasks.find((task) => task.title === "Market").id, "t1");
});

test("find_tasks: sayfalı okur, en fazla 20 görev verir, fazlasını truncated ve toplamla bildirir", async () => {
  const env = setup();
  for (let index = 0; index < 505; index += 1) {
    env.store.addTask({ title: `Görev ${String(index).padStart(3, "0")}`, date: ["2026-11-11", "2026-11-12", "2026-11-13"][index % 3] });
  }

  const t = env.turn();
  const outcome = await t.run("find_tasks", { from: TODAY, to: FRIDAY });
  const result = body(outcome).result;
  assert.equal(result.total, 505);
  assert.equal(result.tasks.length, FIND_TASKS_LIMIT);
  assert.equal(result.truncated, true);
  assert.match(result.note, /505 görevden ilk 20/);
  assert.deepEqual(result.tasks.map((task) => task.id), Array.from({ length: 20 }, (_, index) => `t${index + 1}`));
  assert.ok(result.tasks.every((task) => task.date === TODAY));
  // Yalnız modele verilen 20 görev takma ad alır.
  assert.equal(t.ctx.turn.refs.byAlias.size, 20);

  const pages = env.store.calls("list_tasks_in_date_range");
  assert.equal(pages.length, 2);
  assert.deepEqual([pages[0].p_cursor_due_date, pages[0].p_cursor_id, pages[0].p_limit], [null, null, 500]);
  assert.ok(pages[1].p_cursor_due_date && pages[1].p_cursor_id);
  assert.ok(outcome.toolResult.content.length < 16_000);
});

test("find_tasks: arama Türkçe büyük/küçük harf ve aksan duyarsızdır (ı/İ dahil), başlık, not ve kategoride arar", async () => {
  const env = setup();
  env.store.addTask({ title: "IŞIK faturasını öde" });
  env.store.addTask({ title: "Işıklı ayna al", date: TOMORROW });
  env.store.addTask({ title: "Kitap oku", description: "Işık Romanı, 3. bölüm" });
  env.store.addTask({ title: "İlaç al" });
  env.store.addTask({ title: "ilaçları düzenle" });
  env.store.addTask({ title: "Yürüyüş", category: "Sağlık" });

  const t = env.turn();
  const titles = async (query) => (await t.find({ from: TODAY, to: TOMORROW, query })).tasks.map((task) => task.title).sort();
  assert.deepEqual(await titles("isik"), ["IŞIK faturasını öde", "Işıklı ayna al", "Kitap oku"]);
  assert.deepEqual(await titles("İLAÇ"), ["ilaçları düzenle", "İlaç al"].sort());
  assert.deepEqual(await titles("ılaç"), ["ilaçları düzenle", "İlaç al"].sort());
  assert.deepEqual(await titles("fatura ode"), ["IŞIK faturasını öde"]);
  assert.deepEqual(await titles("SAGLIK"), ["Yürüyüş"]);
  assert.deepEqual(await titles("yok böyle"), []);
});

test("find_tasks: geçersiz aralık ve alanlar reddedilir; 63 gün sınırı", async () => {
  const env = setup();
  const t = env.turn();
  assertError(await t.run("find_tasks", { from: "2026-11-01", to: "2027-01-03" }), "invalid_input", /en fazla 63 gün/);
  assert.equal((await t.run("find_tasks", { from: "2026-11-01", to: "2027-01-02" })).toolResult.is_error, undefined);
  assertError(await t.run("find_tasks", { from: TOMORROW, to: TODAY }), "invalid_input", /from tarihinden önce/);
  assertError(await t.run("find_tasks", { from: "12.11.2026" }), "invalid_input", /YYYY-MM-DD/);
  assertError(await t.run("find_tasks", { from: TODAY, status: "pending" }), "invalid_input", /open, done, all/);
  assertError(await t.run("find_tasks", { from: TODAY, limit: 5 }), "invalid_input", /bilinmeyen alan: limit/);
});

test("tekrarlayan görevler: find_tasks önce örnekleri üretir ve işaretler; düzenleme, taşıma ve silme yalnız o örneği etkiler", async () => {
  const env = setup();
  const RULE = "cccccccc-0000-4000-8000-000000000001";
  env.store.addTask({ title: "Normal iş" });
  const today = env.store.addTask({ title: "Spor", start: "07:00", category: "Sağlık", recurrenceId: RULE });
  // Uygulamanın listesi gibi: aralığın örnekleri okumadan önce üretilir (yarınki örnek henüz yok).
  let tomorrow = null;
  env.store.ensureHook.current = ({ p_from, p_to }) => {
    if (tomorrow || !(p_from <= TOMORROW && TOMORROW <= p_to)) return 0;
    tomorrow = env.store.addTask({ title: "Spor", date: TOMORROW, start: "07:00", category: "Sağlık", recurrenceId: RULE });
    return 1;
  };

  const t = env.turn();
  const found = await t.find({ from: TODAY, to: TOMORROW });
  assert.deepEqual(env.store.calls("ensure_recurring_tasks"), [{ p_from: TODAY, p_to: TOMORROW }]);
  assert.deepEqual(
    found.tasks.map((task) => [task.id, task.title, task.date, task.recurring ?? false]),
    [
      ["t1", "Spor", TODAY, true],
      ["t2", "Normal iş", TODAY, false],
      ["t3", "Spor", TOMORROW, true],
    ],
  );

  // Geçmiş aralıkta üretim istenmez; üretim hatası aramayı engellemez.
  await t.find({ from: "2026-11-01", to: "2026-11-10" });
  assert.equal(env.store.calls("ensure_recurring_tasks").length, 1);
  env.store.failRpc.set("ensure_recurring_tasks", () => ({ code: "08006", message: "down" }));
  assert.equal((await t.find({ from: TODAY })).total, 2);
  env.store.failRpc.delete("ensure_recurring_tasks");

  // Düzenleme yalnız bugünkü örneği değiştirir; kart "yalnız bu görev" der.
  const edited = await t.run("update_task", { task: "t1", start_time: "08:00" });
  assertApplied(edited);
  assert.deepEqual(edited.action.lines, ["Yalnız bu görev değişir; tekrarın diğer günleri aynı kalır."]);
  assert.equal(clockFromTimestamp(env.store.tasks.get(today).start_time), "08:00");
  assert.equal(clockFromTimestamp(env.store.tasks.get(tomorrow).start_time), "07:00");
  assert.equal(env.store.tasks.get(today).recurrence_id, RULE, "örnek kurala bağlı kalır");

  // Silme yalnız yarınki örneği arşivler; kural ve diğer örnek kalır.
  const pending = await t.run("delete_task", { task: "t3" });
  assert.deepEqual(pending.action.lines, ["Yarın 07:00", "Kategori: Sağlık", "Yalnız bu günkü görev silinir; tekrar sürer."]);
  assert.equal((await approveAction(pending.action.id, env.actionCtx(at(1)), env.options)).ok, true);
  assert.equal(env.store.tasks.get(tomorrow).status, "archived");
  assert.equal(env.store.tasks.get(today).status, "todo");

  // Toplu taşımada kart tekrar notunu taşır; yalnız seçilen örnekler taşınır.
  const normal = [...env.store.tasks.values()].find((task) => task.title === "Normal iş").id;
  const move = await t.run("move_tasks", { tasks: ["t1", "t2"], date: FRIDAY });
  assert.deepEqual(move.action.lines, [
    "Spor · Bugün 08:00",
    "Normal iş · Bugün",
    "Tekrarlayan görevlerde yalnız o günkü görev taşınır; tekrar sürer.",
  ]);
  assert.equal((await approveAction(move.action.id, env.actionCtx(at(2)), env.options)).ok, true);
  assert.equal(env.store.tasks.get(today).due_date, FRIDAY);
  assert.equal(env.store.tasks.get(today).occurrence_date, TODAY, "kuraldaki günü değişmez (ertelenmiş örnek)");
  assert.equal(env.store.tasks.get(normal).due_date, FRIDAY);
});

// ---------------------------------------------------------------------------------------------------------------------
// create_task
// ---------------------------------------------------------------------------------------------------------------------

test("create_task: doğrudan eklenir; RPC'ye mevcut etiket rengi gider (renk ezilmez); kart okunur tarih gösterir", async () => {
  const env = setup();
  env.store.addLabel("Sağlık", "orange"); // varsayılanı (green) değil: kullanıcının seçtiği renk
  env.store.addLabel("İş", "slate");
  env.store.addLabel("sosyal", "green"); // küçük harfli eski etiket

  const t = env.turn();
  const outcome = await t.run("create_task", {
    title: "Diş randevusu",
    date: TOMORROW,
    start_time: "10:00",
    end_time: "11:00",
    priority: "high",
    category: "Sağlık",
    description: "Kontrol ve temizlik",
  });
  const payload = assertApplied(outcome);
  assert.deepEqual(payload.result, { task: "t1", title: "Diş randevusu", date: TOMORROW, day: "Yarın", time: "10:00-11:00" });
  assert.equal(payload.undo_available, true);

  const [sent] = env.store.calls("create_task_with_label");
  assert.deepEqual(sent, {
    p_title: "Diş randevusu",
    p_description: "Kontrol ve temizlik",
    p_category: "Sağlık",
    p_color: "orange",
    p_priority: "high",
    p_due_date: TOMORROW,
    p_start_time: "10:00",
    p_end_time: "11:00",
  });
  assert.equal(env.store.findLabel("Sağlık").color, "orange");

  assert.equal(outcome.action.title, "Görev ekle: Diş randevusu");
  assert.deepEqual(outcome.action.lines, ["Yarın 10:00-11:00", "Kategori: Sağlık", "Öncelik: Yüksek", "Not: Kontrol ve temizlik"]);
  assert.equal(outcome.action.status, "applied");
  assert.equal(outcome.action.undoable, true);

  const [taskId] = [...env.store.tasks.keys()];
  const row = env.rows.get(outcome.action.id);
  assert.deepEqual(row.undo, { taskId, updatedAt: env.store.tasks.get(taskId).updated_at });
  assert.deepEqual(row.args, {
    title: "Diş randevusu",
    date: TOMORROW,
    priority: "high",
    category: "Sağlık",
    startTime: "10:00",
    endTime: "11:00",
    description: "Kontrol ve temizlik",
  });

  // Varsayılan kategori İş: mevcut İş etiketinin rengi (slate) korunur.
  const plain = await t.run("create_task", { title: "Fatura öde", date: TODAY });
  assertApplied(plain);
  assert.deepEqual(plain.action.lines, ["Bugün", "Kategori: İş"]);
  assert.equal(env.store.calls("create_task_with_label")[1].p_color, "slate");
  assert.equal(env.store.calls("create_task_with_label")[1].p_start_time, null);
  assert.equal(env.store.findLabel("İş").color, "slate");

  // Büyük/küçük harfi farklı mevcut etiket de bulunur.
  assertApplied(await t.run("create_task", { title: "Kahve", date: FRIDAY, category: "Sosyal" }));
  assert.equal(env.store.calls("create_task_with_label")[2].p_color, "green");

  // Etiketi olmayan kategori: uygulamanın varsayılan rengi.
  const fresh = await t.run("create_task", { title: "Çamaşır", date: FRIDAY, category: "Ev", start_time: "18:00" });
  assertApplied(fresh);
  assert.equal(env.store.calls("create_task_with_label")[3].p_color, "pink");
  assert.deepEqual(fresh.action.lines, ["13 Kasım Cuma 18:00", "Kategori: Ev"]);
});

test("create_task: geçersiz girdi reddedilir ve hiçbir şey yazılmaz", async () => {
  const env = setup();
  const t = env.turn();
  assertError(await t.run("create_task", { title: "X", date: TODAY, end_time: "11:00" }), "invalid_input", /başlangıç saati/);
  assertError(
    await t.run("create_task", { title: "X", date: TODAY, start_time: "11:00", end_time: "10:00" }),
    "invalid_input",
    /bitiş saati başlangıçtan önce/,
  );
  assertError(await t.run("create_task", { title: "   ", date: TODAY }), "invalid_input", /title: boş/);
  assertError(await t.run("create_task", { title: "X", date: "yarın" }), "invalid_input", /date/);
  assertError(await t.run("create_task", { title: "X", date: TODAY, priority: "kritik" }), "invalid_input", /priority/);
  assertError(await t.run("create_task", { title: "X", date: TODAY, category: "Alışveriş" }), "invalid_input", /category/);
  assertError(await t.run("create_task", { title: "X", date: TODAY, start_time: "25:00" }), "invalid_input", /start_time/);
  assertError(await t.run("create_task", { title: "X", date: TODAY, color: "red" }), "invalid_input", /bilinmeyen alan: color/);
  assert.equal(env.rows.size, 0);
  assert.equal(env.store.calls("create_task_with_label").length, 0);
});

test("create_task: geri al görevi arşivler; görev sonradan değiştiyse reddedilir; zaten silinmişse başarı", async () => {
  const env = setup();
  const t = env.turn();

  const created = await t.run("create_task", { title: "Geri alınacak", date: TODAY });
  const [firstId] = [...env.store.tasks.keys()];
  const undone = await undoAction(created.action.id, env.actionCtx(at(5)), env.options);
  assert.equal(undone.ok, true);
  assert.equal(undone.action.status, "undone");
  assert.equal(env.store.tasks.get(firstId).status, "archived");
  assert.deepEqual(env.store.calls("archive_task_with_progress"), [{ p_task_id: firstId }]);

  const changed = await t.run("create_task", { title: "Elle değişecek", date: TODAY });
  const changedId = [...env.store.tasks.keys()][1];
  env.store.touch(changedId, { title: "Kullanıcı değiştirdi" });
  const stale = await undoAction(changed.action.id, env.actionCtx(at(5)), env.options);
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, "stale_record");
  assert.equal(stale.error.message, "Bu görev sonradan değişti; geri alınmadı.");
  assert.equal(stale.action.status, "undo_failed");
  assert.equal(env.store.tasks.get(changedId).status, "todo");

  const gone = await t.run("create_task", { title: "Kullanıcı sildi", date: TODAY });
  const goneId = [...env.store.tasks.keys()][2];
  env.store.touch(goneId, { status: "archived" });
  const archiveCalls = env.store.calls("archive_task_with_progress").length;
  const already = await undoAction(gone.action.id, env.actionCtx(at(5)), env.options);
  assert.equal(already.ok, true);
  assert.equal(env.store.calls("archive_task_with_progress").length, archiveCalls);
});

test("create_task: yazmadan sonra damga okunamazsa eylem uygulanmış ama geri alınamaz kaydedilir; RPC hatası ham sızmaz", async () => {
  const env = setup();
  const t = env.turn();
  env.store.failReads.add("tasks");
  const outcome = await t.run("create_task", { title: "Damgasız", date: TODAY });
  const payload = assertApplied(outcome);
  assert.equal(payload.undo_available, false);
  assert.equal(outcome.action.undoable, false);
  env.store.failReads.clear();

  logs.length = 0;
  env.store.failRpc.set("create_task_with_label", () => ({ code: "23514", message: "violates check constraint secret_detail" }));
  const failed = await t.run("create_task", { title: "Bozuk", date: TODAY });
  assertError(failed, "tool_failed", /Görev eklenemedi/);
  assert.doesNotMatch(failed.toolResult.content, /secret_detail/);
  assert.equal(failed.action.status, "failed");
  assert.ok(logs.length > 0 && logs.every((line) => !line.includes("secret_detail")));
});

// ---------------------------------------------------------------------------------------------------------------------
// set_task_done
// ---------------------------------------------------------------------------------------------------------------------

test("set_task_done: tamamlar ve geri açar; zaten o durumdaysa yazmadan söyler, kayıt açmaz; bilinmeyen takma ad", async () => {
  const env = setup();
  const spor = env.store.addTask({ title: "Spor", start: "18:00" });
  env.store.addTask({ title: "Bitti", status: "done" });

  const t = env.turn();
  await t.find({ from: TODAY, status: "all" }); // t1 Spor (18:00), t2 Bitti

  const done = await t.run("set_task_done", { task: "t1", done: true });
  assert.deepEqual(assertApplied(done).result, { task: "t1", title: "Spor", done: true });
  assert.deepEqual(env.store.calls("set_task_completion"), [{ p_task_id: spor, p_completed: true }]);
  assert.equal(env.store.tasks.get(spor).status, "done");
  assert.equal(done.action.title, "Görevi tamamla: Spor");
  assert.deepEqual(done.action.lines, ["Bugün 18:00"]);
  assert.deepEqual(env.rows.get(done.action.id).undo, { taskId: spor, previousStatus: "todo", updatedAt: env.store.tasks.get(spor).updated_at });

  // Zaten tamamlanmış: hata değil, "yapacak bir şey yok"; kayıt ve kart açılmaz, yazma sayılmaz.
  const rowsBefore = env.rows.size;
  const already = await t.run("set_task_done", { task: "t2", done: true });
  assertNoChange(already, /zaten tamamlanmış/);
  assert.equal(already.action, null);
  assert.equal(already.telemetry.outcome, "noop");
  assert.equal(env.rows.size, rowsBefore);
  assert.equal(t.ctx.turn.directWrites, 1, "noop doğrudan yazma bütçesinden düşmez");

  assertError(await t.run("set_task_done", { task: "t9", done: true }), "unknown_ref", /önce ilgili görev/);
  assertError(await t.run("set_task_done", { task: "t1" }), "invalid_input", /done: zorunlu/);

  const reopen = await t.run("set_task_done", { task: "t2", done: false });
  assertApplied(reopen);
  assert.equal(reopen.action.title, "Görevi yeniden aç: Bitti");
});

test("set_task_done: geri al önceki duruma döner; sonradan değiştiyse reddeder; in_progress geri alınca todo olur", async () => {
  const env = setup();
  const spor = env.store.addTask({ title: "Spor" });
  const work = env.store.addTask({ title: "Sürüyor", status: "in_progress" });
  const read = env.store.addTask({ title: "Kitap" });

  const t = env.turn();
  await t.find({ from: TODAY }); // t1 Kitap, t2 Spor, t3 Sürüyor (başlık sırası)

  const done = await t.run("set_task_done", { task: "t2", done: true });
  const undone = await undoAction(done.action.id, env.actionCtx(at(1)), env.options);
  assert.equal(undone.ok, true);
  assert.equal(env.store.tasks.get(spor).status, "todo");
  assert.deepEqual(env.store.calls("set_task_completion").at(-1), { p_task_id: spor, p_completed: false });

  const progress = await t.run("set_task_done", { task: "t3", done: true });
  assert.equal((await undoAction(progress.action.id, env.actionCtx(at(1)), env.options)).ok, true);
  assert.equal(env.store.tasks.get(work).status, "todo"); // RPC yalnız todo/done yazar (bilinen sınır)

  const kitap = await t.run("set_task_done", { task: "t1", done: true });
  env.store.touch(read, { title: "Kitap (elle)" });
  const stale = await undoAction(kitap.action.id, env.actionCtx(at(1)), env.options);
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, "stale_record");
  assert.match(stale.error.message, /sonradan değişti/);
  assert.equal(env.store.tasks.get(read).status, "done");

  // Kullanıcı aynı geri dönüşü elle yaptıysa geri al başarı sayılır (yazma yok).
  env.store.touch(read, { status: "todo", completed_at: null });
  const calls = env.store.calls("set_task_completion").length;
  const retried = await undoAction(kitap.action.id, env.actionCtx(at(2)), env.options);
  assert.equal(retried.ok, true);
  assert.equal(env.store.calls("set_task_completion").length, calls);
});

// ---------------------------------------------------------------------------------------------------------------------
// update_task
// ---------------------------------------------------------------------------------------------------------------------

function seedReport(env) {
  env.store.addLabel("İş", "slate");
  env.store.addLabel("Sağlık", "orange");
  return env.store.addTask({ title: "Rapor", start: "10:00", end: "11:00", description: "Taslak" });
}

test("update_task: mevcut kayıtla birleştirir; değişmeyen alanlar ve etiket rengi korunur; kart önce → sonra gösterir", async () => {
  const env = setup();
  const report = seedReport(env);
  const t = env.turn();
  await t.find({ from: TODAY });

  const renamed = await t.run("update_task", { task: "t1", title: "Raporu bitir" });
  const payload = assertApplied(renamed);
  assert.deepEqual(payload.result, {
    task: "t1",
    title: "Raporu bitir",
    date: TODAY,
    day: "Bugün",
    time: "10:00-11:00",
    changed: ["title"],
  });
  assert.deepEqual(env.store.calls("update_task_with_label")[0], {
    p_task_id: report,
    p_title: "Raporu bitir",
    p_description: "Taslak",
    p_category: "İş",
    p_color: "slate",
    p_priority: "medium",
    p_due_date: TODAY,
    p_start_time: "10:00",
    p_end_time: "11:00",
  });
  assert.equal(env.store.findLabel("İş").color, "slate");
  assert.equal(renamed.action.title, "Görevi düzenle: Rapor");
  assert.deepEqual(renamed.action.diff, [{ label: "Başlık", before: "Rapor", after: "Raporu bitir" }]);
  assert.deepEqual(renamed.action.lines, []);
  assert.deepEqual(env.rows.get(renamed.action.id).undo, {
    taskId: report,
    updatedAt: env.store.tasks.get(report).updated_at,
    before: { title: "Rapor" },
  });

  // Gün değişince saatler aynı kalır.
  const moved = await t.run("update_task", { task: "t1", date: FRIDAY });
  assertApplied(moved);
  assert.deepEqual(moved.action.diff, [{ label: "Gün", before: "Bugün", after: "13 Kasım Cuma" }]);
  const sentMove = env.store.calls("update_task_with_label")[1];
  assert.deepEqual([sentMove.p_due_date, sentMove.p_start_time, sentMove.p_end_time, sentMove.p_title], [FRIDAY, "10:00", "11:00", "Raporu bitir"]);

  // Yalnız başlangıç: süre korunur.
  const shifted = await t.run("update_task", { task: "t1", start_time: "14:00" });
  assertApplied(shifted);
  assert.deepEqual(shifted.action.diff, [{ label: "Saat", before: "10:00-11:00", after: "14:00-15:00" }]);

  // Kategori değişince yeni kategorinin mevcut rengi gider; eski etiket dokunulmaz.
  const recat = await t.run("update_task", { task: "t1", category: "Sağlık", priority: "urgent", description: "" });
  assertApplied(recat);
  const sentCat = env.store.calls("update_task_with_label").at(-1);
  assert.deepEqual([sentCat.p_category, sentCat.p_color, sentCat.p_priority, sentCat.p_description], ["Sağlık", "orange", "urgent", null]);
  assert.equal(env.store.findLabel("İş").color, "slate");
  assert.deepEqual(recat.action.diff, [
    { label: "Öncelik", before: "Orta", after: "Acil" },
    { label: "Kategori", before: "İş", after: "Sağlık" },
    { label: "Not", before: "Taslak", after: null },
  ]);

  // Saatleri kaldır.
  const cleared = await t.run("update_task", { task: "t1", clear_time: true });
  assertApplied(cleared);
  assert.deepEqual(cleared.action.diff, [{ label: "Saat", before: "14:00-15:00", after: null }]);
  const sentClear = env.store.calls("update_task_with_label").at(-1);
  assert.deepEqual([sentClear.p_start_time, sentClear.p_end_time, sentClear.p_due_date], [null, null, FRIDAY]);
  assert.equal(env.store.tasks.get(report).start_time, null);
});

test("update_task: geçersiz ya da boş değişiklik reddedilir, kayıt açılmaz", async () => {
  const env = setup();
  seedReport(env);
  env.store.addTask({ title: "Saatsiz" });
  const t = env.turn();
  await t.find({ from: TODAY }); // t1 Rapor (10:00), t2 Saatsiz

  assertError(await t.run("update_task", { task: "t1" }), "invalid_input", /en az bir alan/);
  assertError(await t.run("update_task", { task: "t1", clear_time: false }), "invalid_input", /en az bir alan/);
  assertError(await t.run("update_task", { task: "t1", clear_time: true, start_time: "09:00" }), "invalid_input", /clear_time/);
  assertError(await t.run("update_task", { task: "t1", start_time: "12:00", end_time: "11:00" }), "invalid_input", /önce olamaz/);
  assertError(await t.run("update_task", { task: "t1", end_time: "09:00" }), "invalid_input", /önce olamaz/);
  assertError(await t.run("update_task", { task: "t2", end_time: "09:00" }), "invalid_input", /başlangıç saati yok/);
  assertNoChange(await t.run("update_task", { task: "t1", title: "Rapor", priority: "medium" }), /zaten bu şekilde/);

  // Turda en fazla 8 araç çağrısı: devamı yeni mesajda (takma adlar yeniden alınır).
  const next = env.turn();
  await next.find({ from: TODAY });
  assertError(await next.run("update_task", { task: "t7", title: "X" }), "unknown_ref");
  assert.equal(env.rows.size, 0);
  assert.equal(env.store.calls("update_task_with_label").length, 0);

  // Bitiş tek başına, başlangıçtan sonra: geçerli.
  const later = await next.run("update_task", { task: "t1", end_time: "12:30" });
  assertApplied(later);
  assert.deepEqual(later.action.diff, [{ label: "Saat", before: "10:00-11:00", after: "10:00-12:30" }]);
});

test("update_task: geri al bütün eski alanları eski kategorinin şu anki etiket rengiyle yazar; sonradan değiştiyse reddeder", async () => {
  const env = setup();
  const report = seedReport(env);
  const t = env.turn();
  await t.find({ from: TODAY });

  const edited = await t.run("update_task", { task: "t1", title: "Yeni ad", category: "Sağlık", start_time: "15:00", end_time: "16:30" });
  assertApplied(edited);
  assert.deepEqual(env.rows.get(edited.action.id).undo.before, { title: "Rapor", start: "10:00", end: "11:00", category: "İş" });

  // Bu arada kullanıcı İş etiketinin rengini değiştirmiş olsun: geri al onu ezmemeli.
  env.store.findLabel("İş").color = "green";
  const undone = await undoAction(edited.action.id, env.actionCtx(at(3)), env.options);
  assert.equal(undone.ok, true);
  assert.deepEqual(env.store.calls("update_task_with_label").at(-1), {
    p_task_id: report,
    p_title: "Rapor",
    p_description: "Taslak",
    p_category: "İş",
    p_color: "green",
    p_priority: "medium",
    p_due_date: TODAY,
    p_start_time: "10:00",
    p_end_time: "11:00",
  });
  assert.equal(env.store.labelOf(report).name, "İş");
  assert.equal(env.store.findLabel("Sağlık").color, "orange");

  const second = await t.run("update_task", { task: "t1", priority: "high" });
  env.store.touch(report, { title: "Elle düzenlendi" });
  const stale = await undoAction(second.action.id, env.actionCtx(at(4)), env.options);
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, "stale_record");
  assert.equal(stale.error.message, "Bu görev sonradan değişti; geri alınmadı.");
  assert.equal(env.store.tasks.get(report).priority, "high");
});

test("update_task: eski not geri al yüküne sığmayacak kadar uzunsa kart baştan geri alınamaz gösterir", async () => {
  const env = setup();
  const long = env.store.addTask({ title: "Uzun notlu", description: "ğ".repeat(3_000) }); // 6.000 bayt
  const t = env.turn();
  await t.find({ from: TODAY });

  const outcome = await t.run("update_task", { task: "t1", description: "Kısa not" });
  const payload = assertApplied(outcome);
  assert.equal(payload.undo_available, false);
  assert.deepEqual(outcome.action.warnings, ["Eski not çok uzun olduğu için bu değişiklik geri alınamaz."]);
  assert.equal(env.rows.get(outcome.action.id).undo, null);
  assert.equal(env.store.tasks.get(long).description, "Kısa not");

  // Notu değiştirmeyen düzenleme aynı görevde geri alınabilir kalır.
  const renamed = await t.run("update_task", { task: "t1", title: "Kısa başlık" });
  assert.equal(assertApplied(renamed).undo_available, true);
});

// ---------------------------------------------------------------------------------------------------------------------
// delete_task
// ---------------------------------------------------------------------------------------------------------------------

test("delete_task: onay kartı ister, silmez; onayda arşivler; geri al geri getirir", async () => {
  const env = setup();
  const spor = env.store.addTask({ title: "Spor", date: TOMORROW, start: "18:00", category: "Sağlık" });
  const t = env.turn();
  await t.find({ from: TOMORROW });

  const pending = await t.run("delete_task", { task: "t1" });
  const payload = body(pending);
  assert.equal(payload.status, "awaiting_user_approval");
  assert.equal(payload.action, "Görevi sil: Spor");
  assert.equal(pending.action.status, "pending");
  assert.deepEqual(pending.action.lines, ["Yarın 18:00", "Kategori: Sağlık"]);
  assert.deepEqual(pending.action.warnings, []);
  assert.equal(env.store.tasks.get(spor).status, "todo");
  assert.equal(env.store.calls("archive_task_with_progress").length, 0);
  assert.doesNotMatch(pending.toolResult.content, UUID_IN_TEXT);

  const approved = await approveAction(pending.action.id, env.actionCtx(at(2)), env.options);
  assert.equal(approved.ok, true);
  assert.equal(approved.action.status, "applied");
  assert.equal(approved.action.undoable, true);
  assert.equal(env.store.tasks.get(spor).status, "archived");
  assert.deepEqual(env.rows.get(pending.action.id).result.model, { deleted: "t1", title: "Spor" });

  const undone = await undoAction(pending.action.id, env.actionCtx(at(3)), env.options);
  assert.equal(undone.ok, true);
  assert.equal(env.store.tasks.get(spor).status, "todo");
  assert.deepEqual(env.store.calls("restore_task_with_progress"), [{ p_task_id: spor }]);
});

test("delete_task: tamamlanmış görevde XP uyarısı; kart sonrası değişen görev silinmez; bilinmeyen takma ad", async () => {
  const env = setup();
  const done = env.store.addTask({ title: "Bitmiş rapor", status: "done" });
  const t = env.turn();
  await t.find({ from: TODAY, status: "all" });

  const pending = await t.run("delete_task", { task: "t1" });
  assert.deepEqual(pending.action.lines, ["Bugün", "Kategori: İş", "Durum: tamamlandı"]);
  assert.deepEqual(pending.action.warnings, ["Tamamlanmış bir görev; silinince kazandırdığı XP de düşer."]);

  env.store.touch(done, { title: "Bitmiş rapor (düzeltildi)" });
  const approved = await approveAction(pending.action.id, env.actionCtx(at(2)), env.options);
  assert.equal(approved.ok, false);
  assert.equal(approved.error.code, "stale_record");
  assert.match(approved.error.message, /silinmedi/);
  assert.equal(approved.action.status, "failed");
  assert.equal(env.store.tasks.get(done).status, "done");

  assertError(await t.run("delete_task", { task: "t4" }), "unknown_ref");
});

// ---------------------------------------------------------------------------------------------------------------------
// move_tasks
// ---------------------------------------------------------------------------------------------------------------------

test("move_tasks: kart taşınacakları listeler; onayda saat ve etiket rengi korunarak taşır; geri al eski günlere döndürür", async () => {
  const env = setup();
  env.store.addLabel("İş", "slate");
  env.store.addLabel("Sağlık", "orange");
  const report = env.store.addTask({ title: "Rapor", start: "10:00", end: "11:00" });
  const sport = env.store.addTask({ title: "Spor", date: TOMORROW, category: "Sağlık" });
  const already = env.store.addTask({ title: "Toplantı", date: FRIDAY, start: "09:00" });

  const t = env.turn();
  await t.find({ from: TODAY, to: FRIDAY }); // t1 Rapor, t2 Spor, t3 Toplantı

  const pending = await t.run("move_tasks", { tasks: ["t1", "t2", "t3"], date: FRIDAY });
  assert.equal(body(pending).status, "awaiting_user_approval");
  assert.equal(pending.action.title, "2 görevi taşı: 13 Kasım Cuma");
  assert.deepEqual(pending.action.lines, ["Rapor · Bugün 10:00-11:00", "Spor · Yarın", "Zaten o günde: Toplantı"]);
  assert.deepEqual(env.rows.get(pending.action.id).args, { taskIds: [report, sport], date: FRIDAY });
  assert.equal(env.store.calls("update_task_with_label").length, 0);

  const approved = await approveAction(pending.action.id, env.actionCtx(at(5)), env.options);
  assert.equal(approved.ok, true);
  assert.equal(approved.action.undoable, true);
  const sent = env.store.calls("update_task_with_label");
  assert.deepEqual(
    sent.map((args) => [args.p_task_id, args.p_due_date, args.p_start_time, args.p_end_time, args.p_category, args.p_color]),
    [
      [report, FRIDAY, "10:00", "11:00", "İş", "slate"],
      [sport, FRIDAY, null, null, "Sağlık", "orange"],
    ],
  );
  assert.deepEqual(env.rows.get(pending.action.id).result.model, { date: FRIDAY, day: "13 Kasım Cuma", moved: ["t1", "t2"] });
  assert.equal(env.store.tasks.get(already).due_date, FRIDAY);
  // Uygulanan kart sonucu söyler: kaç görev taşındı, hangileri.
  assert.equal(approved.action.title, "2 görev taşındı: 13 Kasım Cuma");
  assert.deepEqual(approved.action.lines, ["Taşınan: Rapor, Spor"]);
  assert.deepEqual(approved.action.warnings, []);
  assert.equal(approved.action.resultSummary, true);

  const undone = await undoAction(pending.action.id, env.actionCtx(at(6)), env.options);
  assert.equal(undone.ok, true);
  assert.equal(env.store.tasks.get(report).due_date, TODAY);
  assert.equal(env.store.tasks.get(sport).due_date, TOMORROW);
  assert.equal(clockFromTimestamp(env.store.tasks.get(report).start_time), "10:00");
  assert.equal(env.store.findLabel("İş").color, "slate");
});

test("move_tasks: arada silinen görev kısmi sonuç olarak raporlanır; kısmi geri alma dürüstçe bildirilir", async () => {
  const env = setup();
  const a = env.store.addTask({ title: "A" });
  const b = env.store.addTask({ title: "B" });
  const c = env.store.addTask({ title: "C" });
  const t = env.turn();
  await t.find({ from: TODAY });

  const pending = await t.run("move_tasks", { tasks: ["t1", "t2", "t3"], date: TOMORROW });
  env.store.touch(c, { status: "archived" }); // kullanıcı kart beklerken sildi

  const approved = await approveAction(pending.action.id, env.actionCtx(at(5)), env.options);
  assert.equal(approved.ok, true);
  assert.equal(approved.action.status, "applied");
  assert.deepEqual(env.rows.get(pending.action.id).result.model, {
    date: TOMORROW,
    day: "Yarın",
    moved: ["t1", "t2"],
    failed: [{ task: "t3", reason: "bulunamadı" }],
    note: "2 görev taşındı, 1 görev taşınamadı.",
  });
  assert.deepEqual([env.store.tasks.get(a).due_date, env.store.tasks.get(b).due_date], [TOMORROW, TOMORROW]);
  // Kart kısmi sonucu gösterir: taşınanlar ve atlanan görev (önizleme değil, uygulanan sonuç).
  assert.equal(approved.action.title, "2 görev taşındı: Yarın");
  assert.deepEqual(approved.action.lines, ["Taşınan: A, B"]);
  assert.deepEqual(approved.action.warnings, ["1 görev taşınamadı: C (bulunamadı)"]);
  assert.doesNotMatch(JSON.stringify(env.rows.get(pending.action.id).result.card), UUID_IN_TEXT);

  env.store.touch(b, { title: "B (elle)" });
  const undo = await undoAction(pending.action.id, env.actionCtx(at(6)), env.options);
  assert.equal(undo.ok, false);
  assert.equal(undo.error.code, "stale_record");
  assert.equal(undo.error.message, "2 görevden 1 tanesi eski gününe alındı; 1 görev sonradan değiştiği için geri alınmadı.");
  assert.equal(undo.action.status, "undo_failed");
  assert.deepEqual([env.store.tasks.get(a).due_date, env.store.tasks.get(b).due_date], [TODAY, TOMORROW]);

  // Yeniden denemede zaten geri alınan görev yeniden yazılmaz, değişen yine reddedilir.
  const writes = env.store.calls("update_task_with_label").length;
  const retry = await undoAction(pending.action.id, env.actionCtx(at(7)), env.options);
  assert.equal(retry.ok, false);
  assert.equal(env.store.calls("update_task_with_label").length, writes);
});

test("move_tasks: hepsi kaydedilemezse eylem başarısız; geçersiz girdiler reddedilir", async () => {
  const env = setup();
  env.store.addTask({ title: "A" });
  env.store.addTask({ title: "B" });
  env.store.addTask({ title: "C", date: TOMORROW });
  const t = env.turn();
  await t.find({ from: TODAY, to: TOMORROW }); // t1 A, t2 B, t3 C

  assertError(await t.run("move_tasks", { tasks: ["t1"], date: TOMORROW }), "invalid_input", /en az 2/);
  assertError(await t.run("move_tasks", { tasks: ["t1", "T1 "], date: TOMORROW }), "invalid_input", /iki farklı görev/);
  assertError(
    await t.run("move_tasks", { tasks: Array.from({ length: 21 }, (_, index) => `t${index + 1}`), date: TOMORROW }),
    "invalid_input",
    /en fazla 20/,
  );
  assertError(await t.run("move_tasks", { tasks: ["t1", "t9"], date: TOMORROW }), "unknown_ref");
  assertError(await t.run("move_tasks", { tasks: ["t3", "t3"], date: TOMORROW }), "invalid_input");

  env.store.addTask({ title: "D", date: TOMORROW });
  await t.find({ from: TOMORROW }); // t3 C, t4 D
  assertNoChange(await t.run("move_tasks", { tasks: ["t3", "t4"], date: TOMORROW }), /zaten o günde/);
  assert.equal(env.rows.size, 0);

  const next = env.turn();
  await next.find({ from: TODAY }); // t1 A, t2 B
  const pending = await next.run("move_tasks", { tasks: ["t1", "t2"], date: FRIDAY });
  env.store.failRpc.set("update_task_with_label", () => ({ code: "XX000", message: "boom secret" }));
  const approved = await approveAction(pending.action.id, env.actionCtx(at(1)), env.options);
  assert.equal(approved.ok, false);
  assert.equal(approved.error.code, "tool_failed");
  assert.doesNotMatch(approved.error.message, /secret/);
  assert.equal(approved.action.status, "failed");
});

test("okuma hatası temiz hata döner (ham DB metni yok), yazma yapılmaz", async () => {
  const env = setup();
  env.store.addTask({ title: "Spor" });
  const t = env.turn();
  await t.find({ from: TODAY });

  logs.length = 0;
  env.store.failReads.add("task_label_links");
  const outcome = await t.run("set_task_done", { task: "t1", done: true });
  assertError(outcome, "tool_failed", /okunamadı/);
  assert.doesNotMatch(outcome.toolResult.content, /secret detail/);
  assert.ok(logs.every((line) => !line.includes("secret detail")));
  assert.equal(env.store.calls("set_task_completion").length, 0);
  assert.equal(env.rows.size, 0);
});
