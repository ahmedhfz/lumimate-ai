// Canlı oturumla UI denetimi: `npm run test:live` (hepsi) ya da `npm run session:smoke`.
// Hedef `LIVE_BASE_URL` (varsayılan https://app.lumimateai.com; yerel için http://localhost:3001, dev sunucusu
// gerekirse başlatılır). Global setup oturumu tek süreçte yeniler; spec'ler `./fixtures.ts`'ten `test` alır.
// Ajan test hesabıyla gerçek yazmalı testler bu yapılandırmayla koşmaz: playwright.test-account.config.ts.
//
// Ortam değişkenleri:
// - LIVE_ACTION_TIMEOUT_MS (15 sn) / LIVE_NAVIGATION_TIMEOUT_MS (30 sn): bulunamayan seçici ya da asılan gezinme testi
//   dakikalarca bekletmesin. Spec'in kendi `test.use({ actionTimeout })` ayarı ve `newLiveContext`/`newAnonContext`
//   ile açılan context'ler de bu varsayılanları alır.
// - LIVE_TRACE (varsayılan "off"): trace istek başlıklarını (access token, apikey) ve sayfa verisini saklar; yalnız
//   hata ayıklarken ve tek test için aç (ör. LIVE_TRACE=retain-on-failure), sonra test-results/live/artifacts'ı sil.

import { defineConfig, devices, type TraceMode } from "@playwright/test";
import { join } from "node:path";
import { repoRoot } from "./paths.ts";
import { isLocalOrigin, liveBaseURL } from "./session-store.ts";

const root = repoRoot();
const baseURL = liveBaseURL();
const target = new URL(baseURL);
const port = target.port || (target.protocol === "https:" ? "443" : "80");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function envMs(name: string, fallback: number) {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} milisaniye olmalı (0 = sınırsız), verilen: ${raw}`);
  return value;
}

const TRACE_MODES: readonly TraceMode[] = [
  "off",
  "on",
  "retain-on-failure",
  "retain-on-first-failure",
  "retain-on-failure-and-retries",
  "on-first-retry",
  "on-all-retries",
];

function traceMode(): TraceMode {
  const raw = process.env.LIVE_TRACE;
  if (!raw) return "off";
  const mode = TRACE_MODES.find((candidate) => candidate === raw);
  if (!mode) throw new Error(`LIVE_TRACE şunlardan biri olmalı: ${TRACE_MODES.join(", ")}; verilen: ${raw}`);
  return mode;
}

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.ts",
  // Ajan test hesabının (gerçek yazma) spec'leri yalnız kendi yapılandırmasıyla koşar: playwright.test-account.config.ts.
  testIgnore: "test-account/**",
  globalSetup: "./global-setup.ts",
  outputDir: join(root, "test-results", "live", "artifacts"),
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.LIVE_WORKERS ? Number(process.env.LIVE_WORKERS) : undefined,
  reporter: "list",
  use: {
    baseURL,
    serviceWorkers: "block",
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    actionTimeout: envMs("LIVE_ACTION_TIMEOUT_MS", 15_000),
    navigationTimeout: envMs("LIVE_NAVIGATION_TIMEOUT_MS", 30_000),
    // Trace başlıkları (token) saklar ve uzun koşuda zip hatası verdi: varsayılan kapalı.
    trace: traceMode(),
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  ...(isLocalOrigin(target)
    ? {
        webServer: {
          command: `${npm} --workspace apps/web run dev -- -p ${port}`,
          cwd: root,
          url: baseURL,
          reuseExistingServer: true,
          timeout: 120_000,
        },
      }
    : {}),
});
