// Tek seferlik giriş: `npm run session:login`. Başlıklı bir Chrome penceresi açılır, giriş yapınca (e-posta ya da
// Google) oturum kaydedilir ve pencere kapanır. Yeniden girişte de aynı komut kullanılır.
//
// Neden böyle: Google, otomasyonla sürülen tarayıcıda girişi "bu tarayıcı güvenli olmayabilir" diye reddedebilir.
// Bu yüzden (1) Playwright'ın kendi Chromium'u değil sistemdeki gerçek Chrome (`channel: "chrome"`), (2) kalıcı,
// yalnız bu işe ayrılmış profil (Google hesabı orada hatırlanır, sonraki girişler tek tık), (3) `--enable-automation`
// kaldırılıp `AutomationControlled` kapatılarak (`navigator.webdriver` false) açılır. Google yine reddederse
// `-- --plain`: Chrome otomasyon OLMADAN açılır, giriş yapıp pencereyi kendin kapatırsın; çerezler sonra okunur.
//
// Oturum, günlük kullandığın tarayıcıdan kopyalanmaz: bu giriş ayrı bir oturum ailesi açar, telefondaki/tarayıcıdaki
// oturumlarla token paylaşmaz. Profilde kalan uygulama çerezleri hem başta hem sonda silinir (eski token yeniden
// kullanılıp aileyi iptal ettirmesin).
//
// Test hesabı: `npm run session:login:test` (`--account test`; `LIVE_ACCOUNT=test` de olur). Ayrı klasör ve ayrı Chrome
// profili (`~/.lumimate-oturum-test/`). İlk girişte hesap sabitlenir (`test-account.json`); sonraki girişlerde sabitle
// uyuşmayan hesap kaydedilmez. Gerçek hesabın kayıtlı oturumuyla aynı hesap hiçbir zaman sabitlenmez/kaydedilmez.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium, type BrowserContext } from "@playwright/test";
import {
  describeRecord,
  EXIT_CODES,
  LIVE_APP_ORIGIN,
  liveAccount,
  LiveSessionError,
  pinTestAccountForLogin,
  recordFromCookies,
  saveSessionRecord,
  sessionPaths,
  type SessionRecord,
} from "./session-store.ts";

const { values } = parseArgs({
  options: {
    plain: { type: "boolean", default: false },
    "timeout-minutes": { type: "string", default: "15" },
    origin: { type: "string", default: LIVE_APP_ORIGIN },
    /** Tarayıcı penceresi açmadan başlatılabilirliği sınar (headless, about:blank). */
    check: { type: "boolean", default: false },
    /** "real" (varsayılan, `LIVE_ACCOUNT`) ya da "test" (ajan test hesabı). */
    account: { type: "string" },
  },
});

const origin = new URL(values.origin).origin;
const timeoutMs = Math.max(1, Number(values["timeout-minutes"]) || 15) * 60_000;
let account: ReturnType<typeof liveAccount> = "real";
let paths: ReturnType<typeof sessionPaths>;
try {
  account = liveAccount(values.account ?? process.env.LIVE_ACCOUNT);
  paths = sessionPaths(account);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(4);
}
const appHost = new URL(origin).hostname;
const appCookieDomain = new RegExp(`(^|\\.)${appHost.replace(/\./g, "\\.")}$`);

function sleep(ms: number) {
  return new Promise<void>((resolveSleep) => setTimeout(resolveSleep, ms));
}

function launchProfile(headless: boolean) {
  mkdirSync(paths.profile, { recursive: true });
  return chromium.launchPersistentContext(paths.profile, {
    channel: "chrome",
    headless,
    viewport: null,
    ignoreDefaultArgs: ["--enable-automation"],
    args: ["--disable-blink-features=AutomationControlled", "--no-first-run", "--no-default-browser-check"],
  });
}

async function clearAppCookies(context: BrowserContext) {
  await context.clearCookies({ domain: appCookieDomain });
}

async function readRecord(context: BrowserContext) {
  return recordFromCookies(origin, await context.cookies(origin));
}

async function save(record: SessionRecord) {
  // Test hesabı: kimlik kapısı kayıttan ÖNCE (gerçek hesap değil; sabitle aynı ya da ilk girişte sabitlenir).
  const pinned = account === "test" ? pinTestAccountForLogin(record) : false;
  await saveSessionRecord(record, account);
  if (pinned) console.log(`Test hesabı sabitlendi (${paths.pin}); bundan sonra yalnız bu hesapla giriş kaydedilir.`);
  console.log(`Giriş kaydedildi. ${describeRecord(record, false, account)}`);
  console.log(`Sonraki adım: ${account === "test" ? "npm run session:smoke:test" : "npm run session:smoke"}`);
}

/** Varsayılan yol: Playwright'ın sürdüğü gerçek Chrome; giriş çerezle algılanır, pencere kendiliğinden kapanır. */
async function loginWithAutomation() {
  const context = await launchProfile(false);
  let closed = false;
  context.on("close", () => {
    closed = true;
  });

  try {
    await clearAppCookies(context);
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(new URL("/login", origin).toString());
    console.log(`Açılan Chrome penceresinde giriş yap (e-posta ya da Google). Bekleme: ${timeoutMs / 60_000} dk.`);

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (closed) throw new LiveSessionError("Pencere kapatıldı; giriş kaydedilmedi.", "missing");

      if (await readRecord(context).catch(() => null)) {
        // Yönlendirmeler (OAuth dönüşü → Bugün) otursun; son çerez hali kaydedilir.
        await sleep(2_000);
        const record = await readRecord(context);
        if (record) {
          await save(record);
          return;
        }
      }

      await sleep(1_000);
    }

    throw new LiveSessionError(`${timeoutMs / 60_000} dk içinde giriş algılanmadı; komutu yeniden çalıştır.`, "missing");
  } finally {
    if (!closed) {
      for (const page of context.pages()) await page.close().catch(() => undefined);
      await clearAppCookies(context).catch(() => undefined);
      await context.close().catch(() => undefined);
    }
  }
}

function chromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    join(process.env.PROGRAMFILES ?? "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"),
    join(process.env["PROGRAMFILES(X86)"] ?? "C:\\Program Files (x86)", "Google", "Chrome", "Application", "chrome.exe"),
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe") : undefined,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
  ];
  const found = candidates.find((candidate) => candidate && existsSync(candidate));
  if (!found) throw new LiveSessionError("Google Chrome bulunamadı; CHROME_PATH ile yolunu ver.", "config");
  return found;
}

/** Yedek yol: Chrome hiç otomasyon olmadan açılır; kullanıcı pencereyi kapatınca çerezler başsız okunur. */
async function loginWithPlainChrome() {
  const before = await launchProfile(true);
  await clearAppCookies(before);
  await before.close();

  const child = spawn(
    chromeExecutable(),
    [`--user-data-dir=${paths.profile}`, "--no-first-run", "--no-default-browser-check", "--new-window", new URL("/login", origin).toString()],
    { stdio: "ignore" },
  );
  console.log(`Chrome açıldı (otomasyonsuz). Giriş yap, Bugün ekranını gördükten sonra Chrome penceresini KAPAT. Bekleme: ${timeoutMs / 60_000} dk.`);

  const exited = await new Promise<boolean>((resolveExit) => {
    const timer = setTimeout(() => resolveExit(false), timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolveExit(true);
    });
    child.once("error", () => {
      clearTimeout(timer);
      resolveExit(false);
    });
  });

  if (!exited) {
    child.kill();
    throw new LiveSessionError("Chrome süre içinde kapatılmadı ya da başlatılamadı; giriş kaydedilmedi.", "missing");
  }

  await sleep(1_000);
  const after = await launchProfile(true);
  try {
    const record = await readRecord(after);
    if (!record) throw new LiveSessionError("Profilde oturum bulunamadı: giriş tamamlanmadan mı kapatıldı?", "missing");
    await save(record);
  } finally {
    await clearAppCookies(after).catch(() => undefined);
    await after.close().catch(() => undefined);
  }
}

/** `--check`: pencere açmadan aynı ayarlarla başlatır, otomasyon izinin kapalı olduğunu doğrular. */
async function check() {
  const context = await launchProfile(true);
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const webdriver = await page.evaluate(() => navigator.webdriver);
    console.log(`Chrome başlatılabiliyor (${context.browser()?.version() ?? "kalıcı profil"}); navigator.webdriver=${webdriver}; profil: ${paths.profile}`);
    console.log(`Oturum dosyası: ${paths.session} (${existsSync(paths.session) ? "var" : "yok"}); Chrome yolu (--plain): ${chromeExecutable()}`);
  } finally {
    await context.close();
  }
}

try {
  if (values.check) await check();
  else if (values.plain) await loginWithPlainChrome();
  else await loginWithAutomation();
} catch (error) {
  if (error instanceof LiveSessionError) {
    console.error(error.message);
    process.exitCode = error.kind === "config" || error.kind === "identity" ? EXIT_CODES[error.kind] : 2;
  } else if (error instanceof Error && /distribution 'chrome' is not found|Executable doesn't exist/i.test(error.message)) {
    console.error("Playwright sistemde Google Chrome bulamadı. Chrome'u kur ya da `npx playwright install chrome` çalıştır.");
    process.exitCode = 4;
  } else if (error instanceof Error && /user data directory is already in use|ProcessSingleton|lock/i.test(error.message)) {
    console.error(`Profil başka bir Chrome tarafından kullanılıyor (${paths.profile}); o pencereyi kapatıp yeniden dene.`);
    process.exitCode = 4;
  } else {
    throw error;
  }
}
