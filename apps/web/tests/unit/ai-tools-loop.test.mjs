import assert from "node:assert/strict";
import test from "node:test";
import { createToolCallsDb } from "./helpers/ai-tools-fakes.mjs";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Araç döngüsü (lib/ai/tools/loop.ts) uçtan uca: sahte Anthropic akışı (adım adım senaryo), sahte araçlar ve bellek içi
// `ai_tool_calls`. Gerçek model ve veritabanı yok. Doğrulanan sözleşme: append-only istekler, sabit system/tools,
// thinking bloklarının aynen geri gönderilmesi, sonuçların tek user mesajında sırayla dönmesi, onay kartı, tavanlar,
// süre bütçesi, red/kesilmede araç çalışmaması, fallback sınırı ve önbellek kesme noktaları.
registerRouteHooks();

const {
  LOOP_TIME_BUDGET_MS,
  MIN_MODEL_REQUEST_WINDOW_MS,
  buildActionSummaryReply,
  changedDomains,
  hasSideEffects,
  readActionsForUserMessage,
  runAssistantLoop,
  splitAssistantContent,
  toolStartLabel,
} = await import("../../lib/ai/tools/loop.ts");
const { buildTodayAssistantRequest } = await import("../../lib/ai/today-assistant.ts");
const { createToolRegistry } = await import("../../lib/ai/tools/registry.ts");
const { createTurnState } = await import("../../lib/ai/tools/policy.ts");
const { aliasFor, resolveRef } = await import("../../lib/ai/tools/refs.ts");
const { object, ref, string, uuid } = await import("../../lib/ai/tools/validate.ts");
const { default: Anthropic } = await import("@anthropic-ai/sdk");

console.error = () => {};

const NOW = new Date("2026-11-11T09:00:00.000Z");
const USER = "user-1";
const ANCHORS = { threadId: "thread-1", userMessageId: "msg-1" };
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const okResult = (value) => ({ ok: true, value });
const failResult = (code, message) => ({ ok: false, error: { code, message } });

// ---------------------------------------------------------------------------------------------------------------------
// Sahte araçlar
// ---------------------------------------------------------------------------------------------------------------------

function createWorld() {
  const tasks = new Map([["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", { title: "Raporu bitir" }]]);
  const executed = [];
  let sequence = 0;
  const empty = object({});
  const titleInput = object({ title: string({ max: 120 }) });
  const taskRefInput = object({ task: ref("task") });
  const taskIdArgs = object({ taskId: uuid() });
  const undoInput = object({ taskId: uuid() });

  const base = (name, kind, extra) => ({
    name,
    version: 1,
    description: `${name} test aracı`,
    domain: "tasks",
    effect: "internal",
    kind,
    ...extra,
  });

  const tools = [
    base("list_tasks", "read", {
      inputSchema: empty.schema,
      validate: (raw) => empty.parse(raw),
      run: async (_params, ctx) =>
        okResult([...tasks.entries()].map(([id, task]) => ({ id: aliasFor(ctx.turn.refs, "task", id), title: task.title }))),
    }),
    base("read_calendar", "read", {
      domain: "calendar",
      source: "external",
      inputSchema: empty.schema,
      validate: (raw) => empty.parse(raw),
      run: async () => okResult([{ title: "Toplantı" }]),
    }),
    base("add_task", "write", {
      risk: "direct",
      inputSchema: titleInput.schema,
      validate: (raw) => titleInput.parse(raw),
      prepare: async (params) =>
        okResult({ args: { title: params.title }, preview: { title: `Görev ekle: ${params.title}`, lines: [], warnings: [], undoable: true } }),
      parseArgs: (stored) => titleInput.parse(stored),
      execute: async (args, ctx) => {
        const id = `${String((sequence += 1)).padStart(8, "0")}-1111-4111-8111-111111111111`;
        tasks.set(id, { title: args.title });
        executed.push({ tool: "add_task", args });
        return okResult({ modelResult: { task: aliasFor(ctx.turn.refs, "task", id) }, undo: { taskId: id } });
      },
      undo: async (payload) => {
        const parsed = undoInput.parse(payload);
        if (!parsed.ok) return failResult("invalid_undo", "Geri alma bilgisi geçersiz.");
        tasks.delete(parsed.value.taskId);
        return okResult(null);
      },
    }),
    base("delete_task", "write", {
      risk: "approval",
      undoable: false,
      inputSchema: taskRefInput.schema,
      validate: (raw) => taskRefInput.parse(raw),
      prepare: async (params, ctx) => {
        const id = resolveRef(ctx.turn.refs, "task", params.task);
        if (!id.ok) return id;
        const task = tasks.get(id.value);
        if (!task) return failResult("not_found", "Görev bulunamadı.");
        return okResult({ args: { taskId: id.value }, preview: { title: `Görevi sil: ${task.title}`, lines: [], warnings: [], undoable: false } });
      },
      parseArgs: (stored) => taskIdArgs.parse(stored),
      execute: async (args) => {
        executed.push({ tool: "delete_task", args });
        tasks.delete(args.taskId);
        return okResult({ modelResult: { deleted: true } });
      },
    }),
    // Görev zaten tamamlanmış: `prepare` "yapacak bir şey yok" der (noop); execute hiç çağrılmamalı.
    base("complete_task", "write", {
      risk: "direct",
      undoable: false,
      inputSchema: taskRefInput.schema,
      validate: (raw) => taskRefInput.parse(raw),
      prepare: async () => okResult({ noop: true, message: "Görev zaten tamamlanmış; değişiklik yapılmadı." }),
      parseArgs: (stored) => taskIdArgs.parse(stored),
      execute: async (args) => {
        executed.push({ tool: "complete_task", args });
        return okResult({ modelResult: null });
      },
    }),
  ];

  return { tasks, executed, registry: createToolRegistry(tools) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Sahte Anthropic akışı: her `stream()` çağrısı senaryonun sıradaki adımını oynatır
// ---------------------------------------------------------------------------------------------------------------------

let messageSequence = 0;

function message(content, stopReason = "end_turn", extra = {}) {
  messageSequence += 1;
  return {
    id: `msg_${messageSequence}`,
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content,
    stop_reason: stopReason,
    stop_details: null,
    usage: { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    ...extra,
  };
}

const text = (value) => ({ type: "text", text: value, citations: null });
const thinking = (signature) => ({ type: "thinking", thinking: "", signature });
const toolUse = (id, name, input = {}) => ({ type: "tool_use", id, name, input });

function scriptedClient(steps) {
  const requests = [];
  let index = 0;
  const client = {
    beta: {
      messages: {
        stream(params) {
          requests.push(structuredClone(params));
          const step = steps[Math.min(index, steps.length - 1)];
          index += 1;
          const listeners = [];
          let resolveFinal;
          let rejectFinal;
          const final = new Promise((resolve, reject) => {
            resolveFinal = resolve;
            rejectFinal = reject;
          });
          final.catch(() => undefined);
          const stream = {
            on(event, listener) {
              if (event === "text") listeners.push(listener);
              return stream;
            },
            async withResponse() {
              if (step.connectError) throw step.connectError;
              return {};
            },
            finalMessage: () => final,
          };
          setTimeout(async () => {
            if (step.connectError) {
              rejectFinal(step.connectError);
              return;
            }
            const deltas = step.deltas ?? step.message.content.filter((block) => block.type === "text").map((block) => block.text);
            for (const delta of deltas) {
              await tick();
              for (const listener of listeners) listener(delta, "");
            }
            await tick();
            if (step.streamError) rejectFinal(step.streamError);
            else resolveFinal(structuredClone(step.message));
          }, 0);
          return stream;
        },
      },
    },
  };
  return { client, requests };
}

function setup({ steps, tools, model = "claude-haiku-5-5", clock, ctx = {} } = {}) {
  const store = createToolCallsDb({ userId: USER, now: NOW });
  const world = createWorld();
  const registry = tools === "none" ? createToolRegistry([]) : world.registry;
  const { client, requests } = scriptedClient(steps);
  const context = { db: store.db, userId: USER, now: NOW, timeZone: "Europe/Istanbul", origin: "chat", turn: createTurnState(), ...ctx };
  const events = [];
  const run = () =>
    runAssistantLoop({
      client,
      buildRequest: (input) => buildTodayAssistantRequest(model, input.messages, { tools: input.tools, toolChoice: input.toolChoice }),
      messages: [{ role: "user", content: [{ type: "text", text: "CURRENT_USER_CONTEXT:\n{}" }, { type: "text", text: "LATEST_USER_MESSAGE:\nSoru" }] }],
      ctx: context,
      anchors: ANCHORS,
      registry,
      onText: (delta) => events.push(["text", delta]),
      onToolStart: (event) => events.push(["tool_start", event]),
      onAction: (action) => events.push(["action", action]),
      ...(clock ? { clock } : {}),
    });
  return { store, world, requests, events, ctx: context, run };
}

/** `cache_control` işaretleri atılmış kopya (kayan kesme noktası önbelleği ve düşünme denetimini bozmaz). */
function stripCacheControl(value) {
  return JSON.parse(JSON.stringify(value, (key, item) => (key === "cache_control" ? undefined : item)));
}

const countCacheControl = (value) => JSON.stringify(value).split('"cache_control"').length - 1;

// ---------------------------------------------------------------------------------------------------------------------
// Testler
// ---------------------------------------------------------------------------------------------------------------------

test("araçsız defter: tek istek bugünkü gibi; tools/tool_choice yok, metin akar, completed", async () => {
  const { run, requests, events, ctx } = setup({ tools: "none", steps: [{ message: message([thinking("s1"), text("Selam!")]) }] });
  const result = await run();

  assert.deepEqual(result.end, { kind: "completed", text: "Selam!" });
  assert.equal(requests.length, 1);
  for (const key of ["tools", "tool_choice"]) assert.equal(key in requests[0], false, key);
  // Araç yokken mesajlara kesme noktası konmaz; tek kesme noktası system bloğunda.
  assert.equal(countCacheControl(requests[0].messages), 0);
  assert.equal(countCacheControl(requests[0].system), 1);
  assert.deepEqual(events, [["text", "Selam!"]]);
  assert.equal(result.telemetry.iterations, 1);
  assert.equal(ctx.turn.modelRequests, 1);
  assert.deepEqual(result.actions, []);
});

test("tool_use → sonuç → son metin: ikinci istek birincinin append-only devamı; system/tools aynı; thinking aynen geri gider", async () => {
  const first = message([thinking("sig-1"), text("Bakıyorum."), toolUse("toolu_1", "list_tasks")], "tool_use");
  const second = message([thinking("sig-2"), text("Bugün 1 görevin var: Raporu bitir.")]);
  const { run, requests, events } = setup({ steps: [{ message: first }, { message: second }] });
  const result = await run();

  assert.deepEqual(result.end, { kind: "completed", text: "Bakıyorum.\n\nBugün 1 görevin var: Raporu bitir." });
  assert.equal(requests.length, 2);
  const [one, two] = requests.map(stripCacheControl);

  // Önek bayt bayt aynı; ikinci istek yalnız asistan içeriği + araç sonuçlarını ekler.
  assert.deepEqual(two.messages.slice(0, one.messages.length), one.messages);
  assert.equal(two.messages.length, one.messages.length + 2);
  assert.deepEqual(JSON.stringify(requests[1].system), JSON.stringify(requests[0].system));
  assert.deepEqual(JSON.stringify(requests[1].tools), JSON.stringify(requests[0].tools));
  assert.deepEqual(requests[0].tools.map((tool) => tool.name), ["list_tasks", "read_calendar", "add_task", "delete_task", "complete_task"]);

  // Asistan içeriği thinking (boş metin + imza) dahil değiştirilmeden geri gönderilir.
  const assistantTurn = two.messages.at(-2);
  assert.equal(assistantTurn.role, "assistant");
  assert.deepEqual(assistantTurn.content, first.content);

  const toolTurn = two.messages.at(-1);
  assert.equal(toolTurn.role, "user");
  assert.equal(toolTurn.content.length, 1);
  assert.equal(toolTurn.content[0].type, "tool_result");
  assert.equal(toolTurn.content[0].tool_use_id, "toolu_1");
  assert.deepEqual(JSON.parse(toolTurn.content[0].content), { status: "ok", result: [{ id: "t1", title: "Raporu bitir" }] });

  // Ara adımlarda tool_choice gönderilmez (auto); thinking ve effort sabit.
  for (const request of requests) {
    assert.equal("tool_choice" in request, false);
    assert.deepEqual(request.thinking, { type: "adaptive" });
    assert.deepEqual(request.output_config, { effort: "low" });
  }

  // Akış: adım metinleri arasında boş satır; araç başlarken etiket.
  assert.deepEqual(events, [
    ["text", "Bakıyorum."],
    ["tool_start", { id: "toolu_1", label: "Görevlere bakıyor…" }],
    ["text", "\n\n"],
    ["text", "Bugün 1 görevin var: Raporu bitir."],
  ]);
  assert.deepEqual(result.usage, { inputTokens: 200, outputTokens: 40, totalTokens: 240 });
  assert.deepEqual(result.telemetry, { toolCalls: 1, toolWrites: 0, toolFailures: 0, iterations: 2 });
});

test("aynı cevaptaki iki araç çağrısı sırayla çalışır, sonuçları tek user mesajında tool_use sırasıyla döner", async () => {
  const first = message(
    [text("Ekliyorum."), toolUse("toolu_a", "add_task", { title: "Su iç" }), toolUse("toolu_b", "add_task", { title: "Yürü" })],
    "tool_use",
  );
  const { run, requests, world, events } = setup({ steps: [{ message: first }, { message: message([text("İkisini ekledim.")]) }] });
  const result = await run();

  assert.equal(result.end.kind, "completed");
  assert.deepEqual(world.executed.map((item) => item.args.title), ["Su iç", "Yürü"]);
  const toolTurn = requests[1].messages.at(-1);
  assert.deepEqual(toolTurn.content.map((block) => block.tool_use_id), ["toolu_a", "toolu_b"]);
  assert.deepEqual(toolTurn.content.map((block) => JSON.parse(block.content).status), ["applied", "applied"]);
  assert.deepEqual(
    events.filter(([kind]) => kind !== "text").map(([kind, data]) => (kind === "action" ? [kind, data.title, data.status] : [kind, data.label])),
    [
      ["tool_start", "Kaydediyor…"],
      ["action", "Görev ekle: Su iç", "applied"],
      ["tool_start", "Kaydediyor…"],
      ["action", "Görev ekle: Yürü", "applied"],
    ],
  );
  assert.equal(result.actions.length, 2);
  assert.deepEqual(result.telemetry, { toolCalls: 2, toolWrites: 2, toolFailures: 0, iterations: 2 });
  assert.deepEqual(changedDomains(result.actions), ["tasks"]);
  assert.equal(hasSideEffects(result.actions), true);
});

test("'yapacak bir şey yok' (noop): model hatasız no_change alır; kart, kayıt ve yazma/hata sayacı yok", async () => {
  const first = message([toolUse("toolu_n", "complete_task", { task: "t1" })], "tool_use");
  const { run, requests, world, events, store, ctx } = setup({
    steps: [{ message: first }, { message: message([text("Bu görev zaten tamamlanmış.")]) }],
  });
  const result = await run();

  assert.equal(result.end.kind, "completed");
  const [toolResult] = requests[1].messages.at(-1).content;
  assert.equal(toolResult.is_error, undefined);
  assert.deepEqual(JSON.parse(toolResult.content), { status: "no_change", message: "Görev zaten tamamlanmış; değişiklik yapılmadı." });
  assert.deepEqual(result.telemetry, { toolCalls: 1, toolWrites: 0, toolFailures: 0, iterations: 2 });
  assert.deepEqual(result.actions, []);
  assert.equal(events.some(([kind]) => kind === "action"), false);
  assert.equal(store.rows.size, 0);
  assert.equal(world.executed.length, 0);
  assert.equal(ctx.turn.directWrites, 0);
  assert.equal(hasSideEffects(result.actions), false);
});

test("onaylı araç çalıştırılmaz: execute ve tabloya yazma yok, bekleyen kart olayı gelir, model onay beklediğini öğrenir", async () => {
  const steps = [
    { message: message([toolUse("toolu_1", "list_tasks")], "tool_use") },
    { message: message([toolUse("toolu_2", "delete_task", { task: "t1" })], "tool_use") },
    { message: message([text("Silmek için karttaki Onayla'ya bas.")]) },
  ];
  const { run, requests, world, events, store } = setup({ steps });
  const result = await run();

  assert.equal(result.end.kind, "completed");
  assert.deepEqual(world.executed, []);
  assert.equal(world.tasks.size, 1);
  assert.deepEqual(store.rpcCalls("ai_finish_tool_call"), []);
  const [row] = store.rows.values();
  assert.equal(row.status, "pending");

  const action = events.find(([kind]) => kind === "action")[1];
  assert.equal(action.status, "pending");
  assert.equal(action.risk, "approval");
  const toolResult = JSON.parse(requests[2].messages.at(-1).content[0].content);
  assert.equal(toolResult.status, "awaiting_user_approval");
  assert.deepEqual(result.telemetry, { toolCalls: 2, toolWrites: 0, toolFailures: 0, iterations: 3 });
  assert.equal(hasSideEffects(result.actions), true);
  assert.deepEqual(changedDomains(result.actions), []);
});

test("tavan: en fazla 4 model isteği; yalnız sonuncusunda tool_choice none; sonuncu yine araç isterse çalıştırılmaz", async () => {
  const looping = (id) => ({ message: message([toolUse(id, "list_tasks")], "tool_use") });
  const { run, requests, ctx } = setup({ steps: [looping("toolu_1"), looping("toolu_2"), looping("toolu_3"), looping("toolu_4")] });
  const result = await run();

  assert.equal(requests.length, 4);
  assert.deepEqual(
    requests.map((request) => request.tool_choice ?? null),
    [null, null, null, { type: "none" }],
  );
  // Son istekte de araç listesi aynen gider (araçlar kaldırılmaz, yalnız seçim kapanır).
  assert.equal(JSON.stringify(requests[3].tools), JSON.stringify(requests[0].tools));
  assert.deepEqual(result.end, { kind: "incomplete", reason: "request_limit" });
  assert.equal(result.telemetry.toolCalls, 3);
  assert.equal(ctx.turn.modelRequests, 4);

  // Son istekte metinle biterse normal tamamlanır.
  const done = setup({
    steps: [looping("toolu_1"), looping("toolu_2"), looping("toolu_3"), { message: message([text("Özet.")]) }],
  });
  const finished = await done.run();
  assert.deepEqual(finished.end, { kind: "completed", text: "Özet." });
});

test("süre bütçesi: yeni istek için 65 sn kalmadıysa istek yapılmaz; bütçe dolduysa araç başlatılmaz", async () => {
  assert.equal(LOOP_TIME_BUDGET_MS, 230_000);
  assert.equal(MIN_MODEL_REQUEST_WINDOW_MS, 65_000);

  let now = 0;
  const steps = [
    { message: message([toolUse("toolu_1", "add_task", { title: "Geç kalan" })], "tool_use") },
    { message: message([text("Ekledim.")]) },
  ];
  const slow = setup({
    steps,
    clock: () => now,
  });
  const running = slow.run();
  await tick();
  now = 166_000; // ilk istek uzun sürdü: araç çalışır ama 64 sn kaldığı için ikinci istek yapılmaz
  const result = await running;
  assert.deepEqual(result.end, { kind: "incomplete", reason: "deadline" });
  assert.equal(slow.requests.length, 1);
  assert.equal(slow.world.executed.length, 1);
  assert.equal(hasSideEffects(result.actions), true);

  now = 0;
  const late = setup({ steps, clock: () => now });
  const lateRun = late.run();
  await tick();
  now = 231_000; // bütçe doldu: araç başlatılmaz
  const lateResult = await lateRun;
  assert.deepEqual(lateResult.end, { kind: "incomplete", reason: "deadline" });
  assert.equal(late.world.executed.length, 0);
  assert.deepEqual(lateResult.actions, []);
});

test("max_tokens ve refusal ile gelen araç çağrısı çalıştırılmaz; pause_turn tamamlanmış sayılır, araç yine çalışmaz", async () => {
  for (const [stopReason, kind] of [
    ["max_tokens", "max_tokens"],
    ["refusal", "refusal"],
  ]) {
    const { run, world, store } = setup({
      steps: [
        {
          message: message([text("Yarım"), toolUse("toolu_1", "add_task", { title: "Kesik" })], stopReason, {
            stop_details: stopReason === "refusal" ? { type: "refusal", category: "cyber" } : null,
          }),
        },
      ],
    });
    const result = await run();
    assert.equal(result.end.kind, kind);
    assert.equal(world.executed.length, 0, stopReason);
    assert.equal(store.rows.size, 0, stopReason);
    if (kind === "refusal") assert.equal(result.end.category, "cyber");
  }

  const paused = setup({ steps: [{ message: message([text("Ara not"), toolUse("toolu_1", "add_task", { title: "X" })], "pause_turn") }] });
  const pausedResult = await paused.run();
  assert.deepEqual(pausedResult.end, { kind: "completed", text: "Ara not" });
  assert.equal(paused.world.executed.length, 0);
});

test("fallback sınırı: önceki thinking ve yarım tool_use atılır, blok yerinde kalır, yalnız sonraki tool_use çalışır", async () => {
  const fallback = { type: "fallback", from: { model: "claude-sonnet-5-5" }, to: { model: "claude-sonnet-5" }, trigger: { type: "refusal", category: "cyber" } };
  const content = [
    thinking("primary"),
    text("Kısmi "),
    toolUse("toolu_x", "add_task", { title: "Reddedilen" }),
    fallback,
    thinking("fallback"),
    text("devam."),
    toolUse("toolu_y", "add_task", { title: "Kabul" }),
  ];
  const split = splitAssistantContent(content);
  assert.deepEqual(split.echo.map((block) => block.type), ["text", "fallback", "thinking", "text", "tool_use"]);
  assert.deepEqual(split.toolUses.map((block) => block.id), ["toolu_y"]);
  // Fallback yoksa içerik aynen döner.
  const plain = [thinking("a"), text("b"), toolUse("toolu_1", "list_tasks")];
  assert.deepEqual(splitAssistantContent(plain).echo, plain);

  const { run, world, requests } = setup({
    model: "claude-sonnet-5-5",
    steps: [{ message: message(content, "tool_use") }, { message: message([text("Tamam.")]) }],
  });
  await run();
  assert.deepEqual(world.executed.map((item) => item.args.title), ["Kabul"]);
  const toolTurn = requests[1].messages.at(-1);
  assert.deepEqual(toolTurn.content.map((block) => block.tool_use_id), ["toolu_y"]);
  assert.deepEqual(requests[1].messages.at(-2).content.map((block) => block.type), ["text", "fallback", "thinking", "text", "tool_use"]);
});

test("ikinci adımda sağlayıcı hatası: provider_error, yazılan eylem sonuçta; özet metni deterministik", async () => {
  const { run } = setup({
    steps: [
      { message: message([toolUse("toolu_1", "add_task", { title: "Raporu yaz" })], "tool_use") },
      { connectError: new Anthropic.APIConnectionError({ message: "down" }) },
    ],
  });
  const result = await run();

  assert.equal(result.end.kind, "provider_error");
  assert.equal(result.actions.length, 1);
  assert.equal(result.actions[0].status, "applied");
  assert.equal(hasSideEffects(result.actions), true);
  assert.equal(
    buildActionSummaryReply(result.actions),
    "Cevabımı tamamlayamadım; bu mesajda şu işlemler kaydedildi:\n• Görev ekle: Raporu yaz: Yapıldı",
  );
});

test("önbellek: araç varken kayan kesme noktası son blokta; istek başına en fazla 2; saklanan mesajlar işaretsiz kalır", async () => {
  const { run, requests } = setup({
    steps: [
      { message: message([toolUse("toolu_1", "list_tasks")], "tool_use") },
      { message: message([toolUse("toolu_2", "list_tasks")], "tool_use") },
      { message: message([text("Bitti.")]) },
    ],
  });
  await run();

  for (const request of requests) {
    assert.equal(countCacheControl(request.system), 1);
    assert.equal(countCacheControl(request.messages), 1);
    assert.ok("cache_control" in request.messages.at(-1).content.at(-1));
    assert.ok(countCacheControl(request) <= 4);
  }
  // Önceki adımın son bloğu sonraki istekte işaretsiz (kesme noktası sona taşındı).
  const firstTail = requests[0].messages.length - 1;
  assert.equal("cache_control" in requests[1].messages[firstTail].content.at(-1), false);
});

test("Haiku'da fallback alanları gönderilmez; destekleyen modelde bugünkü gibi gönderilir", async () => {
  const haiku = setup({ tools: "none", steps: [{ message: message([text("a")]) }] });
  await haiku.run();
  assert.equal("betas" in haiku.requests[0], false);
  assert.equal("fallbacks" in haiku.requests[0], false);

  const sonnet = setup({ tools: "none", model: "claude-sonnet-5-5", steps: [{ message: message([text("a")]) }] });
  await sonnet.run();
  assert.deepEqual(sonnet.requests[0].betas, ["server-side-fallback-2026-07-01"]);
  assert.equal(sonnet.requests[0].fallbacks, "default");
});

test("kirli tur: harici okumadan sonra doğrudan yazma onaya düşer", async () => {
  const { run, world } = setup({
    steps: [
      { message: message([toolUse("toolu_1", "read_calendar")], "tool_use") },
      { message: message([toolUse("toolu_2", "add_task", { title: "Toplantıya hazırlan" })], "tool_use") },
      { message: message([text("Onayına sundum.")]) },
    ],
  });
  const result = await run();
  assert.deepEqual(world.executed, []);
  assert.equal(result.actions[0].status, "pending");
  assert.equal(toolStartLabel(world.registry, "read_calendar"), "Takvime bakıyor…");
  assert.equal(toolStartLabel(world.registry, "unknown_tool"), "Hazırlanıyor…");
});

test("beklenmeyen hata döngüden fırlamaz: internal_error ve o ana kadarki kartlar döner", async () => {
  const store = createToolCallsDb({ userId: USER, now: NOW });
  const world = createWorld();
  const { client } = scriptedClient([{ message: message([toolUse("toolu_1", "add_task", { title: "A" })], "tool_use") }]);
  let calls = 0;
  const result = await runAssistantLoop({
    client,
    buildRequest: (input) => {
      calls += 1;
      if (calls === 2) throw new Error("boom");
      return buildTodayAssistantRequest("claude-haiku-5-5", input.messages, { tools: input.tools, toolChoice: input.toolChoice });
    },
    messages: [{ role: "user", content: [{ type: "text", text: "Soru" }] }],
    ctx: { db: store.db, userId: USER, now: NOW, timeZone: "Europe/Istanbul", origin: "chat", turn: createTurnState() },
    anchors: ANCHORS,
    registry: world.registry,
  });

  assert.equal(result.end.kind, "internal_error");
  assert.equal(result.actions.length, 1);
});

test("readActionsForUserMessage mesajın bütün kartlarını güncel haliyle okur; okunamazsa null", async () => {
  const store = createToolCallsDb({ userId: USER, now: NOW });
  const world = createWorld();
  const { client } = scriptedClient([
    { message: message([toolUse("toolu_1", "add_task", { title: "A" })], "tool_use") },
    { message: message([text("Tamam.")]) },
  ]);
  await runAssistantLoop({
    client,
    buildRequest: (input) => buildTodayAssistantRequest("claude-haiku-5-5", input.messages, { tools: input.tools }),
    messages: [{ role: "user", content: [{ type: "text", text: "Soru" }] }],
    ctx: { db: store.db, userId: USER, now: NOW, timeZone: "Europe/Istanbul", origin: "chat", turn: createTurnState() },
    anchors: ANCHORS,
    registry: world.registry,
  });

  const views = await readActionsForUserMessage(store.db, USER, "msg-1", NOW);
  assert.deepEqual(views.map((view) => [view.title, view.status]), [["Görev ekle: A", "applied"]]);
  assert.deepEqual(await readActionsForUserMessage(store.db, USER, "msg-2", NOW), []);

  const broken = createToolCallsDb({ userId: USER, now: NOW, failReads: true });
  assert.equal(await readActionsForUserMessage(broken.db, USER, "msg-1", NOW), null);
});

test("yan etki ve değişen ekran yardımcıları: reddedilen/süresi dolan iz bırakmaz, sonucu bilinmeyen yazma bırakır", () => {
  const view = (status, extra = {}) => ({ id: status, tool: "x", domain: "nutrition", risk: "direct", status, title: "x", lines: [], warnings: [], undoable: false, ...extra });
  assert.equal(hasSideEffects([view("failed", { errorCode: "tool_failed" }), view("rejected"), view("expired")]), false);
  assert.equal(hasSideEffects([view("failed", { errorCode: "timeout" })]), true);
  assert.equal(hasSideEffects([view("pending")]), true);
  assert.deepEqual(changedDomains([view("pending"), view("failed", { errorCode: "tool_failed" })]), []);
  assert.deepEqual(changedDomains([view("undone"), view("applied")]), ["nutrition"]);
  assert.match(buildActionSummaryReply([view("pending", { title: "Görevi sil: X" })]), /Onay bekliyor\nOnay bekleyen işlemi karttan/);
  // Model metin yazmadan bittiyse (yarıda kalmadı) "tamamlayamadım" denmez.
  assert.equal(
    buildActionSummaryReply([view("applied", { title: "Su ekle: 250 ml" })], { interrupted: false }),
    "Bu mesajda şu işlemler kaydedildi:\n• Su ekle: 250 ml: Yapıldı",
  );
});
