// Ajan test hesabının kimlik kapısı. Test modunda (gerçek yazma) hiçbir şey bu kapıdan geçmeden açılmaz:
//
//   (a) kayıt test hesabının klasöründen okundu (ya da oradan yenilendi): bu süreçte session-store'un ürettiği nesne,
//       kaynağı `~/.lumimate-oturum-test/session.json` (`LIVE_TEST_SESSION_DIR`), gerçek hesabın klasörü değil;
//   (b) oturumun kimliği (`user.id` ve access token `sub`) ilk girişte sabitlenen test hesabı (`test-account.json`);
//   (c) sabitlenen hesap gerçek hesabın kayıtlı oturumundaki kimlik değil (yalnız karşılaştırılır, basılmaz);
//   (d) sunucu bu oturumun sahibini ajan test hesabı olarak tanıyor: test oturumunun access token'ıyla
//       `public.is_agent_test_account()` tam olarak `true` döner (satır yalnız admin SQL ile eklenir).
//
// Biri geçmezse `LiveSessionError("identity")`. Geçince donmuş bir kanıt nesnesi döner; yazma kalkanının test modu ve
// örnek veri araçları yalnız bu kanıtla çalışır (kanıt bu süreçte üretilmiş olmalı: `isVerifiedTestAccount`).
// Mesajlarda hiçbir kimlik ya da e-posta yoktur.

import {
  assertEnvMatchesSession,
  assertLocalTestIdentity,
  buildStorageState,
  canonicalPath,
  contextMinRemainingMs,
  ensureFreshSession,
  isLocalOrigin,
  LiveSessionError,
  readEnvValue,
  recordSource,
  remainingMs,
  sessionPaths,
  sessionUserId,
  type SessionRecord,
  type StorageStateObject,
} from "../session-store.ts";
import { repoRoot } from "../paths.ts";
import { join } from "node:path";

export type VerifiedTestAccount = Readonly<{
  /** Sabitlenen test hesabının kimliği (yalnız karşılaştırma için; basılmaz). */
  userId: string;
  supabaseUrl: string;
  verifiedAt: string;
}>;

const verified = new WeakSet<object>();

/** Bu süreçte `assertTestAccount`'un ürettiği kanıt mı (elle kurulmuş nesne değil). */
export function isVerifiedTestAccount(value: unknown): value is VerifiedTestAccount {
  return typeof value === "object" && value !== null && verified.has(value);
}

const CHECK_TIMEOUT_MS = 15_000;

function fail(message: string): never {
  throw new LiveSessionError(message, "identity");
}

/** (d) Sunucu işareti. Yalnız `true` geçer; ağ hatası, 4xx/5xx, `false`, başka değer hepsi kapalı başarısızlıktır. */
async function serverFlag(record: SessionRecord) {
  const apiKey = readEnvValue("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!apiKey) throw new LiveSessionError("NEXT_PUBLIC_SUPABASE_ANON_KEY bulunamadı (kök ya da apps/web .env.local).", "config");
  assertEnvMatchesSession(record);

  let response: Response;
  try {
    response = await fetch(`${record.supabaseUrl}/rest/v1/rpc/is_agent_test_account`, {
      method: "POST",
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${record.session.access_token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Client-Info": "lumimate-agent-test-account",
      },
      body: "{}",
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
  } catch {
    fail("Sunucudaki test hesabı işareti sorulamadı (ağ/zaman aşımı); test modu açılmadı.");
  }

  const text = await response.text().catch(() => "");

  if (response.status === 404) {
    fail("Sunucuda is_agent_test_account() yok (migration 20261125100000_add_agent_test_accounts uygulanmamış); test modu açılmadı.");
  }
  if (!response.ok) {
    fail(`Sunucudaki test hesabı işareti okunamadı (HTTP ${response.status}); test modu açılmadı.`);
  }

  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Aşağıdaki hata.
  }
  if (body !== true) {
    fail("Sunucu bu oturumun sahibini ajan test hesabı olarak tanımıyor (app_private.agent_test_accounts satırı yok); test modu açılmadı.");
  }
}

/** (a)–(d). Geçerse kanıt döner; geçmezse `identity` hatası. Token'ın taze olması çağıranın işidir (`ensureFreshSession`). */
export async function assertTestAccount(record: SessionRecord): Promise<VerifiedTestAccount> {
  // (a) Kaynak: test klasörünün session.json'u; klasör gerçek hesabınkiyle aynı değil (sessionPaths("test") denetler).
  const source = recordSource(record);
  const testPaths = sessionPaths("test");
  if (!source || source.account !== "test" || canonicalPath(source.file) !== canonicalPath(testPaths.session)) {
    fail("Oturum kaydı test hesabının klasöründen okunmadı; test modu açılmadı.");
  }
  if (canonicalPath(testPaths.session) === canonicalPath(sessionPaths("real").session)) {
    fail("Test hesabının oturum dosyası gerçek hesabınkiyle aynı; test modu açılmadı.");
  }

  // (b) + (c)
  const pin = assertLocalTestIdentity(record);

  if (remainingMs(record) <= 0) fail("Test oturumunun access token'ı dolmuş; önce yenile (npm run session:refresh:test).");

  // (d)
  await serverFlag(record);

  const proof: VerifiedTestAccount = Object.freeze({
    userId: pin.userId,
    supabaseUrl: record.supabaseUrl,
    verifiedAt: new Date().toISOString(),
  });
  verified.add(proof);
  return proof;
}

/**
 * Test hesabı context'i için taze storageState. Kayıt (gerekirse kilitli tek yenilemeyle) test klasöründen okunur,
 * yerel kimlik denetiminden geçer ve kanıttaki hesapla aynı olmalıdır.
 */
export async function testAccountStorageState(baseURL: string, proof: VerifiedTestAccount): Promise<StorageStateObject> {
  if (!isVerifiedTestAccount(proof)) fail("Test hesabı kanıtı yok; storageState kurulmadı.");

  const target = new URL(baseURL);
  const { record } = await ensureFreshSession({ account: "test", minRemainingMs: contextMinRemainingMs() });
  const source = recordSource(record);
  if (source?.account !== "test") fail("Oturum kaydı test hesabının klasöründen okunmadı.");
  assertLocalTestIdentity(record);
  if (sessionUserId(record) !== proof.userId || record.supabaseUrl !== proof.supabaseUrl) {
    fail("Test oturumu doğrulanan test hesabıyla aynı değil.");
  }

  if (isLocalOrigin(target)) {
    assertEnvMatchesSession(record, [join(repoRoot(), "apps/web/.env.local"), join(repoRoot(), ".env.local")]);
  }

  return buildStorageState(record, target);
}
