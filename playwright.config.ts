import { defineConfig, devices } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

loadLocalEnv();

const baseURL = process.env.E2E_BASE_URL || "http://localhost:3000";
const protectionBypassStorageState = getProtectionBypassStorageState(
  baseURL,
  process.env.E2E_VERCEL_BYPASS_COOKIE,
);
const shouldStartWebServer = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(baseURL);
const devServerPort = getBaseUrlPort(baseURL);
const devServerCommand = process.platform === "win32"
  ? `npm.cmd --workspace apps/web run dev -- -p ${devServerPort}`
  : `npm --workspace apps/web run dev -- -p ${devServerPort}`;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 120_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: "list",
  use: {
    baseURL,
    ...(protectionBypassStorageState
      ? { storageState: protectionBypassStorageState }
      : {}),
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  ...(shouldStartWebServer
    ? {
        webServer: {
          command: devServerCommand,
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      }
    : {}),
});

function loadLocalEnv() {
  const envPath = resolve(__dirname, ".env.local");

  if (!existsSync(envPath)) {
    return;
  }

  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmedLine = line.trim();

    if (!trimmedLine || trimmedLine.startsWith("#")) {
      continue;
    }

    const separatorIndex = trimmedLine.indexOf("=");

    if (separatorIndex <= 0) {
      continue;
    }

    const key = trimmedLine.slice(0, separatorIndex).trim();
    const value = trimmedLine.slice(separatorIndex + 1).trim().replace(/^['"]|['"]$/g, "");

    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function getBaseUrlPort(url: string) {
  try {
    const parsedUrl = new URL(url);

    if (parsedUrl.port) {
      return parsedUrl.port;
    }

    return parsedUrl.protocol === "https:" ? "443" : "80";
  } catch {
    return "3000";
  }
}

function getProtectionBypassStorageState(baseUrl: string, setCookieValue?: string) {
  if (!setCookieValue) {
    return undefined;
  }

  try {
    const [cookiePair] = setCookieValue.split(";", 1);
    const separatorIndex = cookiePair.indexOf("=");

    if (separatorIndex <= 0) {
      return undefined;
    }

    return {
      cookies: [
        {
          name: cookiePair.slice(0, separatorIndex),
          value: cookiePair.slice(separatorIndex + 1),
          domain: new URL(baseUrl).hostname,
          path: "/",
          expires: -1,
          httpOnly: true,
          secure: true,
          sameSite: "Lax" as const,
        },
      ],
      origins: [],
    };
  } catch {
    return undefined;
  }
}
