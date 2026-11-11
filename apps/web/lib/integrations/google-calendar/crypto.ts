/**
 * Google Calendar refresh token'ının ve OAuth durum çerezinin şifrelenmesi (yalnız sunucu, Node `crypto`).
 *
 * Refresh token: AES-256-GCM, anahtar `INTEGRATION_TOKEN_KEY` (32 bayt). AAD `gcal:v1:<user_id>`: şifreli metin başka
 * bir kullanıcının satırına taşınırsa çözülemez. Biçim `v1.<kid>.<iv>.<tag>.<ct>` (base64url); `kid` anahtarın SHA-256
 * özetinin ilk 8 hex karakteridir (anahtarın kendisini açığa vurmaz, döndürmede hangi anahtarın kullanılacağını seçer).
 *
 * Durum çerezi: aynı ana anahtardan HKDF ile türetilmiş AYRI bir anahtar ve ayrı AAD; çerez içeriği refresh token
 * şifreli metniyle karıştırılamaz. Bu modülün hataları şifreli ya da düz metin içermez.
 */

import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

const TOKEN_FORMAT_VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const KID_PATTERN = /^[0-9a-f]{8}$/;
const STATE_COOKIE_VERSION = "s1";
const STATE_COOKIE_AAD = Buffer.from("gcal:oauth-state:v1", "utf8");
const STATE_KEY_INFO = Buffer.from("lumimate:gcal:oauth-state-key:v1", "utf8");

export type TokenCryptoErrorCode = "malformed" | "unknown_key" | "auth_failed" | "invalid_key";

/** Çözme/şifreleme hatası. Mesaj sabittir; girdi ya da anahtar içermez. */
export class TokenCryptoError extends Error {
  readonly code: TokenCryptoErrorCode;

  constructor(code: TokenCryptoErrorCode) {
    super(`Google Calendar token crypto failed: ${code}`);
    this.name = "TokenCryptoError";
    this.code = code;
  }
}

export type TokenKeys = {
  current: Buffer;
  previous?: Buffer | null;
};

export type EncryptedToken = {
  ciphertext: string;
  keyId: string;
};

export type DecryptedToken = {
  plaintext: string;
  keyId: string;
  /** Önceki anahtarla çözüldü: çağıran mevcut anahtarla yeniden şifreleyip CAS ile yazmalı (tembel geçiş). */
  usedPreviousKey: boolean;
};

function assertKey(key: Buffer) {
  if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) throw new TokenCryptoError("invalid_key");
}

/** Anahtar kimliği: SHA-256 özetinin ilk 8 hex karakteri. */
export function tokenKeyId(key: Buffer): string {
  assertKey(key);
  return createHash("sha256").update(key).digest("hex").slice(0, 8);
}

function tokenAad(userId: string): Buffer {
  if (typeof userId !== "string" || !userId) throw new TokenCryptoError("malformed");
  return Buffer.from(`gcal:${TOKEN_FORMAT_VERSION}:${userId}`, "utf8");
}

function decodeSegment(segment: string, expectedBytes?: number): Buffer {
  if (!segment || !BASE64URL_PATTERN.test(segment)) throw new TokenCryptoError("malformed");
  const bytes = Buffer.from(segment, "base64url");
  if (bytes.length === 0 || (expectedBytes !== undefined && bytes.length !== expectedBytes)) {
    throw new TokenCryptoError("malformed");
  }
  return bytes;
}

function seal(key: Buffer, aad: Buffer, plaintext: string) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return { iv, tag: cipher.getAuthTag(), ct };
}

function open(key: Buffer, aad: Buffer, iv: Buffer, tag: Buffer, ct: Buffer): string {
  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch {
    throw new TokenCryptoError("auth_failed");
  }
}

/** Refresh token'ı kullanıcıya bağlı AAD ile şifreler. */
export function encryptRefreshToken(plaintext: string, userId: string, key: Buffer): EncryptedToken {
  assertKey(key);
  if (typeof plaintext !== "string" || !plaintext) throw new TokenCryptoError("malformed");
  const keyId = tokenKeyId(key);
  const { iv, tag, ct } = seal(key, tokenAad(userId), plaintext);
  const ciphertext = [TOKEN_FORMAT_VERSION, keyId, iv, tag, ct]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(".");
  return { ciphertext, keyId };
}

/**
 * Şifreli metindeki `kid`'e göre mevcut ya da önceki anahtarı seçip çözer. Biçim bozuksa `malformed`, anahtar
 * tanınmıyorsa `unknown_key`, etiket/AAD/anahtar uyuşmuyorsa `auth_failed` fırlatır.
 */
export function decryptRefreshToken(ciphertext: string, userId: string, keys: TokenKeys): DecryptedToken {
  assertKey(keys.current);
  if (keys.previous) assertKey(keys.previous);
  if (typeof ciphertext !== "string") throw new TokenCryptoError("malformed");

  const parts = ciphertext.split(".");
  if (parts.length !== 5 || parts[0] !== TOKEN_FORMAT_VERSION || !KID_PATTERN.test(parts[1])) {
    throw new TokenCryptoError("malformed");
  }
  const [, keyId, ivPart, tagPart, ctPart] = parts;
  const iv = decodeSegment(ivPart, IV_BYTES);
  const tag = decodeSegment(tagPart, TAG_BYTES);
  const ct = decodeSegment(ctPart);

  let key: Buffer;
  let usedPreviousKey = false;
  if (keyId === tokenKeyId(keys.current)) {
    key = keys.current;
  } else if (keys.previous && keyId === tokenKeyId(keys.previous)) {
    key = keys.previous;
    usedPreviousKey = true;
  } else {
    throw new TokenCryptoError("unknown_key");
  }

  const plaintext = open(key, tokenAad(userId), iv, tag, ct);
  if (!plaintext) throw new TokenCryptoError("malformed");
  return { plaintext, keyId, usedPreviousKey };
}

/** Sabit zamanlı dize karşılaştırması (uzunluk farkı da sızdırılmaz: iki tarafın SHA-256 özeti karşılaştırılır). */
export function timingSafeEqualString(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const left = createHash("sha256").update(a, "utf8").digest();
  const right = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(left, right);
}

/** Kriptografik rastgele base64url dize (`bytes` bayt). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** PKCE S256 challenge: BASE64URL(SHA256(verifier)), dolgu yok. */
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

function stateCookieKey(masterKey: Buffer): Buffer {
  assertKey(masterKey);
  return Buffer.from(hkdfSync("sha256", masterKey, Buffer.alloc(0), STATE_KEY_INFO, KEY_BYTES));
}

/** Durum çerezini şifreler: `s1.<iv>.<tag>.<ct>` (base64url). İçerik JSON'dur. */
export function sealStateCookie(payload: unknown, masterKey: Buffer): string {
  const { iv, tag, ct } = seal(stateCookieKey(masterKey), STATE_COOKIE_AAD, JSON.stringify(payload));
  return [STATE_COOKIE_VERSION, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

/** Durum çerezini çözer; biçim, etiket ya da anahtar uyuşmazlığında null (hata fırlatmaz). */
export function openStateCookie(value: string | undefined | null, masterKey: Buffer): unknown {
  if (typeof value !== "string" || value.length > 4096) return null;
  const parts = value.split(".");
  if (parts.length !== 4 || parts[0] !== STATE_COOKIE_VERSION) return null;
  try {
    const iv = decodeSegment(parts[1], IV_BYTES);
    const tag = decodeSegment(parts[2], TAG_BYTES);
    const ct = decodeSegment(parts[3]);
    return JSON.parse(open(stateCookieKey(masterKey), STATE_COOKIE_AAD, iv, tag, ct)) as unknown;
  } catch {
    return null;
  }
}
