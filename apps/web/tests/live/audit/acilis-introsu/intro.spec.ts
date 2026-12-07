// Açılış introsu denetimi (globals.css .lm-launch, lib/pre-paint-script.ts LAUNCH_INTRO). Telefon ölçüsünde (393×873,
// DPR 3) kurulu uygulamayı taklit eder (display-mode: standalone; aşağıda newPage) ve:
// - kareler: açık/koyu temada /dashboard/today, açık temada /login soğuk açılışını CSS animasyonlarını durdurup
//   currentTime'ı adım adım ayarlayarak yakalar (deterministik). Çıktı: INTRO_OUT_DIR/kareler/<ad>/t0000.png.
// - video: gerçek zamanlı açılışı kaydeder (Playwright recordVideo) ve zamanlamaları (ilk boyama, intro başlangıcı,
//   theme-color dönüşü, bitiş) yazar.
// - koşullar: yenileme, sayfa içi gezinme, geri/ileri, tarayıcı sekmesi, hareketi azalt (sistem ve uygulama ayarı) ve
//   ?add= hızlı girişinde oynamadığını; bitince katmanın tıklamayı tutmadığını ve intro animasyonu kalmadığını doğrular.
// Yerel hedef: LIVE_BASE_URL=http://localhost:3001 (ya da production için 3002). Yazma kalkanı açık; çıkış yapılmaz.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { repoRoot } from "../../paths.ts";
import { expect, newAnonContext, newLiveContext, test, type LiveContextOptions } from "../../fixtures.ts";

const outDir = process.env.INTRO_OUT_DIR ?? join(repoRoot(), ".claude", "onizleme", "acilis-introsu");
const STEP_MS = Number(process.env.INTRO_STEP_MS ?? 70);
const DURATION_MS = 1400;
// lib/pre-paint-script.ts LAUNCH_INTRO ile aynı.
const ATTRIBUTE = "data-launch-intro";
const FALLBACK_MS = 10_000;

const PHONE: LiveContextOptions = {
  viewport: { width: 393, height: 873 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 3,
  locale: "tr-TR",
  timezoneId: "Europe/Istanbul",
  reducedMotion: "no-preference",
};

type Appearance = "Aydınlık" | "Karanlık";

async function openPhone(
  browser: Browser,
  { anon = false, appearance, reduceMotionSetting = false, ...options }: LiveContextOptions & {
    anon?: boolean;
    appearance?: Appearance;
    reduceMotionSetting?: boolean;
  } = {},
) {
  const open = anon ? newAnonContext : newLiveContext;
  const { context } = await open(browser, { ...PHONE, ...options, label: "acilis-introsu" });
  if (appearance || reduceMotionSetting) {
    const settings = { ...(appearance ? { appearanceMode: appearance } : {}), ...(reduceMotionSetting ? { reduceMotion: true } : {}) };
    await context.addInitScript((value) => {
      try {
        localStorage.setItem("lumimate:settings", value);
      } catch {}
    }, JSON.stringify(settings));
  }
  return context;
}

/**
 * Sayfa açılmadan kurulu uygulama taklidi. Chromium CDP `Emulation.setEmulatedMedia` display-mode özelliğini
 * uygulamıyor (156'da denendi: prefers-color-scheme tutuyor, display-mode tutmuyor); bu yüzden betikten önce
 * matchMedia sarılır ve "(display-mode: standalone)" sorgusu eşleşir döner. CSS'te display-mode kullanılmadığı için yeter.
 */
async function newPage(context: BrowserContext, { standalone = true } = {}) {
  const page = await context.newPage();
  if (standalone) {
    await page.addInitScript(() => {
      const original = window.matchMedia.bind(window);
      window.matchMedia = (query: string) => {
        const result = original(query);
        if (!/display-mode:\s*standalone/.test(query)) return result;
        // Düz nesne: MediaQueryList.prototype.matches yalnız getter'dır, üstüne yazılamaz.
        return {
          matches: true,
          media: result.media,
          onchange: null,
          addListener: () => undefined,
          removeListener: () => undefined,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          dispatchEvent: () => false,
        } as unknown as MediaQueryList;
      };
    });
  }
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  return { page, problems };
}

const introState = (page: Page) =>
  page.evaluate((attribute) => {
    const layer = document.querySelector(".lm-launch");
    return {
      attribute: document.documentElement.hasAttribute(attribute),
      display: layer ? getComputedStyle(layer).display : null,
      standalone: matchMedia("(display-mode: standalone)").matches,
      themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute("content") ?? null,
      launchAnimations: document
        .getAnimations()
        .filter((animation) => (animation as CSSAnimation).animationName?.startsWith("lmLaunch")).length,
    };
  }, ATTRIBUTE);

async function captureFrames(browser: Browser, name: string, path: string, options: Parameters<typeof openPhone>[1]) {
  const context = await openPhone(browser, options);
  const { page, problems } = await newPage(context);
  const dir = join(outDir, "kareler", name);
  mkdirSync(dir, { recursive: true });

  // Betiğin son çare zamanlayıcısı (LAUNCH_INTRO.fallbackMs) uzun kare çekiminde özniteliği kaldırmasın.
  await page.addInitScript((fallbackMs) => {
    const original = window.setTimeout;
    window.setTimeout = ((handler: TimerHandler, timeout?: number, ...rest: unknown[]) =>
      timeout === fallbackMs ? 0 : original(handler, timeout, ...rest)) as typeof window.setTimeout;
  }, FALLBACK_MS);
  await page.goto(path, { waitUntil: "commit" });
  // İntro animasyonları oluşur oluşmaz durdurulur; sonra her adımda currentTime ayarlanıp kare alınır.
  await page.waitForFunction(() =>
    document.getAnimations().some((animation) => (animation as CSSAnimation).animationName === "lmLaunchDone"),
  );
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if ((animation as CSSAnimation).animationName?.startsWith("lmLaunch")) animation.pause();
    }
  });
  const themeColorDuring = (await introState(page)).themeColor;
  // Uygulama altta normal yüklensin (iris onu göstersin).
  await page.waitForLoadState("load");
  await page.waitForTimeout(Number(process.env.INTRO_SETTLE_MS ?? 2500));

  for (let time = 0; time <= DURATION_MS; time += STEP_MS) {
    await page.evaluate(async (ms) => {
      for (const animation of document.getAnimations()) {
        if (!(animation as CSSAnimation).animationName?.startsWith("lmLaunch")) continue;
        animation.pause();
        animation.currentTime = ms;
      }
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, Math.min(time, DURATION_MS - 1));
    await page.screenshot({ path: join(dir, `t${String(time).padStart(4, "0")}.png`) });
  }

  writeFileSync(join(dir, "durum.json"), JSON.stringify({ path, themeColorDuring, problems }, null, 2));
  await context.close();
  return { themeColorDuring, problems };
}

test.describe("açılış introsu", () => {
  test.describe.configure({ mode: "serial" });

  test("kareler: Bugün açık tema", async ({ browser }) => {
    const result = await captureFrames(browser, "bugun-acik", "/dashboard/today", { appearance: "Aydınlık" });
    expect(result.themeColorDuring).toBe("#F3EDFF");
  });

  test("kareler: Bugün koyu tema", async ({ browser }) => {
    const result = await captureFrames(browser, "bugun-koyu", "/dashboard/today", { appearance: "Karanlık" });
    expect(result.themeColorDuring).toBe("#F3EDFF");
  });

  test("kareler: giriş sayfası (oturumsuz, açık)", async ({ browser }) => {
    const result = await captureFrames(browser, "giris-acik", "/login", { anon: true, appearance: "Aydınlık" });
    expect(result.themeColorDuring).toBe("#F3EDFF");
  });

  test("video ve zamanlama: gerçek zamanlı soğuk açılış", async ({ browser }) => {
    for (const appearance of ["Aydınlık", "Karanlık"] as const) {
      const videoDir = join(outDir, "video-ham", appearance === "Aydınlık" ? "acik" : "koyu");
      mkdirSync(videoDir, { recursive: true });
      const context = await openPhone(browser, {
        appearance,
        recordVideo: { dir: videoDir, size: { width: 393, height: 873 } },
      });
      await context.addInitScript(() => {
        const marks: Record<string, number> = {};
        (window as unknown as { __introMarks: Record<string, number> }).__introMarks = marks;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) marks[entry.name] = entry.startTime;
        }).observe({ type: "paint", buffered: true });
        new PerformanceObserver((list) => {
          const entries = list.getEntries();
          marks.lcp = entries[entries.length - 1].startTime;
        }).observe({ type: "largest-contentful-paint", buffered: true });
        document.addEventListener("animationstart", (event) => {
          if (event.animationName === "lmLaunchDone") marks.introStart = performance.now();
        });
        document.addEventListener("animationend", (event) => {
          if (event.animationName === "lmLaunchTone") marks.toneEnd = performance.now();
          if (event.animationName === "lmLaunchDone") marks.introEnd = performance.now();
        });
      });
      const { page, problems } = await newPage(context);
      await page.goto("/dashboard/today", { waitUntil: "load" });
      await expect.poll(async () => (await introState(page)).attribute, { timeout: 10_000 }).toBe(false);
      await page.waitForTimeout(800);
      const marks = await page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
        const logo = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter((entry) =>
          entry.name.includes("launch-logo"),
        );
        return {
          ...(window as unknown as { __introMarks: Record<string, number> }).__introMarks,
          responseEnd: nav.responseEnd,
          domContentLoaded: nav.domContentLoadedEventEnd,
          logo: logo.map((entry) => ({ start: entry.startTime, end: entry.responseEnd, initiator: entry.initiatorType })),
        };
      });
      const after = await introState(page);
      await context.close();
      writeFileSync(join(videoDir, "zamanlama.json"), JSON.stringify({ marks, after, problems }, null, 2));
      expect(after).toMatchObject({ attribute: false, display: "none", launchAnimations: 0 });
    }
  });

  // Açılış süresine etki: aynı derlemede kurulu uygulama (intro) ve tarayıcı sekmesi (intro yok), her biri temiz
  // context'te INTRO_RUNS kez soğuk açılış. Production derlemesinde koşturulur (LIVE_BASE_URL=http://localhost:3002).
  test("ölçüm: intro açık/kapalı soğuk açılış", async ({ browser }) => {
    const runs = Number(process.env.INTRO_RUNS ?? 5);
    const rows: Record<string, unknown>[] = [];
    for (let run = 0; run < runs; run += 1) {
      for (const standalone of [true, false]) {
        const context = await openPhone(browser, { appearance: "Aydınlık" });
        await context.addInitScript(() => {
          const marks: Record<string, number | string> = {};
          (window as unknown as { __introMarks: typeof marks }).__introMarks = marks;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) marks[entry.name] = entry.startTime;
          }).observe({ type: "paint", buffered: true });
          new PerformanceObserver((list) => {
            const entries = list.getEntries() as (PerformanceEntry & { element?: Element | null; size?: number })[];
            const last = entries[entries.length - 1];
            marks.lcp = last.startTime;
            marks.lcpElement = last.element ? `${last.element.tagName.toLowerCase()}.${String(last.element.className).slice(0, 50)}` : "?";
          }).observe({ type: "largest-contentful-paint", buffered: true });
          document.addEventListener("animationstart", (event) => {
            if (event.animationName === "lmLaunchDone") marks.introStart = performance.now();
          });
          document.addEventListener("animationend", (event) => {
            if (event.animationName === "lmLaunchDone") marks.introEnd = performance.now();
          });
        });
        const { page } = await newPage(context, { standalone });
        await page.goto("/dashboard/today", { waitUntil: "load" });
        await page.waitForTimeout(2500);
        const row = await page.evaluate(() => {
          const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
          return {
            ...(window as unknown as { __introMarks: Record<string, number | string> }).__introMarks,
            responseStart: nav.responseStart,
            responseEnd: nav.responseEnd,
            htmlEncoded: nav.encodedBodySize,
            htmlDecoded: nav.decodedBodySize,
          };
        });
        rows.push({ run, standalone, ...row });
        await context.close();
      }
    }
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "olcum.json"), JSON.stringify(rows, null, 2));
  });

  test("koşullar: yalnız kurulu uygulamanın soğuk açılışında oynar", async ({ browser }) => {
    const report: Record<string, unknown> = {};

    // Soğuk açılış oynar; yenileme, sayfa içi gezinme, geri dönüş oynamaz.
    {
      const context = await openPhone(browser, { appearance: "Aydınlık" });
      const { page, problems } = await newPage(context);
      await page.goto("/dashboard/today", { waitUntil: "commit" });
      await page.waitForFunction((attribute) => document.documentElement.hasAttribute(attribute), ATTRIBUTE);
      report.coldStart = await introState(page);
      await expect.poll(async () => (await introState(page)).attribute, { timeout: 10_000 }).toBe(false);

      // Bitince: katman tıklamayı tutmaz, intro animasyonu kalmaz.
      report.afterIntro = await page.evaluate(() => {
        const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
        return {
          hitInsideLayer: Boolean(hit?.closest(".lm-launch")),
          hit: hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).slice(0, 60)}` : null,
          runningAnimations: document
            .getAnimations()
            .filter((animation) => animation.playState === "running")
            .map((animation) => (animation as CSSAnimation).animationName ?? "?"),
        };
      });

      await page.reload({ waitUntil: "load" });
      report.reload = await introState(page);

      await page.locator('a[href="/dashboard/plan"]:visible').first().click();
      await page.waitForURL("**/dashboard/plan");
      report.clientNavigation = await introState(page);

      await page.goto("about:blank");
      await page.goBack({ waitUntil: "load" });
      report.back = await introState(page);
      report.problems = problems;
      await context.close();
    }

    // Tarayıcı sekmesi (standalone değil).
    {
      const context = await openPhone(browser, { appearance: "Aydınlık" });
      const { page } = await newPage(context, { standalone: false });
      await page.goto("/dashboard/today", { waitUntil: "load" });
      report.browserTab = await introState(page);
      await context.close();
    }

    // Sistemde hareketi azalt.
    {
      const context = await openPhone(browser, { appearance: "Aydınlık", reducedMotion: "reduce" });
      const { page } = await newPage(context);
      await page.goto("/dashboard/today", { waitUntil: "load" });
      report.systemReducedMotion = await introState(page);
      await context.close();
    }

    // Uygulamanın "Hareketi azalt" ayarı.
    {
      const context = await openPhone(browser, { appearance: "Aydınlık", reduceMotionSetting: true });
      const { page } = await newPage(context);
      await page.goto("/dashboard/today", { waitUntil: "load" });
      report.appReducedMotion = await introState(page);
      await context.close();
    }

    // Hızlı giriş (ana ekran kısayolu): oynamaz.
    {
      const context = await openPhone(browser, { appearance: "Aydınlık" });
      const { page } = await newPage(context);
      await page.goto("/dashboard/today?add=task", { waitUntil: "load" });
      report.quickEntry = await introState(page);
      await context.close();
    }

    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "kosullar.json"), JSON.stringify(report, null, 2));

    expect(report.coldStart).toMatchObject({ attribute: true, display: "block", standalone: true, themeColor: "#F3EDFF" });
    expect(report.afterIntro).toMatchObject({ hitInsideLayer: false });
    expect((report.afterIntro as { runningAnimations: string[] }).runningAnimations.filter((name) => name.startsWith("lmLaunch"))).toEqual([]);
    for (const key of ["reload", "clientNavigation", "back", "browserTab", "systemReducedMotion", "appReducedMotion", "quickEntry"]) {
      expect(report[key], key).toMatchObject({ attribute: false, display: "none", launchAnimations: 0 });
    }
  });
});
