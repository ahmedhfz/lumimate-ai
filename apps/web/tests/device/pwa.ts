// Emülatörde PWA kurulumu ve kurulu uygulamanın açılışı (açılış ekranı + intro) görüntüleri.
//
//   node apps/web/tests/device/pwa.ts [--base https://app.lumimateai.com] [--serial emulator-5584] [--prefix pwa]
//                                     [--skip-install | --install-only] [--record-seconds 35]
//
// 1) Chrome'da giriş sayfasını açar, menüden "Uygulamayı yükle" / "Ana ekrana ekle" akışını yürütür (simge zaten
//    varsa atlar) ve her adımın ekranını kaydeder. Play Store olmayan imajda (Chrome 124) WebAPK basılamaz; "Yükle"
//    sessizce eski tip kısayola düşer: simgede Chrome rozeti var, ama standalone pencerede (WebappActivity) açılır ve
//    Chrome'un çizdiği açılış ekranını (background_color + maskable ikon + ad) gösterir. Telefondaki WebAPK'nın açılış
//    ekranı ve rozetsiz simgesi farklı olabilir. Pixel Launcher yeni simgeyi çoğu zaman İKİNCİ sayfaya koyar.
// 2) Chrome sürecini öldürüp uygulamayı ana ekran simgesinden açar; açılışı `screenrecord` ile kaydeder (ffmpeg
//    PATH'teyse saniyede 4 kareye ve tek bir kare tablosuna böler) ve standalone sayfaya CDP ile bağlanıp
//    display-mode'u doğrular.
// Giriş yapılmaz, form gönderilmez. Çıktılar .claude/arastirma/emulator/<prefix>-*.

import { execFile } from "node:child_process";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  adbRaw,
  artifactDir,
  attachChrome,
  CHROME_PACKAGE,
  centerOf,
  chromeVersion,
  DEFAULT_BASE_URL,
  DEFAULT_SERIAL,
  deviceScreenshot,
  dismissAnrDialog,
  findHomeIcon,
  isNetworkErrorPage,
  NETWORK_ERROR_HINT,
  killChrome,
  prepareInstalledPwaLaunch,
  topActivity,
  openChrome,
  pageScreenshot,
  shell,
  tapPoint,
  uiNodes,
  waitForDevice,
  waitForUiNode,
  webApkPackages,
  type UiNode,
} from "./android.ts";

const { values } = parseArgs({
  options: {
    base: { type: "string", default: DEFAULT_BASE_URL },
    serial: { type: "string", default: DEFAULT_SERIAL },
    prefix: { type: "string", default: "pwa" },
    label: { type: "string", default: "LumiMate" },
    "skip-install": { type: "boolean", default: false },
    "install-only": { type: "boolean", default: false },
    // Yavaş emülatörde Chrome'un açılış ekranı 5-10 sn kalabiliyor; intro ondan sonra gelir.
    "record-seconds": { type: "string", default: "35" },
  },
});
const { base, serial, prefix, label } = values;
const recordSeconds = Number(values["record-seconds"]);

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const texts = (nodes: UiNode[]) => nodes.map((n) => n.text || n.desc).filter(Boolean);
const INSTALL_MENU = /^(Uygulamayı yükle|Ana ekrana ekle|Install app|Add to Home screen)$/i;
const CONFIRM_BUTTON = /^(Yükle|Ekle|Install|Add)$/i;
const LAUNCHER_ADD = /^(Ana ekrana ekle|Add to home screen|Ekle|Add|Otomatik olarak ekle|Add automatically)$/i;

async function homeHasIcon() {
  return Boolean(await findHomeIcon(serial, label));
}

async function installFromChrome() {
  const session = await openChrome({ serial, url: new URL("/login", base).href });
  try {
    await session.page.locator('input[type="email"]').first().waitFor({ state: "visible", timeout: 30_000 });
    // Service worker yalnız dashboard'da kaydediliyor; giriş sayfasında kayıt var mı yalnız bilgi olarak yazılır.
    const worker = await session.page
      .evaluate(() => navigator.serviceWorker?.getRegistration().then((r) => r?.active?.scriptURL ?? "yok"))
      .catch(() => "okunamadı");
    console.log(`Service worker kaydı: ${worker}`);
    await sleep(3000);
    // Yavaş emülatörde Chrome sekmenin hedefini ara sıra yeniliyor ("Target closed"); kurulum için sayfa görüntüsü şart
    // değil, cihaz görüntüsü yeter.
    await pageScreenshot(session.page, `${prefix}-0-chrome-sayfa`).catch((error: Error) =>
      console.log(`Sayfa görüntüsü alınamadı (${error.message.split("\n")[0]}); cihaz görüntüsüyle devam.`),
    );
    await deviceScreenshot(serial, `${prefix}-0-chrome-cihaz`);
  } finally {
    await session.close();
  }

  const menu = await waitForUiNode(serial, (n) => n.id === `${CHROME_PACKAGE}:id/menu_button`, 15_000);
  await tapPoint(serial, centerOf(menu.bounds));
  const item = await waitForUiNode(serial, (n) => INSTALL_MENU.test(n.text), 10_000).catch(async (error: Error) => {
    await deviceScreenshot(serial, `${prefix}-1-menu-hata`);
    throw error;
  });
  console.log(`Chrome menüsü: "${item.text}" bulundu.`);
  await deviceScreenshot(serial, `${prefix}-1-menu`);
  await tapPoint(serial, centerOf(item.bounds));

  // Chrome 124 akışı: "Ana ekrana ekle" sayfası ("Yükle" = uygulama olarak kur | "Kısayol oluştur" = Chrome sekmesinde
  // açılan kısayol) -> "Uygulamayı yükle" onayı -> WebAPK basılamazsa başlatıcının sabitleme diyaloğu ("Ana ekrana ekle").
  // Diyaloglar yavaş emülatörde saniyeler sonra gelir; başlatıcı onayı ya da WebAPK görülene kadar yoklanır.
  const deadline = Date.now() + 60_000;
  let taps = 0;
  while (Date.now() < deadline && taps < 5) {
    await sleep(1500);
    const nodes = await uiNodes(serial).catch(() => [] as UiNode[]);
    const launcherButton = nodes.find((n) => n.pkg !== CHROME_PACKAGE && LAUNCHER_ADD.test(n.text.trim()));
    // Metin düğümü tıklanamaz olabilir; ortasına dokunmak tıklanabilir üst satırı tetikler.
    const chromeButton = nodes.find((n) => n.pkg === CHROME_PACKAGE && CONFIRM_BUTTON.test(n.text.trim()));
    const button = launcherButton ?? chromeButton;
    if (!button) {
      if ((await webApkPackages(serial)).length) break;
      continue;
    }
    taps += 1;
    console.log(`Adım ${taps + 1} (${button.pkg}) ekrandaki metinler: ${texts(nodes).slice(0, 25).join(" | ")}`);
    await deviceScreenshot(serial, `${prefix}-${taps + 1}-diyalog`);
    console.log(`Adım ${taps + 1}: "${button.text}" düğmesine dokunuluyor.`);
    await tapPoint(serial, centerOf(button.bounds));
    await sleep(2000);
    if (button === launcherButton) break;
  }
  await sleep(3000);
  await deviceScreenshot(serial, `${prefix}-kurulum-sonrasi`);
}

function ffmpeg(args: string[]) {
  return new Promise<boolean>((done) => {
    execFile("ffmpeg", ["-y", "-loglevel", "error", ...args], { windowsHide: true }, (error) => done(!error));
  });
}

const extractFrames = (video: string, outPattern: string) => ffmpeg(["-i", video, "-vf", "fps=4", outPattern]);
/** Saniyede 2 kare, 8 sütun (satır başına 4 sn): tek görüntüde bütün açılış. Ayrıntı için tek tek karelere bakın. */
const contactSheet = (video: string, out: string, seconds: number) =>
  ffmpeg([
    "-i",
    video,
    "-vf",
    `fps=2,scale=200:-1,tile=8x${Math.ceil((seconds * 2) / 8)}:padding=4:color=white`,
    "-frames:v",
    "1",
    out,
  ]);

await waitForDevice(serial);
console.log(`Chrome ${await chromeVersion(serial)}`);

if (!values["skip-install"]) {
  const before = await webApkPackages(serial);
  if (before.length || (await homeHasIcon())) {
    console.log(`Zaten kurulu (WebAPK: ${before.join(", ") || "yok"}); kurulum atlandı.`);
  } else {
    await installFromChrome();
  }
}

const webapks = await webApkPackages(serial);
const onHome = await homeHasIcon();
const shortcuts = (await shell(serial, "dumpsys shortcut"))
  .split("\n")
  .filter((line) => /com\.android\.chrome/.test(line) && /lumimate|LumiMate/i.test(line))
  .slice(0, 5);
console.log(`Kurulum sonucu: WebAPK=${webapks.join(", ") || "yok"}; ana ekranda simge=${onHome}; kısayol kaydı=${shortcuts.length}`);
await deviceScreenshot(serial, `${prefix}-6-ana-ekran`);
if (!webapks.length && !onHome) throw new Error("PWA kurulamadı: ne WebAPK ne ana ekran simgesi var.");
if (values["install-only"]) process.exit(0);

// Soğuk açılış: Chrome süreci yokken simgeden aç (telefonda uygulamanın arka planda kapatılmış hali), açılışı kaydet.
await killChrome(serial);
for (const pkg of webapks) await shell(serial, `am force-stop ${pkg}`);
// Simge önce bulunur (başlatıcı sayfası gezilir); kayıt ondan sonra, dokunuştan hemen önce başlar.
const { installed, launch } = await prepareInstalledPwaLaunch(serial, label);
const remoteVideo = "/data/local/tmp/lumimate-pwa-acilis.mp4";
const recording = adbRaw(
  ["-s", serial, "shell", `screenrecord --time-limit ${recordSeconds} --size 610x1356 ${remoteVideo}`],
  (recordSeconds + 20) * 1000,
).catch((error: Error) => console.log(`screenrecord: ${error.message}`));
await sleep(1000);
const launchedAt = Date.now();
await launch();
console.log(`Açıldı: ${JSON.stringify(installed)}`);
const earlyShots: string[] = [];
for (const target of [1000, 2500, 4500]) {
  await sleep(Math.max(0, launchedAt + target - Date.now()));
  earlyShots.push(await deviceScreenshot(serial, `${prefix}-7-acilis-${target}ms`));
}
await recording;
const localVideo = join(artifactDir(), `${prefix}-acilis.mp4`);
await adbRaw(["-s", serial, "pull", remoteVideo, localVideo]).catch(() => undefined);
const framesOk = await extractFrames(localVideo, join(artifactDir(), `${prefix}-acilis-kare-%02d.png`));
const sheet = join(artifactDir(), `${prefix}-acilis-kareler.png`);
const sheetOk = framesOk && (await contactSheet(localVideo, sheet, recordSeconds));
console.log(
  `Açılış videosu: ${localVideo}` +
    (framesOk ? `\n  kareler: ${prefix}-acilis-kare-NN.png (saniyede 4, kayıt dokunuştan ~1 sn önce başlar)` : " (ffmpeg yok; kare çıkarılmadı)") +
    (sheetOk ? `\n  tek bakışta: ${sheet}` : ""),
);

await dismissAnrDialog(serial);
console.log(`Ön plan: ${await topActivity(serial)}`);
const session = await attachChrome({ serial });
try {
  const pages = session.context.pages();
  let standalonePage = undefined as (typeof pages)[number] | undefined;
  for (const page of pages) {
    const standalone = await page.evaluate(() => matchMedia("(display-mode: standalone)").matches).catch(() => false);
    console.log(`Sayfa ${page.url()} standalone=${standalone}`);
    if (isNetworkErrorPage(page)) {
      await deviceScreenshot(serial, `${prefix}-8-ag-hatasi-cihaz`);
      throw new Error(NETWORK_ERROR_HINT);
    }
    if (standalone) standalonePage = page;
  }
  if (standalonePage) {
    const env = await standalonePage.evaluate(() => ({
      url: location.pathname,
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: window.devicePixelRatio,
      reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      sessionKeys: Object.keys(sessionStorage),
    }));
    console.log(`Standalone sayfa: ${JSON.stringify(env)}`);
    await pageScreenshot(standalonePage, `${prefix}-8-standalone-sayfa`);
  } else {
    console.log("Standalone sayfa bulunamadı (PWA penceresi değil, Chrome sekmesi açılmış olabilir).");
  }
  await dismissAnrDialog(serial);
  await deviceScreenshot(serial, `${prefix}-8-standalone-cihaz`);
} finally {
  await session.close();
}
console.log(`Bitti. Erken kareler:\n  ${earlyShots.join("\n  ")}`);
