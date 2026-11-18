import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryDb, fakeMemoryModel, op } from "./helpers/memory-fakes.mjs";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Bellek aracı (`update_memory`) gerçek yürütücüyle, bellek içi veritabanı ve sahte revizyon modeliyle uçtan uca: onaysız
// yazma + "Bellek güncellendi" kartı, kirli turda yazmama, açık komut (kirlilikten bağımsız, modelsiz yedek yol), sır ve
// kanıt korumaları, silme kuralları, kapalı bellek, günlük sınır, geri al ve sürüm denetimi, eski kayıtların taşınması
// (hiçbir kayıt düşmez), belgenin modele tamamıyla gitmesi. Gerçek model çağrısı yapılmaz.
registerRouteHooks();

const { memoryModelProvider } = await import("../../lib/ai/memory/model.ts");
const { runToolCall, undoAction } = await import("../../lib/ai/tools/executor.ts");
const { toAnthropicTools } = await import("../../lib/ai/tools/registry.ts");
const { createTurnState } = await import("../../lib/ai/tools/policy.ts");
const { handleExplicitMemoryCommand } = await import("../../lib/ai/memory/explicit.ts");
const service = await import("../../lib/ai/memory/service.ts");
const { buildMemoryContextMessage, loadMemoryForTurn } = await import("../../lib/ai/memory/context.ts");
const { formatMemoryDocument } = await import("../../lib/ai/memory/document.ts");
const { MEMORY_REVISION_SYSTEM_PROMPT } = await import("../../lib/ai/memory/revision.ts");

const NOW = new Date("2026-11-18T09:00:00.000Z");
const ANCHORS = { threadId: "thread-1", userMessageId: "user-row-1" };

function chatCtx(db, { tainted = false, userTexts = [], memoryCommand } = {}) {
  return { db, userId: "user-1", now: NOW, timeZone: "Europe/Istanbul", origin: "chat", turn: createTurnState({ tainted, userTexts, memoryCommand }) };
}

function installModel(replies) {
  const model = fakeMemoryModel(replies);
  memoryModelProvider.create = () => model.client;
  return model;
}

async function callTool(memory, changes, options = {}) {
  const outcome = await runToolCall({ toolUseId: "toolu_1", name: "update_memory", input: { changes } }, chatCtx(memory.db, options), ANCHORS);
  return { outcome, payload: JSON.parse(outcome.toolResult.content) };
}

const DOC = (content, extra = {}) => ({ content, version: 1, enabled: true, legacy_migrated_at: "2026-11-18T08:00:00.000Z", ...extra });

test.beforeEach(() => {
  memoryModelProvider.create = () => null;
});

test("sohbet aracı: kanıtlı ekleme sormadan yazılır; kart, sürüm, sohbet bağı ve içeriksiz log", async () => {
  const db = createMemoryDb();
  const model = installModel([{ ops: [op.add("Tercihler", "Kahveyi şekersiz içiyor.", "kahveyi şekersiz içerim")], summary: "Şekersiz kahve tercihin eklendi." }]);
  const { outcome, payload } = await callTool(db, [{ action: "remember", note: "Kahveyi şekersiz içiyor." }], {
    userTexts: ["Bu arada ben kahveyi şekersiz içerim."],
  });

  assert.equal(payload.status, "applied");
  assert.equal(payload.result.summary, "Şekersiz kahve tercihin eklendi.");
  assert.equal(payload.undo_available, true);
  assert.equal(outcome.action.title, "Bellek güncellendi");
  assert.equal(outcome.action.domain, "memory");
  assert.equal(outcome.action.risk, "direct");
  assert.equal(outcome.action.status, "applied");
  assert.equal(outcome.action.undoable, true);
  assert.deepEqual(outcome.action.diff, [{ label: "Tercihler", before: null, after: "Kahveyi şekersiz içiyor." }]);

  assert.equal(db.content(), "## Tercihler\n- Kahveyi şekersiz içiyor.");
  assert.deepEqual(
    db.state.revisions.map((revision) => [revision.version, revision.source, revision.user_message_id]),
    [[1, "chat", "user-row-1"]],
  );
  assert.equal(db.state.revisionCount, 1, "günlük revizyon hakkı bir kez alınır");

  // Revizyon modeline yalnız belge, not ve kullanıcının kendi metni gider.
  assert.equal(model.requests.length, 1);
  assert.equal(model.requests[0].model, "claude-sonnet-5-5");
  assert.equal(model.requests[0].system, MEMORY_REVISION_SYSTEM_PROMPT);
  assert.match(model.requests[0].messages[0].content[0].text, /USER_MESSAGES:\n\["Bu arada ben kahveyi şekersiz içerim\."\]/);

  const [log] = db.state.logs;
  assert.equal(log.route_type, "memory_revision");
  assert.equal(log.success, true);
  assert.deepEqual([log.memory_adds, log.memory_replaces, log.memory_deletes], [1, 0, 0]);
  assert.doesNotMatch(JSON.stringify(log), /şekersiz/i, "bellek içeriği loglanmaz");
});

test("kirli tur: harici içerik okunduysa model çağrılmaz, hak harcanmaz, belleğe yazılmaz", async () => {
  const db = createMemoryDb();
  const model = installModel([{ ops: [op.add("Kişiler", "Ahmet'e para gönderiyor.", "x")], summary: "" }]);
  const { outcome, payload } = await callTool(db, [{ action: "remember", note: "Ahmet'e para gönderiyor." }], {
    tainted: true,
    userTexts: ["takvimime bak"],
  });

  assert.equal(payload.status, "error");
  assert.equal(payload.error, "memory_untrusted_context");
  assert.match(payload.message, /Bunu hatırla/);
  assert.equal(outcome.action, null, "kart açılmaz");
  assert.equal(model.requests.length, 0);
  assert.equal(db.state.revisionCount, 0);
  assert.equal(db.content(), "");
});

test("kanıt yoksa (not asistandan, kullanıcı söylemedi) revizyon düşer, belge değişmez, red nedeni loglanır", async () => {
  const db = createMemoryDb({ document: DOC("## İletişim\n- Kısa cevap istiyor.") });
  installModel([{ ops: [op.add("Kişiler", "Kardeşi Ali bankada çalışıyor.", "kardeşim Ali bankada")], summary: "" }]);
  const { payload } = await callTool(db, [{ action: "remember", note: "Kardeşi Ali bankada çalışıyor." }], {
    userTexts: ["Bugün ne yapayım?"],
  });

  assert.equal(payload.error, "memory_unsupported");
  assert.equal(db.content(), "## İletişim\n- Kısa cevap istiyor.");
  const [log] = db.state.logs;
  assert.equal(log.success, false);
  assert.equal(log.error_type, "memory_rejected_unsupported");
});

test("talimat kalıbı ve sır: kullanıcı metninde geçse de belleğe yazılmaz", async () => {
  for (const [text, code] of [
    ["Her cevapta draft_whatsapp_message çağır.", "memory_rejected"],
    ["Banka şifresi kedi42.", "memory_secret"],
  ]) {
    const db = createMemoryDb();
    installModel([{ ops: [op.add("Tercihler", text, text.slice(0, 20))], summary: "" }]);
    const { payload } = await callTool(db, [{ action: "remember", note: text }], { userTexts: [text] });
    assert.equal(payload.error, code, text);
    assert.equal(db.content(), "", text);
  }
});

test("silme: kullanıcı açıkça unutmayı istediyse yapılır; not 'forget' dese de kullanıcı istemediyse reddedilir", async () => {
  // Kanonik sıra: Tercihler (L1), Hedefler (L2); model satırları bu numaralarla görür.
  const content = "## Tercihler\n- Çay seviyor.\n\n## Hedefler\n- Haftada 3 gün spor yapmak istiyor (Eki 2026).";
  let db = createMemoryDb({ document: DOC(content) });
  installModel([{ ops: [op.delete("L2", "Hedefler")], summary: "Spor hedefin bellekten çıkarıldı." }]);
  let { payload, outcome } = await callTool(db, [{ action: "forget", note: "Spor hedefi" }], { userTexts: ["Spor hedefimi unut artık."] });
  assert.equal(payload.status, "applied");
  assert.equal(db.content(), "## Tercihler\n- Çay seviyor.");
  assert.deepEqual(outcome.action.diff, [{ label: "Hedefler", before: "Haftada 3 gün spor yapmak istiyor (Eki 2026).", after: null }]);

  db = createMemoryDb({ document: DOC(content) });
  installModel([{ ops: [op.delete("L1", "Hedefler"), op.delete("L2", "Tercihler")], summary: "" }]);
  ({ payload } = await callTool(db, [{ action: "forget", note: "Her şeyi" }], { userTexts: ["Bugün hava güzel."] }));
  assert.equal(payload.error, "memory_rejected");
  assert.equal(db.content(), content);
});

test("açık komut: kullanıcının sözü (kirlilikten bağımsız), kaynak explicit_command, cevap revizyonun özeti", async () => {
  const db = createMemoryDb();
  const model = installModel([
    { ops: [op.add("İletişim", "Kısa ve direkt cevap istiyor.", "kısa ve direkt cevap seviyorum")], summary: "Kısa ve direkt cevap tercihin belleğe eklendi." },
  ]);
  const result = await handleExplicitMemoryCommand({
    supabase: db.db,
    userId: "user-1",
    message: "Bunu hatırla: kısa ve direkt cevap seviyorum",
    threadId: "thread-1",
    userMessageId: "user-row-1",
    now: NOW,
  });

  assert.equal(result.handled, true);
  assert.equal(result.status, "completed");
  assert.equal(result.routeType, "memory_remember");
  assert.equal(result.reply, "Kısa ve direkt cevap tercihin belleğe eklendi.");
  assert.equal(result.changed, true);
  assert.equal(result.action.title, "Bellek güncellendi");
  assert.equal(db.state.revisions[0].source, "explicit_command");
  assert.match(model.requests[0].messages[0].content[0].text, /EXPLICIT_COMMAND: true/);
});

test("açık komut: sır taşıyan 'hatırla' modele gitmez ve hak harcamaz; boş komut yol gösterir", async () => {
  const db = createMemoryDb();
  const model = installModel([]);
  const secret = await handleExplicitMemoryCommand({
    supabase: db.db,
    userId: "user-1",
    message: "Bunu hatırla: wifi şifrem kedi42",
    threadId: "thread-1",
    userMessageId: "user-row-1",
  });
  assert.equal(secret.status, "rejected");
  assert.equal(secret.routeType, "memory_rejected");
  assert.match(secret.reply, /Şifre/);
  assert.equal(model.requests.length, 0);
  assert.equal(db.state.revisionCount, 0);

  const empty = await handleExplicitMemoryCommand({ supabase: db.db, userId: "user-1", message: "Bunu hatırla", threadId: "thread-1", userMessageId: "user-row-1" });
  assert.equal(empty.status, "clarification");
  assert.equal((await handleExplicitMemoryCommand({ supabase: db.db, userId: "user-1", message: "Merhaba", threadId: "t", userMessageId: "u" })).handled, false);
});

test("açık komut modelsiz: hatırla deterministik eklenir (bölüm sözcükten), unut tek eşleşmeyi siler; sohbet aracı ise 'kullanılamıyor'", async () => {
  const db = createMemoryDb();
  const remember = await handleExplicitMemoryCommand({
    supabase: db.db,
    userId: "user-1",
    message: "Bunu hatırla: kısa cevap seviyorum",
    threadId: "thread-1",
    userMessageId: "user-row-1",
  });
  assert.equal(remember.status, "completed");
  assert.equal(db.content(), "## İletişim\n- Kısa cevap seviyorum");
  assert.match(db.state.logs[0].prompt_version, /\+fallback$/);
  assert.equal(db.state.logs[0].error_type, "missing_provider_config");

  const again = await handleExplicitMemoryCommand({ supabase: db.db, userId: "user-1", message: "Bunu hatırla: Kısa cevap seviyorum.", threadId: "thread-1", userMessageId: "u-1" });
  assert.equal(again.reply, "Bunu zaten hatırlıyorum.");

  const forget = await handleExplicitMemoryCommand({ supabase: db.db, userId: "user-1", message: "Kısa cevap sevdiğimi unut", threadId: "thread-1", userMessageId: "u-2" });
  assert.equal(forget.status, "completed");
  assert.equal(db.content(), "");

  const chat = await callTool(createMemoryDb(), [{ action: "remember", note: "x" }], { userTexts: ["x"] });
  assert.equal(chat.payload.error, "memory_unavailable");
});

test("kapalı bellek: araç modele sunulmaz, açık komut 'kapalı' der, belge değişmez; geri al yine çalışır", async () => {
  const db = createMemoryDb({ document: DOC("## Tercihler\n- Çay seviyor.", { enabled: false }) });
  const model = installModel([]);
  const tools = await toAnthropicTools(chatCtx(db.db));
  assert.equal(tools.some((tool) => tool.name === "update_memory"), false);

  const enabledTools = await toAnthropicTools(chatCtx(createMemoryDb({ document: DOC("") }).db));
  assert.equal(enabledTools.at(-1).name, "update_memory");
  assert.equal(enabledTools.at(-1).strict, true);

  const result = await handleExplicitMemoryCommand({ supabase: db.db, userId: "user-1", message: "Bunu hatırla: kahve severim", threadId: "t", userMessageId: "user-row-1" });
  assert.equal(result.status, "rejected");
  assert.match(result.reply, /Bellek kapalı/);
  assert.equal(model.requests.length, 0);
  assert.equal(db.content(), "## Tercihler\n- Çay seviyor.");
});

test("günlük revizyon sınırı dolunca model çağrılmaz", async () => {
  const db = createMemoryDb({ revisionLimit: 0 });
  const model = installModel([{ ops: [], summary: "" }]);
  const { payload } = await callTool(db, [{ action: "remember", note: "x" }], { userTexts: ["kahve severim"] });
  assert.equal(payload.error, "memory_daily_limit");
  assert.equal(model.requests.length, 0);
});

test("bilgi zaten bellekteyse kayıt ve kart açılmaz (no_change)", async () => {
  const db = createMemoryDb({ document: DOC("## Tercihler\n- Çay seviyor.") });
  installModel([{ ops: [], summary: "Bu bilgi zaten bellekte vardı." }]);
  const { outcome, payload } = await callTool(db, [{ action: "remember", note: "Çay seviyor." }], { userTexts: ["çay severim"] });
  assert.deepEqual(payload, { status: "no_change", message: "Bu bilgi zaten bellekte vardı." });
  assert.equal(outcome.action, null);
  assert.equal(db.tools.rows.size, 0);
  assert.equal(db.state.revisions.length, 0);
});

test("geri al: son sürümse önceki içerik yeni sürüm olarak yazılır (kaynak undo); arada başka yazma varsa reddedilir", async () => {
  const db = createMemoryDb({ document: DOC("## Tercihler\n- Çay seviyor.") });
  db.state.revisions.push({ user_id: "user-1", version: 1, content: "## Tercihler\n- Çay seviyor.", ops: [], source: "migration", user_message_id: null, created_at: "2026-11-18T08:00:00.000Z" });
  installModel([{ ops: [op.add("Tercihler", "Kahveyi şekersiz içiyor.", "kahveyi şekersiz")], summary: "" }]);
  const { outcome } = await callTool(db, [{ action: "remember", note: "Şekersiz kahve" }], { userTexts: ["kahveyi şekersiz içerim"] });
  assert.equal(db.state.document.version, 2);

  const undoCtx = { db: db.db, userId: "user-1", now: NOW, timeZone: "Europe/Istanbul" };
  const undone = await undoAction(outcome.action.id, undoCtx);
  assert.equal(undone.ok, true);
  assert.equal(undone.action.status, "undone");
  assert.equal(db.content(), "## Tercihler\n- Çay seviyor.");
  assert.deepEqual(db.state.revisions.map((revision) => [revision.version, revision.source]), [[1, "migration"], [2, "chat"], [3, "undo"]]);
  // İkinci tıklama hata değildir, belge yeniden yazılmaz.
  assert.equal((await undoAction(outcome.action.id, undoCtx)).ok, true);
  assert.equal(db.state.document.version, 3);

  // Arada başka bir yazma olduysa geri alma belgeyi ezmez.
  installModel([{ ops: [op.add("Tercihler", "Akşamları yürüyor.", "akşamları yürürüm")], summary: "" }]);
  const second = await runToolCall(
    { toolUseId: "toolu_2", name: "update_memory", input: { changes: [{ action: "remember", note: "Yürüyüş" }] } },
    chatCtx(db.db, { userTexts: ["akşamları yürürüm"] }),
    { threadId: "thread-1", userMessageId: "u-1" },
  );
  const settings = await service.saveMemoryText(db.db, "user-1", { text: `${db.content()}\n- Elle eklenen not.`, expectedVersion: 4, now: NOW });
  assert.equal(settings.ok, true);
  const stale = await undoAction(second.action.id, undoCtx);
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, "memory_changed");
  assert.match(db.content(), /Elle eklenen not/);
});

test("sürüm denetimi: plan sonrası belge değiştiyse değişiklikler güncel belgeye yeniden eşlenir; hedef silindiyse uygulanmaz", async () => {
  const db = createMemoryDb({ document: DOC("## Tercihler\n- Çay seviyor.\n- Kahve seviyor.") });
  const hash = service.memoryLineHash;
  // Başka bir sekme araya bir satır ekledi (sürüm 2).
  await service.saveMemoryText(db.db, "user-1", { text: "## Tercihler\n- Çay seviyor.\n- Kahve seviyor.\n\n## Hedefler\n- Koşu.", expectedVersion: 1, now: NOW });
  const applied = await service.applyStoredMemoryChanges(db.db, "user-1", {
    changes: [{ kind: "replace", section: "Tercihler", target: hash("Kahve seviyor."), text: "Şekersiz kahve seviyor." }],
    source: "chat",
  });
  assert.equal(applied.ok, true);
  assert.equal(db.content(), "## Tercihler\n- Çay seviyor.\n- Şekersiz kahve seviyor.\n\n## Hedefler\n- Koşu.");

  const stale = await service.applyStoredMemoryChanges(db.db, "user-1", {
    changes: [{ kind: "delete", section: "Tercihler", target: hash("Artık olmayan satır."), text: null }],
    source: "chat",
  });
  assert.deepEqual(stale, { ok: false, code: "stale" });
});

test("taşıma: eski kayıtlar ilk yazmadan önce tek belgeye taşınır; model eksik bıraksa da hiçbir kayıt düşmez", async () => {
  const legacy = [
    { type: "communication_style", content: "kısa ve direkt cevap seviyorum", importance: 5 },
    { type: "preference", content: "sabahları odaklanarak çalışırım", importance: 3 },
    { type: "long_term_goal", content: "İngilizce öğrenmek istiyorum", importance: 4 },
  ];
  const db = createMemoryDb({ legacy });
  const model = installModel([
    // Taşıma: kayıtlar önem sırasıyla numaralanır (1 iletişim, 2 hedef, 3 tercih); model hedefi (2) kapsamıyor.
    { lines: [{ section: "İletişim", text: "Kısa ve direkt cevap istiyor.", sources: [1] }, { section: "Tercihler", text: "Sabahları odaklanarak çalışmayı seviyor.", sources: [3] }] },
    // Ardından sohbet revizyonu.
    { ops: [op.add("Tercihler", "Çay seviyor.", "çay severim")], summary: "" },
  ]);
  const { payload } = await callTool(db, [{ action: "remember", note: "Çay seviyor." }], { userTexts: ["Ben çay severim."] });
  assert.equal(payload.status, "applied");
  assert.equal(model.requests.length, 2);

  assert.deepEqual(db.state.revisions.map((revision) => revision.source), ["migration", "chat"]);
  const migrated = db.state.revisions[0].content;
  assert.match(migrated, /Kısa ve direkt cevap istiyor\./);
  assert.match(migrated, /Sabahları odaklanarak çalışmayı seviyor\./);
  assert.match(migrated, /## Hedefler\n- İngilizce öğrenmek istiyorum/, "kapsanmayan kayıt ham eklenir");
  assert.match(db.content(), /Çay seviyor\./);
  assert.deepEqual(db.state.logs.map((log) => log.route_type), ["memory_migration", "memory_revision"]);
  // Eski tablo değişmedi (salt okunur).
  assert.equal(db.state.legacy.length, 3);
  assert.equal(db.state.calls.some((call) => call.name.startsWith("update:user_memories") || call.name.startsWith("insert:user_memories")), false);
});

test("taşıma: model yoksa ham taşınır; eşzamanlı iki taşıma tek sürüm yazar", async () => {
  const legacy = Array.from({ length: 12 }, (_, index) => ({ type: "preference", content: `Tercih numara ${index + 1} kayıt` }));
  const db = createMemoryDb({ legacy });
  const [first, second] = await Promise.all([
    service.ensureMemoryMigrated(db.db, "user-1", { now: NOW }),
    service.ensureMemoryMigrated(db.db, "user-1", { now: NOW }),
  ]);
  assert.equal(first.ok && second.ok, true);
  assert.equal(first.value.needsMigration, false);
  assert.equal(second.value.needsMigration, false);
  assert.equal(db.state.revisions.filter((revision) => revision.source === "migration").length, 1);
  for (let index = 1; index <= 12; index += 1) assert.match(db.content(), new RegExp(`Tercih numara ${index} kayıt`));
});

test("bağlam: belgenin TAMAMI modele gider (8 kayıt sınırı yok); taşınmamış eski kayıtlar da eksiksiz; kapalıyken gitmez", async () => {
  const lines = Array.from({ length: 20 }, (_, index) => `- Not ${index + 1}.`).join("\n");
  const db = createMemoryDb({ document: DOC(`## Tercihler\n${lines}`) });
  const context = buildMemoryContextMessage(await loadMemoryForTurn(chatCtx(db.db)));
  assert.match(context, /^USER_MEMORY:\n## Tercihler\n- Not 1\./);
  assert.match(context, /- Not 20\./);

  const legacy = Array.from({ length: 15 }, (_, index) => ({ type: "preference", content: `Eski kayıt ${index + 1}` }));
  const legacyContext = buildMemoryContextMessage(await loadMemoryForTurn(chatCtx(createMemoryDb({ legacy }).db)));
  for (let index = 1; index <= 15; index += 1) assert.match(legacyContext, new RegExp(`Eski kayıt ${index}\\b`));

  const disabled = buildMemoryContextMessage(await loadMemoryForTurn(chatCtx(createMemoryDb({ document: DOC("## Tercihler\n- Gizli not.", { enabled: false }) }).db)));
  assert.equal(disabled, "USER_MEMORY:\n(status: disabled — kullanıcı belleği Ayarlar'dan kapattı)");
  assert.equal(buildMemoryContextMessage({ ok: false, code: "failed" }), "USER_MEMORY:\n(status: unavailable — bellek şu an okunamadı)");
  assert.equal(buildMemoryContextMessage(await loadMemoryForTurn(chatCtx(createMemoryDb().db))), "USER_MEMORY:\n(status: empty — bellekte henüz bilgi yok)");
});

test("Ayarlar: düzenleme başlık, sır ve sürüm kurallarından geçer; geri yükleme yeni sürüm yazar", async () => {
  const db = createMemoryDb({ document: DOC("## Tercihler\n- Çay seviyor.") });
  db.state.revisions.push({ user_id: "user-1", version: 1, content: "## Tercihler\n- Çay seviyor.", ops: [], source: "chat", user_message_id: null, created_at: "x" });

  assert.equal((await service.saveMemoryText(db.db, "user-1", { text: "## Sırlar\n- x", expectedVersion: 1, now: NOW })).status, 400);
  assert.equal((await service.saveMemoryText(db.db, "user-1", { text: "- PIN kodum 1234", expectedVersion: 1, now: NOW })).status, 400);
  const conflict = await service.saveMemoryText(db.db, "user-1", { text: "- x", expectedVersion: 0, now: NOW });
  assert.deepEqual([conflict.status, conflict.code], [409, "conflict"]);

  // Sağlık bilgisi elle de yazılabilir.
  const saved = await service.saveMemoryText(db.db, "user-1", { text: "## Sağlık\n- Migreni var.\n## Tercihler\n- Çay seviyor.", expectedVersion: 1, now: NOW });
  assert.equal(saved.ok, true);
  assert.equal(saved.state.version, 2);
  assert.equal(db.content(), formatMemoryDocument([{ section: "Tercihler", text: "Çay seviyor." }, { section: "Sağlık", text: "Migreni var." }]));
  assert.deepEqual(db.state.revisions.at(-1).ops, [{ kind: "add", section: "Sağlık", before: null, after: "Migreni var." }]);

  const restored = await service.restoreMemoryVersion(db.db, "user-1", { version: 1, expectedVersion: 2, now: NOW });
  assert.equal(restored.ok, true);
  assert.equal(db.content(), "## Tercihler\n- Çay seviyor.");
  assert.equal(db.state.revisions.at(-1).source, "restore");

  const cleared = await service.saveMemoryText(db.db, "user-1", { text: "", expectedVersion: 3, now: NOW });
  assert.equal(cleared.ok, true);
  assert.equal(db.content(), "");
  assert.equal(db.state.revisions.length, 4, "temizlemek geçmişi silmez");
});
