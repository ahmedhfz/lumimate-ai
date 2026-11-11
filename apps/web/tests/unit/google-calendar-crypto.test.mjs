import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import test from "node:test";

import {
  getGoogleCalendarConfig,
  isGoogleCalendarEnabled,
  parseIntegrationKey,
} from "../../lib/integrations/google-calendar/config.ts";
import {
  decryptRefreshToken,
  encryptRefreshToken,
  openStateCookie,
  pkceChallenge,
  sealStateCookie,
  timingSafeEqualString,
  tokenKeyId,
  TokenCryptoError,
} from "../../lib/integrations/google-calendar/crypto.ts";

// Refresh token şifrelemesi (AES-256-GCM, kullanıcıya bağlı AAD, anahtar döndürme), durum çerezi, yapılandırma bayrağı
// ve scripts/validate-env.mjs kuralları. Ağ yok.

const KEY_A = Buffer.alloc(32, 1);
const KEY_B = Buffer.alloc(32, 2);
const USER = "11111111-1111-4111-8111-111111111111";
const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const REFRESH = "1//0g-refresh-token-sentinel";

function cryptoCode(fn) {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof TokenCryptoError, `beklenmeyen hata: ${error}`);
    assert.equal(error.message.includes(REFRESH), false);
    return error.code;
  }
  assert.fail("hata bekleniyordu");
}

test("şifreleme: tam tur; biçim v1.<kid>.<iv>.<tag>.<ct>, kid = sha256(anahtar) ilk 8 hex, düz metin görünmez", () => {
  const { ciphertext, keyId } = encryptRefreshToken(REFRESH, USER, KEY_A);
  const parts = ciphertext.split(".");

  assert.equal(parts.length, 5);
  assert.equal(parts[0], "v1");
  assert.equal(parts[1], createHash("sha256").update(KEY_A).digest("hex").slice(0, 8));
  assert.equal(keyId, parts[1]);
  assert.equal(keyId, tokenKeyId(KEY_A));
  for (const part of parts.slice(2)) assert.match(part, /^[A-Za-z0-9_-]+$/);
  assert.equal(Buffer.from(parts[2], "base64url").length, 12);
  assert.equal(Buffer.from(parts[3], "base64url").length, 16);
  assert.equal(ciphertext.includes(REFRESH), false);

  const decrypted = decryptRefreshToken(ciphertext, USER, { current: KEY_A });
  assert.deepEqual(decrypted, { plaintext: REFRESH, keyId, usedPreviousKey: false });

  // Her şifreleme yeni IV kullanır.
  assert.notEqual(encryptRefreshToken(REFRESH, USER, KEY_A).ciphertext, ciphertext);
});

test("şifreleme: başka kullanıcının AAD'si, bozulmuş etiket/metin ya da yanlış anahtar çözülemez", () => {
  const { ciphertext } = encryptRefreshToken(REFRESH, USER, KEY_A);
  const parts = ciphertext.split(".");

  assert.equal(cryptoCode(() => decryptRefreshToken(ciphertext, OTHER_USER, { current: KEY_A })), "auth_failed");

  const tag = Buffer.from(parts[3], "base64url");
  tag[0] ^= 0xff;
  const badTag = [...parts.slice(0, 3), tag.toString("base64url"), parts[4]].join(".");
  assert.equal(cryptoCode(() => decryptRefreshToken(badTag, USER, { current: KEY_A })), "auth_failed");

  const ct = Buffer.from(parts[4], "base64url");
  ct[0] ^= 0x01;
  const badCt = [...parts.slice(0, 4), ct.toString("base64url")].join(".");
  assert.equal(cryptoCode(() => decryptRefreshToken(badCt, USER, { current: KEY_A })), "auth_failed");

  // kid'i başka anahtarınkiyle değiştirip o anahtarla çözmeye zorlamak da etiket denetiminde düşer.
  const forgedKid = ["v1", tokenKeyId(KEY_B), ...parts.slice(2)].join(".");
  assert.equal(cryptoCode(() => decryptRefreshToken(forgedKid, USER, { current: KEY_B })), "auth_failed");

  // Tanınmayan anahtar kimliği.
  assert.equal(cryptoCode(() => decryptRefreshToken(ciphertext, USER, { current: KEY_B })), "unknown_key");
});

test("şifreleme: önceki anahtarla çözülür, usedPreviousKey ile yeniden şifreleme istenir; yeni metin yeni anahtarla açılır", () => {
  const old = encryptRefreshToken(REFRESH, USER, KEY_A);
  const decrypted = decryptRefreshToken(old.ciphertext, USER, { current: KEY_B, previous: KEY_A });

  assert.equal(decrypted.plaintext, REFRESH);
  assert.equal(decrypted.usedPreviousKey, true);
  assert.equal(decrypted.keyId, tokenKeyId(KEY_A));

  const reencrypted = encryptRefreshToken(decrypted.plaintext, USER, KEY_B);
  assert.equal(reencrypted.keyId, tokenKeyId(KEY_B));
  assert.deepEqual(decryptRefreshToken(reencrypted.ciphertext, USER, { current: KEY_B, previous: KEY_A }), {
    plaintext: REFRESH,
    keyId: tokenKeyId(KEY_B),
    usedPreviousKey: false,
  });
});

test("şifreleme: bozuk biçimler malformed; geçersiz anahtar uzunluğu reddedilir", () => {
  const { ciphertext } = encryptRefreshToken(REFRESH, USER, KEY_A);
  const parts = ciphertext.split(".");
  const malformed = [
    "",
    "v1",
    "v2." + parts.slice(1).join("."),
    ["v1", "XYZ12345", ...parts.slice(2)].join("."),
    [...parts.slice(0, 2), "short", ...parts.slice(3)].join("."),
    [...parts.slice(0, 3), "a+b/", parts[4]].join("."),
    [...parts.slice(0, 4), ""].join("."),
    ciphertext + ".extra",
  ];
  for (const value of malformed) {
    assert.equal(cryptoCode(() => decryptRefreshToken(value, USER, { current: KEY_A })), "malformed", value);
  }

  assert.equal(cryptoCode(() => encryptRefreshToken(REFRESH, USER, Buffer.alloc(16))), "invalid_key");
  assert.equal(cryptoCode(() => encryptRefreshToken(REFRESH, "", KEY_A)), "malformed");
});

test("durum çerezi: ayrı (HKDF) anahtarla şifrelenir; refresh token metniyle karışmaz, bozulursa null", () => {
  const payload = { state: "s".repeat(43), verifier: "v".repeat(43), uid: USER, iat: 1_700_000_000 };
  const sealed = sealStateCookie(payload, KEY_A);

  assert.match(sealed, /^s1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.equal(sealed.includes(USER), false);
  assert.deepEqual(openStateCookie(sealed, KEY_A), payload);
  assert.equal(openStateCookie(sealed, KEY_B), null);
  assert.equal(openStateCookie(sealed.slice(0, -2) + "AA", KEY_A), null);
  assert.equal(openStateCookie(undefined, KEY_A), null);
  assert.equal(openStateCookie("x".repeat(5000), KEY_A), null);

  // Refresh token şifreli metnindeki iv/tag/ct durum çerezi olarak açılamaz (anahtar ve AAD ayrı).
  const [, , iv, tag, ct] = encryptRefreshToken(REFRESH, USER, KEY_A).ciphertext.split(".");
  assert.equal(openStateCookie(["s1", iv, tag, ct].join("."), KEY_A), null);
});

test("PKCE S256 ve sabit zamanlı karşılaştırma", () => {
  // RFC 7636 Ek B örneği.
  assert.equal(
    pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
  assert.equal(timingSafeEqualString("abc", "abc"), true);
  assert.equal(timingSafeEqualString("abc", "abd"), false);
  assert.equal(timingSafeEqualString("abc", "abcd"), false);
  assert.equal(timingSafeEqualString("abc", undefined), false);
});

const VALID_ENV = {
  GOOGLE_CALENDAR_CLIENT_ID: "client-id.apps.googleusercontent.com",
  GOOGLE_CALENDAR_CLIENT_SECRET: "client-secret-sentinel",
  GOOGLE_CALENDAR_REDIRECT_URI: "https://app.lumimateai.com/api/integrations/google-calendar/callback",
  INTEGRATION_TOKEN_KEY: KEY_A.toString("base64"),
};

test("yapılandırma: dördü birden geçerliyse açık; kısmi, kısa anahtar ya da http dönüş adresi kapalı; sır yazdırılmaz", () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal(isGoogleCalendarEnabled({}), false);
    assert.equal(isGoogleCalendarEnabled(VALID_ENV), true);
    assert.equal(isGoogleCalendarEnabled({ ...VALID_ENV, GOOGLE_CALENDAR_CLIENT_SECRET: " " }), false);
    assert.equal(isGoogleCalendarEnabled({ ...VALID_ENV, INTEGRATION_TOKEN_KEY: Buffer.alloc(16).toString("base64") }), false);
    assert.equal(
      isGoogleCalendarEnabled({ ...VALID_ENV, GOOGLE_CALENDAR_REDIRECT_URI: "http://app.lumimateai.com/api/integrations/google-calendar/callback" }),
      false,
    );
    assert.equal(
      isGoogleCalendarEnabled({ ...VALID_ENV, GOOGLE_CALENDAR_REDIRECT_URI: "https://app.lumimateai.com/auth/callback" }),
      false,
    );
    assert.equal(
      isGoogleCalendarEnabled({ ...VALID_ENV, GOOGLE_CALENDAR_REDIRECT_URI: "http://localhost:3000/api/integrations/google-calendar/callback" }),
      true,
    );
    assert.equal(isGoogleCalendarEnabled({ ...VALID_ENV, INTEGRATION_TOKEN_KEY_PREVIOUS: "kısa" }), false);
  } finally {
    console.error = originalError;
  }

  const config = getGoogleCalendarConfig({ ...VALID_ENV, INTEGRATION_TOKEN_KEY_PREVIOUS: KEY_B.toString("base64url") });
  assert.equal(config.appOrigin, "https://app.lumimateai.com");
  assert.equal(config.secureCookies, true);
  assert.ok(config.previousTokenKey.equals(KEY_B));
  for (const printed of [JSON.stringify(config), inspect(config), String(JSON.stringify({ config }))]) {
    assert.equal(printed.includes("client-secret-sentinel"), false);
    assert.equal(printed.includes("tokenKey"), false);
  }
  assert.equal(parseIntegrationKey(KEY_A.toString("base64"))?.length, 32);
  assert.equal(parseIntegrationKey("not base64!"), null);
});

const VALIDATE_ENV = fileURLToPath(new URL("../../../../scripts/validate-env.mjs", import.meta.url));

function runValidateEnv(extraEnv) {
  // Ebeveyn ortamı devralınmaz: yalnız sistem değişkenleri + test değerleri (yerel .env değerleri karışmasın).
  const env = { PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "", ...extraEnv };
  const result = spawnSync(process.execPath, [VALIDATE_ENV, "build"], { env, encoding: "utf8" });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

test("validate-env: Google Calendar env'i opsiyonel; kısmi yapılandırma, kısa anahtar, http dönüş adresi ve public sır reddedilir", () => {
  assert.equal(runValidateEnv({}).status, 0);
  assert.equal(runValidateEnv(VALID_ENV).status, 0);
  assert.equal(
    runValidateEnv({ ...VALID_ENV, GOOGLE_CALENDAR_REDIRECT_URI: "http://localhost:3000/api/integrations/google-calendar/callback" }).status,
    0,
  );

  let result = runValidateEnv({ GOOGLE_CALENDAR_CLIENT_ID: VALID_ENV.GOOGLE_CALENDAR_CLIENT_ID });
  assert.equal(result.status, 1);
  assert.match(result.output, /dördü birlikte/);
  assert.match(result.output, /GOOGLE_CALENDAR_CLIENT_SECRET/);

  result = runValidateEnv({ ...VALID_ENV, INTEGRATION_TOKEN_KEY: Buffer.alloc(16, 9).toString("base64") });
  assert.equal(result.status, 1);
  assert.match(result.output, /INTEGRATION_TOKEN_KEY base64 çözülünce tam 32 bayt/);

  result = runValidateEnv({
    ...VALID_ENV,
    GOOGLE_CALENDAR_REDIRECT_URI: "http://app.lumimateai.com/api/integrations/google-calendar/callback",
  });
  assert.equal(result.status, 1);
  assert.match(result.output, /GOOGLE_CALENDAR_REDIRECT_URI: https olmalı/);

  result = runValidateEnv({ ...VALID_ENV, GOOGLE_CALENDAR_REDIRECT_URI: "https://app.lumimateai.com/callback" });
  assert.equal(result.status, 1);
  assert.match(result.output, /yol \/api\/integrations\/google-calendar\/callback olmalı/);

  result = runValidateEnv({ ...VALID_ENV, NEXT_PUBLIC_INTEGRATION_TOKEN_KEY: VALID_ENV.INTEGRATION_TOKEN_KEY });
  assert.equal(result.status, 1);
  assert.match(result.output, /NEXT_PUBLIC_INTEGRATION_TOKEN_KEY/);

  result = runValidateEnv({ EXPO_PUBLIC_GOOGLE_CALENDAR_CLIENT_SECRET: "x" });
  assert.equal(result.status, 1);

  // Hata çıktısı değerleri yazmaz.
  for (const value of [VALID_ENV.GOOGLE_CALENDAR_CLIENT_SECRET, VALID_ENV.INTEGRATION_TOKEN_KEY]) {
    assert.equal(result.output.includes(value), false);
  }
});
