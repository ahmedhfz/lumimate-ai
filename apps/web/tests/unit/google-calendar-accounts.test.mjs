import assert from "node:assert/strict";
import test from "node:test";

import {
  accountCapabilities,
  canUseGoogleAccount,
  displaySelectionCount,
  isGoogleCalendarLimitError,
  listGoogleCalendarAccounts,
  pickDefaultGoogleAccount,
  readGoogleCalendarAccountCredentials,
  resolveGoogleAccount,
  saveGoogleCalendarAccount,
  saveGoogleCalendarAccountDisplayCalendars,
  saveGoogleCalendarDisplaySelections,
  toGoogleCalendarAccountView,
  totalDisplaySelection,
} from "../../lib/integrations/google-calendar/store.ts";

// Çok Google hesabı deposu (store.ts): RPC cevaplarının okunması, hesap kimliğinin çözülmesi (hesapsız eski kayıtlar
// varsayılana düşer, verilen ama olmayan kimlik düşmez), yetenekler ve seçim toplamı. Supabase sahtedir.

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EVENTS = "https://www.googleapis.com/auth/calendar.events";
const CALENDARLIST = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const TASKS = "https://www.googleapis.com/auth/tasks";

function fakeDb(handlers = {}) {
  const calls = [];
  const db = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return handlers[name] ? handlers[name](args) : { data: null, error: null };
    },
  };
  return { db, calls };
}

function row(overrides = {}) {
  return {
    id: A,
    google_sub: "sub-a",
    google_email: "a@example.com",
    status: "active",
    last_error: null,
    is_default: true,
    scopes: [EVENTS, CALENDARLIST],
    calendar_ids: null,
    connected_at: "2026-11-20T10:00:00+00:00",
    created_at: "2026-11-11T10:00:00+00:00",
    ...overrides,
  };
}

const silenced = async (fn) => {
  const original = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = original;
  }
};

test("liste: satırlar hesap tipine çevrilir; yetenekler kapsamlardan; lastError yalnız needs_reauth'ta; bozuk satır atlanır", async () => {
  const { db, calls } = fakeDb({
    list_google_calendar_accounts: () => ({
      data: [
        row(),
        row({
          id: B,
          google_sub: "sub-b",
          google_email: "b@example.com",
          status: "needs_reauth",
          last_error: "invalid_grant",
          is_default: false,
          scopes: [EVENTS, CALENDARLIST, TASKS],
          calendar_ids: [],
          created_at: "2026-11-21T10:00:00+00:00",
        }),
        row({ id: null }),
        row({ status: "revoked" }),
        "bozuk",
      ],
      error: null,
    }),
  });
  const accounts = await listGoogleCalendarAccounts(db);
  assert.deepEqual(calls, [{ name: "list_google_calendar_accounts", args: undefined }]);
  assert.deepEqual(accounts, [
    {
      id: A,
      googleSub: "sub-a",
      email: "a@example.com",
      status: "active",
      lastError: null,
      isDefault: true,
      scopes: [EVENTS, CALENDARLIST],
      capabilities: { calendar: true, tasks: false },
      calendarIds: null,
      connectedAt: "2026-11-20T10:00:00+00:00",
      createdAt: "2026-11-11T10:00:00+00:00",
    },
    {
      id: B,
      googleSub: "sub-b",
      email: "b@example.com",
      status: "needs_reauth",
      lastError: "invalid_grant",
      isDefault: false,
      scopes: [EVENTS, CALENDARLIST, TASKS],
      capabilities: { calendar: true, tasks: true },
      calendarIds: [],
      connectedAt: "2026-11-20T10:00:00+00:00",
      createdAt: "2026-11-21T10:00:00+00:00",
    },
  ]);

  // İstemci görünümünde Google kimliği ve ham kapsamlar yok.
  assert.deepEqual(Object.keys(toGoogleCalendarAccountView(accounts[0])).sort(), [
    "calendarIds",
    "capabilities",
    "connectedAt",
    "email",
    "id",
    "isDefault",
    "lastError",
    "status",
  ]);

  assert.deepEqual(await listGoogleCalendarAccounts(fakeDb().db), []);
});

test("yetenek: kullanılabilirlik etkin bağlantı + izin ister", () => {
  assert.deepEqual(accountCapabilities([EVENTS]), { calendar: false, tasks: false });
  assert.deepEqual(accountCapabilities([TASKS, EVENTS, CALENDARLIST]), { calendar: true, tasks: true });
  const capabilities = { calendar: true, tasks: true };
  assert.equal(canUseGoogleAccount({ status: "active", capabilities }, "tasks"), true);
  assert.equal(canUseGoogleAccount({ status: "needs_reauth", capabilities }, "tasks"), false);
  assert.equal(canUseGoogleAccount({ status: "active", capabilities: { calendar: true, tasks: false } }, "tasks"), false);
});

test("hesap çözme: kimlik yoksa varsayılan (yoksa en eski); verilen kimlik listede yoksa null (varsayılana düşmez)", () => {
  const accounts = [
    { id: B, isDefault: false, createdAt: "2026-11-21T10:00:00+00:00" },
    { id: A, isDefault: true, createdAt: "2026-11-22T10:00:00+00:00" },
  ];
  for (const missing of [null, undefined, ""]) assert.equal(resolveGoogleAccount(accounts, missing)?.id, A);
  assert.equal(resolveGoogleAccount(accounts, B)?.id, B);
  assert.equal(resolveGoogleAccount(accounts, "cccccccc-cccc-4ccc-8ccc-cccccccccccc"), null);
  // Varsayılan işaretli hesap yoksa (olmaması gerekir) en eski hesap.
  assert.equal(pickDefaultGoogleAccount(accounts.map((account) => ({ ...account, isDefault: false })))?.id, B);
  assert.equal(pickDefaultGoogleAccount([]), null);
});

test("seçim toplamı: null (birincil) 1, [] 0", () => {
  assert.equal(displaySelectionCount(null), 1);
  assert.equal(displaySelectionCount([]), 0);
  assert.equal(totalDisplaySelection([{ calendarIds: null }, { calendarIds: ["x", "y"] }, { calendarIds: [] }]), 3);
});

test("kimlik bilgisi: null kimlik varsayılanı ister; çözülen hesap kimliği döner; needs_reauth'ta şifreli metin yok", async () => {
  const { db, calls } = fakeDb({
    get_google_calendar_account_credentials: (args) => ({
      data:
        args.p_account_id === B
          ? { id: B, status: "needs_reauth", ciphertext: "x", key_id: "k", google_sub: "sub-b", google_email: "b@example.com", is_default: false, scopes: [] }
          : { id: A, status: "active", ciphertext: "v1.k.iv.tag.ct", key_id: "k1", google_sub: "sub-a", google_email: "a@example.com", is_default: true, scopes: [EVENTS] },
      error: null,
    }),
  });
  assert.deepEqual(await readGoogleCalendarAccountCredentials(db, null), {
    accountId: A,
    status: "active",
    ciphertext: "v1.k.iv.tag.ct",
    keyId: "k1",
    googleSub: "sub-a",
    email: "a@example.com",
    isDefault: true,
    scopes: [EVENTS],
  });
  const reauth = await readGoogleCalendarAccountCredentials(db, B);
  assert.equal(reauth.ciphertext, null);
  assert.equal(reauth.keyId, null);
  assert.deepEqual(calls.map((call) => call.args), [{ p_account_id: null }, { p_account_id: B }]);
  assert.equal(await readGoogleCalendarAccountCredentials(fakeDb().db, A), null);
});

test("kayıt ve seçim yazma: sınır hatası 54000 ile ayırt edilir; toplu seçim tek RPC'de", async () => {
  const saved = fakeDb({ save_google_calendar_account: () => ({ data: { id: B, created: true, is_default: false }, error: null }) });
  assert.deepEqual(
    await saveGoogleCalendarAccount(saved.db, { googleSub: "s", googleEmail: "e@example.com", scopes: [EVENTS], ciphertext: "c", keyId: "k" }),
    { accountId: B, created: true, isDefault: false },
  );

  const limited = fakeDb({ save_google_calendar_account: () => ({ data: null, error: { code: "54000", details: "account_limit" } }) });
  const limitError = await silenced(() =>
    saveGoogleCalendarAccount(limited.db, { googleSub: "s", googleEmail: "e", scopes: [], ciphertext: "c", keyId: "k" }).catch((error) => error),
  );
  assert.equal(isGoogleCalendarLimitError(limitError), true);

  const invalid = fakeDb({ set_google_calendar_account_display_calendars: () => ({ data: null, error: { code: "22023" } }) });
  const invalidError = await silenced(() => saveGoogleCalendarAccountDisplayCalendars(invalid.db, A, ["x y"]).catch((error) => error));
  assert.equal(isGoogleCalendarLimitError(invalidError), false);
  assert.equal(invalidError.dbCode, "22023");

  const batch = fakeDb({ set_google_calendar_display_selections: () => ({ data: true, error: null }) });
  assert.equal(
    await saveGoogleCalendarDisplaySelections(batch.db, [
      { accountId: A, calendarIds: ["a@example.com"] },
      { accountId: B, calendarIds: null },
    ]),
    true,
  );
  assert.deepEqual(batch.calls, [
    {
      name: "set_google_calendar_display_selections",
      args: {
        p_selections: [
          { account_id: A, calendar_ids: ["a@example.com"] },
          { account_id: B, calendar_ids: null },
        ],
      },
    },
  ]);
});
