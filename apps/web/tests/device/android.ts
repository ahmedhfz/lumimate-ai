// Android emülatöründeki Chrome'u (normal sekme ya da ana ekrana kurulu PWA) Playwright ile sürmek için yardımcılar.
//
// Emülatör `scripts/android/lumimate-avd.ps1` ile yönetilir (AVD `lumimate-pwa`, seri `emulator-5584`). Bağlantı
// Playwright'ın deneysel `_android.launchBrowser()`'ı yerine Chrome'un kendi DevTools soketine (`chrome_devtools_remote`)
// adb forward + `chromium.connectOverCDP` ile yapılır: Chrome'u otomasyon bayraklarıyla yeniden başlatmaz, FRE'yi atlatan
// komut satırı dosyasını silmez ve ana ekrandan açılan kurulu PWA'ya da aynı yolla bağlanır.
//
// Dokunma iki yoldan yapılır: Playwright (CDP) dokunuşu sayfa olaylarını üretir ama yazılım klavyesini AÇMAZ; gerçek
// parmak dokunuşu gerekiyorsa `tapOnDevice` öğenin cihaz koordinatına `adb shell input tap` gönderir. Metin CDP ile
// (`page.keyboard.type`) yazılır (cihazda yalnız ASCII denendi; `adb input text` ASCII dışını hiç yazamaz).
// `AndroidDevice.tap/fill/info` gibi sürücü APK'sı isteyen
// Playwright API'leri kullanılmaz (sürücü kurulu değil; kurulması indirme ister).
//
// Görüntüler `.claude/arastirma/emulator/` altına yazılır. Oturum çerezleri yalnız TEST HESABI için ve çağıranın verdiği
// listeden eklenir (`addSessionCookies`); bu modül hiçbir oturum dosyasını okumaz.

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";

export const DEFAULT_SERIAL = process.env.LUMIMATE_ANDROID_SERIAL ?? `emulator-${process.env.LUMIMATE_AVD_PORT ?? "5584"}`;
export const DEFAULT_BASE_URL = process.env.LUMIMATE_DEVICE_BASE_URL ?? "https://app.lumimateai.com";
export const CHROME_PACKAGE = "com.android.chrome";

/** Chrome emülatör/userdebug imajında bu dosyayı okur; FRE (ToS) ekranı çıkmadan açılır. */
export const CHROME_COMMAND_LINE_FILE = "/data/local/tmp/chrome-command-line";
export const CHROME_COMMAND_LINE = "_ --disable-fre --no-default-browser-check --no-first-run";

const DEVTOOLS_SOCKET = "chrome_devtools_remote";
const TAB_APP_ID = "lumimate.device-test";

// --- Yollar ---------------------------------------------------------------------------------------------------------

let cachedRoot: string | undefined;

/** Monorepo kökü: çalışma dizininden yukarı, `workspaces` alanlı package.json. */
export function repoRoot() {
  if (cachedRoot) return cachedRoot;
  for (let dir = resolve(process.cwd()); ; dir = dirname(dir)) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      try {
        if ((JSON.parse(readFileSync(manifest, "utf8")) as { workspaces?: unknown }).workspaces) return (cachedRoot = dir);
      } catch {
        // Okunamayan manifest: bir üst dizine bak.
      }
    }
    if (dirname(dir) === dir) return (cachedRoot = resolve(process.cwd()));
  }
}

export function artifactDir() {
  const dir = process.env.LUMIMATE_DEVICE_ARTIFACT_DIR ?? join(repoRoot(), ".claude", "arastirma", "emulator");
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function sdkRoot() {
  const candidates = [
    process.env.ANDROID_SDK_ROOT,
    process.env.ANDROID_HOME,
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Android", "Sdk") : undefined,
    join(homedir(), "Android", "Sdk"),
  ];
  const found = candidates.find((dir) => dir && existsSync(join(dir, "platform-tools")));
  if (!found) throw new Error("Android SDK bulunamadı (ANDROID_SDK_ROOT / ANDROID_HOME / %LOCALAPPDATA%\\Android\\Sdk).");
  return found;
}

export function adbPath() {
  return join(sdkRoot(), "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
}

// --- adb ------------------------------------------------------------------------------------------------------------

function sleep(ms: number) {
  return new Promise<void>((done) => setTimeout(done, ms));
}

/** Ham adb çağrısı; çıktı Buffer (ekran görüntüsü gibi ikili veriler için). */
export function adbRaw(args: string[], timeoutMs = 60_000): Promise<Buffer> {
  return new Promise((resolveRun, rejectRun) => {
    execFile(
      adbPath(),
      args,
      { encoding: "buffer", maxBuffer: 128 * 1024 * 1024, timeout: timeoutMs, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          const detail = Buffer.isBuffer(stderr) ? stderr.toString("utf8").trim() : "";
          rejectRun(new Error(`adb ${args.join(" ")} başarısız: ${detail || error.message}`));
          return;
        }
        resolveRun(stdout);
      },
    );
  });
}

export async function adb(serial: string, args: string[], timeoutMs?: number) {
  return (await adbRaw(["-s", serial, ...args], timeoutMs)).toString("utf8").trim();
}

export function shell(serial: string, command: string, timeoutMs?: number) {
  return adb(serial, ["shell", command], timeoutMs);
}

/** Cihaz çevrimiçi ve açılışı bitmiş mi; değilse `timeoutMs` boyunca bekler. */
export async function waitForDevice(serial = DEFAULT_SERIAL, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const booted = await shell(serial, "getprop sys.boot_completed", 10_000);
      const top = booted === "1" ? await topActivity(serial) : "";
      if (booted === "1" && top && !/FallbackHome/.test(top)) return;
      last = `boot_completed=${booted || "?"} ${top}`;
    } catch (error) {
      last = (error as Error).message;
    }
    await sleep(2000);
  }
  throw new Error(`${serial} hazır değil (${last}). Önce: pwsh -File scripts/android/lumimate-avd.ps1 start`);
}

export async function topActivity(serial = DEFAULT_SERIAL) {
  const out = await shell(serial, "dumpsys activity activities");
  const line = out.split("\n").find((l) => l.includes("topResumedActivity="));
  return line?.trim() ?? "";
}

/**
 * "... yanıt vermiyor" (ANR) diyaloğu odaktaysa "Bekle"ye basar; uygulama öldürülmez. Yavaş emülatörde Chrome ve
 * sistem uygulamaları açılışta ANR verebiliyor. (`hide_error_dialogs=1` kullanılmaz: sistem uygulamayı öldürür.)
 */
export async function dismissAnrDialog(serial = DEFAULT_SERIAL) {
  const focus = await shell(serial, "dumpsys window | grep mCurrentFocus || true");
  if (!focus.includes("Application Not Responding")) return false;
  const nodes = await uiNodes(serial).catch(() => [] as UiNode[]);
  const wait = nodes.find((node) => node.id === "android:id/aerr_wait");
  if (!wait) return false;
  await tapPoint(serial, centerOf(wait.bounds));
  console.log(`[device] ANR diyaloğu kapatıldı (Bekle): ${focus.trim()}`);
  return true;
}

export async function chromeVersion(serial = DEFAULT_SERIAL) {
  const out = await shell(serial, `dumpsys package ${CHROME_PACKAGE}`);
  return out.match(/versionName=(\S+)/)?.[1] ?? "bilinmiyor";
}

export async function screenGeometry(serial = DEFAULT_SERIAL) {
  const size = await shell(serial, "wm size");
  const density = await shell(serial, "wm density");
  const [, w, h] = (size.match(/Override size: (\d+)x(\d+)/) ?? size.match(/Physical size: (\d+)x(\d+)/)) ?? [];
  const dpi = (density.match(/Override density: (\d+)/) ?? density.match(/Physical density: (\d+)/))?.[1];
  return { width: Number(w), height: Number(h), density: Number(dpi), dpr: Number(dpi) / 160 };
}

/** FRE'yi atlatan komut satırı dosyasını (yeniden) yazar. Chrome yalnız süreç başlarken okur. */
export async function ensureChromeCommandLine(serial = DEFAULT_SERIAL) {
  const current = await shell(serial, `cat ${CHROME_COMMAND_LINE_FILE} 2>/dev/null || true`);
  if (current === CHROME_COMMAND_LINE) return false;
  await shell(serial, `echo '${CHROME_COMMAND_LINE}' > ${CHROME_COMMAND_LINE_FILE} && chmod 644 ${CHROME_COMMAND_LINE_FILE}`);
  return true;
}

/** Chrome ilk çalıştırma (ToS) ekranındaysa hata verir. */
export async function assertNoFirstRun(serial = DEFAULT_SERIAL) {
  const top = await topActivity(serial);
  if (/FirstRun|SigninFirstRun|fre\./i.test(top)) {
    throw new Error(`Chrome ilk çalıştırma ekranında (${top}). Çözüm: pwsh -File scripts/android/lumimate-avd.ps1 prep-chrome`);
  }
  return top;
}

// --- Ekran görüntüsü ------------------------------------------------------------------------------------------------

function shotPath(name: string) {
  const file = name.endsWith(".png") ? name : `${name}.png`;
  return join(artifactDir(), file);
}

/** Sistem çubukları ve klavye dahil tam cihaz ekranı (`adb exec-out screencap -p`). */
export async function deviceScreenshot(serial: string, name: string) {
  const png = await adbRaw(["-s", serial, "exec-out", "screencap", "-p"]);
  if (png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error("screencap PNG döndürmedi.");
  const file = shotPath(name);
  writeFileSync(file, png);
  return file;
}

/**
 * Yalnız web içeriği (CDP). Klavye ve Chrome arayüzü görünmez. LumiMate viewport'u `interactive-widget=resizes-content`
 * olduğundan klavye açıkken düzen viewport'u klavyenin üstünde biter; bu anahtarı taşımayan sayfalarda (Chrome
 * varsayılanı `resizes-visual`) klavye düzeni küçültmez, üstüne biner ve görüntü düzen viewport'unun tamamıdır. Kullanıcının
 * gördüğü için `visualViewportScreenshot` ya da `deviceScreenshot` kullanın.
 */
export async function pageScreenshot(page: Page, name: string, fullPage = false) {
  const file = shotPath(name);
  await page.screenshot({ path: file, fullPage });
  return file;
}

/** Yalnız görünür alan (visual viewport): klavye açıkken kullanıcının gerçekten gördüğü web içeriği. */
export async function visualViewportScreenshot(page: Page, name: string) {
  const clip = await page.evaluate(() => {
    const vv = window.visualViewport;
    if (!vv) return { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    return { x: vv.offsetLeft, y: vv.offsetTop, width: vv.width, height: vv.height };
  });
  const file = shotPath(name);
  await page.screenshot({ path: file, clip });
  return file;
}

// --- Chrome'a bağlanma ----------------------------------------------------------------------------------------------

export type ChromeSession = {
  serial: string;
  browser: Browser;
  context: BrowserContext;
  page: Page;
  /** CDP bağlantısını keser ve adb forward'ı kaldırır; Chrome açık kalır. */
  close: () => Promise<void>;
};

function freePort() {
  return new Promise<number>((resolvePort, rejectPort) => {
    const server = createServer();
    server.once("error", rejectPort);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address ? resolvePort(address.port) : rejectPort(new Error("port yok"))));
    });
  });
}

/**
 * Çalışan Chrome'a (sekme ya da kurulu PWA penceresi) CDP ile bağlanır. `pickPage` verilirse ona uyan sayfa
 * beklenir; yoksa ilk sayfa alınır.
 */
export async function attachChrome(
  options: { serial?: string; pickPage?: (page: Page) => boolean | Promise<boolean>; timeoutMs?: number } = {},
): Promise<ChromeSession> {
  const serial = options.serial ?? DEFAULT_SERIAL;
  const timeoutMs = options.timeoutMs ?? 60_000;
  const deadline = Date.now() + timeoutMs;

  const assertChromeAlive = async () => {
    if (!(await shell(serial, `pidof ${CHROME_PACKAGE} || true`))) {
      throw new Error(`Chrome çalışmıyor (çöktü ya da sistem kapattı). Ön plan: ${await topActivity(serial)}`);
    }
  };

  // Chrome yeni başladıysa soket birkaç saniye sonra açılır; ilk bağlantılar ECONNRESET alabilir. Yavaş emülatörde
  // açılış ANR'ı da çıkabiliyor: diyalog "Bekle" ile kapatılır.
  while (!(await shell(serial, "cat /proc/net/unix")).includes(`@${DEVTOOLS_SOCKET}`)) {
    if (Date.now() > deadline) throw new Error(`Chrome DevTools soketi (@${DEVTOOLS_SOCKET}) açılmadı. Chrome çalışıyor mu?`);
    await dismissAnrDialog(serial);
    await sleep(500);
  }

  const port = await freePort();
  await adb(serial, ["forward", `tcp:${port}`, `localabstract:${DEVTOOLS_SOCKET}`]);
  const removeForward = () => adb(serial, ["forward", "--remove", `tcp:${port}`]).catch(() => undefined);
  let browser: Browser | undefined;
  try {
    for (;;) {
      try {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 10_000 });
        break;
      } catch (error) {
        if (Date.now() > deadline) throw error;
        await dismissAnrDialog(serial);
        await assertChromeAlive();
        await sleep(1000);
      }
    }

    const context = browser.contexts()[0];
    if (!context) throw new Error("Chrome varsayılan context'i yok.");
    let page: Page | undefined;
    while (!page) {
      for (const candidate of context.pages()) {
        if (!options.pickPage || (await options.pickPage(candidate))) {
          page = candidate;
          break;
        }
      }
      if (page) break;
      if (Date.now() > deadline) {
        const urls = context.pages().map((candidate) => candidate.url());
        throw new Error(`Uygun sayfa bulunamadı. Açık sayfalar: ${urls.join(", ") || "yok"}`);
      }
      await sleep(500);
    }

    const connected = browser;
    return {
      serial,
      browser: connected,
      context,
      page,
      close: async () => {
        await connected.close().catch(() => undefined);
        await removeForward();
      },
    };
  } catch (error) {
    await browser?.close().catch(() => undefined);
    await removeForward();
    throw error;
  }
}

/**
 * Chrome'un ana sürecini öldürür (telefonun arka plandaki uygulamayı bellek için kapatması gibi). `am force-stop`
 * yerine: force-stop paketi "stopped" durumuna sokar (Android 15'te bekleyen alarm, iş ve bildirimler de iptal olur),
 * bu da bildirim/arka plan davranışını gerçek telefondan uzaklaştırır. `su` yoksa (userdebug olmayan imaj)
 * force-stop'a düşer.
 */
export async function killChrome(serial = DEFAULT_SERIAL) {
  const hasSu = (await shell(serial, "su 0 id 2>/dev/null || true")).includes("uid=0");
  if (!hasSu) {
    await shell(serial, `am force-stop ${CHROME_PACKAGE}`);
    return;
  }
  const top = await topActivity(serial);
  if (top.includes(CHROME_PACKAGE)) await shell(serial, "input keyevent KEYCODE_HOME");
  // Yalnız ana süreç: yan süreçleri (renderer, GPU) sistem kendisi kapatır. (pkill -f adb kabuğunu da öldürüyor.)
  const pid = await shell(serial, `pidof ${CHROME_PACKAGE} || true`);
  if (/^\d+$/.test(pid)) await shell(serial, `su 0 kill -9 ${pid} || true`);
  const deadline = Date.now() + 10_000;
  while ((await shell(serial, `pidof ${CHROME_PACKAGE} || true`)) && Date.now() < deadline) await sleep(300);
}

export const NETWORK_ERROR_HINT =
  "Chrome ağ hatası sayfası açtı (chrome-error://). Emülatörde internet yok: `lumimate-avd.ps1 stop` + `start` " +
  "(start ağı doğrular, gerekirse bir kez yeniden açar).";

/** Chrome'un ağ hatası sayfası (DNS/bağlantı yok). */
export function isNetworkErrorPage(page: Page) {
  return page.url().startsWith("chrome-error://");
}

/** Sayfa verilen alan adında ve ekranda görünür mü (arka plan sekmesi değil). */
export async function isVisibleOn(page: Page, host: string) {
  try {
    if (new URL(page.url()).host !== host) return false;
    return await page.evaluate(() => document.visibilityState === "visible");
  } catch {
    return false;
  }
}

/**
 * Chrome'da `url`'yi açar ve öndeki sekmeye bağlanır. `fresh` (varsayılan) Chrome sürecini kapatıp açar: sayfa
 * soğuk yüklenir, sessionStorage sıfırlanır. Profil (çerezler, kurulu PWA) korunur. FRE çıkarsa hata verir.
 */
export async function openChrome(options: { url: string; serial?: string; fresh?: boolean; timeoutMs?: number }) {
  const serial = options.serial ?? DEFAULT_SERIAL;
  const target = new URL(options.url);
  await ensureChromeCommandLine(serial);
  if (options.fresh !== false) {
    await killChrome(serial);
    // Geri yüklenen eski sekmeler birikip belleği doldurmasın (userdebug imajda `su` var; yoksa atlanır).
    await shell(serial, `su 0 rm -rf /data/data/${CHROME_PACKAGE}/app_tabs/0 2>/dev/null || true`);
  }
  // Aynı application_id ile gelen VIEW intent'leri Chrome'da aynı sekmeyi kullanır; koşular sekme biriktirmez.
  await shell(
    serial,
    `am start -a android.intent.action.VIEW -d '${target.href}' --es com.android.browser.application_id ${TAB_APP_ID} ${CHROME_PACKAGE}`,
  );

  const deadline = Date.now() + (options.timeoutMs ?? 60_000);
  for (;;) {
    await dismissAnrDialog(serial);
    const top = await assertNoFirstRun(serial);
    if (top.includes(CHROME_PACKAGE)) break;
    if (Date.now() > deadline) throw new Error(`Chrome öne gelmedi: ${top}`);
    await sleep(500);
  }

  // Chrome yeniden başlarken eski sekmeleri de geri yükler; aynı alan adındaki arka plan sekmeleri değil, öndeki
  // (visibilityState=visible) sekme seçilir.
  const session = await attachChrome({
    serial,
    timeoutMs: options.timeoutMs,
    pickPage: async (page) => (await isVisibleOn(page, target.host)) || isNetworkErrorPage(page),
  });
  await session.page.waitForLoadState("load");
  if (isNetworkErrorPage(session.page)) {
    await session.close();
    throw new Error(NETWORK_ERROR_HINT);
  }
  return session;
}

// --- Kurulu PWA -----------------------------------------------------------------------------------------------------

export type InstalledPwa = { kind: "webapk"; packageName: string } | { kind: "shortcut"; label: string };

/** Kurulu WebAPK paketlerini listeler (Play Store'suz imajda genellikle boş). */
export async function webApkPackages(serial = DEFAULT_SERIAL) {
  const out = await shell(serial, "pm list packages");
  return out
    .split("\n")
    .map((line) => line.replace(/^package:/, "").trim())
    .filter((name) => name.startsWith("org.chromium.webapk"));
}

/**
 * Kurulu PWA'nın açılışını hazırlar: WebAPK varsa paketi, yoksa ana ekrandaki simgeyi bulur (sayfaya gider) ve
 * yalnız dokunuşu yapan `launch`'ı döndürür. Böylece kayıt (screenrecord) simge bulunduktan sonra, dokunuştan hemen
 * önce başlatılabilir.
 */
export async function prepareInstalledPwaLaunch(serial: string, appLabel = "LumiMate") {
  await ensureChromeCommandLine(serial);
  const [webapk] = await webApkPackages(serial);
  if (webapk) {
    await shell(serial, "input keyevent KEYCODE_HOME");
    const installed: InstalledPwa = { kind: "webapk", packageName: webapk };
    return { installed, launch: () => shell(serial, `monkey -p ${webapk} -c android.intent.category.LAUNCHER 1`) };
  }
  const node = await findHomeIcon(serial, appLabel);
  if (!node) throw new Error(`Ana ekranda "${appLabel}" simgesi yok. Önce: node apps/web/tests/device/pwa.ts`);
  const installed: InstalledPwa = { kind: "shortcut", label: appLabel };
  return { installed, launch: () => tapPoint(serial, centerOf(node.bounds)) };
}

/** Kurulu PWA'yı başlatıcıdan açar gibi başlatır: WebAPK ise paketi, değilse ana ekran simgesine dokunur. */
export async function launchInstalledPwa(serial: string, appLabel = "LumiMate"): Promise<InstalledPwa> {
  const { installed, launch } = await prepareInstalledPwaLaunch(serial, appLabel);
  await launch();
  return installed;
}

/**
 * Başlatıcıda simgeyi arar: ilk sayfa doluysa (Pixel Launcher üst satırı "Bir bakışta"ya ayırıyor) yeni simge sonraki
 * sayfaya düşer; sayfalar sola kaydırılarak gezilir. Bulunca o sayfada kalır.
 */
export async function findHomeIcon(serial: string, label: string, maxPages = 4) {
  const screen = await screenGeometry(serial);
  await shell(serial, "input keyevent KEYCODE_HOME");
  await sleep(800);
  await shell(serial, "input keyevent KEYCODE_HOME"); // ana ekrandayken ikinci basış ilk sayfaya döner
  await sleep(1500);
  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const nodes = await uiNodes(serial).catch(() => [] as UiNode[]);
    const icon = nodes.find((n) => n.pkg.includes("launcher") && (n.text === label || n.desc === label));
    if (icon) return icon;
    const y = Math.round(screen.height * 0.5);
    await shell(serial, `input swipe ${Math.round(screen.width * 0.85)} ${y} ${Math.round(screen.width * 0.15)} ${y} 300`);
    await sleep(1500);
  }
  return null;
}

// --- Yerel arayüz (uiautomator) ---------------------------------------------------------------------------------------

export type Bounds = { left: number; top: number; right: number; bottom: number };
export type UiNode = {
  text: string;
  desc: string;
  id: string;
  cls: string;
  pkg: string;
  clickable: boolean;
  bounds: Bounds;
};

function decodeXml(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Ekrandaki yerel arayüz düğümleri (Chrome menüsü, sistem diyalogları, başlatıcı). */
export async function uiNodes(serial = DEFAULT_SERIAL): Promise<UiNode[]> {
  const remote = "/data/local/tmp/lumimate-ui.xml";
  const result = await shell(serial, `uiautomator dump ${remote}`, 30_000);
  if (!/dumped to/i.test(result)) throw new Error(`uiautomator dump başarısız: ${result}`);
  const xml = await shell(serial, `cat ${remote}`);
  const nodes: UiNode[] = [];
  for (const match of xml.matchAll(/<node\s([^>]*?)\/?>/g)) {
    const attrs: Record<string, string> = {};
    for (const attr of match[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[attr[1]] = decodeXml(attr[2]);
    const b = attrs.bounds?.match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    if (!b) continue;
    nodes.push({
      text: attrs.text ?? "",
      desc: attrs["content-desc"] ?? "",
      id: attrs["resource-id"] ?? "",
      cls: attrs.class ?? "",
      pkg: attrs.package ?? "",
      clickable: attrs.clickable === "true",
      bounds: { left: Number(b[1]), top: Number(b[2]), right: Number(b[3]), bottom: Number(b[4]) },
    });
  }
  return nodes;
}

export async function waitForUiNode(serial: string, predicate: (node: UiNode) => boolean, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let seen: UiNode[] = [];
  for (;;) {
    try {
      seen = await uiNodes(serial);
      const node = seen.find(predicate);
      if (node) return node;
      const anrWait = seen.find((n) => n.id === "android:id/aerr_wait");
      if (anrWait) {
        console.log("[device] ANR diyaloğu kapatıldı (Bekle).");
        await tapPoint(serial, centerOf(anrWait.bounds));
      }
    } catch {
      // Animasyon sürerken dump "idle state" hatası verebilir; yeniden dene.
    }
    if (Date.now() > deadline) {
      const texts = seen.map((n) => n.text || n.desc).filter(Boolean).slice(0, 40);
      throw new Error(`Arayüz öğesi bulunamadı. Ekrandaki metinler: ${texts.join(" | ")}`);
    }
    await sleep(700);
  }
}

export function centerOf(bounds: Bounds) {
  return { x: Math.round((bounds.left + bounds.right) / 2), y: Math.round((bounds.top + bounds.bottom) / 2) };
}

/** Gerçek dokunuş (cihaz pikseli). */
export function tapPoint(serial: string, point: { x: number; y: number }) {
  return shell(serial, `input tap ${Math.round(point.x)} ${Math.round(point.y)}`);
}

// --- Web öğesine gerçek dokunuş ve klavye ---------------------------------------------------------------------------

export type TouchCalibration = { dpr: number; offsetX: number; offsetY: number; innerHeight: number };

/**
 * CSS pikselini cihaz pikseline çeviren kaydırmayı ölçer: sayfaya görünmez, tam ekran bir katman koyar, ekranın
 * üst-orta bölgesine adb ile dokunur ve dokunuşun CSS koordinatını okur. Chrome araç çubuğu, PWA penceresi ya da
 * gizlenen adres çubuğu fark etmez. Odaktaki alanı bırakır (klavye kapanır): klavye açıkken yeniden ölçmeyin.
 */
export async function calibrateTouch(page: Page, serial: string): Promise<TouchCalibration> {
  const screen = await screenGeometry(serial);
  await page.evaluate(() => {
    const layer = document.createElement("div");
    layer.id = "__lm_touch_calibration";
    layer.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:transparent;touch-action:none";
    layer.addEventListener(
      "pointerdown",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        layer.dataset.hit = `${event.clientX},${event.clientY}`;
      },
      { once: true },
    );
    document.documentElement.appendChild(layer);
  });
  try {
    const x = Math.round(screen.width / 2);
    const y = Math.round(screen.height * 0.4);
    await tapPoint(serial, { x, y });
    const hit = await page.waitForFunction(() => document.getElementById("__lm_touch_calibration")?.dataset.hit, undefined, {
      timeout: 10_000,
    });
    const [cssX, cssY] = String(await hit.jsonValue())
      .split(",")
      .map(Number);
    const { dpr, innerHeight } = await page.evaluate(() => ({ dpr: window.devicePixelRatio, innerHeight: window.innerHeight }));
    return { dpr, offsetX: x - cssX * dpr, offsetY: y - cssY * dpr, innerHeight };
  } finally {
    await page.evaluate(() => document.getElementById("__lm_touch_calibration")?.remove());
  }
}

/** Öğenin ortasına gerçek parmak dokunuşu; odaklanabilir alanda yazılım klavyesini açar. */
export async function tapOnDevice(page: Page, locator: Locator, serial: string, calibration?: TouchCalibration) {
  await locator.scrollIntoViewIfNeeded();
  const cal = calibration ?? (await calibrateTouch(page, serial));
  const box = await locator.boundingBox();
  if (!box) throw new Error("Öğe görünür değil.");
  const point = {
    x: cal.offsetX + (box.x + box.width / 2) * cal.dpr,
    y: cal.offsetY + (box.y + box.height / 2) * cal.dpr,
  };
  await tapPoint(serial, point);
  return { point, calibration: cal };
}

export async function isKeyboardShown(serial = DEFAULT_SERIAL) {
  const out = await shell(serial, "dumpsys input_method");
  return /mInputShown=true/.test(out);
}

export async function waitForKeyboard(serial = DEFAULT_SERIAL, shown = true, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while ((await isKeyboardShown(serial)) !== shown) {
    if (Date.now() > deadline) throw new Error(`Yazılım klavyesi ${shown ? "açılmadı" : "kapanmadı"}.`);
    await sleep(300);
  }
  // Klavye animasyonu ve viewport yeniden boyutlanması otursun.
  await sleep(700);
}

/** Klavye açıksa kapatır (GERİ tuşu yalnız klavye açıkken gönderilir; yoksa sayfa geri gider). */
export async function hideKeyboard(serial = DEFAULT_SERIAL) {
  if (!(await isKeyboardShown(serial))) return;
  await shell(serial, "input keyevent KEYCODE_BACK");
  await waitForKeyboard(serial, false);
}

// --- Oturum enjeksiyonu (test hesabı) -------------------------------------------------------------------------------

export type DeviceCookie = Parameters<BrowserContext["addCookies"]>[0][number];

/**
 * Giriş gerektiren ekranlar için TEST HESABI oturum çerezlerini ekler (ör. `buildStorageState(...).cookies`).
 * Gerçek kullanıcının oturumu (`~/.lumimate-oturum/`) buraya verilmemelidir; bu fonksiyon dosya okumaz, yalnız
 * verilen listeyi ekler. Her çerez `allowedHost` alan adına ait olmalı.
 */
export async function addSessionCookies(
  context: BrowserContext,
  input: DeviceCookie[] | { cookies: DeviceCookie[] },
  allowedHost = new URL(DEFAULT_BASE_URL).hostname,
) {
  const cookies = Array.isArray(input) ? input : input.cookies;
  for (const cookie of cookies) {
    const host = cookie.domain?.replace(/^\./, "") ?? (cookie.url ? new URL(cookie.url).hostname : "");
    if (host !== allowedHost) throw new Error(`Çerez ${allowedHost} dışına ait (${host || "alan adı yok"}); eklenmedi.`);
  }
  if (cookies.length) await context.addCookies(cookies);
  return cookies.length;
}
