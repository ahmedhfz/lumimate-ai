import assert from "node:assert/strict";
import test from "node:test";

import { createGoogleCalendarAuth } from "../../lib/integrations/google-calendar/auth.ts";
import { getGoogleCalendarConfig } from "../../lib/integrations/google-calendar/config.ts";
import { decryptRefreshToken, encryptRefreshToken } from "../../lib/integrations/google-calendar/crypto.ts";
import { GoogleCalendarError } from "../../lib/integrations/google-calendar/errors.ts";

// createGoogleCalendarAuth: tur içi access token önbelleği, yenileme, refresh token rotasyonu (CAS), anahtar
// döndürmede tembel yeniden şifreleme, invalid_grant / çözme hatası / eksik kapsam → needs_reauth + tipli hata.
// Supabase ve Google (fetch) sahtedir.

const USER_ID = "11111111-1111-4111-8111-111111111111";
const KEY = Buffer.alloc(32, 3);
const OLD_KEY = Buffer.alloc(32, 4);
const REFRESH = "1//refresh-current";
const EVENTS = "https://www.googleapis.com/auth/calendar.events";
const CALENDARLIST = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const ENV = {
  GOOGLE_CALENDAR_CLIENT_ID: "client-id.apps.googleusercontent.com",
  GOOGLE_CALENDAR_CLIENT_SECRET: "client-secret",
  GOOGLE_CALENDAR_REDIRECT_URI: "https://app.lumimateai.com/api/integrations/google-calendar/callback",
  INTEGRATION_TOKEN_KEY: KEY.toString("base64"),
};

function config(extra = {}) {
  return getGoogleCalendarConfig({ ...ENV, ...extra });
}

const ACCOUNT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_ACCOUNT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

/** `get_google_calendar_account_credentials` cevabı; `id` çözülen hesaptır (kimlik verilmezse varsayılan). */
function credentials(ciphertext, overrides = {}) {
  return {
    id: ACCOUNT_ID,
    status: "active",
    ciphertext,
    key_id: ciphertext?.split(".")[1] ?? null,
    google_sub: "sub-1",
    google_email: "person@example.com",
    is_default: true,
    scopes: [EVENTS, CALENDARLIST],
    ...overrides,
  };
}

/** Sahte Supabase istemcisi: yalnız rpc. handlers[name](args) → { data, error }. */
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

/** Sahte token uç noktası. respond(body, index) → { status, json } ya da "network". */
function fakeTokenEndpoint(respond) {
  const calls = [];
  const fetch = async (url, init) => {
    assert.equal(String(url), "https://oauth2.googleapis.com/token");
    const body = new URLSearchParams(String(init.body));
    calls.push(body);
    const result = respond(body, calls.length - 1);
    if (result === "network") throw new TypeError("fetch failed");
    return new Response(JSON.stringify(result.json), { status: result.status });
  };
  return { fetch, calls };
}

const ok = (overrides = {}) => ({
  status: 200,
  json: { access_token: `ya29.token`, expires_in: 3599, scope: `${EVENTS} ${CALENDARLIST} openid`, token_type: "Bearer", ...overrides },
});

async function rejectsWith(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof GoogleCalendarError, `GoogleCalendarError bekleniyordu: ${error}`);
    assert.equal(error.code, code);
    return true;
  });
}

const silence = () => {
  const original = console.error;
  const lines = [];
  console.error = (...args) => lines.push(args.map(String).join(" "));
  return { lines, restore: () => (console.error = original) };
};

test("önbellek: tur içinde tek yenileme (eşzamanlı çağrılar da birleşir); refreshAccessToken zorla yeniler", async () => {
  const { ciphertext } = encryptRefreshToken(REFRESH, USER_ID, KEY);
  const { db, calls } = fakeDb({ get_google_calendar_account_credentials: () => ({ data: credentials(ciphertext), error: null }) });
  let issued = 0;
  const google = fakeTokenEndpoint(() => ok({ access_token: `ya29.token-${++issued}` }));
  const auth = createGoogleCalendarAuth(db, USER_ID, { config: config(), fetch: google.fetch });

  const [first, second] = await Promise.all([auth.getAccessToken(), auth.getAccessToken()]);
  assert.equal(first, "ya29.token-1");
  assert.equal(second, "ya29.token-1");
  assert.equal(await auth.getAccessToken(), "ya29.token-1");
  assert.equal(google.calls.length, 1);
  assert.deepEqual(Object.fromEntries(google.calls[0]), {
    grant_type: "refresh_token",
    refresh_token: REFRESH,
    client_id: ENV.GOOGLE_CALENDAR_CLIENT_ID,
    client_secret: ENV.GOOGLE_CALENDAR_CLIENT_SECRET,
  });

  assert.equal(await auth.refreshAccessToken(), "ya29.token-2");
  assert.equal(await auth.getAccessToken(), "ya29.token-2");
  assert.equal(google.calls.length, 2);
  // Kimlik bilgisi tur başına bir kez okunur; access token veritabanına yazılmaz.
  assert.deepEqual(calls.map((call) => call.name), ["get_google_calendar_account_credentials"]);
});

test("önbellek: süresine 60 sn kala yeniden yenilenir", async () => {
  const { ciphertext } = encryptRefreshToken(REFRESH, USER_ID, KEY);
  const { db } = fakeDb({ get_google_calendar_account_credentials: () => ({ data: credentials(ciphertext), error: null }) });
  let issued = 0;
  const google = fakeTokenEndpoint(() => ok({ access_token: `ya29.t${++issued}`, expires_in: 120 }));
  let clock = 1_000_000;
  const auth = createGoogleCalendarAuth(db, USER_ID, { config: config(), fetch: google.fetch, now: () => clock });

  assert.equal(await auth.getAccessToken(), "ya29.t1");
  clock += 59_000;
  assert.equal(await auth.getAccessToken(), "ya29.t1");
  clock += 2_000;
  assert.equal(await auth.getAccessToken(), "ya29.t2");
});

test("rotasyon: yanıtta yeni refresh token gelirse CAS ile yazılır ve sonraki yenilemede o kullanılır", async () => {
  const { ciphertext } = encryptRefreshToken(REFRESH, USER_ID, KEY);
  const { db, calls } = fakeDb({
    get_google_calendar_account_credentials: () => ({ data: credentials(ciphertext), error: null }),
    replace_google_calendar_account_token: () => ({ data: true, error: null }),
  });
  const google = fakeTokenEndpoint((_, index) => (index === 0 ? ok({ refresh_token: "1//refresh-rotated" }) : ok()));
  const auth = createGoogleCalendarAuth(db, USER_ID, { config: config(), fetch: google.fetch });

  await auth.getAccessToken();
  const [replace] = calls.filter((call) => call.name === "replace_google_calendar_account_token");
  assert.ok(replace, "CAS çağrılmalı");
  assert.equal(replace.args.p_expected_ciphertext, ciphertext);
  assert.equal(replace.args.p_account_id, ACCOUNT_ID, "CAS çözülen hesaba gider");
  assert.equal(replace.args.p_ciphertext.includes("1//refresh-rotated"), false);
  assert.equal(decryptRefreshToken(replace.args.p_ciphertext, USER_ID, { current: KEY }).plaintext, "1//refresh-rotated");

  await auth.refreshAccessToken();
  assert.equal(google.calls[1].get("refresh_token"), "1//refresh-rotated");
});

test("rotasyon: CAS kaybedilirse (satır arada değişti) satıra dokunulmaz, tur yeni token'la sürer", async () => {
  const { ciphertext } = encryptRefreshToken(REFRESH, USER_ID, KEY);
  const { db, calls } = fakeDb({
    get_google_calendar_account_credentials: () => ({ data: credentials(ciphertext), error: null }),
    replace_google_calendar_account_token: () => ({ data: false, error: null }),
    mark_google_calendar_account_needs_reauth: () => ({ data: null, error: null }),
  });
  const google = fakeTokenEndpoint((_, index) =>
    index === 0 ? ok({ refresh_token: "1//refresh-rotated" }) : { status: 400, json: { error: "invalid_grant" } },
  );
  const log = silence();
  try {
    const auth = createGoogleCalendarAuth(db, USER_ID, { config: config(), fetch: google.fetch });
    await auth.getAccessToken();
    await rejectsWith(auth.refreshAccessToken(), "reauth");
  } finally {
    log.restore();
  }
  // needs_reauth işaretlemesi turun okuduğu (eski) şifreli metinle: arada yazılmış yeni bağlantıyı bozmaz.
  const [mark] = calls.filter((call) => call.name === "mark_google_calendar_account_needs_reauth");
  assert.deepEqual(mark.args, { p_account_id: ACCOUNT_ID, p_reason: "invalid_grant", p_expected_ciphertext: ciphertext });
});

test("invalid_grant → needs_reauth('invalid_grant', expected) ve GoogleCalendarError('reauth')", async () => {
  const { ciphertext } = encryptRefreshToken(REFRESH, USER_ID, KEY);
  const { db, calls } = fakeDb({ get_google_calendar_account_credentials: () => ({ data: credentials(ciphertext), error: null }) });
  const google = fakeTokenEndpoint(() => ({ status: 400, json: { error: "invalid_grant", error_description: "Token has been expired or revoked." } }));
  const log = silence();
  try {
    const auth = createGoogleCalendarAuth(db, USER_ID, { config: config(), fetch: google.fetch });
    await rejectsWith(auth.getAccessToken(), "reauth");
  } finally {
    log.restore();
  }
  const marks = calls.filter((call) => call.name === "mark_google_calendar_account_needs_reauth");
  assert.deepEqual(marks.map((call) => call.args), [{ p_account_id: ACCOUNT_ID, p_reason: "invalid_grant", p_expected_ciphertext: ciphertext }]);
  assert.equal(log.lines.some((line) => line.includes("expired or revoked")), false);
});

test("çözme hatası (başka anahtar, başka kullanıcının AAD'si, bozuk biçim) → needs_reauth('decrypt_failed'); Google'a gidilmez", async () => {
  const variants = [
    encryptRefreshToken(REFRESH, USER_ID, Buffer.alloc(32, 9)).ciphertext,
    encryptRefreshToken(REFRESH, "22222222-2222-4222-8222-222222222222", KEY).ciphertext,
    "v1.deadbeef.bozuk",
  ];
  for (const ciphertext of variants) {
    const { db, calls } = fakeDb({ get_google_calendar_account_credentials: () => ({ data: credentials(ciphertext), error: null }) });
    const google = fakeTokenEndpoint(() => ok());
    const log = silence();
    try {
      const auth = createGoogleCalendarAuth(db, USER_ID, { config: config(), fetch: google.fetch });
      await rejectsWith(auth.getAccessToken(), "reauth");
    } finally {
      log.restore();
    }
    assert.equal(google.calls.length, 0);
    const [mark] = calls.filter((call) => call.name === "mark_google_calendar_account_needs_reauth");
    assert.deepEqual(mark.args, { p_account_id: ACCOUNT_ID, p_reason: "decrypt_failed", p_expected_ciphertext: ciphertext });
  }
});

test("anahtar döndürme: önceki anahtarla çözülen kayıt yeni anahtarla yeniden şifrelenip CAS ile yazılır", async () => {
  const old = encryptRefreshToken(REFRESH, USER_ID, OLD_KEY);
  const { db, calls } = fakeDb({
    get_google_calendar_account_credentials: () => ({ data: credentials(old.ciphertext), error: null }),
    replace_google_calendar_account_token: () => ({ data: true, error: null }),
  });
  const google = fakeTokenEndpoint(() => ok());
  const auth = createGoogleCalendarAuth(db, USER_ID, {
    config: config({ INTEGRATION_TOKEN_KEY_PREVIOUS: OLD_KEY.toString("base64") }),
    fetch: google.fetch,
  });

  assert.equal(await auth.getAccessToken(), "ya29.token");
  assert.equal(google.calls[0].get("refresh_token"), REFRESH);
  const [replace] = calls.filter((call) => call.name === "replace_google_calendar_account_token");
  assert.equal(replace.args.p_expected_ciphertext, old.ciphertext);
  assert.notEqual(replace.args.p_key_id, old.keyId);
  assert.deepEqual(decryptRefreshToken(replace.args.p_ciphertext, USER_ID, { current: KEY }), {
    plaintext: REFRESH,
    keyId: replace.args.p_key_id,
    usedPreviousKey: false,
  });
});

test("bağlantı yok ya da needs_reauth → reauth; Google'a gidilmez, işaretleme yapılmaz", async () => {
  for (const data of [null, credentials(null, { status: "needs_reauth", key_id: null })]) {
    const { db, calls } = fakeDb({ get_google_calendar_account_credentials: () => ({ data, error: null }) });
    const google = fakeTokenEndpoint(() => ok());
    const auth = createGoogleCalendarAuth(db, USER_ID, { config: config(), fetch: google.fetch });
    await rejectsWith(auth.getAccessToken(), "reauth");
    assert.equal(google.calls.length, 0);
    assert.equal(calls.filter((call) => call.name === "mark_google_calendar_account_needs_reauth").length, 0);
  }
});

test("geçici hatalar (ağ, 5xx, invalid_client, DB okuma) → unavailable; bağlantıya dokunulmaz", async () => {
  const { ciphertext } = encryptRefreshToken(REFRESH, USER_ID, KEY);
  for (const respond of [() => "network", () => ({ status: 503, json: {} }), () => ({ status: 401, json: { error: "invalid_client" } })]) {
    const { db, calls } = fakeDb({ get_google_calendar_account_credentials: () => ({ data: credentials(ciphertext), error: null }) });
    const log = silence();
    try {
      const auth = createGoogleCalendarAuth(db, USER_ID, { config: config(), fetch: fakeTokenEndpoint(respond).fetch });
      await rejectsWith(auth.getAccessToken(), "unavailable");
    } finally {
      log.restore();
    }
    assert.deepEqual(calls.map((call) => call.name), ["get_google_calendar_account_credentials"]);
  }

  const { db } = fakeDb({ get_google_calendar_account_credentials: () => ({ data: null, error: { code: "57014", message: "timeout" } }) });
  const log = silence();
  try {
    await rejectsWith(createGoogleCalendarAuth(db, USER_ID, { config: config(), fetch: fakeTokenEndpoint(() => ok()).fetch }).getAccessToken(), "unavailable");
  } finally {
    log.restore();
  }

  // Özellik yapılandırılmamış.
  await rejectsWith(createGoogleCalendarAuth(fakeDb().db, USER_ID, { config: null }).getAccessToken(), "unavailable");
});

test("yenileme yanıtında takvim kapsamı eksikse needs_reauth('scope_missing') ve reauth", async () => {
  const { ciphertext } = encryptRefreshToken(REFRESH, USER_ID, KEY);
  const { db, calls } = fakeDb({ get_google_calendar_account_credentials: () => ({ data: credentials(ciphertext), error: null }) });
  const google = fakeTokenEndpoint(() => ok({ scope: `openid ${CALENDARLIST}` }));
  const log = silence();
  try {
    await rejectsWith(createGoogleCalendarAuth(db, USER_ID, { config: config(), fetch: google.fetch }).getAccessToken(), "reauth");
  } finally {
    log.restore();
  }
  const [mark] = calls.filter((call) => call.name === "mark_google_calendar_account_needs_reauth");
  assert.deepEqual(mark.args, { p_account_id: ACCOUNT_ID, p_reason: "scope_missing", p_expected_ciphertext: ciphertext });
});

// --- Çok hesap -------------------------------------------------------------------------------------------------------

test("hesap: accountId verilmezse varsayılan hesap (p_account_id null) istenir; verilirse o hesap", async () => {
  const { ciphertext } = encryptRefreshToken(REFRESH, USER_ID, KEY);
  let fake = fakeDb({ get_google_calendar_account_credentials: () => ({ data: credentials(ciphertext), error: null }) });
  await createGoogleCalendarAuth(fake.db, USER_ID, { config: config(), fetch: fakeTokenEndpoint(() => ok()).fetch }).getAccessToken();
  assert.deepEqual(fake.calls.map((call) => call.args), [{ p_account_id: null }]);

  fake = fakeDb({
    get_google_calendar_account_credentials: () => ({ data: credentials(ciphertext, { id: OTHER_ACCOUNT_ID, is_default: false }), error: null }),
  });
  await createGoogleCalendarAuth(fake.db, USER_ID, {
    config: config(),
    fetch: fakeTokenEndpoint(() => ok()).fetch,
    accountId: OTHER_ACCOUNT_ID,
  }).getAccessToken();
  assert.deepEqual(fake.calls.map((call) => call.args), [{ p_account_id: OTHER_ACCOUNT_ID }]);
});

test("hesap: varsayılandan çözülen hesaba sabitlenir; işaretleme ve sonraki okuma aynı hesaba gider", async () => {
  const { ciphertext } = encryptRefreshToken(REFRESH, USER_ID, KEY);
  const { db, calls } = fakeDb({
    get_google_calendar_account_credentials: (args) => ({
      // İlk okuma varsayılanı (B) çözer; sonra varsayılan değişse bile kimlikle okunur.
      data: credentials(ciphertext, { id: OTHER_ACCOUNT_ID, is_default: args.p_account_id === null }),
      error: null,
    }),
    mark_google_calendar_account_needs_reauth: () => ({ data: true, error: null }),
  });
  const google = fakeTokenEndpoint(() => ({ status: 400, json: { error: "invalid_grant" } }));
  const log = silence();
  try {
    const auth = createGoogleCalendarAuth(db, USER_ID, { config: config(), fetch: google.fetch });
    await rejectsWith(auth.getAccessToken(), "reauth");
    await rejectsWith(auth.refreshAccessToken(), "reauth");
  } finally {
    log.restore();
  }
  const reads = calls.filter((call) => call.name === "get_google_calendar_account_credentials").map((call) => call.args);
  assert.deepEqual(reads, [{ p_account_id: null }, { p_account_id: OTHER_ACCOUNT_ID }]);
  const marks = calls.filter((call) => call.name === "mark_google_calendar_account_needs_reauth").map((call) => call.args.p_account_id);
  assert.deepEqual(marks, [OTHER_ACCOUNT_ID, OTHER_ACCOUNT_ID]);
});

test("hesap: verilen kimlikte hesap yoksa (silinmiş ya da başka kullanıcının) reauth; Google'a gidilmez", async () => {
  const { db, calls } = fakeDb({ get_google_calendar_account_credentials: () => ({ data: null, error: null }) });
  const google = fakeTokenEndpoint(() => ok());
  await rejectsWith(
    createGoogleCalendarAuth(db, USER_ID, { config: config(), fetch: google.fetch, accountId: OTHER_ACCOUNT_ID }).getAccessToken(),
    "reauth",
  );
  assert.equal(google.calls.length, 0);
  assert.deepEqual(calls.map((call) => call.name), ["get_google_calendar_account_credentials"]);
});
