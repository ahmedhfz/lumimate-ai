// Ajan test hesabıyla GERÇEK yazmalı canlı testler: `npm run test:live:test-account` (hepsi) ya da
// `npm run session:smoke:test` (duman: görev ekle → gör → arşivle).
//
// Yalnız `test-account/**/*.spec.ts` koşar; spec'ler `testAccountTest`'i `../fixtures.ts`'ten alır. Test modu (yazma
// kalkanının "test-writes" modu) ortam değişkeniyle açılmaz: bu yapılandırma + global setup'taki ve her worker'daki
// `assertTestAccount` şarttır; başka yapılandırmayla koşan `testAccountTest` hemen hata verir.
//
// Zaman aşımı, trace, hedef (`LIVE_BASE_URL`) ve yerel dev sunucusu ayarları gerçek hesabın yapılandırmasından gelir
// (playwright.config.ts). Varsayılan tek worker: aynı hesapta paralel yazmalar birbirini etkilemesin (`LIVE_WORKERS`).

import { defineConfig, devices } from "@playwright/test";
import { join } from "node:path";
import { repoRoot } from "./paths.ts";
import base from "./playwright.config.ts";

export const TEST_ACCOUNT_PROJECT = "test-account";

export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: "test-account/**/*.spec.ts",
  testIgnore: [],
  globalSetup: "./test-account/global-setup.ts",
  outputDir: join(repoRoot(), "test-results", "live-test-account", "artifacts"),
  fullyParallel: false,
  workers: process.env.LIVE_WORKERS ? Number(process.env.LIVE_WORKERS) : 1,
  projects: [{ name: TEST_ACCOUNT_PROJECT, use: { ...devices["Desktop Chrome"] } }],
});
