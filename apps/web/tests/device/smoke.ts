// Emülatör Chrome'unda girişsiz ekranların duman testi: giriş sayfası (klavye kapalı/açık) ve /gizlilik.
//
//   pwsh -NoProfile -File scripts/android/lumimate-avd.ps1 start      (gerekirse önce create, ilk seferde prep-chrome)
//   node apps/web/tests/device/smoke.ts [--base https://app.lumimateai.com] [--serial emulator-5584] [--prefix smoke]
//
// Hiçbir form gönderilmez, giriş yapılmaz. Görüntüler .claude/arastirma/emulator/<prefix>-*.png. Çıkış kodu 0 = geçti.

import { parseArgs } from "node:util";
import {
  addSessionCookies,
  assertNoFirstRun,
  chromeVersion,
  DEFAULT_BASE_URL,
  DEFAULT_SERIAL,
  deviceScreenshot,
  hideKeyboard,
  openChrome,
  pageScreenshot,
  screenGeometry,
  tapOnDevice,
  visualViewportScreenshot,
  waitForDevice,
  waitForKeyboard,
} from "./android.ts";

const { values } = parseArgs({
  options: {
    base: { type: "string", default: DEFAULT_BASE_URL },
    serial: { type: "string", default: DEFAULT_SERIAL },
    prefix: { type: "string", default: "smoke" },
  },
});
const base = values.base;
const serial = values.serial;
const prefix = values.prefix;
const shots: string[] = [];

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Doğrulama başarısız: ${message}`);
}

await waitForDevice(serial);
const geometry = await screenGeometry(serial);
console.log(`Cihaz ${serial}: ${geometry.width}x${geometry.height} px, ${geometry.density} dpi; Chrome ${await chromeVersion(serial)}`);

const session = await openChrome({ serial, url: new URL("/login", base).href });
try {
  const { context, page } = session;
  console.log(`Ön plan: ${await assertNoFirstRun(serial)}`);

  const email = page.locator('input[type="email"]').first();
  await email.waitFor({ state: "visible", timeout: 30_000 });
  // Giriş animasyonları otursun.
  await page.waitForTimeout(1500);

  const env = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: window.devicePixelRatio,
    standalone: matchMedia("(display-mode: standalone)").matches,
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    language: navigator.language,
    userAgent: navigator.userAgent,
  }));
  console.log(`Sayfa: ${JSON.stringify(env)}`);
  check(env.width > 300 && env.width < 500, `telefon genişliği bekleniyordu, ${env.width}`);
  check(!env.reducedMotion, "prefers-reduced-motion kapalı olmalı (intro animasyonları görünsün)");

  shots.push(await pageScreenshot(page, `${prefix}-giris-sayfa`));
  shots.push(await deviceScreenshot(serial, `${prefix}-giris-cihaz`));

  // Oturum kancası: zararsız bir çerezle addCookies yolunu doğrula, sonra sil (gerçek oturum yok).
  const host = new URL(base).hostname;
  const added = await addSessionCookies(
    context,
    [{ name: "lumimate-device-hook", value: "1", domain: host, path: "/", secure: true, sameSite: "Lax" }],
    host,
  );
  const visible = await page.evaluate(() => document.cookie.includes("lumimate-device-hook=1"));
  check(added === 1 && visible, "addSessionCookies çerezi sayfaya ulaştırmalı");
  await context.clearCookies({ name: "lumimate-device-hook" });
  console.log("Oturum kancası: çerez eklendi, sayfada görüldü, silindi.");

  // Gerçek dokunuş -> yazılım klavyesi.
  const { point } = await tapOnDevice(page, email, serial);
  await waitForKeyboard(serial, true);
  const focused = await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type ?? null);
  check(focused === "email", `e-posta alanı odakta olmalı, odak: ${focused}`);
  await page.keyboard.type("ornek@example.com", { delay: 30 });
  const viewport = await page.evaluate(() => ({
    innerHeight: window.innerHeight,
    visualHeight: Math.round(window.visualViewport?.height ?? 0),
  }));
  console.log(`Dokunuş ${Math.round(point.x)},${Math.round(point.y)} px; klavye açık; viewport ${JSON.stringify(viewport)}`);
  check(viewport.visualHeight < viewport.innerHeight, "klavye açıkken visual viewport küçülmeli");
  shots.push(await visualViewportScreenshot(page, `${prefix}-giris-klavye-gorunur`));
  shots.push(await deviceScreenshot(serial, `${prefix}-giris-klavye-cihaz`));
  await hideKeyboard(serial);

  await page.goto(new URL("/gizlilik", base).href, { waitUntil: "load" });
  await page.waitForTimeout(1000);
  shots.push(await pageScreenshot(page, `${prefix}-gizlilik-sayfa`));
  shots.push(await deviceScreenshot(serial, `${prefix}-gizlilik-cihaz`));

  console.log(`GEÇTİ. Görüntüler:\n  ${shots.join("\n  ")}`);
} finally {
  await session.close();
}
