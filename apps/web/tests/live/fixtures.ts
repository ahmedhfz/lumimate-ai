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

import { test as base, type Browser, type BrowserContext, type BrowserContextOptions } from "@playwright/test";
import { contextStorageState, liveBaseURL } from "./session-store.ts";
import { installWriteShield, type WriteShield, type WriteShieldOptions } from "./write-shield.ts";

export { expect } from "@playwright/test";
export { safeRouteFetch } from "./write-shield.ts";

export type LiveShieldOptions = Omit<WriteShieldOptions, "appOrigin" | "label">;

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
  const shield = await installWriteShield(context, { ...shieldOptions, appOrigin: baseURL, label });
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
