import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// action-model.ts "@/..." yollarıyla içe aktarır; çözümleme kancaları gerekir.
registerRouteHooks();

const {
  actionBrand,
  actionCardModel,
  actionsSummary,
  appliedDomains,
  cachePrefixesForDomains,
  displayActionStatus,
  domainsAfterOp,
  eventsForDomains,
  groupActionRuns,
  mergeDomains,
  nextActionChangeAt,
  parseActionView,
  parseActionViews,
  parseChangedDomains,
  parseToolLabel,
  readActionOpResponse,
  replyAnnouncement,
  shouldAnnounceTool,
  upsertActions,
  withMessageActions,
  withUpdatedAction,
  TOOL_ANNOUNCE_GAP_MS,
} = await import("../../components/assistant/action-model.ts");
const { CALENDAR_CHANGED_EVENT, NUTRITION_CHANGED_EVENT, PROFILE_CHANGED_EVENT } = await import("../../lib/events.ts");
const { getActionControls } = await import("../../lib/ai/tools/action-view.ts");

// Asistan eylem kartlarının saf modeli: kart durumu → görünen metin/düğmeler, süre dolması, tekilleştirme, uç nokta
// cevabı ve değişen veriye göre gönderilen olaylar.

const NOW = new Date("2026-11-11T10:00:00.000Z");
const LATER = (ms) => new Date(NOW.getTime() + ms);
const MINUTE = 60_000;

function view(overrides = {}) {
  return {
    id: "a1",
    tool: "create_task",
    domain: "tasks",
    risk: "direct",
    status: "applied",
    title: "Görev ekle: Raporu bitir",
    lines: ["Yarın 10:00", "Öncelik: yüksek"],
    warnings: [],
    undoable: true,
    undoExpiresAt: "2026-11-12T10:00:00.000Z",
    ...overrides,
  };
}

function pendingView(overrides = {}) {
  return view({
    id: "p1",
    tool: "move_calendar_event",
    domain: "calendar",
    risk: "approval",
    status: "pending",
    title: "Etkinliği taşı: Ekip toplantısı",
    lines: ["Perşembe"],
    diff: [{ label: "Saat", before: "14:00", after: "15:00" }],
    warnings: ["3 katılımcının takviminde de değişir; e-posta gitmez."],
    undoable: false,
    undoExpiresAt: undefined,
    expiresAt: "2026-11-11T10:30:00.000Z",
    ...overrides,
  });
}

const buttonsOf = (model) => model.buttons.map(({ op, label, name, busy, disabled }) => ({ op, label, name, busy, disabled }));

// ---------------------------------------------------------------------------------------------------------------
// Kart durumları

test("Yapıldı: başlık + ayrıntılar, süre içindeyse kartın başlığını taşıyan 'Geri al'", () => {
  const model = actionCardModel(view(), { now: NOW });
  assert.equal(model.kind, "done");
  assert.equal(model.statusLabel, "Yapıldı");
  assert.equal(model.glyph, "check");
  assert.equal(model.tone, "ok");
  assert.deepEqual(model.lines, ["Yarın 10:00", "Öncelik: yüksek"]);
  assert.deepEqual(model.diff, []);
  assert.equal(model.reason, null);
  assert.equal(model.description, "Yapıldı");
  assert.deepEqual(buttonsOf(model), [
    { op: "undo", label: "Geri al", name: "Geri al: Görev ekle: Raporu bitir", busy: false, disabled: false },
  ]);
});

test("Yapıldı: 24 saatlik pencere geçince ya da geri alınamaz eylemde 'Geri al' yok", () => {
  assert.deepEqual(actionCardModel(view(), { now: new Date("2026-11-12T10:00:00.000Z") }).buttons, []);
  assert.deepEqual(actionCardModel(view({ undoable: false }), { now: NOW }).buttons, []);
  // Kart yine Yapıldı'dır (sessizleşmez).
  assert.equal(actionCardModel(view({ undoable: false }), { now: NOW }).kind, "done");
});

test("Onay bekliyor: ayrıntılar, önce → sonra, uyarılar; 'Onayla' ve 'Vazgeç'", () => {
  const model = actionCardModel(pendingView(), { now: NOW });
  assert.equal(model.kind, "pending");
  assert.equal(model.statusLabel, "Onay bekliyor");
  assert.equal(model.glyph, "clock");
  assert.equal(model.tone, "pri");
  assert.deepEqual(model.lines, ["Perşembe"]);
  assert.deepEqual(model.diff, [{ label: "Saat", before: "14:00", after: "15:00" }]);
  assert.deepEqual(model.warnings, ["3 katılımcının takviminde de değişir; e-posta gitmez."]);
  assert.deepEqual(buttonsOf(model), [
    { op: "approve", label: "Onayla", name: "Onayla: Etkinliği taşı: Ekip toplantısı", busy: false, disabled: false },
    { op: "reject", label: "Vazgeç", name: "Vazgeç: Etkinliği taşı: Ekip toplantısı", busy: false, disabled: false },
  ]);
});

test("Onay bekliyor: 30 dk geçince istemci saatiyle 'Süresi doldu' sessiz hali (düğme yok)", () => {
  const card = pendingView();
  assert.equal(displayActionStatus(card, LATER(29 * MINUTE)), "pending");
  const model = actionCardModel(card, { now: LATER(30 * MINUTE) });
  assert.equal(model.status, "expired");
  assert.equal(model.kind, "quiet");
  assert.equal(model.statusLabel, "Süresi doldu");
  assert.deepEqual(model.buttons, []);
  assert.deepEqual(model.diff, []);
  assert.deepEqual(model.warnings, []);
});

test("Çalışıyor: kartta istek sürerken basılan düğme meşgul, diğeri devre dışı; süre dolsa da düğme yerinde kalır", () => {
  const approving = actionCardModel(pendingView(), { now: NOW, op: "approve" });
  assert.deepEqual(
    approving.buttons.map(({ op, busy, disabled }) => [op, busy, disabled]),
    [
      ["approve", true, false],
      ["reject", false, true],
    ],
  );
  const rejecting = actionCardModel(pendingView(), { now: NOW, op: "reject" });
  assert.deepEqual(rejecting.buttons.map(({ op, busy, disabled }) => [op, busy, disabled]), [
    ["approve", false, true],
    ["reject", true, false],
  ]);
  // İstek sürerken onay süresi doldu: cevap gelene kadar düğmeler kaybolmaz (odak düşmesin).
  assert.equal(actionCardModel(pendingView(), { now: LATER(31 * MINUTE), op: "approve" }).buttons.length, 2);

  const undoing = actionCardModel(view(), { now: NOW, op: "undo" });
  assert.deepEqual(undoing.buttons.map(({ op, busy }) => [op, busy]), [["undo", true]]);
});

test("Çevrimdışı: Onayla / Vazgeç / Geri al kapalı ve kart \"İnternet gerekli\" der; süren isteğin düğmesi yerinde kalır", () => {
  const pending = actionCardModel(pendingView(), { now: NOW, offline: true });
  assert.deepEqual(pending.buttons.map(({ op, busy, disabled }) => [op, busy, disabled]), [
    ["approve", false, true],
    ["reject", false, true],
  ]);
  assert.equal(pending.offline, true);
  assert.match(pending.description, /İnternet gerekli$/);

  const applied = actionCardModel(view(), { now: NOW, offline: true });
  assert.deepEqual(applied.buttons.map(({ op, disabled }) => [op, disabled]), [["undo", true]]);
  assert.equal(applied.offline, true);

  // İstek sürerken bağlantı düştü: basılan düğme meşgul kalır, kart notu göstermez (cevap ya da hata gelecek).
  const approving = actionCardModel(pendingView(), { now: NOW, op: "approve", offline: true });
  assert.deepEqual(approving.buttons.map(({ op, busy, disabled }) => [op, busy, disabled]), [
    ["approve", true, false],
    ["reject", false, true],
  ]);
  assert.equal(approving.offline, false);

  // Düğmesiz kart (vazgeçildi, sunucuda sürüyor) not göstermez; çevrimiçiyken hiçbir şey değişmez.
  assert.equal(actionCardModel(view({ status: "rejected" }), { now: NOW, offline: true }).offline, false);
  const online = actionCardModel(pendingView(), { now: NOW });
  assert.equal(online.offline, false);
  assert.ok(online.buttons.every((button) => !button.disabled));
  assert.doesNotMatch(online.description, /İnternet/);
});

test("Sunucuda iş sürüyor (running / undoing): düğme yok, dönen gösterge", () => {
  for (const [status, label] of [
    ["running", "Uygulanıyor"],
    ["undoing", "Geri alınıyor"],
  ]) {
    const model = actionCardModel(view({ status }), { now: NOW });
    assert.equal(model.kind, "working");
    assert.equal(model.glyph, "spinner");
    assert.equal(model.statusLabel, label);
    assert.deepEqual(model.buttons, []);
    assert.deepEqual(model.lines, []);
  }
});

test("Vazgeçildi / Geri alındı / Süresi doldu: sessiz tek satır, düğme ve ayrıntı yok", () => {
  for (const [status, label, glyph] of [
    ["rejected", "Vazgeçildi", "close"],
    ["undone", "Geri alındı", "undo"],
    ["expired", "Süresi doldu", "clock"],
  ]) {
    const model = actionCardModel(view({ status }), { now: NOW, note: "eski not" });
    assert.equal(model.kind, "quiet", status);
    assert.equal(model.statusLabel, label);
    assert.equal(model.glyph, glyph);
    assert.equal(model.tone, "muted");
    assert.deepEqual(model.buttons, []);
    assert.deepEqual(model.lines, []);
    assert.equal(model.reason, null, "sessiz kartta eski not gösterilmez");
  }
});

test("Başarısız: kısa neden koddan; yeniden onaylama yok", () => {
  const failed = actionCardModel(pendingView({ status: "failed", errorCode: "not_found" }), { now: NOW });
  assert.equal(failed.kind, "failed");
  assert.equal(failed.reason, "Yapılamadı · Kayıt bulunamadı; silinmiş olabilir.");
  assert.equal(failed.description, "Yapılamadı · Kayıt bulunamadı; silinmiş olabilir.");
  assert.deepEqual(failed.buttons, []);
  assert.equal(failed.glyph, "alert");
  // Bilinmeyen kod: ham metin değil genel metin.
  assert.equal(actionCardModel(view({ status: "failed", errorCode: "pg_42P01" }), { now: NOW }).reason, "Yapılamadı · İşlem tamamlanamadı.");
});

test("Geri alma başarısız: değişiklik yerinde (Yapıldı görünümü), neden ve süre içindeyse yeniden 'Geri al'", () => {
  const model = actionCardModel(view({ status: "undo_failed", errorCode: "stale_record" }), { now: NOW });
  assert.equal(model.kind, "done");
  assert.equal(model.glyph, "check");
  assert.equal(model.reason, "Geri alınamadı · Kayıt bu arada değiştiği için dokunulmadı; güncel hâline bak.");
  assert.deepEqual(model.buttons.map((button) => button.op), ["undo"]);
});

test("Geri alma yarıda kaldı (takılı 'undoing'): neden gösterilir, 'Geri al' yeniden sunulmaz", () => {
  // Sunucu takılı satırı undo_failed + interrupted olarak verir; DB yeniden sahiplenmeye izin vermez.
  const stuck = view({ status: "undo_failed", errorCode: "interrupted" });
  const model = actionCardModel(stuck, { now: NOW });
  assert.equal(model.kind, "done");
  assert.equal(model.reason, "Geri alınamadı · İşlem yarıda kaldı; sonucu kontrol et.");
  assert.deepEqual(model.buttons, [], "undoable gelse bile Geri al yok");
  assert.equal(getActionControls(stuck, NOW).canUndo, false);
  assert.equal(getActionControls(stuck, NOW).final, true);
});

test("Uygulanan sonucun özeti (resultSummary): satırlar liste, uyarılar yapıldı kartında da görünür", () => {
  const summary = view({
    tool: "move_tasks",
    risk: "approval",
    title: "2 görev taşındı: Yarın",
    lines: ["Taşınan: A, B"],
    warnings: ["1 görev taşınamadı: C (bulunamadı)"],
    resultSummary: true,
  });
  const model = actionCardModel(summary, { now: NOW });
  assert.equal(model.kind, "done");
  assert.equal(model.linesAsList, true);
  assert.deepEqual(model.lines, ["Taşınan: A, B"]);
  assert.deepEqual(model.warnings, ["1 görev taşınamadı: C (bulunamadı)"]);

  // Önizleme satırları (özet yok): yapıldı kartında tek satırda birleşir, karar öncesi uyarılar gösterilmez.
  const plain = actionCardModel(view({ warnings: ["Harici bir kaynaktan içerik okunduğu için…"] }), { now: NOW });
  assert.equal(plain.linesAsList, false);
  assert.deepEqual(plain.warnings, []);
  // Onay bekleyen kartta satırlar her zaman liste.
  assert.equal(actionCardModel(pendingView(), { now: NOW }).linesAsList, true);

  assert.equal(parseActionView({ id: "x", title: "T", status: "applied", resultSummary: true }).resultSummary, true);
  assert.equal("resultSummary" in parseActionView({ id: "x", title: "T", status: "applied", resultSummary: "evet" }), false);
});

test("son isteğin notu (durum değişmedi): yapıldı ve onay bekleyen kartta görünür, açıklamaya eklenir", () => {
  const note = "Geri alınamadı · Bağlantı kurulamadı.";
  const model = actionCardModel(view(), { now: NOW, note });
  assert.equal(model.reason, note);
  assert.equal(model.description, `Yapıldı. ${note}`);
  assert.equal(actionCardModel(pendingView(), { now: NOW, note: "Onaylanamadı · Bağlantı kurulamadı." }).reason, "Onaylanamadı · Bağlantı kurulamadı.");
});

test("kartın kendiliğinden değişeceği an: onay süresi ya da geri alma penceresi", () => {
  assert.equal(nextActionChangeAt(pendingView(), NOW), Date.parse("2026-11-11T10:30:00.000Z"));
  assert.equal(nextActionChangeAt(pendingView(), LATER(31 * MINUTE)), null);
  assert.equal(nextActionChangeAt(view(), NOW), Date.parse("2026-11-12T10:00:00.000Z"));
  assert.equal(nextActionChangeAt(view({ undoable: false }), NOW), null);
  assert.equal(nextActionChangeAt(view({ status: "undone" }), NOW), null);
});

// ---------------------------------------------------------------------------------------------------------------
// Ayrıştırma, tekilleştirme, yüzeyler

test("parseActionView: zorunlu alanlar, bilinmeyen alanlar atılır, varsayılanlar", () => {
  assert.equal(parseActionView(null), null);
  assert.equal(parseActionView({ id: "x", title: "T" }), null, "durum yok");
  assert.equal(parseActionView({ id: "x", title: "T", status: "bilinmeyen" }), null);
  assert.equal(parseActionView({ id: "", title: "T", status: "applied" }), null);
  assert.equal(parseActionView({ id: "x", title: "  ", status: "applied" }), null);

  assert.deepEqual(parseActionView({ id: " x ", title: " Su ekle: 250 ml ", status: "applied", rawSecret: "s", lines: ["", 3, "Bugün"] }), {
    id: "x",
    tool: "",
    domain: "tasks",
    risk: "direct",
    status: "applied",
    title: "Su ekle: 250 ml",
    lines: ["Bugün"],
    warnings: [],
    undoable: false,
  });

  const parsed = parseActionView({
    ...pendingView(),
    diff: [{ label: "Saat", before: "14:00", after: "15:00" }, { label: "", before: "a", after: "b" }, { label: "Not", before: null, after: null }],
  });
  assert.deepEqual(parsed.diff, [{ label: "Saat", before: "14:00", after: "15:00" }]);
  assert.equal(parsed.risk, "approval");
  assert.equal(parsed.expiresAt, "2026-11-11T10:30:00.000Z");
});

test("id ile tekilleştirme: son gelen kazanır, sıra ilk gelişe göre; girdi değişmez", () => {
  const first = view({ id: "a", status: "running" });
  const second = view({ id: "b" });
  const list = [first, second];
  const next = upsertActions(list, [view({ id: "a", status: "applied" }), view({ id: "c" })]);
  assert.deepEqual(next.map((item) => [item.id, item.status]), [
    ["a", "applied"],
    ["b", "applied"],
    ["c", "applied"],
  ]);
  assert.equal(list[0].status, "running");

  const parsed = parseActionViews([view({ id: "a", status: "running" }), { bozuk: true }, view({ id: "a", status: "failed" })]);
  assert.deepEqual(parsed.map((item) => [item.id, item.status]), [["a", "failed"]]);
  assert.equal(parseActionViews([]), undefined);
  assert.equal(parseActionViews(undefined), undefined);
});

test("geçmişten gelen kartlar: asistan mesajının actions alanı ayrıştırılır", () => {
  const history = [
    { id: "u1", role: "user", content: "Rapor görevini ekle" },
    { id: "m1", role: "assistant", content: "Ekledim.", actions: [view({ id: "a" }), pendingView({ id: "p" })] },
  ];
  const cards = parseActionViews(history[1].actions);
  assert.deepEqual(cards.map((card) => [card.id, card.status, card.risk]), [
    ["a", "applied", "direct"],
    ["p", "pending", "approval"],
  ]);
});

test("cevaba kart yazma: akışta kart metinden önce gelirse cevap boş metinle açılır; sonra yerinde güncellenir", () => {
  const user = { id: "u1", role: "user", content: "Su ekle" };
  const opened = withMessageActions([user], "assistant-1", [view({ id: "a", status: "running" })], { create: true });
  assert.equal(opened.length, 2);
  assert.deepEqual({ ...opened[1], actions: opened[1].actions.map((card) => card.status) }, {
    id: "assistant-1",
    role: "assistant",
    content: "",
    streaming: true,
    actions: ["running"],
  });

  const updated = withMessageActions(opened, "assistant-1", [view({ id: "a", status: "applied" }), view({ id: "b" })]);
  assert.deepEqual(updated[1].actions.map((card) => [card.id, card.status]), [
    ["a", "applied"],
    ["b", "applied"],
  ]);
  // create olmadan olmayan cevaba yazılmaz (liste aynen döner).
  const items = [user];
  assert.equal(withMessageActions(items, "yok", [view()]), items);
});

test("uç noktadan dönen kart onu taşıyan cevaba yazılır; bilinmeyen kartta liste aynen döner", () => {
  const items = [
    { id: "m1", role: "assistant", content: "Ekledim.", actions: [view({ id: "a" })] },
    { id: "m2", role: "assistant", content: "Onayın lazım.", actions: [pendingView({ id: "p" })] },
  ];
  const next = withUpdatedAction(items, pendingView({ id: "p", status: "applied" }));
  assert.equal(next[1].actions[0].status, "applied");
  assert.equal(next[0], items[0]);
  assert.equal(withUpdatedAction(items, view({ id: "yok" })), items);
});

test("yüzeyler: art arda doğrudan eylemler tek kartta, her onaylı eylem kendi kartında", () => {
  const runs = groupActionRuns([
    view({ id: "a" }),
    view({ id: "b" }),
    pendingView({ id: "p1" }),
    pendingView({ id: "p2", status: "applied" }),
    view({ id: "c" }),
  ]);
  assert.deepEqual(runs.map((run) => [run.risk, run.actions.map((card) => card.id)]), [
    ["direct", ["a", "b"]],
    ["approval", ["p1"]],
    ["approval", ["p2"]],
    ["direct", ["c"]],
  ]);
});

test("araç durum metni: boşsa yok, uzunsa kısaltılır; duyuru seyrek ve değişince", () => {
  assert.equal(parseToolLabel("  Görevlere bakıyor…  "), "Görevlere bakıyor…");
  assert.equal(parseToolLabel(""), null);
  assert.equal(parseToolLabel(42), null);
  assert.equal(parseToolLabel("x".repeat(200)).length, 80);

  assert.equal(shouldAnnounceTool(null, "Görevlere bakıyor…", 0), true);
  const previous = { label: "Görevlere bakıyor…", at: 0 };
  assert.equal(shouldAnnounceTool(previous, "Takvime bakıyor…", TOOL_ANNOUNCE_GAP_MS - 1), false);
  assert.equal(shouldAnnounceTool(previous, "Takvime bakıyor…", TOOL_ANNOUNCE_GAP_MS), true);
  assert.equal(shouldAnnounceTool(previous, "Görevlere bakıyor…", 60_000), false, "aynı metin yeniden okunmaz");
});

test("cevap duyurusu kart özetini ekler", () => {
  const cards = [view({ id: "a" }), view({ id: "b" }), pendingView({ id: "p" }), view({ id: "f", status: "failed" })];
  assert.equal(actionsSummary(cards, NOW), "2 işlem yapıldı, 1 işlem onayını bekliyor, 1 işlem yapılamadı");
  assert.equal(actionsSummary(cards, LATER(31 * MINUTE)), "2 işlem yapıldı, 1 işlem yapılamadı");
  assert.equal(actionsSummary(undefined, NOW), "");
  assert.equal(replyAnnouncement("Ekledim.", [view()], NOW), "Lumi: Ekledim. 1 işlem yapıldı.");
  assert.equal(replyAnnouncement("Ekledim", [view()], NOW), "Lumi: Ekledim. 1 işlem yapıldı.");
  assert.equal(replyAnnouncement("Merhaba!", undefined, NOW), "Lumi: Merhaba!");
});

// ---------------------------------------------------------------------------------------------------------------
// Değişen veri → olaylar

test("changed → gönderilecek olaylar: görevler profil olayı, beslenme ve takvim kendi olayı", () => {
  assert.deepEqual(eventsForDomains(["tasks"]), [PROFILE_CHANGED_EVENT]);
  assert.deepEqual(eventsForDomains(["nutrition", "tasks"]), [PROFILE_CHANGED_EVENT, NUTRITION_CHANGED_EVENT]);
  // Asistan takvime yazınca Plan ve Bugün'ün etkinlik katmanı beklemeden yeniden okur.
  assert.deepEqual(eventsForDomains(["calendar"]), [CALENDAR_CHANGED_EVENT]);
  assert.deepEqual(eventsForDomains([]), []);
  assert.equal(new Set([NUTRITION_CHANGED_EVENT, PROFILE_CHANGED_EVENT, CALENDAR_CHANGED_EVENT]).size, 3);
  // Kapalı beslenme ekranının ve takvim etkinliklerinin cihaz önbelleği silinir; görev önbelleğini kabuk yeniden
  // okuyup yazar.
  assert.deepEqual(cachePrefixesForDomains(["nutrition", "tasks"]), ["nutrition:"]);
  assert.deepEqual(cachePrefixesForDomains(["tasks", "calendar"]), ["calendar-events:"]);

  assert.deepEqual(parseChangedDomains(["nutrition", "x", "tasks", "tasks"]), ["tasks", "nutrition"]);
  assert.deepEqual(parseChangedDomains("tasks"), []);
  assert.deepEqual(mergeDomains(["calendar"], ["tasks"], []), ["tasks", "calendar"]);
  assert.deepEqual(
    appliedDomains([view({ domain: "nutrition" }), pendingView(), view({ id: "z", status: "failed" })]),
    ["nutrition"],
    "yalnız uygulanmış kartlar",
  );
});

test("işlem sonrası yenilenecek ekranlar: sunucunun changed'ı, yoksa sonuçtan", () => {
  assert.deepEqual(domainsAfterOp("approve", view({ status: "applied", domain: "nutrition" }), undefined), ["nutrition"]);
  assert.deepEqual(domainsAfterOp("undo", view({ status: "undone" }), undefined), ["tasks"]);
  assert.deepEqual(domainsAfterOp("reject", view({ status: "rejected" }), undefined), []);
  // Çift tıklama: kart başka sekmede hâlâ uygulanıyor; veri değişmedi sayılır.
  assert.deepEqual(domainsAfterOp("approve", view({ status: "running" }), undefined), []);
  assert.deepEqual(domainsAfterOp("approve", view({ status: "applied" }), []), [], "sunucu 'değişmedi' dedi");
  assert.deepEqual(domainsAfterOp("approve", null, ["tasks"]), ["tasks"]);
});

// ---------------------------------------------------------------------------------------------------------------
// POST /api/ai/actions/{id} cevabı

test("uç nokta: 200 başarı kartı ve yenilenecek ekranları verir", () => {
  const outcome = readActionOpResponse("approve", {
    httpStatus: 200,
    body: { ok: true, action: pendingView({ status: "applied", domain: "tasks" }) },
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.action.status, "applied");
  assert.deepEqual(outcome.domains, ["tasks"]);

  const undone = readActionOpResponse("undo", { httpStatus: 200, body: { ok: true, action: view({ status: "undone" }), changed: ["tasks"] } });
  assert.deepEqual([undone.ok, undone.domains], [true, ["tasks"]]);
});

test("uç nokta: bağlantı hatası tekrar denenebilir; çevrimdışıyken toast bunu söyler", () => {
  const online = readActionOpResponse("undo", { httpStatus: null, body: null });
  assert.deepEqual(online, {
    ok: false,
    action: null,
    domains: [],
    note: "Geri alınamadı · Bağlantı kurulamadı.",
    toastText: "Geri alınamadı",
    retryable: true,
  });
  assert.equal(readActionOpResponse("approve", { httpStatus: null, body: null, offline: true }).toastText, "Bağlantı yok · Onaylanamadı");
});

test("uç nokta: kesin hatalar (404/409/410/422/401/403) tekrar denenmez; metin koddan", () => {
  const expired = readActionOpResponse("approve", {
    httpStatus: 410,
    body: { ok: false, error: { code: "expired", message: "Onay süresi doldu." }, action: pendingView() },
  });
  assert.equal(expired.ok, false);
  assert.equal(expired.note, "Onaylanamadı · Onay süresi doldu.");
  assert.equal(expired.retryable, false);
  assert.equal(expired.action.id, "p1");

  assert.equal(readActionOpResponse("undo", { httpStatus: 409, body: {} }).note, "Geri alınamadı · Bu işlem geri alınamaz.");
  assert.equal(readActionOpResponse("undo", { httpStatus: 410, body: {} }).note, "Geri alınamadı · Geri alma süresi doldu.");
  assert.equal(readActionOpResponse("reject", { httpStatus: 404, body: { ok: false, error: { code: "not_found" } } }).note, "Vazgeçilemedi · İşlem bulunamadı.");
  assert.equal(
    readActionOpResponse("approve", { httpStatus: 422, body: { ok: false, error: { code: "stale_record", message: "ham metin" } } }).note,
    "Onaylanamadı · Kayıt bu arada değiştiği için dokunulmadı; güncel hâline bak.",
  );
  // Araç şu an kullanılamıyor (takvim bağlantısı yenilenmeli): kart beklemede kalır, not ne yapılacağını söyler.
  const reauth = readActionOpResponse("approve", {
    httpStatus: 422,
    body: { ok: false, error: { code: "calendar_reauth", message: "ham" }, action: pendingView() },
  });
  assert.equal(reauth.note, "Onaylanamadı · Google Takvim bağlantısını Ayarlar › AI › Bağlantılar'dan yenile.");
  assert.equal(reauth.action.status, "pending");
  assert.equal(reauth.retryable, false);
  const session = readActionOpResponse("undo", { httpStatus: 401, body: {} });
  assert.equal(session.toastText, "Oturumun sona ermiş. Sayfayı yenileyip yeniden giriş yap.");
  assert.equal(session.retryable, false);
  assert.equal(readActionOpResponse("undo", { httpStatus: 403, body: {} }).retryable, false);
});

test("uç nokta: sunucu hatası (5xx, kayıt güncellenemedi) yalnız kart hâlâ uygunsa tekrar denenir", () => {
  assert.equal(readActionOpResponse("approve", { httpStatus: 500, body: {} }).retryable, true);
  assert.equal(readActionOpResponse("approve", { httpStatus: 500, body: { action: pendingView() } }).retryable, true);
  assert.equal(
    readActionOpResponse("approve", { httpStatus: 500, body: { action: pendingView({ status: "failed", errorCode: "timeout" }) } }).retryable,
    false,
  );
  assert.equal(
    readActionOpResponse("undo", { httpStatus: 422, body: { ok: false, error: { code: "action_store_failed" }, action: view() } }).retryable,
    true,
  );
  assert.equal(
    readActionOpResponse("undo", { httpStatus: 500, body: { action: view({ undoable: false }) } }).retryable,
    false,
  );
  // 200 ama ok:false: başarı sayılmaz.
  assert.equal(readActionOpResponse("approve", { httpStatus: 200, body: { ok: false, error: { code: "timeout" } } }).ok, false);
});

test("uç nokta: başarısız işlem veriyi değiştirmiş olabilir (zaman aşımı); sunucunun changed'ı yine yenilenir", () => {
  const timedOut = readActionOpResponse("approve", {
    httpStatus: 422,
    body: { ok: false, error: { code: "timeout" }, changed: ["tasks"], action: pendingView({ status: "failed", errorCode: "timeout" }) },
  });
  assert.equal(timedOut.ok, false);
  assert.deepEqual(timedOut.domains, ["tasks"]);
  assert.equal(timedOut.note, "Onaylanamadı · İşlem zamanında tamamlanmadı; sonucu kontrol et.");
  assert.deepEqual(readActionOpResponse("approve", { httpStatus: 410, body: {} }).domains, []);
});

// ---------------------------------------------------------------------------------------------------------------
// WhatsApp taslağı (bağlantı kartı)

function draftView(overrides = {}) {
  return view({
    id: "w1",
    tool: "draft_whatsapp_message",
    domain: "messaging",
    title: "WhatsApp taslağı",
    lines: ["Alıcı: +90 532 123 45 67"],
    undoable: false,
    undoExpiresAt: undefined,
    clientLink: { kind: "whatsapp", phone: "905321234567", text: "Merhaba Ahmet,\nyarın 10'da geliyorum." },
    ...overrides,
  });
}

test("taslak kartı: 'Taslak hazır · gönderilmedi', metnin tamamı ve tarayıcıda kurulan wa.me bağlantısı; onay ve geri al yok", () => {
  const model = actionCardModel(draftView(), { now: NOW });

  assert.equal(model.kind, "link");
  assert.equal(model.status, "applied");
  assert.equal(model.statusLabel, "Taslak hazır · gönderilmedi");
  assert.doesNotMatch(model.statusLabel, /Yapıldı/);
  assert.equal(model.glyph, "draft");
  assert.equal(model.title, "WhatsApp taslağı");
  assert.deepEqual(model.lines, ["Alıcı: +90 532 123 45 67"]);
  assert.deepEqual(model.buttons, []);
  assert.equal(model.reason, null);
  assert.match(model.description, /henüz gönderilmedi/);
  assert.deepEqual(model.link, {
    kind: "whatsapp",
    href: `https://wa.me/905321234567?text=${encodeURIComponent("Merhaba Ahmet,\nyarın 10'da geliyorum.")}`,
    text: "Merhaba Ahmet,\nyarın 10'da geliyorum.",
    hasRecipient: true,
  });

  // Numarasız: kişi seçicisi.
  const picker = actionCardModel(draftView({ clientLink: { kind: "whatsapp", phone: null, text: "Selam" } }), { now: NOW });
  assert.equal(picker.link.href, "https://wa.me/?text=Selam");
  assert.equal(picker.link.hasRecipient, false);

  // Bağlantı bizim sunucumuza gitmez: çevrimdışıyken de açık (uygulamanın sunucu isteyen düğmeleri kapanır).
  const offline = actionCardModel(draftView(), { now: NOW, offline: true });
  assert.equal(offline.offline, false);
  assert.equal(offline.kind, "link");

  // Kirli tur ve düşen numara uyarıları kartta görünür.
  const warned = actionCardModel(draftView({ warnings: ["Kontrol et."] }), { now: NOW });
  assert.deepEqual(warned.warnings, ["Kontrol et."]);

  // Diğer kartlarda bağlantı yok.
  assert.equal(actionCardModel(view(), { now: NOW }).link, null);
});

test("taslak kartının diğer durumları 'Yapıldı/Yapılamadı' demez; bağlantı yalnız hazır kartta", () => {
  const failed = actionCardModel(draftView({ status: "failed", errorCode: "action_store_failed" }), { now: NOW });
  assert.equal(failed.kind, "failed");
  assert.equal(failed.link, null);
  assert.equal(failed.reason, "Hazırlanamadı · İşlem kaydı güncellenemedi. Tekrar dene.");

  const running = actionCardModel(draftView({ status: "running" }), { now: NOW });
  assert.equal(running.kind, "working");
  assert.equal(running.statusLabel, "Hazırlanıyor");
});

test("taslak kartı ayrıştırma: bağlantı verisi korunur (satır sonu dahil), bozuksa düşer", () => {
  const parsed = parseActionView(draftView());
  assert.deepEqual(parsed.clientLink, { kind: "whatsapp", phone: "905321234567", text: "Merhaba Ahmet,\nyarın 10'da geliyorum." });
  assert.equal(parsed.domain, "messaging");

  const bad = parseActionView(draftView({ clientLink: { kind: "whatsapp", phone: "+90 532", text: "x" } }));
  assert.equal(bad.clientLink, undefined);
  assert.equal(actionCardModel(bad, { now: NOW }).kind, "done", "bağlantısız kart düz yapıldı kartına döner");
  assert.equal(parseActionView(draftView({ clientLink: "https://wa.me/905321234567" })).clientLink, undefined);
});

test("marka logosu: Google Takvim eylemleri ve WhatsApp taslağı her durumda; uygulama içi eylemde yok", () => {
  // Takvim (ekle/değiştir/sil): bekliyor, uygulanıyor, yapıldı, yapılamadı, vazgeçildi, süresi doldu, geri alındı.
  for (const status of ["pending", "running", "applied", "failed", "rejected", "expired", "undone"]) {
    assert.equal(actionCardModel(pendingView({ status }), { now: NOW }).brand, "google-calendar", status);
  }
  assert.equal(actionCardModel(view({ tool: "calendar_create_event", domain: "calendar" }), { now: NOW }).brand, "google-calendar");

  // WhatsApp taslağı: hazır, hazırlanıyor, hazırlanamadı.
  for (const status of ["applied", "running", "failed"]) {
    assert.equal(actionCardModel(draftView({ status }), { now: NOW }).brand, "whatsapp", status);
  }

  // Görev ve beslenme: logo yok. Bağlantısı düşen taslak (WhatsApp'a gidilecek bir şey yok) da logosuz.
  assert.equal(actionCardModel(view(), { now: NOW }).brand, null);
  assert.equal(actionCardModel(view({ tool: "log_water", domain: "nutrition" }), { now: NOW }).brand, null);
  assert.equal(actionBrand({ domain: "messaging" }), null);
  // Google Görevler kartı takvim alanında ama Google Takvim logosu taşımaz.
  assert.equal(actionCardModel(view({ tool: "google_tasks_create_task", domain: "calendar" }), { now: NOW }).brand, null);
});

test("taslak kartı kendi yüzeyinde; özet 'taslak hazır' der; ekran yenilemez", () => {
  const a = view({ id: "a" });
  const b = view({ id: "b" });
  const draft = draftView();
  assert.deepEqual(
    groupActionRuns([a, draft, b]).map((run) => run.actions.map((item) => item.id)),
    [["a"], ["w1"], ["b"]],
  );
  assert.deepEqual(
    groupActionRuns([a, b, draftView({ id: "w2" }), draftView({ id: "w3" })]).map((run) => run.actions.map((item) => item.id)),
    [["a", "b"], ["w2"], ["w3"]],
  );

  assert.equal(actionsSummary([a, draft], NOW), "1 işlem yapıldı, 1 taslak hazır");
  assert.equal(replyAnnouncement("Taslak hazır.", [draft], NOW), "Lumi: Taslak hazır. 1 taslak hazır.");
  assert.deepEqual(appliedDomains([draft]), []);
  assert.deepEqual(appliedDomains([draft, a]), ["tasks"]);
  assert.deepEqual(parseChangedDomains(["messaging", "tasks"]), ["tasks"]);
});
