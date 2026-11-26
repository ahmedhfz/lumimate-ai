// Ajan TEST HESABININ oturumunu emülatördeki Chrome'a taşır. Kütüphane (signed-in.ts kullanır) ve tek başına komut:
//
//   npm run avd -- start
//   npm run device:session [-- --path /dashboard/today] [--base https://app.lumimateai.com] [--serial emulator-5584]
//                          [--no-fresh] [--clear]
//
// Komut: Chrome'u açar, oturumu ekler, verilen sayfaya gider, giriş ekranına düşmediğini doğrular, cihaz görüntüsü alır
// ve Chrome'u o sayfada, OTURUM AÇIK bırakır (sonraki adımlar elle ya da başka script'le). `--clear` yalnız oturum
// çerezlerini siler. Bağlantı kesilince yazma kalkanı da kalkar: sonrasında cihazda yapılan her şey kalkansızdır.
//
// Oturum taşıma (`pushTestSession`), masaüstü test hesabı akışının aynısıdır:
//   1. test oturumu test klasöründen okunur, gerekirse kilitli TEK yenileme (yenilemeden önce yerel kimlik denetimi);
//   2. `assertTestAccount`: kaynak, sabit, gerçek hesap değil, sunucu işareti (her taşımada yeniden);
//   3. `testAccountStorageState`: refresh token'ı GEÇERSİZ YER TUTUCU olan çerezler. Gerçek refresh token cihaza hiç
//      gitmez; gönderilmeden önce ayrıca denetlenir. Cihazdaki Chrome token'ı döndüremez, test klasöründeki oturum ölmez.
//      Bedeli: cihazdaki oturum access token'ın ömrü kadar (≈1 sa) yaşar; süre dolunca oturum yenilenemez ve uygulama
//      /login'e düşer (2026-11-25, `device:signed-in -- --expiry-probe`: sayfa /login'e gitti, tarayıcı /auth/v1/token'a hiç
//      gitmedi; yenileme denemesi sunucu tarafında). Yeniden taşımak yeter (`npm run device:session`).
//   4. cihazdaki eski oturum çerezleri (parça sayısı değişmiş olabilir) silinir, yenileri `addSessionCookies` ile eklenir.
//
// Yazma kalkanı (`shieldDevice`): CDP ile bağlanılan Chrome context'ine "test-writes" modunda kurulur (kanıt bu süreçte
// `assertTestAccount`'tan gelmeli). Yalnız bağlantı sürerken etkilidir; kurulu PWA soğuk açılırken (bağlanmadan önceki
// istekler) ve bağlantı kesildikten sonra kalkan yoktur. Kalkan açıkken Playwright HTTP önbelleğini kapatır: sayfa
// yükleme süreleri gerçek telefonu temsil etmez.
//
// Hiçbir token, çerez değeri, kullanıcı kimliği ya da e-posta yazılmaz/basılmaz. Gerçek hesabın oturumu
// (`~/.lumimate-oturum/`) yalnız kimlik kapısının kendi karşılaştırmasında okunur, cihaza gitmez.

import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { BrowserContext } from "@playwright/test";
import {
  decodeSessionFromCookies,
  DISABLED_REFRESH_TOKEN,
  ensureFreshSession,
  LiveSessionError,
  RUN_MIN_REMAINING_MS,
} from "../live/session-store.ts";
import { assertTestAccount, testAccountStorageState, type VerifiedTestAccount } from "../live/test-account/identity.ts";
import { installWriteShield, newLiveRunId, testWritesLogPath, type WriteShield } from "../live/write-shield.ts";
import {
  addSessionCookies,
  DEFAULT_BASE_URL,
  DEFAULT_SERIAL,
  deviceScreenshot,
  openChrome,
  repoRoot,
  waitForDevice,
  type DeviceCookie,
} from "./android.ts";

/** Giriş sonrası cihaz görüntülerinin varsayılan klasörü (`LUMIMATE_DEVICE_ARTIFACT_DIR` ile değişir). */
export const SESSION_ARTIFACT_DIR = () => join(repoRoot(), ".claude", "arastirma", "emulator-oturum");

/** @supabase/ssr oturum çerezleri (parçalar ve PKCE doğrulayıcısı dahil). */
export const AUTH_COOKIE_RE = /^sb-.+-auth-token(?:-code-verifier)?(?:\.\d+)?$/;

export type PushedTestSession = {
  proof: VerifiedTestAccount;
  /** Cihaza giden access token'ın bitişi (epoch ms). */
  expiresAtMs: number;
  /** Bu taşımada test klasöründeki oturum yenilendi mi. */
  refreshed: boolean;
  /** Eklenen çerez sayısı (oturum parçaları + uygulama host'unun auth dışı çerezleri). */
  added: number;
  /** Host'a ait olmadığı için eklenmeyen (ör. üst alan adı) çerez sayısı. */
  skipped: number;
  /** Silinen eski oturum çerezi sayısı. */
  removed: number;
};

const hostOf = (base: string) => new URL(base).hostname;
const cookieHost = (cookie: { domain?: string }) => (cookie.domain ?? "").replace(/^\./, "");

/** Cihaz context'indeki oturum çerezlerini (yalnız uygulama host'u) siler; sayıyı döner. */
export async function clearDeviceSession(context: BrowserContext, base = DEFAULT_BASE_URL) {
  const host = hostOf(base);
  const stale = (await context.cookies(new URL(base).origin)).filter(
    (cookie) => AUTH_COOKIE_RE.test(cookie.name) && cookieHost(cookie) === host,
  );
  for (const cookie of stale) {
    await context.clearCookies({ name: cookie.name, domain: cookie.domain, path: cookie.path });
  }
  return stale.length;
}

/**
 * Test hesabının oturumunu (refresh token'ı yer tutucu) cihazdaki Chrome context'ine ekler. Kimlik kapısından geçmeyen
 * oturum eklenmez (`LiveSessionError("identity")`). `minRemainingMs`: cihazdaki işin süresine yetecek token ömrü.
 */
export async function pushTestSession(
  context: BrowserContext,
  { base = DEFAULT_BASE_URL, minRemainingMs = RUN_MIN_REMAINING_MS }: { base?: string; minRemainingMs?: number } = {},
): Promise<PushedTestSession> {
  const host = hostOf(base);
  const { record, refreshed } = await ensureFreshSession({ account: "test", minRemainingMs });
  const proof = await assertTestAccount(record);
  const state = await testAccountStorageState(base, proof);

  const own = state.cookies.filter((cookie) => cookieHost(cookie) === host);
  const decoded = await decodeSessionFromCookies(own);
  if (!decoded) throw new LiveSessionError("Test oturumu çerezlerden çözülemedi; cihaza eklenmedi.", "config");
  if (decoded.session.refresh_token !== DISABLED_REFRESH_TOKEN) {
    // buildStorageState her zaman yer tutucu koyar; değişirse cihaz gerçek token'ı döndürür ve test oturumu ölür.
    throw new LiveSessionError("Cihaza gidecek çerezde gerçek refresh token var; eklenmedi.", "identity");
  }

  const removed = await clearDeviceSession(context, base);
  const added = await addSessionCookies(context, own as DeviceCookie[], host);
  const present = (await context.cookies(new URL(base).origin)).filter((cookie) => AUTH_COOKIE_RE.test(cookie.name));
  if (present.length === 0) throw new Error("Oturum çerezleri cihazda görünmüyor (addCookies etkisiz).");

  return {
    proof,
    expiresAtMs: decoded.session.expires_at * 1000,
    refreshed,
    added,
    skipped: state.cookies.length - own.length,
    removed,
  };
}

/** Taşınan oturumun kalan süresi (dk, aşağı yuvarlanmış). */
export function minutesLeft(pushed: Pick<PushedTestSession, "expiresAtMs">, now = Date.now()) {
  return Math.floor((pushed.expiresAtMs - now) / 60_000);
}

/**
 * Cihaz context'ine "test-writes" kalkanı: test hesabının yazmaları geçer (her yazmada kimlik denetimi), model uçları,
 * token yenileme, çıkış, analitik ve Google Takvim bağlantısını koparmak yutulur. Log `testWritesLogPath()`.
 */
export async function shieldDevice(context: BrowserContext, proof: VerifiedTestAccount, base = DEFAULT_BASE_URL, label = "cihaz") {
  process.env.LIVE_RUN_ID ||= newLiveRunId();
  return installWriteShield(context, {
    mode: "test-writes",
    testAccount: proof,
    appOrigin: new URL(base).origin,
    label,
    logFile: testWritesLogPath(),
  });
}

const pathnameOf = (url: string) => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

/** Kalkan özeti (yalnız yol/RPC/tablo adları; sorgu dizgisi ve gövde yok). */
export function shieldSummary(shield: WriteShield) {
  const blocked = shield.blocked.map((entry) => `${entry.category} ${entry.method} ${pathnameOf(entry.url)}`);
  return {
    passed: [...new Set(shield.passed.map((entry) => `${entry.method} ${entry.rpc ?? entry.table ?? pathnameOf(entry.path)}`))],
    blocked: [...new Set(blocked)],
    violations: shield.violations.map((entry) => `${entry.method} ${entry.rpc ?? entry.table ?? entry.path}: ${entry.reason}`),
    unknownReadRpcs: [...shield.unknownReadRpcs],
  };
}

// --- Komut ------------------------------------------------------------------------------------------------------------

function isMain() {
  const entry = process.argv[1];
  if (!entry) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const target = resolve(entry);
  return process.platform === "win32" ? self.toLowerCase() === target.toLowerCase() : self === target;
}

async function main() {
  const { values } = parseArgs({
    options: {
      base: { type: "string", default: DEFAULT_BASE_URL },
      serial: { type: "string", default: DEFAULT_SERIAL },
      path: { type: "string", default: "/dashboard/today" },
      "no-fresh": { type: "boolean", default: false },
      clear: { type: "boolean", default: false },
    },
  });
  const { base, serial, path } = values;
  process.env.LUMIMATE_DEVICE_ARTIFACT_DIR ??= SESSION_ARTIFACT_DIR();

  await waitForDevice(serial);
  // Herkese açık, oturum gerektirmeyen bir sayfada başlanır; oturum eklenip kalkan kurulduktan sonra hedefe gidilir.
  const session = await openChrome({ serial, url: new URL("/gizlilik", base).href, fresh: !values["no-fresh"] });
  try {
    if (values.clear) {
      const removed = await clearDeviceSession(session.context, base);
      console.log(`Cihazdaki test oturumu çerezleri silindi (${removed}).`);
      return;
    }

    const pushed = await pushTestSession(session.context, { base });
    console.log(
      `Test oturumu cihaza taşındı: ${pushed.added} çerez (eski ${pushed.removed} silindi, ${pushed.skipped} başka alan adı atlandı); ` +
        `access token ${minutesLeft(pushed)} dk geçerli${pushed.refreshed ? " (test klasöründe yenilendi)" : ""}; refresh token yer tutucu.`,
    );
    const shield = await shieldDevice(session.context, pushed.proof, base, `device:session ${path}`);

    const target = new URL(path, base);
    await session.page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await session.page.locator("main").first().waitFor({ state: "visible", timeout: 90_000 });
    const landed = new URL(session.page.url()).pathname;
    if (landed !== target.pathname) {
      throw new Error(`Hedef ${target.pathname} yerine ${landed} açıldı (oturum geçersiz ya da yönlendirme).`);
    }
    // Kalkan açıkken HTTP önbelleği kapalı; yavaş emülatörde veri iskeletten sonra gelir.
    await session.page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => undefined);
    await session.page.waitForTimeout(2_000);
    const shot = await deviceScreenshot(serial, `oturum-${target.pathname.split("/").filter(Boolean).join("-") || "kok"}`);
    const summary = shieldSummary(shield);
    console.log(`Açıldı: ${landed}. Görüntü: ${shot}`);
    console.log(`Kalkan: geçen ${JSON.stringify(summary.passed)}; yutulan ${JSON.stringify(summary.blocked)}; kesilen ${summary.violations.length}`);
    if (summary.violations.length) throw new Error(`Kimlik denetimi ${summary.violations.length} yazmayı kesti.`);
    console.log(
      `Chrome bu sayfada oturum açık kaldı (${minutesLeft(pushed)} dk). Bağlantı kesildi: bundan sonra cihazda kalkan YOK. ` +
        "Silmek için: npm run device:session -- --clear",
    );
  } finally {
    await session.close();
  }
}

if (isMain()) {
  main().catch((error: unknown) => {
    const kind = error instanceof LiveSessionError ? ` [${error.kind}]` : "";
    console.error(`HATA${kind}: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
