import assert from "node:assert/strict";
import test from "node:test";

import {
  calendarAccountView,
  calendarAddView,
  calendarHeadView,
  calendarReauthReason,
  calendarRemoveToast,
  calendarReturnToast,
  canAddAccount,
  connectSheetCopy,
  defaultChangedToast,
  disabledCalendarConnection,
  findAccount,
  hasActiveAccount,
  isSafeConnectUrl,
  parseCalendarConnection,
  parseConnectIntent,
  readCalendarReturn,
  removeSheetCopy,
  retryTargetFor,
  revokeFailedFromResponse,
  revokeNoteText,
  serializeConnectIntent,
  withDefaultAccount,
  withoutAccount,
} from "../../components/settings/calendar-connection-model.ts";

// Ayarlar → AI → Bağlantılar (Google Takvim, en çok 3 Google hesabı): GET cevabı → hesap satırları ve eylemleri, hesap
// ekleme sınırı, bağlanma paneli metinleri, OAuth dönüşü (?calendar=&account=) → toast, kaldırma ve varsayılan.

const ORIGIN = "https://lumimate.example";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

function rawAccount(overrides = {}) {
  return {
    id: A,
    email: "ali@gmail.com",
    status: "active",
    lastError: null,
    isDefault: true,
    connectedAt: "2026-11-20T10:00:00.000Z",
    capabilities: { calendar: true, tasks: true },
    calendarIds: null,
    ...overrides,
  };
}

function response(accounts, overrides = {}) {
  return { enabled: true, accounts, maxAccounts: 3, maxDisplayCalendars: 10, status: "active", email: null, lastError: null, ...overrides };
}

function account(overrides = {}) {
  return { id: A, email: "ali@gmail.com", status: "active", lastError: null, isDefault: true, tasks: true, ...overrides };
}

function connection(accounts, overrides = {}) {
  return { enabled: true, accounts, maxAccounts: 3, ...overrides };
}

const TWO = [account(), account({ id: B, email: "is@sirket.com", isDefault: false, tasks: false })];
const THREE = [
  ...TWO,
  account({ id: C, email: "eski@gmail.com", isDefault: false, status: "needs_reauth", lastError: "invalid_grant", tasks: false }),
];

test("GET: hesaplar doğrulanır; özellik kapalıysa diğer alanlara bakılmaz", () => {
  assert.deepEqual(parseCalendarConnection({ enabled: false }), disabledCalendarConnection);
  assert.deepEqual(parseCalendarConnection({ enabled: false, accounts: "bozuk" }), disabledCalendarConnection);

  const parsed = parseCalendarConnection(
    response([
      rawAccount({ email: "  ali@gmail.com " }),
      rawAccount({ id: B, email: "is@sirket.com", isDefault: false, capabilities: { calendar: true, tasks: false } }),
      rawAccount({ id: C, email: "", status: "needs_reauth", lastError: "invalid_grant", isDefault: false, capabilities: {} }),
    ]),
  );
  assert.deepEqual(parsed, {
    enabled: true,
    maxAccounts: 3,
    accounts: [
      { id: A, email: "ali@gmail.com", status: "active", lastError: null, isDefault: true, tasks: true },
      { id: B, email: "is@sirket.com", status: "active", lastError: null, isDefault: false, tasks: false },
      // E-posta boşsa genel ad; Görevler bilgisi yoksa izin yok sayılır.
      { id: C, email: "Google hesabı", status: "needs_reauth", lastError: "invalid_grant", isDefault: false, tasks: false },
    ],
  });
  assert.deepEqual(parseCalendarConnection(response([])), { enabled: true, accounts: [], maxAccounts: 3 });
});

test("GET: bozuk hesap satırı atılır, tek varsayılan garanti edilir, sınır yedeği 3", () => {
  const parsed = parseCalendarConnection(
    response(
      [
        rawAccount({ isDefault: false }),
        { id: "", status: "active" },
        rawAccount({ id: B, status: "connected" }),
        rawAccount({ id: C, isDefault: false }),
        rawAccount({ id: A, email: "kopya@gmail.com" }),
      ],
      { maxAccounts: "üç" },
    ),
  );
  assert.deepEqual(
    parsed.accounts.map((item) => [item.id, item.email, item.isDefault]),
    [
      [A, "ali@gmail.com", true], // hiçbiri işaretli değil: en eski varsayılan (sunucunun kuralı)
      [C, "ali@gmail.com", false],
    ],
  );
  assert.equal(parsed.maxAccounts, 3);

  const twoDefaults = parseCalendarConnection(response([rawAccount(), rawAccount({ id: B, isDefault: true })]));
  assert.deepEqual(
    twoDefaults.accounts.map((item) => item.isDefault),
    [true, false],
  );
});

test("GET: beklenmeyen cevap null (ekran okuma hatası gösterir, tahmin yazmaz)", () => {
  for (const value of [null, undefined, "x", 1, [], {}, { enabled: "true" }, { enabled: true }, { enabled: true, status: "active" }]) {
    assert.equal(parseCalendarConnection(value), null, JSON.stringify(value));
  }
});

test("hesap ekleme sınırı: 3 hesapta 'Hesap ekle' yerine kısa not; hiç hesap yokken baş satırda 'Bağla'", () => {
  const none = connection([]);
  assert.equal(canAddAccount(none), true);
  assert.equal(calendarAddView(none), null);
  const head = calendarHeadView(none);
  assert.deepEqual(head.connect, { label: "Bağla", name: "Bağla: Google Takvim" });
  assert.equal(head.srStatus, "Bağlı değil");
  assert.equal(head.detail, "Etkinliklerin Plan ve Bugün'de görünür; Lumi onayınla takvimine yazar.");

  assert.deepEqual(calendarAddView(connection([account()])), { kind: "add", label: "Hesap ekle", name: "Hesap ekle: Google Takvim" });
  assert.equal(calendarHeadView(connection([account()])).connect, null);
  assert.deepEqual(calendarAddView(connection(TWO)).kind, "add");
  assert.match(calendarHeadView(connection(TWO)).detail, /varsayılan hesaba yazar/);

  const full = connection(THREE);
  assert.equal(canAddAccount(full), false, "needs_reauth hesap da sayılır");
  assert.deepEqual(calendarAddView(full), { kind: "full", note: "En fazla 3 Google hesabı bağlanabilir." });
  // Sunucu sınırı başka bir değer verirse onu kullanır.
  assert.deepEqual(calendarAddView(connection(TWO, { maxAccounts: 2 })), { kind: "full", note: "En fazla 2 Google hesabı bağlanabilir." });
  assert.equal(calendarAddView(disabledCalendarConnection), null);
});

test("hesap satırı: tek hesapta yalnız 'Kaldır' (yıkıcı yazı), varsayılan işareti yok", () => {
  const view = calendarAccountView(account(), 1);
  assert.equal(view.defaultNote, null);
  assert.equal(view.warn, null);
  assert.equal(view.tasks, null);
  assert.deepEqual(view.primary, { action: "remove", label: "Kaldır", name: "Kaldır: ali@gmail.com", danger: true });
  assert.equal(view.secondary, null);
});

test("hesap satırı: birden çok hesapta varsayılan işaretli, diğerinde 'Varsayılan yap' + ikincil 'Kaldır'", () => {
  const def = calendarAccountView(TWO[0], 2);
  assert.equal(def.defaultNote, "Varsayılan hesap");
  assert.equal(def.primary.action, "remove");
  assert.equal(def.secondary, null);

  const other = calendarAccountView(TWO[1], 2);
  assert.equal(other.defaultNote, null);
  assert.deepEqual(other.primary, { action: "default", label: "Varsayılan yap", name: "Varsayılan yap: is@sirket.com", danger: false });
  assert.deepEqual(other.secondary, { action: "remove", label: "Kaldır", name: "Kaldır: is@sirket.com" });
});

test("hesap satırı: yeniden bağlanmalı → uyarı tonunda neden, 'Yeniden bağla' + ikincil 'Kaldır'; Görevler notu yok", () => {
  const view = calendarAccountView(THREE[2], 3);
  assert.deepEqual(view.warn, { srStatus: "Yeniden bağlanmalı", text: "Google'daki izin kaldırılmış ya da süresi dolmuş." });
  assert.equal(view.tasks, null, "yeniden bağlanınca Görevler izni de istenir; ayrı not gerekmez");
  assert.deepEqual(view.primary, { action: "reconnect", label: "Yeniden bağla", name: "Yeniden bağla: eski@gmail.com", danger: false });
  assert.deepEqual(view.secondary, { action: "remove", label: "Kaldır", name: "Kaldır: eski@gmail.com" });

  // Varsayılan hesap yeniden bağlanmalıysa iki bilgi de görünür.
  const defaultReauth = calendarAccountView(account({ status: "needs_reauth", lastError: "scope_missing" }), 2);
  assert.equal(defaultReauth.defaultNote, "Varsayılan hesap");
  assert.equal(defaultReauth.warn.text, "Takvim izinlerinden biri eksik.");
  assert.equal(defaultReauth.primary.action, "reconnect");

  assert.equal(calendarReauthReason("decrypt_failed"), "Bağlantının yenilenmesi gerekiyor.");
  assert.equal(calendarReauthReason(null), "Bağlantının yenilenmesi gerekiyor.");
  assert.equal(calendarReauthReason("bilinmeyen_kod"), "Bağlantının yenilenmesi gerekiyor.");
});

test("hesap satırı: Görevler izni olmayan etkin hesapta sakin not ve 'İzin ver'", () => {
  const view = calendarAccountView(TWO[1], 2);
  assert.deepEqual(view.tasks, {
    text: "Google Görevler'e erişim yok.",
    label: "İzin ver",
    name: "İzin ver: Google Görevler, is@sirket.com",
  });
  assert.equal(calendarAccountView(TWO[0], 2).tasks, null, "izin varsa not yok");
});

test("görünen metinlerde teknik terim yok ve düğme adı görünür etiketle başlar", () => {
  const views = [
    calendarAccountView(account(), 1),
    ...TWO.map((item) => calendarAccountView(item, 2)),
    ...THREE.map((item) => calendarAccountView(item, 3)),
  ];
  const outcomes = ["connected", "limit_reached", "denied", "scope_missing", "account_mismatch", "error"];
  const targets = [{ mode: "add" }, { mode: "reconnect", accountId: A, email: "a@b.c" }, { mode: "tasks", accountId: A, email: "a@b.c" }];
  const texts = [
    ...views.flatMap((view) => [
      view.defaultNote ?? "",
      view.warn?.text ?? "",
      view.tasks?.text ?? "",
      view.tasks?.label ?? "",
      view.primary.label,
      view.primary.name,
      view.secondary?.label ?? "",
    ]),
    ...outcomes.map((outcome) => calendarReturnToast(outcome).text),
    calendarReturnToast("connected", { account: TWO[1] }).text,
    ...targets.flatMap((target) => [0, 2].flatMap((count) => {
      const copy = connectSheetCopy(target, count);
      return [copy.title, copy.description, copy.stepsCaption, ...copy.steps];
    })),
    removeSheetCopy(TWO[0], TWO).description,
    calendarRemoveToast("a@b.c", true).text,
    revokeNoteText("a@b.c"),
    calendarHeadView(connection([])).detail,
    calendarHeadView(connection(TWO)).detail,
  ];
  for (const text of texts) {
    assert.doesNotMatch(text, /oauth|token|scope|grant|api|consent/i, text);
  }
  for (const view of views) {
    assert.ok(view.primary.name.startsWith(view.primary.label), view.primary.name);
    if (view.secondary) assert.ok(view.secondary.name.startsWith(view.secondary.label), view.secondary.name);
    if (view.tasks) assert.ok(view.tasks.name.startsWith(view.tasks.label), view.tasks.name);
  }
});

test("bağlanma paneli: ilk hesap, başka hesap, yeniden bağlama ve Görevler izni ayrı metinler", () => {
  const first = connectSheetCopy({ mode: "add" }, 0);
  assert.equal(first.title, "Google Takvim'i bağla");
  assert.equal(first.email, null);
  assert.equal(first.stepsCaption, "Google'da seni iki adım bekliyor");
  assert.equal(first.steps.length, 2);
  assert.match(first.steps[1], /Görevler kutusu isteğe bağlı/);

  const another = connectSheetCopy({ mode: "add" }, 2);
  assert.equal(another.title, "Başka bir Google hesabı ekle");
  assert.equal(another.stepsCaption, "Google'da seni üç adım bekliyor");
  assert.match(another.steps[0], /eklemek istediğin hesabı seç/);

  const reconnect = connectSheetCopy({ mode: "reconnect", accountId: C, email: "eski@gmail.com" }, 3);
  assert.equal(reconnect.title, "Hesabı yeniden bağla");
  assert.equal(reconnect.email, "eski@gmail.com", "açıklama hesabın e-postasıyla başlar");
  assert.match(reconnect.description, /korunur/);

  const tasks = connectSheetCopy({ mode: "tasks", accountId: B, email: "is@sirket.com" }, 2);
  assert.equal(tasks.title, "Google Görevler'e izin ver");
  assert.equal(tasks.email, "is@sirket.com");
  assert.match(tasks.steps.at(-1), /görevler kutusunu da işaretle/);
});

test("bağlanma niyeti: yalnız tür ve hesap kimliği saklanır; dönüşte 'Tekrar dene' aynı işi açar", () => {
  const raw = serializeConnectIntent({ mode: "tasks", accountId: B, email: "is@sirket.com" });
  assert.doesNotMatch(raw, /sirket/, "e-posta depoya yazılmaz");
  assert.deepEqual(parseConnectIntent(raw), { mode: "tasks", accountId: B });
  assert.deepEqual(parseConnectIntent(serializeConnectIntent({ mode: "add" })), { mode: "add", accountId: null });
  for (const bad of [null, "", "{", "[]", '{"mode":"x"}', '{"mode":"reconnect"}', '{"mode":"tasks","accountId":3}']) {
    assert.equal(parseConnectIntent(bad), null, bad);
  }

  const two = connection(TWO);
  // Hesap hâlâ var: aynı hesap, aynı iş.
  assert.deepEqual(retryTargetFor({ mode: "tasks", accountId: B }, two), { mode: "tasks", accountId: B, email: "is@sirket.com" });
  assert.deepEqual(retryTargetFor({ mode: "reconnect", accountId: A }, two), { mode: "reconnect", accountId: A, email: "ali@gmail.com" });
  // Görevler izni denemesi hesabı yeniden bağlanmalı yaptıysa yeniden bağlama açılır.
  assert.deepEqual(retryTargetFor({ mode: "tasks", accountId: C }, connection(THREE)), {
    mode: "reconnect",
    accountId: C,
    email: "eski@gmail.com",
  });
  // Hesap artık yok ya da niyet yok: yer varsa yeni hesap, sınır doluysa düğme yok.
  assert.deepEqual(retryTargetFor({ mode: "reconnect", accountId: "yok" }, two), { mode: "add" });
  assert.deepEqual(retryTargetFor(null, two), { mode: "add" });
  assert.equal(retryTargetFor(null, connection(THREE)), null);
  assert.deepEqual(retryTargetFor(null, null), { mode: "add" }, "liste okunamadıysa sunucu sınırı yine denetler");
});

test("?calendar= ve account= okunur; ikisi de diğerlerini koruyarak silinir", () => {
  assert.deepEqual(readCalendarReturn(`?tab=ai&calendar=connected&account=${B}`), {
    outcome: "connected",
    accountId: B,
    cleanedSearch: "?tab=ai",
  });
  assert.deepEqual(readCalendarReturn("?calendar=denied&tab=ai"), { outcome: "denied", accountId: null, cleanedSearch: "?tab=ai" });
  assert.deepEqual(readCalendarReturn("?tab=ai&calendar=limit_reached"), {
    outcome: "limit_reached",
    accountId: null,
    cleanedSearch: "?tab=ai",
  });
  // Hesap kimliği yalnız connected'da anlamlı; diğerlerinde de parametre silinir.
  assert.deepEqual(readCalendarReturn(`?calendar=scope_missing&account=${B}`), { outcome: "scope_missing", accountId: null, cleanedSearch: "" });
  assert.deepEqual(readCalendarReturn("?tab=ai&calendar=connected"), { outcome: "connected", accountId: null, cleanedSearch: "?tab=ai" });
  assert.deepEqual(readCalendarReturn("?tab=ai&calendar=account_mismatch"), {
    outcome: "account_mismatch",
    accountId: null,
    cleanedSearch: "?tab=ai",
  });
  assert.deepEqual(readCalendarReturn("?tab=ai&calendar=error"), { outcome: "error", accountId: null, cleanedSearch: "?tab=ai" });
  // Tanınmayan ya da boş değer: toast yok ama parametreler yine silinir.
  assert.deepEqual(readCalendarReturn(`?tab=ai&calendar=bilinmeyen&account=${A}`), { outcome: null, accountId: null, cleanedSearch: "?tab=ai" });
  assert.deepEqual(readCalendarReturn("?tab=ai&calendar="), { outcome: null, accountId: null, cleanedSearch: "?tab=ai" });
  // calendar yoksa hiçbir şey yapılmaz (URL'ye dokunulmaz).
  assert.equal(readCalendarReturn("?tab=ai"), null);
  assert.equal(readCalendarReturn(`?tab=ai&account=${A}`), null);
  assert.equal(readCalendarReturn(""), null);
});

test("dönüş sonucu → tek toast; connected'da hesabın e-postası, Görevler izni yoksa sakin ek", () => {
  assert.deepEqual(calendarReturnToast("connected"), { text: "Google Takvim bağlandı", kind: "done", retry: false });
  assert.deepEqual(calendarReturnToast("connected", { account: TWO[0] }), { text: "ali@gmail.com bağlandı.", kind: "done", retry: false });
  assert.deepEqual(calendarReturnToast("connected", { account: TWO[1] }), {
    text: "is@sirket.com bağlandı. Google Görevler izni verilmedi.",
    kind: "done",
    retry: false,
  });

  assert.deepEqual(calendarReturnToast("limit_reached"), {
    text: "En fazla 3 Google hesabı bağlanabilir. Önce birini kaldır.",
    kind: "error",
    retry: false,
  });
  assert.match(calendarReturnToast("limit_reached", { maxAccounts: 2 }).text, /En fazla 2 /);
  assert.deepEqual(calendarReturnToast("denied"), { text: "Bağlantı iptal edildi", kind: "info", retry: false });

  const scope = calendarReturnToast("scope_missing");
  assert.equal(scope.kind, "error");
  assert.equal(scope.retry, true);
  // Türkçe "İ" JS'nin /i bayrağıyla "i"ye katlanmaz; büyük harfle aranır.
  assert.match(scope.text, /İki takvim izni de işaretli/);

  const mismatch = calendarReturnToast("account_mismatch");
  assert.equal(mismatch.kind, "error");
  assert.equal(mismatch.retry, false, "başka hesapla yeniden denemek işe yaramaz");
  assert.match(mismatch.text, /farklı bir LumiMate hesabı/);

  assert.deepEqual(calendarReturnToast("error"), { text: "Google Takvim bağlanamadı", kind: "error", retry: true });
});

test("kaldırma onayı hesabın e-postasını söyler; varsayılan kaldırılırken yerine geçecek hesabı da", () => {
  const single = removeSheetCopy(account(), [account()]);
  assert.equal(single.title, "Google hesabı kaldırılsın\u00a0mı?");
  assert.equal(single.email, "ali@gmail.com");
  assert.match(single.description, /Google'daki etkinliklerin silinmez\.$/);
  assert.doesNotMatch(single.description, /Varsayılan/);

  assert.match(removeSheetCopy(TWO[0], TWO).description, /Varsayılan hesap is@sirket\.com olur\.$/);
  assert.doesNotMatch(removeSheetCopy(TWO[1], TWO).description, /Varsayılan/, "varsayılan olmayan kaldırılınca varsayılan değişmez");
  // Kalan en eski hesap devralır (liste en eski önce).
  assert.match(removeSheetCopy(THREE[0], THREE).description, /is@sirket\.com olur/);
});

test("kaldırma ve izin notu hesap başına; 'izin kaldırılamadı' yalnız iptal gerçekten denenip başarısız olduysa", () => {
  assert.deepEqual(calendarRemoveToast("ali@gmail.com", false), { text: "ali@gmail.com kaldırıldı", kind: "done", retry: false });
  const failed = calendarRemoveToast("ali@gmail.com", true);
  assert.equal(failed.kind, "info");
  assert.match(failed.text, /^ali@gmail\.com kaldırıldı\. Google'daki izni/);
  assert.match(revokeNoteText("is@sirket.com"), /^is@sirket\.com için Google'daki izin kaldırılamadı/);

  assert.equal(revokeFailedFromResponse({ accountId: A, revoked: true, revokeAttempted: true, deleted: true }), false);
  assert.equal(revokeFailedFromResponse({ accountId: A, revoked: false, revokeAttempted: true, deleted: true }), true);
  // Yeniden bağlanmalı durumunda anahtar zaten silinmiş: iptal edilecek bir şey yok, yanlış alarm yok.
  assert.equal(revokeFailedFromResponse({ accountId: A, revoked: false, revokeAttempted: false, deleted: true }), false);
  // Hesap zaten yoktu.
  assert.equal(revokeFailedFromResponse({ accountId: null, revoked: false, revokeAttempted: false, deleted: false }), false);
  // Beklenmeyen cevap: not gösterilir (fazladan not, eksik değil).
  assert.equal(revokeFailedFromResponse({ revoked: false, deleted: true }), true);
  assert.equal(revokeFailedFromResponse(null), true);
});

test("yerel durum: varsayılan kaldırılınca kalan en eski devralır; varsayılan değişince sıra değişmez", () => {
  const removedDefault = withoutAccount(connection(THREE), A);
  assert.deepEqual(
    removedDefault.accounts.map((item) => [item.id, item.isDefault]),
    [
      [B, true],
      [C, false],
    ],
  );
  const removedOther = withoutAccount(connection(THREE), C);
  assert.deepEqual(
    removedOther.accounts.map((item) => [item.id, item.isDefault]),
    [
      [A, true],
      [B, false],
    ],
  );
  assert.deepEqual(withoutAccount(connection([account()]), A).accounts, []);
  assert.deepEqual(withoutAccount(connection(TWO), "yok").accounts, TWO);

  const changed = withDefaultAccount(connection(THREE), C);
  assert.deepEqual(
    changed.accounts.map((item) => [item.id, item.isDefault]),
    [
      [A, false],
      [B, false],
      [C, true],
    ],
  );
  assert.equal(withDefaultAccount(connection(TWO), "yok").accounts, TWO, "listede olmayan hesap: durum aynen");
  assert.deepEqual(defaultChangedToast("is@sirket.com"), { text: "Varsayılan hesap: is@sirket.com", kind: "done", retry: false });
});

test("yardımcılar: etkin hesap var mı, kimlikle hesap bulma (büyük/küçük harf duyarsız)", () => {
  assert.equal(hasActiveAccount(connection(THREE)), true);
  assert.equal(hasActiveAccount(connection([THREE[2]])), false);
  assert.equal(hasActiveAccount(connection([])), false);
  assert.equal(findAccount(connection(TWO), B.toUpperCase())?.email, "is@sirket.com");
  assert.equal(findAccount(connection(TWO), null), null);
  assert.equal(findAccount(null, A), null);
});

test("bağlanma adresi yalnız Google hesap sunucusuna (https) ya da aynı kökene gider", () => {
  assert.equal(isSafeConnectUrl("https://accounts.google.com/o/oauth2/v2/auth?client_id=x", ORIGIN), true);
  assert.equal(isSafeConnectUrl("/api/integrations/google-calendar/start", ORIGIN), true);
  assert.equal(isSafeConnectUrl(`${ORIGIN}/api/x`, ORIGIN), true);

  assert.equal(isSafeConnectUrl("", ORIGIN), false);
  assert.equal(isSafeConnectUrl("http://accounts.google.com/o/oauth2/v2/auth", ORIGIN), false);
  assert.equal(isSafeConnectUrl("https://accounts.google.com.evil.example/auth", ORIGIN), false);
  assert.equal(isSafeConnectUrl("https://evil.example/auth", ORIGIN), false);
  assert.equal(isSafeConnectUrl("//evil.example/auth", ORIGIN), false);
  assert.equal(isSafeConnectUrl("javascript:alert(1)", ORIGIN), false);
  assert.equal(isSafeConnectUrl("data:text/html,hi", ORIGIN), false);
});
