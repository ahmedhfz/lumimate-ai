// Giriş sonrası ekranlar gerçek cihaz koşullarında: emülatördeki Chrome 124 (393 CSS px, yazılım klavyesi) ve kurulu
// PWA, ajan TEST HESABININ oturumuyla (test-session.ts > pushTestSession; refresh token yer tutucu).
//
//   npm run avd -- start
//   npm run device:signed-in [-- --themes acik,koyu] [--skip-keyboard] [--skip-writes] [--skip-pwa] [--expiry-probe]
//                            [--keep-session] [--prefix oturum] [--base https://app.lumimateai.com] [--serial emulator-5584]
//   npm run avd -- stop
//
// Adımlar (her biri ayrı denenir; biri düşerse kaydedilir, tur sürer; oturum/kimlik hatası turu durdurur):
//   1. Chrome sekmesi: oturum taşınır, CDP context'ine "test-writes" kalkanı kurulur; kalkanın istekleri gerçekten
//      gördüğü ilk ekranda doğrulanır (görmezse tur durur).
//   2. Bugün, Plan, Gün Akışı, Asistan, Beslenme, İlerleme, Ayarlar; açık ve koyu tema: cihaz görüntüsü (üst + gerçek
//      parmakla kaydırılmış), yatay taşma, cam yüzey (backdrop-filter) ölçümü, kaydırmada kare süreleri, konsol hataları.
//   3. Yazılım klavyesi (gerçek dokunuş): Asistan yazma alanı (açık + koyu), görev ekleme paneli, öğün "Yaz" paneli.
//      Klavye açıkken yazma alanı ve panel düğmeleri görünür alanda mı, sayfa kaydı mı; görüntü + kısa video kareleri.
//      Asistan'a mesaj GÖNDERİLMEZ (Enter yok; kalkan model uçlarını ayrıca yutar). Öğün ayrıştırma yapılmaz.
//   4. Paneller ve toast: kilo paneli (yalnız açılır), görev ekle → toast → aç → sil → toast, su ekle → geri al. Yazmalar
//      test hesabına gerçekten gider ve aynı adımda geri alınır.
//   5. Kurulu PWA: Chrome arka plana alınıp (çerezler diske yazılsın) öldürülür, ana ekran simgesinden soğuk açılır
//      (video + ~1,5 sn'lik görüntü zaman çizelgesi), standalone sayfaya bağlanılır, Bugün, Asistan klavyesi, kilo paneli.
//   6. (--expiry-probe) Süresi dolmak üzere görünen oturum KALKANSIZ açılır: uygulamanın /auth/v1/token denemesi ve sonucu
//      gözlenir; ardından test klasöründeki oturumun sağlam olduğu tek kilitli yenilemeyle doğrulanır.
//   7. Hesapta artık kontrolü (doğrulanmış test hesabı istemcisi): bu turun görev ve su kayıtları kalmışsa silinir.
//      Cihazdaki oturum çerezleri silinir (--keep-session ile kalır), tema ayarı eski haline döner.
//
// Görüntüde e-posta gibi görünen metin ekran görüntüsünden önce bulanıklaştırılır; hangi dosyalarda yapıldığı rapora
// yazılır. Token, çerez değeri, kullanıcı kimliği ve e-posta hiçbir yere yazılmaz.
// Çıktılar: .claude/arastirma/emulator-oturum/<prefix>-*.png|mp4 ve <prefix>-olcumler.json (repoya girmez).
// Emülatöre özgü: Chrome 124, WebAPK yok (Chrome rozetli kısayol), edge-to-edge yok (alt safe-area 0); kalkan açıkken
// HTTP önbelleği kapalı. Kare süreleri ve alt boşluklar telefonu kanıtlamaz.

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { buildStorageState, decodeSessionFromCookies, DISABLED_REFRESH_TOKEN, ensureFreshSession, LiveSessionError } from "../live/session-store.ts";
import { openTestAccountClient } from "../live/test-account/client.ts";
import { assertTestAccount } from "../live/test-account/identity.ts";
import { testWritesLogPath } from "../live/write-shield.ts";
import {
  adbRaw,
  addSessionCookies,
  artifactDir,
  attachChrome,
  chromeVersion,
  DEFAULT_BASE_URL,
  DEFAULT_SERIAL,
  deviceScreenshot,
  dismissAnrDialog,
  hideKeyboard,
  isKeyboardShown,
  killChrome,
  openChrome,
  prepareInstalledPwaLaunch,
  screenGeometry,
  shell,
  tapOnDevice,
  tapPoint,
  topActivity,
  visualViewportScreenshot,
  waitForDevice,
  waitForKeyboard,
  type DeviceCookie,
  type TouchCalibration,
} from "./android.ts";
import {
  AUTH_COOKIE_RE,
  clearDeviceSession,
  minutesLeft,
  pushTestSession,
  SESSION_ARTIFACT_DIR,
  shieldDevice,
  shieldSummary,
  type PushedTestSession,
} from "./test-session.ts";

const { values } = parseArgs({
  options: {
    base: { type: "string", default: DEFAULT_BASE_URL },
    serial: { type: "string", default: DEFAULT_SERIAL },
    prefix: { type: "string", default: "oturum" },
    themes: { type: "string", default: "acik,koyu" },
    "skip-keyboard": { type: "boolean", default: false },
    "skip-writes": { type: "boolean", default: false },
    "skip-pwa": { type: "boolean", default: false },
    "expiry-probe": { type: "boolean", default: false },
    "keep-session": { type: "boolean", default: false },
  },
});
const { base, serial, prefix } = values;
const host = new URL(base).hostname;
process.env.LUMIMATE_DEVICE_ARTIFACT_DIR ??= SESSION_ARTIFACT_DIR();

const THEMES = [
  { name: "acik", mode: "Aydınlık" },
  { name: "koyu", mode: "Karanlık" },
] as const;
const themes = THEMES.filter((theme) => values.themes.split(",").map((item) => item.trim()).includes(theme.name));

const SCREENS = [
  { name: "bugun", path: "/dashboard/today" },
  { name: "plan", path: "/dashboard/plan" },
  { name: "gun-akisi", path: "/dashboard/day-flow" },
  { name: "asistan", path: "/dashboard/companion" },
  { name: "beslenme", path: "/dashboard/nutrition" },
  { name: "ilerleme", path: "/dashboard/progress" },
  { name: "ayarlar", path: "/dashboard/settings" },
] as const;

const TASK_MARKER = "Cihaz testi";
const CREATE_RPC = /\/rest\/v1\/rpc\/create_task_with_(id|label)$/;
const ARCHIVE_RPC = /\/rest\/v1\/rpc\/archive_task_with_progress$/;
const WATER_ADD_RPC = /\/rest\/v1\/rpc\/add_water_log(_with_id)?$/;
const WATER_DELETE_RPC = /\/rest\/v1\/rpc\/delete_water_log$/;

// --- Rapor --------------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const steps: Json[] = [];
const findings: string[] = [];
const failures: string[] = [];
const shots: string[] = [];
const maskedShots: string[] = [];
const shieldReports: Json[] = [];

function log(step: string, data: Json = {}) {
  steps.push({ step, at: new Date().toISOString(), ...data });
  console.log(`[cihaz] ${step} ${JSON.stringify(data)}`);
}

function finding(text: string) {
  findings.push(text);
  console.log(`[bulgu] ${text}`);
}

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const round = (value: number) => Math.round(value * 10) / 10;

/** Hızlı ekleme ayrıştırıcısı rakamı tarih/saat sanmasın: yalnız harf. */
function letters(count: number) {
  const alphabet = "abcdefghijklmnoprstuvyz";
  return Array.from(randomBytes(count), (byte) => alphabet[byte % alphabet.length]).join("");
}

function istanbulDateKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);
}

/** Adımı dener; hata turu durdurmaz (oturum/kimlik hatası hariç), kaydedilir. `page`: hata görüntüsünde e-posta örtülür. */
async function attempt(name: string, run: () => Promise<void>, page?: Page) {
  try {
    await run();
  } catch (error) {
    if (error instanceof LiveSessionError) throw error;
    const message = (error instanceof Error ? error.message : String(error)).split("\n")[0].slice(0, 300);
    failures.push(`${name}: ${message}`);
    console.log(`[cihaz] ADIM BAŞARISIZ ${name}: ${message}`);
    await snap(`hata-${name}`, page).catch(() => undefined);
    await hideKeyboard(serial).catch(() => undefined);
  }
}

// --- Görüntü ve video -----------------------------------------------------------------------------------------------

/** Görünen metinde/alan değerinde e-posta gibi duran öğeleri bulanıklaştırır (yalnız bu sayfada, geçici). */
async function maskEmails(page: Page) {
  return page
    .evaluate(() => {
      const pattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
      const hits = new Set<HTMLElement>();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (pattern.test(node.nodeValue ?? "") && node.parentElement) hits.add(node.parentElement);
      }
      document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea").forEach((field) => {
        if (pattern.test(field.value ?? "")) hits.add(field);
      });
      hits.forEach((element) => element.style.setProperty("filter", "blur(8px)", "important"));
      return hits.size;
    })
    .catch(() => 0);
}

async function snap(name: string, page?: Page) {
  if (page) {
    const count = await maskEmails(page);
    if (count) maskedShots.push(`${prefix}-${name}.png (${count} öğe bulanık)`);
  }
  const file = await deviceScreenshot(serial, `${prefix}-${name}`);
  shots.push(file);
  return file;
}

function ffmpeg(args: string[]) {
  return new Promise<boolean>((done) => {
    execFile("ffmpeg", ["-y", "-loglevel", "error", ...args], { windowsHide: true }, (error) => done(!error));
  });
}

/** `action` sürerken ekran kaydı (yarım çözünürlük); mp4 + saniyede 4 karelik tek kare tablosu. */
async function recordClip(name: string, seconds: number, action: () => Promise<void>) {
  const remote = `/data/local/tmp/lumimate-${name}.mp4`;
  const recording = adbRaw(
    ["-s", serial, "shell", `screenrecord --time-limit ${seconds} --size 610x1356 ${remote}`],
    (seconds + 30) * 1000,
  ).catch((error: Error) => console.log(`[cihaz] screenrecord: ${error.message.split("\n")[0]}`));
  await sleep(900);
  try {
    await action();
  } finally {
    await recording;
  }
  const video = join(artifactDir(), `${prefix}-${name}.mp4`);
  await adbRaw(["-s", serial, "pull", remote, video]).catch(() => undefined);
  await shell(serial, `rm -f ${remote}`).catch(() => undefined);
  const sheet = join(artifactDir(), `${prefix}-${name}-kareler.png`);
  const rows = Math.ceil((seconds * 4) / 8);
  const ok = await ffmpeg(["-i", video, "-vf", `fps=4,scale=180:-1,tile=8x${rows}:padding=4:color=white`, "-frames:v", "1", sheet]);
  if (ok) shots.push(sheet);
  return { video, sheet: ok ? sheet : null };
}

// --- Ölçüm ----------------------------------------------------------------------------------------------------------

type Box = { top: number; bottom: number; left: number; right: number; height: number; width: number };
type Viewport = { innerHeight: number; innerWidth: number; vvHeight: number; vvTop: number; scrollY: number; scale: number };

async function boxOf(locator: Locator): Promise<Box | null> {
  try {
    if ((await locator.count()) === 0) return null;
    return await locator.first().evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const r = (value: number) => Math.round(value * 10) / 10;
      return { top: r(rect.top), bottom: r(rect.bottom), left: r(rect.left), right: r(rect.right), height: r(rect.height), width: r(rect.width) };
    });
  } catch {
    return null;
  }
}

function viewportOf(page: Page): Promise<Viewport> {
  return page.evaluate(() => {
    const vv = window.visualViewport;
    const r = (value: number) => Math.round(value * 10) / 10;
    return {
      innerHeight: window.innerHeight,
      innerWidth: window.innerWidth,
      vvHeight: r(vv?.height ?? window.innerHeight),
      vvTop: r(vv?.offsetTop ?? 0),
      scrollY: r(window.scrollY),
      scale: r(vv?.scale ?? 1),
    };
  });
}

/** Öğe klavye açıkken (görsel viewport içinde) görünüyor mu. Koordinatlar düzen viewport'una göredir. */
function visibility(box: Box | null, vp: Viewport) {
  if (!box) return "yok";
  const top = vp.vvTop;
  const bottom = vp.vvTop + vp.vvHeight;
  if (box.top >= top - 0.5 && box.bottom <= bottom + 0.5) return "görünür";
  if (box.top >= bottom - 0.5) return "klavyenin altında";
  if (box.bottom <= top + 0.5) return "görünür alanın üstünde";
  return box.bottom > bottom ? "alt kısmı klavyenin altında" : "üst kısmı görünür alanın dışında";
}

async function boxes(watch: Record<string, Locator>) {
  const out: Record<string, Box | null> = {};
  for (const [key, locator] of Object.entries(watch)) out[key] = await boxOf(locator);
  return out;
}

/** Ekran ölçümü: taşma, alt menü, cam yüzeyler, safe-area, tema. */
function measureScreen(page: Page) {
  return page.evaluate(() => {
    const r = (value: number) => Math.round(value * 10) / 10;
    const width = document.documentElement.clientWidth;
    const nav = document.querySelector<HTMLElement>('nav[aria-label="Ana menü"]');
    const navRect = nav?.getBoundingClientRect();
    const navStyle = nav ? getComputedStyle(nav) : null;
    const backdropOf = (style: CSSStyleDeclaration) => style.getPropertyValue("backdrop-filter") || style.getPropertyValue("-webkit-backdrop-filter") || "none";
    const glass = [...document.querySelectorAll<HTMLElement>(".glass-card, .glass-control, .glass-tint, .lm-glass-chrome, .lm-glass-live")].filter(
      (element) => element.getBoundingClientRect().width > 0,
    );
    const glassWithBackdrop = glass.filter((element) => backdropOf(getComputedStyle(element)) !== "none").length;
    const probe = document.createElement("div");
    probe.style.cssText =
      "position:fixed;left:0;top:0;width:1px;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)";
    document.body.appendChild(probe);
    const probeStyle = getComputedStyle(probe);
    const safeArea = { top: probeStyle.paddingTop, bottom: probeStyle.paddingBottom };
    probe.remove();
    const wide = [...document.querySelectorAll<HTMLElement>("main *")]
      .filter((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && (rect.right > width + 1 || rect.left < -1) && getComputedStyle(node).position !== "fixed";
      })
      .filter((node) => !node.closest("[data-swipe-ignore], [aria-hidden='true'], .sr-only"))
      .slice(0, 4)
      .map((node) => `${node.tagName.toLowerCase()}.${String(node.className).split(" ").slice(0, 2).join(".")}`);
    return {
      path: location.pathname,
      width,
      scrollWidth: document.documentElement.scrollWidth,
      innerHeight: window.innerHeight,
      nav: navRect ? { top: r(navRect.top), bottom: r(navRect.bottom), height: r(navRect.height), gapToBottom: r(window.innerHeight - navRect.bottom) } : null,
      navBackdrop: navStyle ? backdropOf(navStyle) : null,
      backdropSupported: CSS.supports("backdrop-filter", "blur(2px)") || CSS.supports("-webkit-backdrop-filter", "blur(2px)"),
      glass: glass.length,
      glassWithBackdrop,
      safeArea,
      htmlData: { ...document.documentElement.dataset },
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      standalone: matchMedia("(display-mode: standalone)").matches,
      coarsePointer: matchMedia("(hover: none), (pointer: coarse)").matches,
      wide,
    };
  });
}

/** Panel (Sheet) ölçümü: alt boşluk, X düğmesi, iç kaydırma. */
function sheetMetrics(dialog: Locator) {
  return dialog.first().evaluate((element) => {
    const r = (value: number) => Math.round(value * 10) / 10;
    const rect = element.getBoundingClientRect();
    const close = element.querySelector<HTMLElement>(".lm-sheet-close")?.getBoundingClientRect();
    const body = element.querySelector<HTMLElement>(".lm-sheet-body");
    const bodyStyle = body ? getComputedStyle(body) : null;
    const style = getComputedStyle(element);
    return {
      /** Geçici katman gerçek cam olmalı (dokunmatikte de). */
      backdrop: style.getPropertyValue("backdrop-filter") || style.getPropertyValue("-webkit-backdrop-filter") || "none",
      top: r(rect.top),
      bottom: r(rect.bottom),
      height: r(rect.height),
      gapToBottom: r(window.innerHeight - rect.bottom),
      close: close ? { top: r(close.top), right: r(window.innerWidth - close.right), width: r(close.width), height: r(close.height) } : null,
      bodyPaddingBottom: bodyStyle?.paddingBottom ?? null,
      bodyScrolls: body ? body.scrollHeight > body.clientHeight + 1 : null,
    };
  });
}

/** Panel ölçümünü kaydeder; geçici katmanın camı ve X düğmesinin yeri denetlenir. */
async function sheetReport(label: string, dialog: Locator, autoKeyboard?: boolean) {
  const sheet = await sheetMetrics(dialog);
  log(label, { autoKeyboard: autoKeyboard ?? (await isKeyboardShown(serial)), sheet });
  if (sheet.backdrop === "none") finding(`${label}: panel camında backdrop-filter yok (geçici katman gerçek cam olmalıydı).`);
  if (sheet.close && (sheet.close.top < 0 || sheet.close.width < 40 || sheet.close.height < 40)) {
    finding(`${label}: X düğmesi ${sheet.close.width}x${sheet.close.height} px, üstü ${sheet.close.top} px (ekran dışı ya da küçük).`);
  }
  return sheet;
}

/** Gerçek parmakla yukarı kaydırma sırasında rAF kare aralıkları (ms). Emülatör GPU'su telefonu temsil etmez. */
async function scrollProbe(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __lmFrames?: number[]; __lmStop?: boolean };
    const frames: number[] = [];
    w.__lmFrames = frames;
    w.__lmStop = false;
    let last = performance.now();
    const tick = (time: number) => {
      frames.push(time - last);
      last = time;
      if (!w.__lmStop && frames.length < 900) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const screen = await screenGeometry(serial);
  const x = Math.round(screen.width / 2);
  await shell(serial, `input swipe ${x} ${Math.round(screen.height * 0.7)} ${x} ${Math.round(screen.height * 0.3)} 350`);
  await sleep(1400);
  const frames = await page.evaluate(() => {
    const w = window as unknown as { __lmFrames?: number[]; __lmStop?: boolean };
    w.__lmStop = true;
    return (w.__lmFrames ?? []).slice(1);
  });
  const sorted = [...frames].sort((a, b) => a - b);
  const pick = (q: number) => round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0);
  return {
    frames: frames.length,
    p50: pick(0.5),
    p95: pick(0.95),
    max: round(sorted.at(-1) ?? 0),
    over34ms: frames.filter((value) => value > 34).length,
    over50ms: frames.filter((value) => value > 50).length,
  };
}

// --- Oturum ---------------------------------------------------------------------------------------------------------

let pushed: PushedTestSession;

/** Cihazdaki token ≥12 dk geçerli olsun; azsa yeniden taşınır (kalkan aynı kalır). */
async function ensureSession(context: BrowserContext) {
  if (minutesLeft(pushed) >= 12) return;
  pushed = await pushTestSession(context, { base });
  log("oturum yeniden taşındı", { dakika: minutesLeft(pushed) });
}

type Tracker = { console: string[]; bad: string[]; aiPosts: number; tokenCalls: string[] };

function trackPage(page: Page): Tracker {
  const tracker: Tracker = { console: [], bad: [], aiPosts: 0, tokenCalls: [] };
  page.on("console", (message) => {
    if (message.type() === "error") tracker.console.push(message.text().slice(0, 160));
  });
  page.on("pageerror", (error) => tracker.console.push(`pageerror: ${error.message.slice(0, 160)}`));
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "POST" && (url.pathname.startsWith("/api/ai/") || url.pathname.startsWith("/api/nutrition/parse"))) tracker.aiPosts += 1;
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.pathname.endsWith("/auth/v1/token")) {
      tracker.tokenCalls.push(`${response.status()}${response.headers()["x-lumimate-write-shield"] ? " (kalkan yuttu)" : ""}`);
    }
    if (response.status() < 400 || response.headers()["x-lumimate-write-shield"]) return;
    tracker.bad.push(`${response.status()} ${response.request().method()} ${url.host === host ? url.pathname : url.host + url.pathname}`);
  });
  return tracker;
}

function drain(tracker: Tracker) {
  const out = { console: [...new Set(tracker.console)].slice(0, 4), bad: [...new Set(tracker.bad)].slice(0, 6) };
  tracker.console.length = 0;
  tracker.bad.length = 0;
  return out;
}

async function openScreen(page: Page, context: BrowserContext, path: string) {
  await ensureSession(context);
  const target = new URL(path, base);
  await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 120_000 });
  const landed = new URL(page.url()).pathname;
  if (landed !== target.pathname) {
    throw new LiveSessionError(`${target.pathname} yerine ${landed} açıldı: cihazdaki oturum düştü.`, "dead");
  }
  await page.locator("main").first().waitFor({ state: "visible", timeout: 90_000 }).catch(() => undefined);
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
  await sleep(1500);
  await dismissAnrDialog(serial);
}

async function setAppearance(page: Page, mode: string) {
  await page.evaluate((value) => {
    const raw = localStorage.getItem("lumimate:settings");
    const stored = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    stored.appearanceMode = value;
    localStorage.setItem("lumimate:settings", JSON.stringify(stored));
  }, mode);
}

// --- Klavye ---------------------------------------------------------------------------------------------------------

/** Klavye açıkken görünmemesi kusur sayılan öğeler (alt menünün ya da panelin klavye altında kalması beklenir). */
const MUST_STAY_VISIBLE = new Set(["ekle", "gonder", "kapat"]);

/**
 * Alana gerçek dokunuşla odaklanır (klavye açılır), `text` yazılır (Enter yok), klavye açıkken alan ve `watch`
 * öğelerinin görünür alandaki yeri ölçülür, görüntü alınır. `keep` değilse alan boşaltılıp klavye kapatılır.
 */
async function keyboardProbe(
  page: Page,
  name: string,
  field: Locator,
  watch: Record<string, Locator>,
  text: string,
  options: { keep?: boolean; record?: boolean } = {},
) {
  await field.first().waitFor({ state: "visible", timeout: 30_000 });
  await hideKeyboard(serial);
  const vpBefore = await viewportOf(page);
  const fieldBefore = await boxOf(field);
  const watchBefore = await boxes(watch);
  let calibration: TouchCalibration | undefined;
  const act = async () => {
    const tapped = await tapOnDevice(page, field.first(), serial);
    calibration = tapped.calibration;
    await waitForKeyboard(serial, true, 15_000);
    await page.keyboard.type(text, { delay: 35 });
    await sleep(1000);
  };
  let clip: Awaited<ReturnType<typeof recordClip>> | null = null;
  if (options.record) clip = await recordClip(`klavye-${name}`, 10, act);
  else await act();

  const focused = await field.first().evaluate((element) => element === document.activeElement).catch(() => false);
  const vp = await viewportOf(page);
  const fieldAfter = await boxOf(field);
  const watchAfter = await boxes(watch);
  const onScreen = (box: Box | null, view: Viewport) => (box ? round(box.top - view.vvTop) : null);
  const result = {
    name,
    focused,
    keyboard: await isKeyboardShown(serial),
    viewportBefore: vpBefore,
    viewport: vp,
    keyboardCssHeight: round(vp.innerHeight - vp.vvHeight),
    field: {
      before: fieldBefore,
      after: fieldAfter,
      visibility: visibility(fieldAfter, vp),
      /** Alanın ekrandaki üst kenarının klavye açılınca kayması (CSS px; görsel viewport'a göre). */
      screenShift: fieldBefore && fieldAfter ? round((onScreen(fieldAfter, vp) ?? 0) - (onScreen(fieldBefore, vpBefore) ?? 0)) : null,
    },
    watch: Object.fromEntries(
      Object.entries(watchAfter).map(([key, box]) => [key, { before: watchBefore[key], after: box, visibility: visibility(box, vp) }]),
    ),
    video: clip?.video ?? null,
  };
  log(`klavye ${name}`, result);
  await snap(`klavye-${name}`, page);
  await visualViewportScreenshot(page, `${prefix}-klavye-${name}-gorunur`)
    .then((file) => shots.push(file))
    .catch(() => undefined);

  if (!result.focused) finding(`Klavye/${name}: dokunuştan sonra alan odakta değil.`);
  if (!result.keyboard) finding(`Klavye/${name}: yazılım klavyesi açık görünmüyor.`);
  if (result.field.visibility !== "görünür") finding(`Klavye/${name}: yazma alanı klavye açıkken ${result.field.visibility}.`);
  for (const [key, entry] of Object.entries(result.watch)) {
    if (MUST_STAY_VISIBLE.has(key) && entry.after && entry.visibility !== "görünür") {
      finding(`Klavye/${name}: "${key}" klavye açıkken ${entry.visibility}.`);
    }
  }
  if (result.viewport.vvTop > 0) finding(`Klavye/${name}: Chrome görünür alanı ${result.viewport.vvTop} px aşağı kaydırdı (üst kısım ekrandan çıktı).`);

  if (!options.keep) {
    await field.first().fill("").catch(() => undefined);
    await hideKeyboard(serial);
  }
  return { ...result, calibration };
}

/** Klavye açıkken görünen bir öğeye gerçek dokunuş (kalibrasyon klavye kapalıyken alınmıştı; görsel kaydırma düşülür). */
async function tapWithKeyboardOpen(page: Page, locator: Locator, calibration: TouchCalibration) {
  const box = await boxOf(locator);
  const vp = await viewportOf(page);
  if (!box) throw new Error("Öğe yok.");
  await tapPoint(serial, {
    x: calibration.offsetX + (box.left + box.width / 2) * calibration.dpr,
    y: calibration.offsetY + (box.top + box.height / 2 - vp.vvTop) * calibration.dpr,
  });
}

async function toastAndNav(page: Page) {
  const toast = await boxOf(page.locator(".lm-toast").filter({ visible: true }).last());
  const nav = await boxOf(page.locator('nav[aria-label="Ana menü"]'));
  const vp = await viewportOf(page);
  return {
    toast,
    nav,
    gapToNav: toast && nav ? round(nav.top - toast.bottom) : null,
    gapToBottom: toast ? round(vp.innerHeight - toast.bottom) : null,
    overlapsNav: Boolean(toast && nav && toast.bottom > nav.top && toast.top < nav.bottom),
  };
}

// --- Senaryolar -----------------------------------------------------------------------------------------------------

async function tourScreens(page: Page, context: BrowserContext, tracker: Tracker, theme: (typeof THEMES)[number]) {
  await setAppearance(page, theme.mode);
  for (const screen of SCREENS) {
    await attempt(`${screen.name}-${theme.name}`, async () => {
      await openScreen(page, context, screen.path);
      const metrics = await measureScreen(page);
      await snap(`${screen.name}-${theme.name}`, page);
      const scroll = await scrollProbe(page);
      await sleep(400);
      await snap(`${screen.name}-${theme.name}-kaydirilmis`, page);
      const health = drain(tracker);
      log(`ekran ${screen.name} ${theme.name}`, { metrics, scroll, ...health });
      if (metrics.scrollWidth > metrics.width) finding(`${screen.name} ${theme.name}: yatay taşma ${metrics.scrollWidth}>${metrics.width} (${metrics.wide.join(", ")}).`);
      // Dokunmatikte kalıcı kabuk (alt menü, üst bar) ve içerik camı bilerek bulanıksızdır (globals.css "Dokunmatik cihaz
      // performansı"); yalnız geçici katmanlar (panel, toast) gerçek camdır: bunlar sheetMetrics/toast ölçümünde denetlenir.
      if (!metrics.coarsePointer) finding(`${screen.name} ${theme.name}: cihaz "pointer: coarse" bildirmiyor (dokunmatik kuralları uygulanmaz).`);
      if (metrics.navBackdrop !== "none") finding(`${screen.name} ${theme.name}: alt menüde backdrop-filter var (dokunmatikte kapalı olmalıydı).`);
      if (scroll.over50ms > 3) finding(`${screen.name} ${theme.name}: kaydırmada ${scroll.over50ms} kare >50 ms (p95 ${scroll.p95} ms; emülatör).`);
      if (health.console.length) finding(`${screen.name} ${theme.name}: konsol hatası: ${health.console.join(" | ")}`);
      if (health.bad.length) finding(`${screen.name} ${theme.name}: 4xx/5xx: ${health.bad.join(", ")}`);
    }, page);
  }
}

async function assistantKeyboard(page: Page, context: BrowserContext, label: string, record: boolean) {
  await openScreen(page, context, "/dashboard/companion");
  const form = page.locator('form[aria-label="Lumi\'ye mesaj"]');
  const field = form.locator("textarea");
  await keyboardProbe(
    page,
    label,
    field,
    { gonder: form.getByRole("button", { name: "Mesaj gönder" }), yazmaKutusu: form, altMenu: page.locator('nav[aria-label="Ana menü"]') },
    "Yarin icin kisa bir plan",
    { record },
  );
}

async function taskFlow(page: Page, context: BrowserContext) {
  const title = `${TASK_MARKER} ${letters(6)}`;
  let taskId: string | null = null;
  let archived = false;
  try {
    await openScreen(page, context, "/dashboard/today");
    await page.getByRole("button", { name: "Görev ekle", exact: true }).filter({ visible: true }).first().click();
    const dialog = page.getByRole("dialog").filter({ visible: true }).last();
    await dialog.waitFor({ state: "visible", timeout: 30_000 });
    await sleep(1000);
    const autoKeyboard = await isKeyboardShown(serial);
    await sheetReport("panel görev ekle (açılış)", dialog, autoKeyboard);
    await snap("panel-gorev-ekle", page);

    const field = dialog.getByPlaceholder("Örn. Yarın 9'da dişçi");
    const add = dialog.getByRole("button", { name: "Ekle", exact: true });
    const probe = await keyboardProbe(
      page,
      "gorev-ekle",
      field,
      { ekle: add, kapat: dialog.getByRole("button", { name: "Kapat" }), panel: dialog },
      title,
      { keep: true, record: true },
    );

    const created = page.waitForResponse(
      (response) => CREATE_RPC.test(new URL(response.url()).pathname) && response.request().method() === "POST",
      { timeout: 45_000 },
    );
    let how = "klavye kapatılıp CDP tıklaması";
    if (probe.watch.ekle?.visibility === "görünür" && probe.calibration) {
      await tapWithKeyboardOpen(page, add, probe.calibration);
      how = "klavye açıkken gerçek dokunuş";
    } else {
      await hideKeyboard(serial);
      await add.click();
    }
    const response = await created;
    const body = JSON.parse(response.request().postData() ?? "{}") as { p_task_id?: unknown };
    const returned: unknown = await response.json().catch(() => null);
    taskId = typeof body.p_task_id === "string" ? body.p_task_id : typeof returned === "string" ? returned : null;
    const shielded = Boolean(response.headers()["x-lumimate-write-shield"]);
    await sleep(600);
    const toast = await toastAndNav(page);
    log("görev eklendi", { how, status: response.status(), sahteCevap: shielded, idAlindi: Boolean(taskId), toast });
    await snap("toast-gorev-eklendi", page);
    if (response.status() >= 400 || shielded) finding(`Görev ekleme gerçek yazma değil (HTTP ${response.status()}, kalkan=${shielded}).`);
    if (toast.overlapsNav) finding("Görev eklendi toast'ı alt menünün üstüne biniyor.");

    await hideKeyboard(serial);
    const row = page.locator("main").getByText(title, { exact: true }).first();
    await row.waitFor({ state: "visible", timeout: 30_000 });
    await row.click();
    const detail = page.getByRole("dialog").filter({ visible: true }).last();
    await detail.waitFor({ state: "visible", timeout: 30_000 });
    await sleep(1000);
    await sheetReport("panel görev detayı", detail);
    await snap("panel-gorev-detay", page);
    await hideKeyboard(serial);

    const archive = page.waitForResponse(
      (candidate) => ARCHIVE_RPC.test(new URL(candidate.url()).pathname) && candidate.request().method() === "POST",
      { timeout: 45_000 },
    );
    await detail.getByRole("button", { name: "Sil", exact: true }).click();
    const archiveResponse = await archive;
    archived = archiveResponse.status() < 400 && !archiveResponse.headers()["x-lumimate-write-shield"];
    await sleep(600);
    const toastAfter = await toastAndNav(page);
    log("görev silindi", { status: archiveResponse.status(), toast: toastAfter });
    await snap("toast-gorev-silindi", page);
    if (toastAfter.overlapsNav) finding("Görev silindi toast'ı alt menünün üstüne biniyor.");
    await page.locator("main").getByText(title, { exact: true }).first().waitFor({ state: "detached", timeout: 20_000 }).catch(() => {
      finding("Silinen görev listede kaldı (20 sn).");
    });
  } finally {
    if (taskId && !archived) log("görev UI'da silinemedi; artık kontrolünde temizlenecek", {});
  }
}

async function waterFlow(page: Page, context: BrowserContext) {
  await openScreen(page, context, "/dashboard/nutrition");
  const added = page.waitForResponse(
    (response) => WATER_ADD_RPC.test(new URL(response.url()).pathname) && response.request().method() === "POST",
    { timeout: 45_000 },
  );
  await page.getByRole("button", { name: /ml su ekle$/ }).first().click();
  const addResponse = await added;
  log("su eklendi", { status: addResponse.status(), sahteCevap: Boolean(addResponse.headers()["x-lumimate-write-shield"]) });
  await sleep(1500);
  await snap("su-eklendi", page);

  const undo = page.getByRole("button", { name: "Son eklenen suyu geri al" });
  const deadline = Date.now() + 20_000;
  while ((await undo.getAttribute("aria-disabled").catch(() => null)) === "true" && Date.now() < deadline) await sleep(500);
  const deleted = page.waitForResponse(
    (response) => WATER_DELETE_RPC.test(new URL(response.url()).pathname) && response.request().method() === "POST",
    { timeout: 45_000 },
  );
  await undo.click();
  const deleteResponse = await deleted;
  log("su geri alındı", { status: deleteResponse.status() });
  await sleep(1200);
  await snap("su-geri-alindi", page);
}

async function mealTypeSheet(page: Page, context: BrowserContext) {
  await openScreen(page, context, "/dashboard/nutrition");
  await page.getByRole("button", { name: "Yazarak ekle" }).first().click();
  const dialog = page.getByRole("dialog").filter({ visible: true }).last();
  await dialog.waitFor({ state: "visible", timeout: 30_000 });
  await sleep(1000);
  await sheetReport("panel öğün yaz (açılış)", dialog);
  await snap("panel-ogun-yaz", page);
  await keyboardProbe(
    page,
    "ogun-yaz",
    dialog.getByPlaceholder(/^Ne yedin/),
    { kapat: dialog.getByRole("button", { name: "Kapat" }), panel: dialog },
    "yogurt",
  );
  await dialog.getByRole("button", { name: "Kapat" }).click();
  await dialog.waitFor({ state: "hidden", timeout: 15_000 }).catch(() => finding("Öğün paneli Kapat ile kapanmadı."));
}

async function weightSheet(page: Page, context: BrowserContext, themeName: string) {
  await openScreen(page, context, "/dashboard/nutrition");
  await page.getByRole("button", { name: "Kilo ekle" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog").filter({ visible: true }).last();
  await dialog.waitFor({ state: "visible", timeout: 30_000 });
  await sleep(1000);
  await sheetReport(`panel kilo ${themeName}`, dialog);
  await snap(`panel-kilo-${themeName}`, page);
  await dialog.getByRole("button", { name: "Kapat" }).click();
  await dialog.waitFor({ state: "hidden", timeout: 15_000 }).catch(() => finding("Kilo paneli Kapat ile kapanmadı."));
}

async function pwaFlow() {
  // Chrome arka plana alınınca kalıcı veriyi (çerezler dahil) diske yazar; sonra süreç öldürülür: soğuk açılış.
  await shell(serial, "input keyevent KEYCODE_HOME");
  await sleep(4000);
  await killChrome(serial);
  const { installed, launch } = await prepareInstalledPwaLaunch(serial, "LumiMate");
  // screenrecord bu emülatörde ara sıra birkaç saniye sonra kendiliğinden bitiyor: açılışın kanıtı ayrıca ~1,5 sn'de bir
  // alınan cihaz görüntüleridir (yavaş emülatörde Chrome'un açılış ekranı 5–10 sn sürüyor; intro ondan sonra).
  const timeline: string[] = [];
  await recordClip("pwa-acilis", 40, async () => {
    const startedAt = Date.now();
    await launch();
    for (let index = 1; index <= 16; index += 1) {
      await sleep(Math.max(0, startedAt + index * 1500 - Date.now()));
      const at = Date.now() - startedAt;
      await snap(`pwa-acilis-t${String(at).padStart(5, "0")}`);
      timeline.push(`${at}ms`);
    }
  });
  await dismissAnrDialog(serial);
  log("pwa açıldı", { installed, top: await topActivity(serial), timeline });

  const pwa = await attachChrome({
    serial,
    timeoutMs: 120_000,
    pickPage: async (candidate) => {
      try {
        return new URL(candidate.url()).hostname === host && (await candidate.evaluate(() => matchMedia("(display-mode: standalone)").matches));
      } catch {
        return false;
      }
    },
  });
  try {
    const shield = await shieldDevice(pwa.context, pushed.proof, base, "cihaz pwa");
    const page = pwa.page;
    page.setDefaultTimeout(60_000);
    const tracker = trackPage(page);
    await page.locator("main").first().waitFor({ state: "visible", timeout: 90_000 }).catch(() => undefined);
    await sleep(2000);
    const landed = new URL(page.url()).pathname;
    const metrics = await measureScreen(page);
    log("pwa ilk ekran", { landed, metrics });
    await snap("pwa-bugun", page);
    if (landed !== "/dashboard/today") finding(`Kurulu PWA soğuk açılışta ${landed} gösterdi (beklenen /dashboard/today).`);
    if (!metrics.standalone) finding("Kurulu PWA penceresi display-mode: standalone değil.");

    await attempt("pwa-asistan-klavye", () => assistantKeyboard(page, pwa.context, "pwa-asistan", false), page);
    await attempt("pwa-kilo-paneli", () => weightSheet(page, pwa.context, "pwa"), page);
    log("pwa sağlık", { ...drain(tracker), tokenCalls: tracker.tokenCalls, aiPosts: tracker.aiPosts });
    shieldReports.push({ yer: "pwa", ...shieldSummary(shield) });
    if (shield.violations.length) throw new Error(`Kimlik denetimi PWA'da ${shield.violations.length} yazmayı kesti.`);
  } finally {
    await pwa.close();
  }
}

/** Süresi dolmak üzere görünen oturum, KALKANSIZ: uygulamanın kendi yenileme denemesi ve sonucu. */
async function expiryProbe() {
  const session = await openChrome({ serial, url: new URL("/gizlilik", base).href });
  try {
    const { record } = await ensureFreshSession({ account: "test", minRemainingMs: 15 * 60_000 });
    await assertTestAccount(record);
    // Aynı token'lar; yalnız expires_at şimdi+20 sn. Refresh token yer tutucu (buildStorageState varsayılanı).
    const nearExpiry = { ...record, session: { ...record.session, expires_at: Math.floor(Date.now() / 1000) + 20 } };
    const state = buildStorageState(nearExpiry, new URL(base));
    const own = state.cookies.filter((cookie) => cookie.domain.replace(/^\./, "") === host);
    const decoded = await decodeSessionFromCookies(own);
    if (decoded?.session.refresh_token !== DISABLED_REFRESH_TOKEN) throw new LiveSessionError("Yer tutucu refresh token yok; probe iptal.", "identity");
    await clearDeviceSession(session.context, base);
    await addSessionCookies(session.context, own as DeviceCookie[], host);

    const tracker = trackPage(session.page);
    await session.page.goto(new URL("/dashboard/today", base).href, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await sleep(25_000);
    const landed = new URL(session.page.url()).pathname;
    const left = (await session.context.cookies(new URL(base).origin)).filter((cookie) => AUTH_COOKIE_RE.test(cookie.name)).length;
    await snap("sure-doldu");
    const after = await ensureFreshSession({ account: "test", force: true });
    await assertTestAccount(after.record);
    log("süre dolumu (kalkansız)", { landed, tokenCalls: tracker.tokenCalls, kalanOturumCerezi: left, testKlasoruOturumu: "yenilendi ve doğrulandı" });
  } finally {
    await clearDeviceSession(session.context, base).catch(() => undefined);
    await session.close();
  }
}

// --- Hesapta artık --------------------------------------------------------------------------------------------------

type Residue = { waterIds: Set<string>; taskIds: string[]; mealIds: Set<string>; weightToday: number | null };

async function residueSnapshot(): Promise<Residue> {
  const { client } = await openTestAccountClient({ minRemainingMs: 5 * 60_000 });
  const today = istanbulDateKey();
  const water = await client.from("water_logs").select("id").eq("logged_on", today);
  const tasks = await client.from("tasks").select("id,status").like("title", `${TASK_MARKER} %`).neq("status", "archived");
  const meals = await client.from("meal_entries").select("id").eq("eaten_on", today);
  const weight = await client.from("weight_logs").select("weight_kg").eq("logged_on", today).maybeSingle();
  for (const result of [water, tasks, meals, weight]) if (result.error) throw new Error(`Artık kontrolü okunamadı: ${result.error.message}`);
  return {
    waterIds: new Set((water.data ?? []).map((row) => row.id)),
    taskIds: (tasks.data ?? []).map((row) => row.id),
    mealIds: new Set((meals.data ?? []).map((row) => row.id)),
    weightToday: weight.data?.weight_kg ?? null,
  };
}

async function cleanResidue(before: Residue) {
  const after = await residueSnapshot();
  const { client } = await openTestAccountClient({ minRemainingMs: 5 * 60_000 });
  const extraWater = [...after.waterIds].filter((id) => !before.waterIds.has(id));
  const extraMeals = [...after.mealIds].filter((id) => !before.mealIds.has(id));
  for (const id of after.taskIds) {
    const { error } = await client.rpc("archive_task_with_progress", { p_task_id: id });
    if (error) failures.push(`artık görev arşivlenemedi: ${error.message}`);
  }
  for (const id of extraWater) {
    const { error } = await client.rpc("delete_water_log", { p_log_id: id });
    if (error) failures.push(`artık su silinemedi: ${error.message}`);
  }
  const final = await residueSnapshot();
  const result = {
    temizlenenGorev: after.taskIds.length,
    temizlenenSu: extraWater.length,
    yeniOgun: extraMeals.length,
    kiloDegisti: before.weightToday !== after.weightToday,
    sonGorevArtigi: final.taskIds.length,
    sonSuArtigi: [...final.waterIds].filter((id) => !before.waterIds.has(id)).length,
  };
  log("hesapta artık", result);
  if (extraMeals.length) finding(`Tur sırasında ${extraMeals.length} öğün kaydı oluştu (beklenmiyordu; silinmedi, elle bakılmalı).`);
  if (result.kiloDegisti) finding("Tur sırasında bugünün kilo kaydı değişti (beklenmiyordu).");
  return result;
}

// --- Akış -----------------------------------------------------------------------------------------------------------

const startedAt = Date.now();
let residueBefore: Residue | null = null;
let residueResult: Json | null = null;
let originalSettings: string | null | undefined;
let fatal: string | null = null;

try {
  await waitForDevice(serial);
  const geometry = await screenGeometry(serial);
  log("cihaz", { serial, geometry, chrome: await chromeVersion(serial) });
  residueBefore = await residueSnapshot();
  log("artık (önce)", { suBugun: residueBefore.waterIds.size, isaretliGorev: residueBefore.taskIds.length, ogunBugun: residueBefore.mealIds.size });

  const session = await openChrome({ serial, url: new URL("/gizlilik", base).href, timeoutMs: 120_000 });
  try {
    const { context, page } = session;
    page.setDefaultTimeout(60_000);
    pushed = await pushTestSession(context, { base });
    log("oturum taşındı", {
      cerez: pushed.added,
      silinenEski: pushed.removed,
      atlanan: pushed.skipped,
      dakika: minutesLeft(pushed),
      testKlasorundeYenilendi: pushed.refreshed,
      refreshToken: "yer tutucu",
    });
    const shield = await shieldDevice(context, pushed.proof, base, "cihaz sekme");
    let routed = 0;
    await context.route("**/*", (route) => {
      routed += 1;
      return route.fallback();
    });
    const tracker = trackPage(page);

    // Kalkan gerçekten istekleri görüyor mu: görmüyorsa yazma ve model uçlarına giden ekranlara geçilmez.
    await openScreen(page, context, "/dashboard/today");
    log("kalkan denetimi", { yakalananIstek: routed, ...shieldSummary(shield) });
    if (routed === 0) throw new Error("Kalkan CDP context'inde hiçbir isteği görmedi; tur durduruldu.");
    originalSettings = await page.evaluate(() => localStorage.getItem("lumimate:settings"));
    const env = await page.evaluate(() => ({ ua: navigator.userAgent, dpr: devicePixelRatio, width: innerWidth, height: innerHeight }));
    log("sayfa ortamı", env);

    for (const theme of themes) await tourScreens(page, context, tracker, theme);

    await setAppearance(page, "Aydınlık");
    if (!values["skip-keyboard"]) {
      await attempt("asistan-klavye-acik", () => assistantKeyboard(page, context, "asistan-acik", true), page);
      await attempt("ogun-yaz-klavye", () => mealTypeSheet(page, context), page);
    }
    await attempt("kilo-paneli-acik", () => weightSheet(page, context, "acik"), page);
    if (!values["skip-writes"]) {
      await attempt("gorev-ekle-sil", () => taskFlow(page, context), page);
      await attempt("su-ekle-geri-al", () => waterFlow(page, context), page);
    }
    if (!values["skip-keyboard"] && themes.some((theme) => theme.name === "koyu")) {
      await setAppearance(page, "Karanlık");
      await attempt("asistan-klavye-koyu", () => assistantKeyboard(page, context, "asistan-koyu", false), page);
      await attempt("kilo-paneli-koyu", () => weightSheet(page, context, "koyu"), page);
    }

    await page.evaluate((value) => {
      if (value === null) localStorage.removeItem("lumimate:settings");
      else localStorage.setItem("lumimate:settings", value);
    }, originalSettings ?? null);
    log("sekme sağlık", { tokenCalls: tracker.tokenCalls, aiPosts: tracker.aiPosts, yakalananIstek: routed });
    if (tracker.aiPosts) finding(`Sekmede ${tracker.aiPosts} model ucu POST'u görüldü (kalkan yuttu mu: ${JSON.stringify(shieldSummary(shield).blocked.filter((entry) => entry.includes("app-ai")))}).`);
    shieldReports.push({ yer: "sekme", ...shieldSummary(shield) });
    if (shield.violations.length) throw new Error(`Kimlik denetimi ${shield.violations.length} yazmayı kesti.`);
  } finally {
    await session.close();
  }

  if (!values["skip-pwa"]) await attempt("pwa", pwaFlow);
  if (values["expiry-probe"]) await attempt("sure-dolumu", expiryProbe);
} catch (error) {
  fatal = error instanceof Error ? error.message.split("\n")[0] : String(error);
  console.error(`[cihaz] TUR DURDU: ${fatal}`);
} finally {
  // Cihazdaki oturum çerezleri (son bağlantı açıkken silinir) ve hesapta artık.
  if (!values["keep-session"]) {
    try {
      // Chrome (sekme ya da PWA) açıksa ona bağlanılır; değilse herkese açık bir sayfayla açılır.
      const last = await attachChrome({ serial, timeoutMs: 30_000 }).catch(() =>
        openChrome({ serial, url: new URL("/gizlilik", base).href, timeoutMs: 120_000 }),
      );
      const removed = await clearDeviceSession(last.context, base);
      await last.close();
      log("cihaz oturumu silindi", { cerez: removed });
    } catch (error) {
      failures.push(`cihaz oturumu silinemedi: ${(error as Error).message.split("\n")[0]}`);
    }
  }
  await shell(serial, "input keyevent KEYCODE_HOME").catch(() => undefined);
  if (residueBefore) {
    try {
      residueResult = await cleanResidue(residueBefore);
    } catch (error) {
      failures.push(`artık kontrolü: ${(error as Error).message.split("\n")[0]}`);
    }
  }
  const reportFile = join(artifactDir(), `${prefix}-olcumler.json`);
  writeFileSync(
    reportFile,
    JSON.stringify(
      {
        startedAt: new Date(startedAt).toISOString(),
        minutes: round((Date.now() - startedAt) / 60_000),
        fatal,
        failures,
        findings,
        maskedShots,
        shield: shieldReports,
        residue: residueResult,
        testWritesLog: testWritesLogPath(),
        steps,
        shots,
      },
      null,
      2,
    ),
  );
  console.log(`\nRapor: ${reportFile}`);
  console.log(`Bulgular (${findings.length}):\n  ${findings.join("\n  ") || "yok"}`);
  console.log(`Başarısız adımlar (${failures.length}):\n  ${failures.join("\n  ") || "yok"}`);
  console.log(`E-posta bulanıklaştırılan görüntüler: ${maskedShots.join(", ") || "yok"}`);
  console.log(`Test yazma logu: ${testWritesLogPath()}`);
  if (fatal || failures.length) process.exitCode = 1;
}
