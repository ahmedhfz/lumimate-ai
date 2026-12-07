// Canlı oturumla denetim spec'leri için Playwright fixture'ları. Kullanım:
//
//   import { test, expect } from "./fixtures.ts";
//   test("Bugün", async ({ page, writeShield }) => { await page.goto("/dashboard/today"); ... });
//
// Her testin context'i: taze access token'lı, refresh token'ı devre dışı storageState + service worker kapalı +
// yazma kalkanı (`**/auth/v1/token` dahil). Kendi context'ini açan spec `newLiveContext(browser, …)` kullanır.
//
// DİKKAT: bu `test` içinde düz `browser.newContext()` da canlı oturumu (storageState) ve zaman aşımlarını devralır, ama
// yazma kalkanı KURULMAZ. Oturumlu context için `newLiveContext`, oturumsuz (ör. /login) için `newAnonContext` kullan.
//
// `audit/<alan>/` altındaki dosyalardan içe aktarma yolu: `../../fixtures.ts`.
//
// Ajan test hesabı (GERÇEK yazma) için ayrı dışa aktarım: `testAccountTest` (aşağıda). Yalnız
// playwright.test-account.config.ts ile koşar.

import { basename } from "node:path";
import { test as base, type Browser, type BrowserContext, type BrowserContextOptions } from "@playwright/test";
import { contextMinRemainingMs, contextStorageState, ensureFreshSession, liveBaseURL } from "./session-store.ts";
import { assertTestAccount, testAccountStorageState, type VerifiedTestAccount } from "./test-account/identity.ts";
import { installWriteShield, testWritesLogPath, type WriteShield, type WriteShieldOptions } from "./write-shield.ts";

export { expect } from "@playwright/test";
export { safeRouteFetch } from "./write-shield.ts";
export type { VerifiedTestAccount } from "./test-account/identity.ts";

/** Gerçek hesabın kalkan ayarları: yalnız "shield" modu; test modu alanları burada yok. */
export type LiveShieldOptions = Omit<
  WriteShieldOptions,
  "appOrigin" | "label" | "mode" | "testAccount" | "allowAi" | "allowCalendarDisconnect"
>;

export type LiveContextOptions = BrowserContextOptions & { shield?: LiveShieldOptions; label?: string };

const shields = new WeakMap<BrowserContext, WriteShield>();

async function openShieldedContext(browser: Browser, options: LiveContextOptions, storageState: (baseURL: string) => Promise<BrowserContextOptions["storageState"]>) {
  const { shield: shieldOptions, label, ...contextOptions } = options;
  const baseURL = contextOptions.baseURL || liveBaseURL();
  const context = await browser.newContext({
    serviceWorkers: "block",
    ...contextOptions,
    baseURL,
    storageState: await storageState(baseURL),
  });
  const shield = await installWriteShield(context, { ...shieldOptions, mode: "shield", appOrigin: baseURL, label });
  shields.set(context, shield);

  return { context, shield };
}

/** Spec'in kendi açtığı context: aynı oturum, aynı kalkan. `shield` kalkan ayarlarıdır (ör. allowRpcs). */
export async function newLiveContext(browser: Browser, options: LiveContextOptions = {}) {
  return openShieldedContext(browser, options, (baseURL) => contextStorageState(baseURL));
}

/**
 * Oturumsuz context (ör. /login, /signup, çıkış yapmış görünüm): boş storageState, service worker kapalı, yazma
 * kalkanı yine açık (giriş/kayıt denemeleri `supabase-auth` olarak yutulur). `storageState` seçeneği yok sayılır.
 */
export async function newAnonContext(browser: Browser, options: LiveContextOptions = {}) {
  // Açık boş durum şart: bu `test` içinde storageState verilmeyen context canlı oturumu devralır.
  return openShieldedContext(browser, options, async () => ({ cookies: [], origins: [] }));
}

type LiveFixtures = {
  /** Kalkan ayarları; `test.use({ liveShield: { allowRpcs: [...] } })` ile değişir. */
  liveShield: LiveShieldOptions;
  /** Bu testin context'inde yutulan yazmalar. */
  writeShield: WriteShield;
};

// Not: fixture'larda ikinci parametre `provide` adını taşır; `use` adı eslint react-hooks kuralını tetikler.
export const test = base.extend<LiveFixtures>({
  liveShield: [{}, { option: true }],

  // Service worker'ın kendi istekleri kalkandan kaçabilir ve çevrimdışı kuyruğu yeniden oynatabilir.
  serviceWorkers: "block",

  storageState: async ({ baseURL }, provide) => {
    await provide(await contextStorageState(baseURL || liveBaseURL()));
  },

  context: async ({ context, baseURL, liveShield }, provide, testInfo) => {
    const shield = await installWriteShield(context, {
      ...liveShield,
      mode: "shield",
      appOrigin: baseURL || liveBaseURL(),
      label: testInfo.titlePath.slice(1).join(" > "),
    });
    shields.set(context, shield);

    await provide(context);

    if (shield.blocked.length > 0 || shield.unknownReadRpcs.length > 0) {
      await testInfo.attach("write-shield.json", {
        body: JSON.stringify({ blocked: shield.blocked, unknownReadRpcs: shield.unknownReadRpcs }, null, 2),
        contentType: "application/json",
      });
    }
  },

  writeShield: async ({ context }, provide) => {
    const shield = shields.get(context);
    if (!shield) throw new Error("Yazma kalkanı kurulmamış.");
    await provide(shield);
  },
});

// --- Ajan test hesabı (GERÇEK yazma) ------------------------------------------------------------------------------
//
//   import { testAccountTest as test, expect } from "../fixtures.ts";   // tests/live/test-account/ altından
//   test("görev ekle", async ({ page, writeShield }) => { ... });
//
// Her worker açılışta test hesabını kendisi doğrular (yenileme öncesi yerel kimlik denetimi + `assertTestAccount`:
// kaynak, sabit, gerçek hesap değil, sunucu işareti). Her testin context'i: test hesabının storageState'i (refresh
// token'sız), service worker kapalı ve yazma kalkanı "test-writes" modunda (yazmalar geçer, her yazmada kimlik
// denetlenir, "asla" listesi yutulur). Kimlik denetiminde kesilen yazma testi düşürür. Model uçları kapalıdır:
// `test.use({ testAccountOptions: { allowAi: true } })` açıkça açar (para harcar). Google Takvim bağlantısını koparmak:
// `allowCalendarDisconnect: true`. Kendi context'ini açan spec `newTestAccountContext(browser, testAccount, opts)`.

export type TestAccountOptions = { allowAi?: boolean; allowCalendarDisconnect?: boolean };

export const TEST_ACCOUNT_CONFIG_FILE = "playwright.test-account.config.ts";

type TestAccountWorkerFixtures = {
  /** Yalnız "test-writes" kabul edilir; spec değiştiremez (yanlış yapılandırmayı erken yakalamak için). */
  testAccountMode: "test-writes";
  /** Bu worker'da doğrulanmış test hesabı kanıtı. */
  testAccount: VerifiedTestAccount;
};

type TestAccountFixtures = {
  testAccountOptions: TestAccountOptions;
  /** Bu testin context'indeki kalkan (geçen yazmalar `passed`, yutulanlar `blocked`, kesilenler `violations`). */
  writeShield: WriteShield;
};

const testShields = new WeakMap<BrowserContext, WriteShield>();

/** Test hesabıyla, test modunda kalkanlı yeni context (spec'in kendi açtığı). */
export async function newTestAccountContext(
  browser: Browser,
  testAccount: VerifiedTestAccount,
  options: BrowserContextOptions & TestAccountOptions & { label?: string } = {},
) {
  const { allowAi, allowCalendarDisconnect, label, ...contextOptions } = options;
  const baseURL = contextOptions.baseURL || liveBaseURL();
  const context = await browser.newContext({
    serviceWorkers: "block",
    ...contextOptions,
    baseURL,
    storageState: await testAccountStorageState(baseURL, testAccount),
  });
  const shield = await installWriteShield(context, {
    mode: "test-writes",
    testAccount,
    allowAi,
    allowCalendarDisconnect,
    appOrigin: baseURL,
    label,
    logFile: testWritesLogPath(),
  });
  testShields.set(context, shield);
  return { context, shield };
}

function assertShieldClean(shield: WriteShield) {
  if (shield.violations.length === 0) return;
  const summary = shield.violations.map((entry) => `${entry.method} ${entry.rpc ?? entry.table ?? entry.path}: ${entry.reason}`);
  throw new Error(`Kimlik denetimi ${shield.violations.length} yazmayı kesti (test hesabına ait değildi): ${summary.join("; ")}`);
}

export const testAccountTest = base.extend<TestAccountFixtures, TestAccountWorkerFixtures>({
  testAccountMode: ["test-writes", { scope: "worker", option: true }],

  testAccount: [
    async ({ testAccountMode }, provide, workerInfo) => {
      if (testAccountMode !== "test-writes") throw new Error("testAccountMode değiştirilemez.");
      if (basename(workerInfo.config.configFile ?? "") !== TEST_ACCOUNT_CONFIG_FILE) {
        throw new Error(`testAccountTest yalnız ${TEST_ACCOUNT_CONFIG_FILE} ile koşar (npm run test:live:test-account).`);
      }
      const { record } = await ensureFreshSession({ account: "test", minRemainingMs: contextMinRemainingMs() });
      await provide(await assertTestAccount(record));
    },
    { scope: "worker" },
  ],

  testAccountOptions: [{}, { option: true }],

  serviceWorkers: "block",

  storageState: async ({ baseURL, testAccount }, provide) => {
    await provide(await testAccountStorageState(baseURL || liveBaseURL(), testAccount));
  },

  context: async ({ context, baseURL, testAccount, testAccountOptions }, provide, testInfo) => {
    const shield = await installWriteShield(context, {
      mode: "test-writes",
      testAccount,
      allowAi: testAccountOptions.allowAi,
      allowCalendarDisconnect: testAccountOptions.allowCalendarDisconnect,
      appOrigin: baseURL || liveBaseURL(),
      label: testInfo.titlePath.slice(1).join(" > "),
      logFile: testWritesLogPath(),
    });
    testShields.set(context, shield);

    await provide(context);

    if (shield.passed.length > 0 || shield.blocked.length > 0 || shield.violations.length > 0) {
      await testInfo.attach("test-writes.json", {
        body: JSON.stringify({ passed: shield.passed, blocked: shield.blocked, violations: shield.violations }, null, 2),
        contentType: "application/json",
      });
    }
    assertShieldClean(shield);
  },

  writeShield: async ({ context }, provide) => {
    const shield = testShields.get(context);
    if (!shield) throw new Error("Test modu kalkanı kurulmamış.");
    await provide(shield);
  },
});
