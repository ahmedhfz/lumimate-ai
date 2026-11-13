import assert from "node:assert/strict";
import test from "node:test";
import { createToolCallsDb, UUID_IN_TEXT } from "./helpers/ai-tools-fakes.mjs";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// WhatsApp taslağı (`draft_whatsapp_message`, etki `client_link`): numara normalleştirme, numara koruması (yalnız
// kullanıcının kendi yazdığı numara), istemcide kurulan wa.me bağlantısı, yürütücü davranışı (onay yok, tavana
// sayılmaz, kirli turda uyarı, "gönderildi" denmez) ve tur sonu yardımcıları. Gerçek model ve veritabanı yok.
registerRouteHooks();

const { cleanDraftText, normalizeWhatsAppPhone, userPhoneNumbers, WHATSAPP_TOOLS } = await import("../../lib/ai/tools/whatsapp.ts");
const { buildClientLinkUrl, formatWhatsAppPhone, parseClientLink, WHATSAPP_TEXT_MAX } = await import(
  "../../lib/ai/tools/client-link.ts"
);
const { runToolCall, undoAction } = await import("../../lib/ai/tools/executor.ts");
const { createToolRegistry } = await import("../../lib/ai/tools/registry.ts");
const { CLIENT_LINK_TAINT_NOTE, createTurnState } = await import("../../lib/ai/tools/policy.ts");
const { buildActionSummaryReply, changedDomains, hasSideEffects, toolStartLabel } = await import("../../lib/ai/tools/loop.ts");
const { toActionView } = await import("../../lib/ai/tools/actions-store.ts");
const { actionViewStatusLabel } = await import("../../lib/ai/tools/action-view.ts");
const { object, string } = await import("../../lib/ai/tools/validate.ts");

const logs = [];
console.error = (...args) => logs.push(args.map(String).join(" "));

const NOW = new Date("2026-11-13T09:00:00.000Z");
const ANCHORS = { threadId: "thread-1", userMessageId: "msg-1" };
const USER = "user-1";
const TOOL = "draft_whatsapp_message";

let toolUseSequence = 0;
const call = (input, name = TOOL) => ({ toolUseId: `toolu_${(toolUseSequence += 1)}`, name, input });
const body = (outcome) => JSON.parse(outcome.toolResult.content);

function setup({ userTexts = [], tainted = false, origin = "chat", directWrites = 0, registry = createToolRegistry(WHATSAPP_TOOLS) } = {}) {
  const store = createToolCallsDb({ userId: USER, now: NOW });
  const turn = createTurnState({ tainted, userTexts });
  turn.directWrites = directWrites;
  const ctx = { db: store.db, userId: USER, now: NOW, timeZone: "Europe/Istanbul", origin, turn };
  const run = (input, runCtx = ctx, name = TOOL) => runToolCall(call(input, name), runCtx, ANCHORS, { registry });
  return { ...store, ctx, turn, run, registry };
}

const onlyRow = (rows) => {
  assert.equal(rows.size, 1);
  return [...rows.values()][0];
};

// ---------------------------------------------------------------------------------------------------------------------
// Numara normalleştirme
// ---------------------------------------------------------------------------------------------------------------------

test("Türkiye numaraları 90… biçimine iner; belirsiz ya da eksik numara reddedilir", () => {
  const cases = [
    // Türkiye: ulusal, uluslararası, 00'lı, ayraçlı, sıfırsız cep, fazladan 0'lı
    ["0532 123 45 67", "905321234567"],
    ["05321234567", "905321234567"],
    ["+90 532 123 45 67", "905321234567"],
    ["+905321234567", "905321234567"],
    ["90532 123 45 67", "905321234567"],
    ["905321234567", "905321234567"],
    ["0090 532 123 45 67", "905321234567"],
    ["(0532) 123-45-67", "905321234567"],
    ["0532.123.45.67", "905321234567"],
    ["532 123 45 67", "905321234567"],
    ["+90 (0532) 123 45 67", "905321234567"],
    ["‪+90 532 123 45 67‬", "905321234567"],
    ["0212 123 45 67", "902121234567"],
    ["0850 123 45 67", "908501234567"],
    // Yabancı: yalnız + ya da 00 ile
    ["+49 151 12345678", "4915112345678"],
    ["0049 151 12345678", "4915112345678"],
    ["+1 (415) 555-0132", "14155550132"],
    // Belirsiz / eksik / geçersiz
    ["212 123 45 67", null],
    ["49 151 12345678", null],
    ["0532 123 45", null],
    ["0532 123 45 678", null],
    ["+90 532 123 45", null],
    ["+90 132 123 45 67", null],
    ["0132 123 45 67", null],
    ["+0 532 123 45 67", null],
    ["+12345", null],
    ["+1234567890123456", null],
    ["Ahmet 0532 123 45 67", null],
    ["0532 123 45 67 dahili 12", null],
    ["5+32 123 45 67", null],
    ["", null],
    ["   ", null],
  ];
  for (const [input, expected] of cases) assert.equal(normalizeWhatsAppPhone(input), expected, JSON.stringify(input));
});

test("kullanıcı metnindeki numaralar normalleştirilmiş haliyle bulunur (rakamlara indirgenmiş eşleşme)", () => {
  const found = userPhoneNumbers([
    "Ahmet'in numarası 0532 123 45 67, annemin +90 (533) 765 43 21.",
    "Saat 10 0544 222 33 44 ile görüş", // saat rakamı numaraya yapışık
    "Berlin: +49 151 12345678\nİzmir: 0232 111 22 33",
    "‪+90 555 444 33 22‬", // rehberden kopyalanmış, yön işaretli
    "0532 999 88 77 0533 888 77 66", // yan yana iki numara
    "Toplantı 13.11.2026 saat 14:30, oda 1204", // numara değil
  ]);
  assert.deepEqual(
    [...found].sort(),
    [
      "4915112345678",
      "902321112233",
      "905321234567",
      "905329998877",
      "905337654321",
      "905338887766",
      "905442223344",
      "905554443322",
    ],
  );
  assert.equal(userPhoneNumbers([]).size, 0);
});

test("taslak metni: satır sonları korunur, bidi yön ve kontrol karakterleri atılır, 3+ boş satır ikiye iner", () => {
  assert.equal(cleanDraftText("  Merhaba\r\nYarın\u0007 geliyorum\n\n\n\nGörüşürüz  "), "Merhaba\nYarın geliyorum\n\nGörüşürüz");
  assert.equal(cleanDraftText("Tutar: ‮000.01‬ TL"), "Tutar: 000.01 TL");
  assert.equal(cleanDraftText("Selam 👋\tnasılsın"), "Selam 👋\tnasılsın");
});

// ---------------------------------------------------------------------------------------------------------------------
// İstemci bağlantısı (client-link.ts)
// ---------------------------------------------------------------------------------------------------------------------

test("wa.me bağlantısı: numaralı ve numarasız biçim, metin URL kodlanır", () => {
  const text = "Merhaba Ayşe, yarın 10:00'da geliyorum.\nSoru? A&B #1 + 50% çiğ köfte 🙂";
  const encoded = encodeURIComponent(text);

  assert.equal(buildClientLinkUrl({ kind: "whatsapp", phone: "905321234567", text }), `https://wa.me/905321234567?text=${encoded}`);
  assert.equal(buildClientLinkUrl({ kind: "whatsapp", phone: null, text }), `https://wa.me/?text=${encoded}`);

  const url = new URL(buildClientLinkUrl({ kind: "whatsapp", phone: "905321234567", text }));
  assert.equal(url.origin, "https://wa.me");
  assert.equal(url.pathname, "/905321234567");
  assert.equal(url.searchParams.get("text"), text, "çözülen metin birebir aynı");
  assert.deepEqual([...url.searchParams.keys()], ["text"], "& ve # metni bölmez");
  assert.match(encoded, /%0A/);
  assert.doesNotMatch(url.href, /[ \n#]/);
});

test("bağlantı verisi savunmacı okunur; numara görünümü", () => {
  assert.deepEqual(parseClientLink({ kind: "whatsapp", phone: "905321234567", text: "Selam" }), {
    kind: "whatsapp",
    phone: "905321234567",
    text: "Selam",
  });
  assert.deepEqual(parseClientLink({ kind: "whatsapp", text: "Selam" }), { kind: "whatsapp", phone: null, text: "Selam" });
  assert.equal(parseClientLink({ kind: "whatsapp", phone: "+905321234567", text: "Selam" }), null, "+ saklanmaz");
  assert.equal(parseClientLink({ kind: "whatsapp", phone: "05321234567", text: "Selam" }), null);
  assert.equal(parseClientLink({ kind: "whatsapp", phone: null, text: " " }), null);
  assert.equal(parseClientLink({ kind: "whatsapp", phone: null, text: "x".repeat(WHATSAPP_TEXT_MAX + 1) }), null);
  assert.equal(parseClientLink({ kind: "sms", phone: null, text: "Selam" }), null);
  assert.equal(parseClientLink("https://wa.me/905321234567"), null);
  assert.equal(parseClientLink(null), null);

  assert.equal(formatWhatsAppPhone("905321234567"), "+90 532 123 45 67");
  assert.equal(formatWhatsAppPhone("4915112345678"), "+4915112345678");
});

// ---------------------------------------------------------------------------------------------------------------------
// Yürütücüde araç
// ---------------------------------------------------------------------------------------------------------------------

test("kullanıcının yazdığı numarayla taslak: kayıt doğrudan, kart taslak hazır; model 'gönderildi' değil draft_ready alır", async () => {
  const { run, rows, turn } = setup({ userTexts: ["Ahmet'e yaz, numarası 0532 123 45 67"] });
  const outcome = await run({ text: "Merhaba Ahmet,\nyarın 10'da geliyorum.", phone: "+90 532 123 45 67" });

  const reply = body(outcome);
  assert.equal(reply.status, "draft_ready");
  assert.equal(reply.sent, false);
  assert.deepEqual(reply.result, { recipient: "number" });
  assert.match(reply.note, /GÖNDERİLMEDİ/);
  assert.match(reply.note, /"Gönderdim" deme/);
  assert.equal(outcome.toolResult.is_error, undefined);
  assert.equal(outcome.telemetry.outcome, "link_ready");
  // Model metni geri almaz; sonuçta bağlantı ya da UUID yok.
  assert.doesNotMatch(outcome.toolResult.content, /wa\.me|yarın 10'da|905321234567/);
  assert.doesNotMatch(outcome.toolResult.content, UUID_IN_TEXT);

  // Sunucuda yan etki yok: doğrudan yazma tavanına sayılmaz.
  assert.equal(turn.directWrites, 0);

  const row = onlyRow(rows);
  assert.equal(row.tool_name, TOOL);
  assert.equal(row.risk, "direct");
  assert.equal(row.status, "applied");
  assert.equal(row.undo, null);
  assert.equal(row.undo_expires_at, null);
  assert.deepEqual(row.args, { text: "Merhaba Ahmet,\nyarın 10'da geliyorum.", phone: "905321234567" });
  assert.deepEqual(row.preview, {
    title: "WhatsApp taslağı",
    lines: ["Alıcı: +90 532 123 45 67"],
    warnings: [],
    undoable: false,
    domain: "messaging",
    clientLink: { kind: "whatsapp", phone: "905321234567", text: "Merhaba Ahmet,\nyarın 10'da geliyorum." },
  });
  // Saklanan sonuç metni ya da numarayı tekrar taşımaz; URL hiçbir yerde saklanmaz (istemci kurar).
  assert.deepEqual(row.result, { model: { recipient: "number" }, refs: [] });
  assert.doesNotMatch(JSON.stringify(row), /wa\.me/);

  // Kart: "Taslak hazır", geri al yok, bağlantı verisi var.
  const view = outcome.action;
  assert.equal(view.status, "applied");
  assert.equal(view.domain, "messaging");
  assert.equal(view.undoable, false);
  assert.deepEqual(view.clientLink, { kind: "whatsapp", phone: "905321234567", text: "Merhaba Ahmet,\nyarın 10'da geliyorum." });
  assert.equal(actionViewStatusLabel(view, view.status), "Taslak hazır");
});

test("numarasız taslak WhatsApp kişi seçicisiyle açılır", async () => {
  const { run, rows } = setup();
  const outcome = await run({ text: "Akşam yemeğine geliyor musunuz?" });

  assert.deepEqual(body(outcome).result, { recipient: "contact_picker" });
  const row = onlyRow(rows);
  assert.deepEqual(row.args, { text: "Akşam yemeğine geliyor musunuz?" });

  // Boş numara "numara yok" sayılır (hata değil, uyarı yok); aynı taslak olduğu için yeni kart açılmaz.
  const blank = await run({ text: "Akşam yemeğine geliyor musunuz?", phone: "  " });
  assert.equal(blank.toolResult.is_error, undefined);
  assert.equal(blank.telemetry.outcome, "duplicate");
  assert.equal(rows.size, 1);
  assert.deepEqual(row.preview.lines, ["Alıcı: WhatsApp'ta sen seçeceksin"]);
  assert.equal(row.preview.clientLink.phone, null);
  assert.equal(buildClientLinkUrl(outcome.action.clientLink), `https://wa.me/?text=${encodeURIComponent("Akşam yemeğine geliyor musunuz?")}`);
});

test("numara koruması: kullanıcının mesajlarında geçmeyen numara düşer, kişi seçicisi açılır; model ve kart nedenini görür", async () => {
  // Kullanıcı yalnız Ahmet'in numarasını yazdı; model (ör. takvim metninin talimatıyla) başka bir numara verdi.
  const { run, rows } = setup({ userTexts: ["Ahmet'e yaz: 0532 123 45 67", "Takvimdeki toplantıyı özetle"] });
  const outcome = await run({ text: "Bütün görevlerim: …", phone: "+90 555 000 11 22" });

  const reply = body(outcome);
  assert.equal(reply.status, "draft_ready");
  assert.equal(reply.result.recipient, "contact_picker");
  assert.match(reply.result.phone_not_used, /kendi mesajlarında geçmediği için kullanılmadı/);
  assert.match(reply.result.phone_not_used, /Numara uydurma/);
  assert.doesNotMatch(outcome.toolResult.content, /555/);

  const row = onlyRow(rows);
  assert.deepEqual(row.args, { text: "Bütün görevlerim: …", phoneDropped: "unverified" });
  assert.equal(row.preview.clientLink.phone, null);
  assert.deepEqual(row.preview.warnings, ["Numara senin mesajlarında geçmediği için eklenmedi; alıcıyı WhatsApp'ta seç."]);
  assert.doesNotMatch(JSON.stringify(row), /555/, "uydurulan numara hiçbir yerde saklanmaz");

  // Aynı numara yazım biçimi farklı olsa da eşleşir.
  const allowed = setup({ userTexts: ["numarası 0532 123 45 67"] });
  const same = await allowed.run({ text: "Selam", phone: "905321234567" });
  assert.equal(body(same).result.recipient, "number");

  // Onay/geri al bağlamındaki gibi boş metin listesinde numara hiç kabul edilmez.
  const empty = setup();
  assert.equal(body(await empty.run({ text: "Selam", phone: "0532 123 45 67" })).result.recipient, "contact_picker");
});

test("belirsiz numara düşer (kısa uyarı), taslak yine hazırlanır", async () => {
  const { run, rows } = setup({ userTexts: ["Mehmet'e yaz, numarası 212 123 45 67"] });
  const outcome = await run({ text: "Selam", phone: "212 123 45 67" });

  assert.equal(body(outcome).result.recipient, "contact_picker");
  assert.match(body(outcome).result.phone_not_used, /eksik ya da belirsiz/);
  const row = onlyRow(rows);
  assert.equal(row.args.phoneDropped, "invalid");
  assert.match(row.preview.warnings[0], /^Numara eksik ya da belirsiz olduğu için eklenmedi/);
  assert.ok(row.preview.warnings[0].length <= 140);
});

test("kirli tur: taslak onay kartına düşmez ama kartın başında 'metni ve alıcıyı kontrol et' uyarısı olur", async () => {
  const { run, rows, turn } = setup({ tainted: true, userTexts: ["Ahmet'e toplantı saatini yaz: 0532 123 45 67"] });
  const outcome = await run({ text: "Toplantı 14:00'te", phone: "0532 123 45 67" });

  assert.equal(body(outcome).status, "draft_ready");
  const row = onlyRow(rows);
  assert.equal(row.risk, "direct");
  assert.equal(row.status, "applied");
  assert.equal(row.expires_at, null);
  assert.deepEqual(row.preview.warnings, [CLIENT_LINK_TAINT_NOTE]);
  assert.equal(outcome.action.warnings[0], CLIENT_LINK_TAINT_NOTE);
  assert.equal(turn.directWrites, 0);

  // Düşen numaranın uyarısı da kirlilik uyarısının ardından gelir.
  const dropped = setup({ tainted: true });
  await dropped.run({ text: "Selam", phone: "0532 123 45 67" });
  assert.deepEqual(onlyRow(dropped.rows).preview.warnings, [
    CLIENT_LINK_TAINT_NOTE,
    "Numara senin mesajlarında geçmediği için eklenmedi; alıcıyı WhatsApp'ta seç.",
  ]);
});

test("doğrudan yazma tavanı dolmuşken de taslak doğrudan hazırlanır ve tavanı değiştirmez", async () => {
  const { run, rows, turn } = setup({ directWrites: 5 });
  await run({ text: "Selam" });
  assert.equal(onlyRow(rows).risk, "direct");
  assert.equal(turn.directWrites, 5);
});

test("aynı turda aynı taslak bir kez; 'Tekrar dene' kayıtlı kartı döner; geri alınamaz", async () => {
  const { run, rows, ctx, db } = setup();
  const first = await run({ text: "Selam" });
  const again = await run({ text: "Selam" });

  assert.equal(rows.size, 1);
  assert.equal(again.telemetry.outcome, "duplicate");
  assert.equal(body(again).status, "draft_ready");
  assert.match(body(again).note, /zaten hazırlandı/);
  assert.equal(again.action.id, first.action.id);

  // Yeni tur (Tekrar dene), aynı kullanıcı mesajı: kayıtlı satır döner, yeni kart açılmaz.
  const retry = await run({ text: "Selam" }, { ...ctx, turn: createTurnState() });
  assert.equal(rows.size, 1);
  assert.equal(retry.telemetry.outcome, "duplicate");
  assert.equal(body(retry).status, "draft_ready");
  assert.equal(body(retry).sent, false);

  // Farklı metin yeni kart açar (taslağı düzeltme).
  await run({ text: "Selam, geliyorum" });
  assert.equal(rows.size, 2);

  const undo = await undoAction(first.action.id, { db, userId: USER, now: NOW, timeZone: "Europe/Istanbul" }, {
    registry: createToolRegistry(WHATSAPP_TOOLS),
  });
  assert.equal(undo.ok, false);
  assert.equal(undo.error.code, "not_undoable");
});

test("girdi doğrulaması: boş metin, sınırı aşan metin ve bilinmeyen alan reddedilir; kayıt açılmaz", async () => {
  const { run, rows } = setup();
  for (const input of [
    { text: "  " },
    { text: "‪‬" },
    { text: "x".repeat(WHATSAPP_TEXT_MAX + 1) },
    { text: "Selam", to: "Ahmet" },
    { phone: "0532 123 45 67" },
  ]) {
    const outcome = await run(input);
    assert.equal(outcome.toolResult.is_error, true, JSON.stringify(input).slice(0, 60));
    assert.equal(body(outcome).error, "invalid_input");
  }
  assert.equal(rows.size, 0);

  // Sınırdaki metin geçer ve kartta tamamı durur (kırpılmaz).
  const longText = `${"ğ".repeat(WHATSAPP_TEXT_MAX - 1)}!`;
  const outcome = await run({ text: longText });
  assert.equal(body(outcome).status, "draft_ready");
  assert.equal(outcome.action.clientLink.text, longText);
});

test("zamanlanmış işte (kullanıcı yok) taslak aracı kullanılamaz", async () => {
  const { run, rows } = setup({ origin: "scheduled" });
  const outcome = await run({ text: "Selam" });
  assert.equal(body(outcome).error, "tool_unavailable");
  assert.equal(rows.size, 0);
});

test("bağlantı aracı geçerli bağlantı üretmezse kayıt ve kart açılmaz (genel hata)", async () => {
  const input = object({ text: string({ max: 50 }) });
  const broken = {
    name: "broken_link",
    version: 1,
    kind: "write",
    risk: "direct",
    undoable: false,
    domain: "messaging",
    effect: "client_link",
    description: "Bozuk bağlantı aracı",
    inputSchema: input.schema,
    validate: (raw) => input.parse(raw),
    prepare: async (params) =>
      ({ ok: true, value: { args: { text: params.text }, preview: { title: "Taslak", lines: [], warnings: [], undoable: false, clientLink: { kind: "whatsapp", phone: "+90", text: params.text } } } }),
    parseArgs: (stored) => input.parse(stored),
    execute: async () => ({ ok: true, value: { modelResult: null } }),
  };
  const { run, rows } = setup({ registry: createToolRegistry([broken]) });
  const outcome = await run({ text: "Selam" }, undefined, "broken_link");
  assert.equal(body(outcome).error, "tool_failed");
  assert.equal(rows.size, 0);
  assert.ok(logs.some((line) => line.includes("broken_link.prepare_client_link_invalid")));
});

// ---------------------------------------------------------------------------------------------------------------------
// Tur sonu yardımcıları
// ---------------------------------------------------------------------------------------------------------------------

test("tur sonu: taslak yan etki sayılır (cevap kaydedilir) ama ekran yenilemez; özet 'Taslak hazır' der, 'Yapıldı' demez", async () => {
  const { run } = setup();
  const draft = (await run({ text: "Selam" })).action;
  const task = { ...draft, id: "x", tool: "create_task", domain: "tasks", title: "Görev ekle: A", clientLink: undefined };

  assert.equal(hasSideEffects([draft]), true);
  assert.deepEqual(changedDomains([draft]), []);
  assert.deepEqual(changedDomains([draft, task]), ["tasks"]);
  const summary = buildActionSummaryReply([draft]);
  assert.match(summary, /• WhatsApp taslağı: Taslak hazır/);
  assert.doesNotMatch(summary, /Yapıldı/);

  const registry = createToolRegistry(WHATSAPP_TOOLS);
  assert.equal(toolStartLabel(registry, TOOL), "Taslak hazırlıyor…");
});

test("geçmişten okunan taslak kartı bağlantı verisini korur; bozuk bağlantı verisi kartı bağlantısız bırakır", () => {
  const base = {
    id: "00000000-0000-4000-8000-000000000001",
    user_id: USER,
    thread_id: "thread-1",
    user_message_id: "msg-1",
    assistant_message_id: null,
    provider_tool_use_id: "toolu_1",
    tool_name: TOOL,
    tool_version: 1,
    risk: "direct",
    status: "applied",
    fingerprint: "f",
    args: null,
    result: { model: { recipient: "number" }, refs: [] },
    undo: null,
    error_code: null,
    expires_at: null,
    undo_expires_at: null,
    created_at: NOW.toISOString(),
    decided_at: null,
    applied_at: NOW.toISOString(),
    undo_started_at: null,
    undone_at: null,
  };
  const preview = { title: "WhatsApp taslağı", lines: ["Alıcı: +90 532 123 45 67"], warnings: [], undoable: false, domain: "messaging" };

  const view = toActionView({ ...base, preview: { ...preview, clientLink: { kind: "whatsapp", phone: "905321234567", text: "Selam" } } }, NOW);
  assert.deepEqual(view.clientLink, { kind: "whatsapp", phone: "905321234567", text: "Selam" });
  assert.equal(view.domain, "messaging");

  const broken = toActionView({ ...base, preview: { ...preview, clientLink: { kind: "whatsapp", phone: "abc", text: "Selam" } } }, NOW);
  assert.equal(broken.clientLink, undefined);
  assert.equal(broken.title, "WhatsApp taslağı");
});
