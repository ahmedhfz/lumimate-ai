// Yazılım klavyesi açıkken düzen, emülatörde GERÇEK klavyeyle (adb dokunuşu): Asistan yazma alanı, öğün "Yaz" paneli
// (açılışı kare kare), görev ekleme ve düzenleme paneli, Ayarlar > profil adı, giriş sayfası. Ajan TEST HESABININ
// oturumuyla (test-session.ts > pushTestSession), yazmasız: hiçbir form gönderilmez, Asistan'a mesaj gitmez (Enter yok),
// öğün ayrıştırılmaz; yazılan metin kapatmadan önce silinir.
//
//   npm run avd -- start
//   adb -s emulator-5584 reverse tcp:3017 tcp:3017      (yerel dev sunucusu için; köken http://localhost:3017)
//   npm run device:keyboard -- --base http://localhost:3017 [--prefix sonra] [--only asistan,ogun,gorev,duzenle,ayarlar,giris]
//                              [--open-runs 3] [--experiment resizes-content|overlays-content|aurora-yok]
//   npm run avd -- stop
//
// Ölçülen: klavye açıkken görünür alan (visual viewport), sayfanın kaydırılması, `html[data-keyboard-open]`, izlenen
// öğelerin (başlık düğmeleri, yazma alanı, alt menü, panelin X'i, öğün seçici) görünür alanda olup olmadığı. Öğün
// panelinin açılışında her karede panelin yeri, görünür alan ve klavye durumu kaydedilir (sıçrama = panelin ekranda
// görünen kısımda 40 px'ten fazla geri inmesi). Klavye açıkken X'le kapanış videoya alınır; örneklerde ana iş
// parçacığının animasyon saati de tutulur (saat durunca konum ölçümü eskir). `--experiment` mevcut koda çalışırken
// viewport meta'sına `interactive-widget` ekler, `navigator.virtualKeyboard.overlaysContent` açar ya da arka plan
// lekelerini gizler (`aurora-yok`, tanı; karşılaştırma için, kalıcı değildir).
//
// Çıktılar: .claude/arastirma/klavye-duzeltme/<prefix>-*.png|mp4 ve <prefix>-olcumler.json (repoya girmez). Ekranda
// e-posta gibi görünen metin görüntüden önce bulanıklaştırılır. Token, çerez, kimlik ve e-posta yazılmaz.

import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Locator, Page } from "@playwright/test";
import { LiveSessionError } from "../live/session-store.ts";
import { istanbulDateKey } from "../live/test-account/seed-data.ts";
import {
  adbRaw,
  artifactDir,
  calibrateTouch,
  chromeVersion,
  DEFAULT_BASE_URL,
  DEFAULT_SERIAL,
  deviceScreenshot,
  dismissAnrDialog,
  hideKeyboard,
  isKeyboardShown,
  openChrome,
  repoRoot,
  shell,
  tapOnDevice,
  tapPoint,
  waitForDevice,
  waitForKeyboard,
} from "./android.ts";
import { clearDeviceSession, minutesLeft, pushTestSession, shieldDevice, shieldSummary, type PushedTestSession } from "./test-session.ts";

const SCENARIOS = ["giris", "asistan", "ogun", "gorev", "duzenle", "ayarlar"] as const;
/** Düzenleme senaryosunun açtığı görev: örnek verinin her gün duran tekrarlı görevi (seed-data.ts > SEED_RECURRING). */
const EDIT_TASK_TITLE = "Su iç ve esne";
type Scenario = (typeof SCENARIOS)[number];

const { values } = parseArgs({
  options: {
    base: { type: "string", default: DEFAULT_BASE_URL },
    serial: { type: "string", default: DEFAULT_SERIAL },
    prefix: { type: "string", default: "klavye" },
    only: { type: "string", default: SCENARIOS.join(",") },
    "open-runs": { type: "string", default: "3" },
    experiment: { type: "string", default: "" },
    "keep-session": { type: "boolean", default: false },
  },
});
const { base, serial, prefix } = values;
const only = new Set(values.only.split(",").map((item) => item.trim()));
const openRuns = Math.max(1, Number(values["open-runs"]) || 1);
const experiment = values.experiment as "" | "resizes-content" | "overlays-content" | "aurora-yok";
if (experiment && !["resizes-content", "overlays-content", "aurora-yok"].includes(experiment)) {
  throw new Error(`Bilinmeyen --experiment: ${experiment}`);
}
process.env.LUMIMATE_DEVICE_ARTIFACT_DIR ??= join(repoRoot(), ".claude", "arastirma", "klavye-duzeltme");

type Json = Record<string, unknown>;
const steps: Json[] = [];
const findings: string[] = [];
const failures: string[] = [];
const shots: string[] = [];

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const round = (value: number) => Math.round(value * 10) / 10;

function log(step: string, data: Json = {}) {
  steps.push({ step, at: new Date().toISOString(), ...data });
  console.log(`[klavye] ${step} ${JSON.stringify(data)}`);
}

function finding(text: string) {
  findings.push(text);
  console.log(`[bulgu] ${text}`);
}

async function attempt(name: string, run: () => Promise<void>, page?: Page) {
  try {
    await run();
  } catch (error) {
    if (error instanceof LiveSessionError) throw error;
    const message = (error instanceof Error ? error.message : String(error)).split("\n")[0].slice(0, 300);
    failures.push(`${name}: ${message}`);
    console.log(`[klavye] ADIM BAŞARISIZ ${name}: ${message}`);
    await snap(`hata-${name}`, page).catch(() => undefined);
    await hideKeyboard(serial).catch(() => undefined);
  }
}

// --- Görüntü ------------------------------------------------------------------------------------------------------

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
  if (page) await maskEmails(page);
  const file = await deviceScreenshot(serial, `${prefix}-${name}`);
  shots.push(file);
  return file;
}

function ffmpeg(args: string[]) {
  return new Promise<boolean>((done) => {
    execFile("ffmpeg", ["-y", "-loglevel", "error", ...args], { windowsHide: true }, (error) => done(!error));
  });
}

/** `action` sürerken ekran kaydı; mp4 + saniyede 8 karelik tek kare tablosu. */
async function recordClip(name: string, seconds: number, action: () => Promise<void>) {
  const remote = `/data/local/tmp/lumimate-${name}.mp4`;
  const recording = adbRaw(["-s", serial, "shell", `screenrecord --time-limit ${seconds} --size 610x1356 ${remote}`], (seconds + 30) * 1000).catch(
    (error: Error) => console.log(`[klavye] screenrecord: ${error.message.split("\n")[0]}`),
  );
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
  const ok = await ffmpeg(["-i", video, "-vf", `fps=8,scale=150:-1,tile=10x${Math.ceil((seconds * 8) / 10)}:padding=3:color=white`, "-frames:v", "1", sheet]);
  if (ok) shots.push(sheet);
  return { video, sheet: ok ? sheet : null };
}

// --- Ölçüm ----------------------------------------------------------------------------------------------------------

type Box = { top: number; bottom: number; left: number; right: number; height: number; width: number; hidden: boolean };
type Viewport = { innerHeight: number; vvHeight: number; vvTop: number; scrollY: number; keyboardFlag: boolean; standalone: boolean };

async function boxOf(locator: Locator): Promise<Box | null> {
  try {
    if ((await locator.count()) === 0) return null;
    return await locator.first().evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const r = (value: number) => Math.round(value * 10) / 10;
      return {
        top: r(rect.top),
        bottom: r(rect.bottom),
        left: r(rect.left),
        right: r(rect.right),
        height: r(rect.height),
        width: r(rect.width),
        hidden: style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0 || rect.height === 0,
      };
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
      vvHeight: r(vv?.height ?? window.innerHeight),
      vvTop: r(vv?.offsetTop ?? 0),
      scrollY: r(window.scrollY),
      keyboardFlag: document.documentElement.hasAttribute("data-keyboard-open"),
      standalone: matchMedia("(display-mode: standalone)").matches,
    };
  });
}

/** Öğe görünür alanda (visual viewport) mı. Koordinatlar düzen viewport'una göredir. */
function visibility(box: Box | null, vp: Viewport) {
  if (!box) return "yok";
  if (box.hidden) return "gizli";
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

/** Ekranda (görünür alanın tepesine göre) üst kenar. */
const screenTop = (box: Box | null, vp: Viewport) => (box ? round(box.top - vp.vvTop) : null);

// --- Oturum ve sayfa --------------------------------------------------------------------------------------------------

let pushed: PushedTestSession | null = null;

async function applyExperiment(page: Page) {
  if (!experiment) return;
  const applied = await page.evaluate((mode) => {
    if (mode === "aurora-yok") {
      // Tanı: arka plan lekeleri (bulanık, sabit katman) olmadan klavye kapanırken kare üretiminin durduğu süre.
      const style = document.createElement("style");
      style.textContent = ".lm-aurora{display:none!important}";
      document.head.appendChild(style);
      return "aurora gizli";
    }
    if (mode === "overlays-content") {
      const keyboard = (navigator as Navigator & { virtualKeyboard?: { overlaysContent: boolean } }).virtualKeyboard;
      if (!keyboard) return "VirtualKeyboard API yok";
      keyboard.overlaysContent = true;
      return "overlaysContent=true";
    }
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!meta) return "viewport meta yok";
    if (!meta.content.includes("interactive-widget")) meta.content = `${meta.content}, interactive-widget=${mode}`;
    return meta.content;
  }, experiment);
  log("deney uygulandı", { experiment, applied });
}

async function openScreen(page: Page, path: string, signedIn = true) {
  if (signedIn && pushed && minutesLeft(pushed) < 10) {
    pushed = await pushTestSession(page.context(), { base });
    log("oturum yeniden taşındı", { dakika: minutesLeft(pushed) });
  }
  const target = new URL(path, base);
  await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 180_000 });
  const landed = new URL(page.url()).pathname;
  if (landed !== target.pathname) throw new LiveSessionError(`${target.pathname} yerine ${landed} açıldı.`, "dead");
  await page.locator("main").first().waitFor({ state: "visible", timeout: 120_000 }).catch(() => undefined);
  await page.waitForLoadState("networkidle", { timeout: 25_000 }).catch(() => undefined);
  await sleep(1500);
  await dismissAnrDialog(serial);
  // Yerel dev sunucusunda Next'in geliştirici rozeti alt menünün üstüne biner; görüntüde ürünün parçası değil.
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }).catch(() => undefined);
  await applyExperiment(page);
}

/**
 * Alana gerçek dokunuşla odaklanır (klavye açılır), `text` yazılır (Enter yok), klavye açıkken ölçülür ve cihaz
 * görüntüsü alınır. Alan ölçümden sonra eski değerine döndürülür, klavye kapatılır.
 */
async function keyboardProbe(
  page: Page,
  name: string,
  field: Locator,
  watch: Record<string, Locator>,
  text: string,
  restore = "",
  afterType?: () => Promise<void>,
) {
  await field.first().waitFor({ state: "visible", timeout: 60_000 });
  await hideKeyboard(serial);
  const before = await viewportOf(page);
  const watchBefore = await boxes(watch);
  const { calibration } = await tapOnDevice(page, field.first(), serial);
  await waitForKeyboard(serial, true, 15_000);
  await page.keyboard.type(text, { delay: 35 });
  await sleep(1200);
  if (afterType) await afterType().catch(() => undefined);
  const vp = await viewportOf(page);
  const fieldBox = await boxOf(field);
  const watchAfter = await boxes(watch);
  const result = {
    name,
    keyboard: await isKeyboardShown(serial),
    focused: await field.first().evaluate((element) => element === document.activeElement).catch(() => false),
    viewportBefore: before,
    viewport: vp,
    keyboardCssHeight: round(before.innerHeight - vp.vvHeight),
    field: { box: fieldBox, visibility: visibility(fieldBox, vp), screenTop: screenTop(fieldBox, vp) },
    watch: Object.fromEntries(
      Object.entries(watchAfter).map(([key, box]) => [
        key,
        { before: watchBefore[key], after: box, visibility: visibility(box, vp), screenTop: screenTop(box, vp) },
      ]),
    ),
  };
  log(`klavye ${name}`, result);
  await snap(`${name}`, page);
  if (!result.keyboard) finding(`${name}: yazılım klavyesi açık görünmüyor.`);
  if (result.field.visibility !== "görünür") finding(`${name}: yazma alanı klavye açıkken ${result.field.visibility}.`);
  if (vp.vvTop > 0.5) finding(`${name}: görünür alan ${vp.vvTop} px kaydı (sayfanın üstü ekrandan çıktı).`);
  await field.first().fill(restore).catch(() => undefined);
  return { ...result, calibration };
}

const visibleButton = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true }).filter({ visible: true }).first();

// --- Senaryolar -----------------------------------------------------------------------------------------------------

async function loginScenario(page: Page) {
  await openScreen(page, "/login", false);
  const email = page.locator('input[type="email"]').first();
  const result = await keyboardProbe(page, "giris", email, { baslik: page.locator("main h1").first() }, "ornek");
  if (result.watch.baslik?.visibility === "yok") log("giriş başlığı bulunamadı", {});
  await hideKeyboard(serial);
}

async function assistantScenario(page: Page) {
  await openScreen(page, "/dashboard/companion");
  const form = page.locator('form[aria-label="Lumi\'ye mesaj"]');
  const watch = {
    yeniSohbet: visibleButton(page.locator("main"), "Yeni sohbet"),
    gecmis: visibleButton(page.locator("main"), "Sohbet geçmişini aç"),
    yazmaKutusu: form,
    gonder: form.getByRole("button", { name: "Mesaj gönder" }),
    altMenu: page.locator('nav[aria-label="Ana menü"]'),
  };
  const result = await keyboardProbe(page, "asistan", form.locator("textarea"), watch, "Yarin icin kisa bir plan");
  const vp = result.viewport;
  const header = result.watch.gecmis?.after ?? null;
  const composer = result.watch.yazmaKutusu?.after ?? null;
  const nav = result.watch.altMenu;
  // Mesajlara kalan görünür yükseklik: yapışık başlığın (ya da görünür alanın) altından yazma alanının üstüne.
  const messageArea = composer ? round(composer.top - Math.max(header && !header.hidden ? header.bottom : vp.vvTop, vp.vvTop)) : null;
  const keyboardGap = composer ? round(vp.vvTop + vp.vvHeight - composer.bottom) : null;
  log("asistan özet", { mesajAlani: messageArea, yazmaAlaniKlavyeArasi: keyboardGap, altMenu: nav?.visibility });
  for (const key of ["yeniSohbet", "gecmis", "gonder"] as const) {
    if (result.watch[key]?.visibility !== "görünür") finding(`asistan: "${key}" klavye açıkken ${result.watch[key]?.visibility}.`);
  }
  if (nav?.visibility === "görünür") finding(`asistan: alt menü klavye açıkken görünür (yer kaplıyor).`);
  await hideKeyboard(serial);
}

/**
 * Panel açılışını kare kare izler: panelin ekrandaki yeri ve boyu, gövdenin içerik yüksekliği, görünür alan, klavye
 * bayrağı, odak. Örnekleme rAF ve 16 ms'lik zamanlayıcıyla birlikte yapılır (ana iş parçacığı meşgulken rAF seyrekleşir).
 * Panel öğesinin kimliği izlenir: aynı açılışta panel kaldırılıp yeniden bağlanırsa `panelId` artar.
 */
async function startOpenTrace(page: Page, label: string) {
  await page.evaluate((dialogLabel) => {
    const w = window as unknown as { __lmTrace?: unknown[]; __lmTraceStop?: boolean };
    const frames: unknown[] = [];
    w.__lmTrace = frames;
    w.__lmTraceStop = false;
    const t0 = performance.now();
    const ids = new WeakMap<Element, number>();
    let nextId = 0;
    let lastT = -1;
    const r = (value: number) => Math.round(value * 10) / 10;
    const sample = (src: "raf" | "int") => {
      const t = Math.round(performance.now() - t0);
      if (t === lastT) return;
      lastT = t;
      const panel = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${dialogLabel}"]`);
      if (panel && !ids.has(panel)) ids.set(panel, (nextId += 1));
      const vv = window.visualViewport;
      const rect = panel?.getBoundingClientRect();
      const close = panel?.querySelector<HTMLElement>(".lm-sheet-close")?.getBoundingClientRect();
      const body = panel?.querySelector<HTMLElement>(".lm-sheet-body");
      const vvTop = vv?.offsetTop ?? 0;
      // Panelin kendi transform geçişi: oynuyor mu, ana iş parçacığındaki zamanı (ms). Ana iş parçacığının animasyon
      // saati (document.timeline) kare üretilmeyince durur; o zaman getBoundingClientRect eski konumu verir.
      const transition = panel
        ?.getAnimations()
        .find((animation) => (animation as CSSTransition).transitionProperty === "transform") as CSSTransition | undefined;
      frames.push({
        t,
        src,
        tl: Math.round(Number(document.timeline.currentTime ?? -1)),
        anim: transition ? `${transition.playState}:${Math.round(Number(transition.currentTime ?? -1))}` : null,
        panelId: panel ? ids.get(panel) : null,
        top: rect ? r(rect.top) : null,
        h: rect ? r(rect.height) : null,
        content: body ? body.scrollHeight : null,
        screenTop: rect ? r(rect.top - vvTop) : null,
        closeScreenTop: close ? r(close.top - vvTop) : null,
        vvTop: r(vvTop),
        vvH: r(vv?.height ?? window.innerHeight),
        ih: window.innerHeight,
        kb: document.documentElement.hasAttribute("data-keyboard-open"),
        state: panel?.dataset.state ?? null,
        focus: document.activeElement?.tagName ?? null,
      });
    };
    // Örnekleme hatası döngüyü durdurmasın: hata kaydedilir, örnekleme sürer.
    const safeSample = (src: "raf" | "int") => {
      try {
        sample(src);
      } catch (error) {
        frames.push({ t: Math.round(performance.now() - t0), src, error: String(error).slice(0, 200) });
      }
    };
    const tick = () => {
      safeSample("raf");
      if (!w.__lmTraceStop && performance.now() - t0 < 7000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const timer = window.setInterval(() => {
      safeSample("int");
      if (w.__lmTraceStop || performance.now() - t0 >= 7000) window.clearInterval(timer);
    }, 16);
  }, label);
}

type Frame = {
  t: number;
  /** Örneği alan döngü: rAF (kare üretiliyor) ya da 16 ms'lik zamanlayıcı. */
  src: "raf" | "int";
  /** document.timeline.currentTime (ms): ana iş parçacığının animasyon saati. */
  tl: number;
  /** Panelin transform geçişi "playState:currentTime" (yoksa null). */
  anim: string | null;
  panelId: number | null;
  top: number | null;
  h: number | null;
  content: number | null;
  screenTop: number | null;
  closeScreenTop: number | null;
  vvTop: number;
  vvH: number;
  ih: number;
  kb: boolean;
  state: string | null;
  focus: string | null;
  /** Örnekleme hatası (yalnız hata örneklerinde; diğer alanlar yok). */
  error?: string;
};

async function stopOpenTrace(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __lmTrace?: unknown[]; __lmTraceStop?: boolean };
    w.__lmTraceStop = true;
    return (w.__lmTrace ?? []) as Frame[];
  }) as Promise<Frame[]>;
}

/**
 * Açılış özeti: panelin ekrandaki üst kenarı zamanla; geri inişler (sıçrama), son konum, X görünür mü. Geri iniş yalnız
 * görünen kısımda sayılır: üst kenar görünür alanın altına kırpılır (panel tamamen ekran dışındayken ya da ekran dışına
 * doğru olan hareket kullanıcıya görünmez; ör. kapalı konumda 798 → 852 px, pencere 750).
 */
function summarizeOpen(frames: Frame[]) {
  const withPanel = frames.filter((frame) => typeof frame.screenTop === "number");
  let minSoFar = Infinity;
  let worstReversal = 0;
  let reversalAt: number | null = null;
  for (const frame of withPanel) {
    const top = Math.min(frame.screenTop as number, frame.vvH);
    if (top - minSoFar > worstReversal) {
      worstReversal = top - minSoFar;
      reversalAt = frame.t;
    }
    minSoFar = Math.min(minSoFar, top);
  }
  // Değişim noktaları: üst kenar 30 px'ten fazla değiştiğinde ya da görünür alan/klavye bayrağı değiştiğinde.
  const changes: Frame[] = [];
  let last: Frame | null = null;
  for (const frame of withPanel) {
    if (
      !last ||
      Math.abs((frame.screenTop ?? 0) - (last.screenTop ?? 0)) > 30 ||
      frame.vvH !== last.vvH ||
      frame.vvTop !== last.vvTop ||
      frame.ih !== last.ih ||
      frame.kb !== last.kb ||
      frame.h !== last.h ||
      frame.panelId !== last.panelId ||
      frame.state !== last.state ||
      frame.focus !== last.focus
    ) {
      changes.push(frame);
      last = frame;
    }
  }
  const end = withPanel.at(-1) ?? null;
  const errors = frames.filter((frame) => frame.error);
  return {
    frames: frames.length,
    sampleErrors: errors.length,
    firstSampleError: errors[0]?.error ?? null,
    /** Aynı açılışta bağlanan panel öğesi sayısı (1'den fazlası: panel yeniden bağlandı). */
    panelMounts: new Set(withPanel.map((frame) => frame.panelId)).size,
    worstReversal: round(worstReversal),
    reversalAt,
    end,
    closeVisibleAtEnd: end ? (end.closeScreenTop ?? -1) >= 0 && (end.closeScreenTop ?? 0) + 44 <= end.vvH + 0.5 : false,
    changes: changes.slice(0, 40),
  };
}

async function closeSheet(page: Page, dialog: Locator) {
  await hideKeyboard(serial);
  await dialog.getByRole("button", { name: "Kapat" }).first().click();
  await dialog.waitFor({ state: "hidden", timeout: 15_000 }).catch(() => finding("Panel Kapat ile kapanmadı."));
  await sleep(800);
}

async function mealScenario(page: Page) {
  const opener = page.getByRole("button", { name: "Yazarak ekle" }).first();
  const dialog = page.getByRole("dialog", { name: "Öğün ekle" });
  // Her koşu sayfanın taze yüklenmesinden sonraki İLK açılıştır (panelin listeleri henüz okunmamış): kullanıcının
  // Beslenme'yi açıp hemen "Yaz"a dokunduğu durum. Sayfa önce yerleşsin diye açılıştan önce kısa beklenir.
  for (let run = 1, retried = false; run <= openRuns; run += 1) {
    await hideKeyboard(serial);
    await openScreen(page, "/dashboard/nutrition");
    await opener.waitFor({ state: "visible", timeout: 60_000 });
    await sleep(2500);
    // Yavaş emülatörde "Chrome yanıt vermiyor" diyaloğu dokunuşu yutuyor: önce kapatılır ("Bekle").
    await dismissAnrDialog(serial);
    const calibration = await calibrateTouch(page, serial);
    await startOpenTrace(page, "Öğün ekle");
    const open = async () => {
      await tapOnDevice(page, opener, serial, calibration);
      await sleep(6000);
    };
    const clip = run === 1 ? await recordClip("ogun-acilis", 9, open) : (await open(), null);
    const frames = await stopOpenTrace(page);
    // Dokunuş paneli açmadıysa (sayfa yerleşirken kaçan dokunuş) koşu bir kez yeniden yapılır; ölçüme sayılmaz.
    if (!frames.some((frame) => typeof frame.panelId === "number") && !retried) {
      retried = true;
      log(`öğün açılış ${run}: dokunuş paneli açmadı, yeniden deneniyor`, {});
      run -= 1;
      continue;
    }
    const summary = summarizeOpen(frames);
    const keyboard = await isKeyboardShown(serial);
    log(`öğün açılış ${run}`, { keyboard, ...summary, video: clip?.video ?? null });
    writeFileSync(join(artifactDir(), `${prefix}-ogun-acilis-${run}-kareler.json`), JSON.stringify(frames));
    if (run === 1) await snap("ogun-acilis-son", page);
    if (summary.panelMounts > 1) finding(`öğün açılış ${run}: panel açılırken ${summary.panelMounts} kez bağlandı (yeniden bağlanma).`);
    if (summary.worstReversal > 40) finding(`öğün açılış ${run}: panel açılırken ${summary.worstReversal} px geri indi (${summary.reversalAt} ms).`);
    if (!summary.closeVisibleAtEnd) finding(`öğün açılış ${run}: açılış bitince X görünür alanda değil.`);
    if (run < openRuns) await closeSheet(page, dialog);
  }

  const watch = {
    kapat: dialog.getByRole("button", { name: "Kapat" }),
    ogunSecici: dialog.getByRole("group", { name: "Öğün" }),
    panel: dialog,
  };
  // Arama sonuçları gelince panel uzar (asıl sorun o an görünür): sonuçlar ve bir kare daha beklenir.
  const result = await keyboardProbe(page, "ogun-yaz", dialog.getByPlaceholder(/^Ne yedin/), watch, "yogurt", "", async () => {
    await dialog.getByText("Genel besinler").first().waitFor({ state: "visible", timeout: 20_000 });
    await sleep(1200);
  });
  for (const key of ["kapat", "ogunSecici"] as const) {
    if (result.watch[key]?.visibility !== "görünür") finding(`ogun-yaz: "${key}" klavye açıkken ${result.watch[key]?.visibility}.`);
  }

  // Klavye açıkken X'e gerçek dokunuş: panel kapanırken klavye de kapanır (pencere uzar, panel boyu değişir). Panel
  // kaldırılmadan önceki son karede ekranın tamamen dışında olmalı (yarısı görünür kalıp birden kaybolmamalı).
  const close = await boxOf(dialog.getByRole("button", { name: "Kapat" }));
  const vp = await viewportOf(page);
  if (close && visibility(close, vp) === "görünür" && (await isKeyboardShown(serial))) {
    await startOpenTrace(page, "Öğün ekle");
    const clip = await recordClip("ogun-kapanis", 7, async () => {
      await tapPoint(serial, {
        x: result.calibration.offsetX + (close.left + close.width / 2) * result.calibration.dpr,
        y: result.calibration.offsetY + (close.top + close.height / 2 - vp.vvTop) * result.calibration.dpr,
      });
      await sleep(4500);
    });
    const frames = await stopOpenTrace(page);
    const withPanel = frames.filter((frame) => typeof frame.top === "number");
    const last = withPanel.at(-1) ?? null;
    const gone = frames.filter((frame) => !frame.error).at(-1)?.top === null;
    // Son konum yalnız ana iş parçacığının animasyon saati ilerliyorken güvenilirdir: saat duruyorsa (kare üretilmiyor)
    // getBoundingClientRect geçişin eski bir anını verir; gerçek görüntü videodan okunur.
    const lastTicking = [...withPanel].reverse().find((frame, index, list) => index + 1 < list.length && frame.tl !== list[index + 1].tl) ?? null;
    const frozenMs = last && lastTicking ? last.t - lastTicking.t : null;
    log("öğün kapanış (klavye açıkken X)", {
      frames: frames.length,
      unmounted: gone,
      last,
      /** Son örnekten önce animasyon saatinin ilerlemediği süre (ms). */
      clockFrozenMs: frozenMs,
      keyboard: await isKeyboardShown(serial),
      video: clip.video,
    });
    writeFileSync(join(artifactDir(), `${prefix}-ogun-kapanis-kareler.json`), JSON.stringify(frames));
    if (!gone) finding("öğün kapanış: panel X'ten 4,5 sn sonra hâlâ bağlı.");
    if (last && last.top !== null && last.top < last.ih - 2) {
      finding(
        frozenMs !== null && frozenMs > 100
          ? `öğün kapanış: son örnekte panel ekranın içinde (üst ${last.top} px) ama animasyon saati ${frozenMs} ms durmuştu; videoya bakın.`
          : `öğün kapanış: panel kaldırılmadan önce ekranın içindeydi (üst ${last.top} px, pencere ${last.ih} px).`,
      );
    }
    await hideKeyboard(serial);
  } else {
    await closeSheet(page, dialog);
  }
}

async function taskAddScenario(page: Page) {
  await openScreen(page, "/dashboard/today");
  await page.getByRole("button", { name: "Görev ekle", exact: true }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog").filter({ visible: true }).last();
  await dialog.waitFor({ state: "visible", timeout: 30_000 });
  await sleep(1000);
  const watch = {
    ekle: dialog.getByRole("button", { name: "Ekle", exact: true }),
    kapat: dialog.getByRole("button", { name: "Kapat" }),
    panel: dialog,
  };
  const result = await keyboardProbe(page, "gorev-ekle", dialog.getByPlaceholder("Örn. Yarın 9'da dişçi"), watch, "Klavye denemesi");
  for (const key of ["ekle", "kapat"] as const) {
    if (result.watch[key]?.visibility !== "görünür") finding(`gorev-ekle: "${key}" klavye açıkken ${result.watch[key]?.visibility}.`);
  }
  await closeSheet(page, dialog);
}

/**
 * Görev düzenleme paneli Plan'ın bugünkü ajandasından açılır; düzenleme kaydedilmez. Görev örnek verinin her gün duran
 * tekrarlı görevidir ("Su iç ve esne", 11:00). Bugün'den açılmaz: Bugün görevi saatine göre gösterir ("Sıradaki",
 * "Sonra"da ilk üç; saati geçince yalnız "Kaçırılanlar · N" hapında, akşam "Günü kapat" varken hap da gizli), bu yüzden
 * 11:00'den sonra görev Bugün'de adıyla yoktu ve tıklama 60 sn bekleyip düşüyordu. Ajanda seçili günün bütün görevlerini
 * saatten bağımsız listeler (smoke-write.spec.ts ile aynı yol); açılan panel (TaskDetailSheet) Bugün'dekiyle aynıdır.
 */
async function taskEditScenario(page: Page) {
  const today = istanbulDateKey();
  await openScreen(page, `/dashboard/plan?date=${today}`);
  // Hafta panosu da aynı adları taşır: arama ajandayla ("Bu güne görev ekle" düğmeli bölge) sınırlanır.
  const agenda = page
    .locator("main")
    .getByRole("region")
    .filter({ has: page.getByRole("button", { name: "Bu güne görev ekle", exact: true }) });
  await agenda.waitFor({ state: "visible", timeout: 60_000 });
  // Satırın solundaki daire görevi tamamlar (yazma): yalnız satırın "Ayrıntıları aç" düğmesine dokunulur
  // (etiketi "11:00, Su iç ve esne, tekrarlayan. Ayrıntıları aç").
  const row = agenda.getByRole("button", { name: new RegExp(`^\\d{1,2}:\\d{2}, ${EDIT_TASK_TITLE}[,.]`) }).first();
  await row.waitFor({ state: "visible", timeout: 60_000 }).catch(() => {
    throw new Error(`"${EDIT_TASK_TITLE}" ${today} ajandasında yok (örnek veri eksik olabilir: npm run test-account:seed).`);
  });
  await row.click();
  const dialog = page.getByRole("dialog").filter({ visible: true }).last();
  await dialog.waitFor({ state: "visible", timeout: 30_000 });
  await sleep(800);
  await dialog.getByRole("button", { name: "Düzenle", exact: true }).first().click();
  await sleep(1000);
  const field = dialog.getByPlaceholder("Örn. Yarın 9'da dişçi");
  const original = await field.first().inputValue();
  const watch = {
    kaydet: dialog.getByRole("button", { name: "Kaydet", exact: true }),
    kapat: dialog.getByRole("button", { name: "Kapat" }),
    panel: dialog,
  };
  const result = await keyboardProbe(page, "gorev-duzenle", field, watch, " x", original);
  if (result.watch.kapat?.visibility !== "görünür") finding(`gorev-duzenle: "kapat" klavye açıkken ${result.watch.kapat?.visibility}.`);
  const restored = await field.first().inputValue().catch(() => "");
  if (restored !== original) finding("gorev-duzenle: başlık eski haline dönmedi (kaydedilmedi; panel kapatılıyor).");
  await closeSheet(page, dialog);
}

async function settingsScenario(page: Page) {
  await openScreen(page, "/dashboard/settings");
  // Profil satırı (ad + avatar) paneli açar; "Çıkış yap"a dokunulmaz.
  await page.locator("main").getByRole("button", { name: /profil/i }).first().click();
  const dialog = page.getByRole("dialog").filter({ visible: true }).last();
  await dialog.waitFor({ state: "visible", timeout: 30_000 });
  await sleep(800);
  const field = dialog.getByPlaceholder("Ad Soyad");
  const original = await field.first().inputValue();
  const watch = { kapat: dialog.getByRole("button", { name: "Kapat" }), panel: dialog };
  const result = await keyboardProbe(page, "ayarlar-profil", field, watch, " x", original);
  if (result.watch.kapat?.visibility !== "görünür") finding(`ayarlar-profil: "kapat" klavye açıkken ${result.watch.kapat?.visibility}.`);
  await closeSheet(page, dialog);
}

// --- Akış -----------------------------------------------------------------------------------------------------------

const startedAt = Date.now();
let fatal: string | null = null;

try {
  await waitForDevice(serial);
  log("cihaz", { serial, chrome: await chromeVersion(serial), base, experiment: experiment || null });
  const session = await openChrome({ serial, url: new URL("/gizlilik", base).href, timeoutMs: 180_000 });
  try {
    const { context, page } = session;
    page.setDefaultTimeout(60_000);
    if (only.has("giris")) {
      await clearDeviceSession(context, base);
      await attempt("giris", () => loginScenario(page), page);
    }
    const signedIn = SCENARIOS.filter((name) => name !== "giris" && only.has(name)) as Scenario[];
    if (signedIn.length) {
      pushed = await pushTestSession(context, { base });
      log("oturum taşındı", { dakika: minutesLeft(pushed), refreshToken: "yer tutucu" });
      const shield = await shieldDevice(context, pushed.proof, base, `device:keyboard ${prefix}`);
      const run: Record<Exclude<Scenario, "giris">, () => Promise<void>> = {
        asistan: () => assistantScenario(page),
        ogun: () => mealScenario(page),
        gorev: () => taskAddScenario(page),
        duzenle: () => taskEditScenario(page),
        ayarlar: () => settingsScenario(page),
      };
      for (const name of signedIn) await attempt(name, run[name as Exclude<Scenario, "giris">], page);
      const summary = shieldSummary(shield);
      log("kalkan", summary);
      // ensure_recurring_tasks: uygulamanın her açılışta çalıştırdığı tekrar örneklerini tamamlama (idempotent); tur yazmaz.
      const unexpected = summary.passed.filter((entry) => !entry.endsWith("ensure_recurring_tasks"));
      if (unexpected.length) finding(`Kalkandan geçen yazma var (beklenmiyordu): ${unexpected.join(", ")}`);
      if (summary.violations.length) throw new Error(`Kimlik denetimi ${summary.violations.length} isteği kesti.`);
    }
  } finally {
    if (!values["keep-session"]) {
      const removed = await clearDeviceSession(session.context, base).catch(() => -1);
      log("cihaz oturumu silindi", { cerez: removed });
    }
    await session.close();
  }
} catch (error) {
  fatal = error instanceof Error ? error.message.split("\n")[0] : String(error);
  console.error(`[klavye] DURDU: ${fatal}`);
} finally {
  await shell(serial, "input keyevent KEYCODE_HOME").catch(() => undefined);
  const reportFile = join(artifactDir(), `${prefix}-olcumler.json`);
  writeFileSync(
    reportFile,
    JSON.stringify({ startedAt: new Date(startedAt).toISOString(), minutes: round((Date.now() - startedAt) / 60_000), base, experiment: experiment || null, fatal, failures, findings, steps, shots }, null, 2),
  );
  console.log(`\nRapor: ${reportFile}`);
  console.log(`Bulgular (${findings.length}):\n  ${findings.join("\n  ") || "yok"}`);
  console.log(`Başarısız adımlar (${failures.length}):\n  ${failures.join("\n  ") || "yok"}`);
  if (fatal || failures.length) process.exitCode = 1;
}
