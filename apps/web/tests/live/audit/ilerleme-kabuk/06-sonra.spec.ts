// Kabuk düzeltmeleri, "sonra" çekimleri: üst/alt solma bandı (K-1, A-2 nav tarafı), çevrimdışı şeridi (K-2, A-1),
// ortak panel (sabit başlık, yoğun cam), Lumi adası ve çip vuruş alanı (K-7), kenar rayı "Ara" (K-10), komut paleti
// (K-9), 404 (K-3). Görüntüler `.claude/arastirma/ui-denetim/sonra/kabuk/`, ölçümler aynı yerde `_olcum/`.
// Yazma yok: dolu durumlar yalnız okuma cevaplarının sahtesiyle (fakes.ts, asistan/fake-data.ts) üretilir.
// Koşu: LIVE_BASE_URL=http://localhost:3001 npm run test:live -- audit/ilerleme-kabuk/06-sonra.spec.ts --workers 2

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import sharp from "sharp";
import { newLiveContext, test } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";
import { FAKE_THREAD_ID, fakeHistory } from "../asistan/fake-data.ts";
import { VIEWPORTS as ASSISTANT_VP, gotoAssistant, openAssistant } from "../asistan/helpers.ts";
import { fakeBusyProgress, fakeWeeklyReview } from "./fakes.ts";
import { auditContext, contextOptions, settle, vp, waitProgressReady, waitShellReady, type Theme } from "./helpers.ts";

test.describe.configure({ mode: "parallel", timeout: 300_000 });

const OUT = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "sonra", "kabuk");
const MEASURE = join(OUT, "_olcum");

type Box = { x: number; y: number; w: number; h: number };
type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };

async function snap(page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }) {
  mkdirSync(OUT, { recursive: true });
  // Next geliştirme rozeti (sol alt "N Issues") ölçülen alt bölgeye biner: çekimde gizlenir.
  await page
    .evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => ((el as HTMLElement).style.display = "none")))
    .catch(() => undefined);
  return page.screenshot({ path: join(OUT, `${name}.png`), scale: "css", clip, animations: "disabled" });
}

/** Sayfa hataları (geliştirme rozetinin kaynağı): konsol hataları ve yakalanmamış istisnalar. */
function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message.slice(0, 300)}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 300)}`);
  });
  return errors;
}

function save(name: string, data: unknown) {
  mkdirSync(MEASURE, { recursive: true });
  writeFileSync(join(MEASURE, `${name}.json`), JSON.stringify(data, null, 2));
}

/**
 * Bölgedeki parlaklık dağılımı (0-255). Sızan yazı açık temada koyu, koyu temada açık pikseller olarak görünür:
 * p02–p98 aralığı (spread) düz zeminde küçük, okunur yazıda büyüktür.
 */
async function luminance(image: Buffer, box: Box) {
  const meta = await sharp(image).metadata();
  const left = Math.max(0, Math.round(box.x));
  const top = Math.max(0, Math.round(box.y));
  const width = Math.min((meta.width ?? 0) - left, Math.round(box.w));
  const height = Math.min((meta.height ?? 0) - top, Math.round(box.h));
  if (width < 2 || height < 2) return null;
  const { data, info } = await sharp(image).extract({ left, top, width, height }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const values: number[] = [];
  for (let i = 0; i < data.length; i += info.channels) values.push(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
  values.sort((a, b) => a - b);
  const q = (p: number) => Math.round(values[Math.floor(p * (values.length - 1))]);
  return { box: { x: left, y: top, w: width, h: height }, min: q(0), p02: q(0.02), p50: q(0.5), p98: q(0.98), max: q(1), spread: q(0.98) - q(0.02) };
}

/** Kabuk geometrisi: bar parçaları, ada, şerit, nav, yuva; kabuk payları. */
async function chromeGeometry(page: Page) {
  return page.evaluate(() => {
    const rect = (el: Element | null): Rect | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return null;
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const header = document.querySelector('header[aria-label="Üst bar"]');
    const pieces = header
      ? Array.from(header.querySelectorAll(":scope > div, :scope > [data-open]"))
          .map((el) => rect(el))
          .filter((r): r is Rect => r !== null)
          .sort((a, b) => a.left - b.left)
      : [];
    const root = document.querySelector(".lm-root");
    const fadeTop = document.querySelector('[class*="fadeTop"]');
    const fadeBottom = document.querySelector('[class*="fadeBottom"]');
    const strip = document.querySelector("[data-offline-strip]");
    const visibleStrip = Array.from(document.querySelectorAll("[data-offline-strip]")).find((el) => el.getBoundingClientRect().height > 0) ?? null;
    return {
      vw: document.documentElement.clientWidth,
      vh: window.innerHeight,
      scrollY: Math.round(window.scrollY),
      pieces,
      strip: rect(visibleStrip ?? strip),
      stripCount: document.querySelectorAll("[data-offline-strip]").length,
      nav: rect(document.querySelector('nav[aria-label="Ana menü"]')),
      composer: rect(document.querySelector("form.composer, [class*='_dock'] form, [class*='dock'] > div")),
      topChrome: root ? getComputedStyle(root).getPropertyValue("--lm-top-chrome").trim() : null,
      offlineVar: document.documentElement.style.getPropertyValue("--lm-offline-h") || null,
      fadeTop: fadeTop ? { height: getComputedStyle(fadeTop).height, bg: getComputedStyle(fadeTop).backgroundImage.slice(0, 160) } : null,
      fadeBottom: fadeBottom ? { height: getComputedStyle(fadeBottom).height } : null,
    };
  });
}

type Geometry = Awaited<ReturnType<typeof chromeGeometry>>;

/** Üst bardaki parçalar arası boşluklar (bar 16..60) ve şerit varsa bar ile şerit arası; alt nav altı ve yanları. */
async function leakReport(image: Buffer, geo: Geometry) {
  const out: Record<string, unknown> = {};
  const gaps: unknown[] = [];
  // Parçalar arası ve son parçadan sağ kenara kadar (İlerleme ve Beslenme dışında "+" yok; ada ile kenar arası açık).
  const edges = [...geo.pieces, { left: geo.vw - 4, right: geo.vw - 4 } as Rect];
  for (let i = 0; i < edges.length - 1; i += 1) {
    const a = edges[i];
    const b = edges[i + 1];
    if (b.left - a.right < 8) continue;
    gaps.push(await luminance(image, { x: a.right + 3, y: 20, w: b.left - a.right - 6, h: 36 }));
  }
  out.topGaps = gaps;
  if (geo.strip && geo.strip.top > 64) {
    out.barToStrip = await luminance(image, { x: 0, y: 62, w: geo.vw, h: geo.strip.top - 63 });
    out.stripSides = await luminance(image, { x: 0, y: geo.strip.top, w: Math.max(0, geo.strip.left - 2), h: geo.strip.height });
  }
  if (geo.nav) {
    out.underNav = await luminance(image, { x: 0, y: geo.nav.bottom + 2, w: geo.vw, h: geo.vh - geo.nav.bottom - 3 });
    if (geo.nav.left > 12) out.besideNav = await luminance(image, { x: 2, y: geo.nav.top, w: geo.nav.left - 6, h: geo.nav.height });
  }
  return out;
}

async function scrollTo(page: Page, y: number) {
  await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" as ScrollBehavior }), y);
  await page.waitForTimeout(500);
}

async function goOffline(context: BrowserContext, page: Page) {
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.waitForTimeout(1500);
}

// --- K-1 + alt bant: İlerleme dolu (sahte okuma), kaydırılmış -------------------------------------------------------
for (const [key, theme] of [
  ["360", "acik"],
  ["393", "acik"],
  ["393", "koyu"],
  ["412", "acik"],
  ["768", "acik"],
] as const) {
  test(`sonra bantlar İlerleme ${key} ${theme}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { theme, label: `sonra-bant-${key}-${theme}` });
    const errors = collectErrors(page);
    await fakeBusyProgress(context);
    await page.goto("/dashboard/progress");
    await settle(page, 800);
    await waitShellReady(page);
    await waitProgressReady(page);
    await page.waitForTimeout(1200);
    const report: Record<string, unknown> = { errors };
    const rest = await snap(page, `bant-ilerleme-ust__${key}__${theme}`);
    const restGeo = await chromeGeometry(page);
    report.atRest = {
      geo: restGeo,
      firstContentTop: await page.evaluate(() => Math.round(document.querySelector("main")!.getBoundingClientRect().top)),
      leak: await leakReport(rest, restGeo),
    };
    for (const y of [180, 420]) {
      await scrollTo(page, y);
      const image = await snap(page, `bant-ilerleme-${y}__${key}__${theme}`);
      const geo = await chromeGeometry(page);
      report[`scroll${y}`] = { geo, leak: await leakReport(image, geo) };
    }
    save(`bant-ilerleme__${key}__${theme}`, report);
    await context.close();
  });
}

// Gerçek veriyle Bugün ve Beslenme, sayfa sonu (Beslenme'de haplar arası; denetimdeki "Alan dışı (Kabuk)" notu).
for (const [key, theme] of [
  ["393", "acik"],
  ["393", "koyu"],
] as const) {
  test(`sonra bantlar Bugün Beslenme ${key} ${theme}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { theme, label: `sonra-bant2-${key}-${theme}` });
    const report: Record<string, unknown> = {};
    for (const [name, path] of [
      ["bugun", "/dashboard/today"],
      ["beslenme", "/dashboard/nutrition"],
    ] as const) {
      await page.goto(path);
      await settle(page, 800);
      await waitShellReady(page);
      await page.waitForTimeout(1500);
      await scrollTo(page, 260);
      const image = await snap(page, `bant-${name}-260__${key}__${theme}`);
      const geo = await chromeGeometry(page);
      report[name] = { geo, leak: await leakReport(image, geo) };
    }
    save(`bant-bugun-beslenme__${key}__${theme}`, report);
    await context.close();
  });
}

// Kısa pencere (yatay telefon).
test("sonra bantlar kısa pencere 800x360", async ({ browser }) => {
  const { context, page } = await auditContext(
    browser,
    { key: "800x360", width: 800, height: 360, mobile: true, touch: true, dpr: 3 },
    { label: "sonra-bant-kisa" },
  );
  await fakeBusyProgress(context);
  await page.goto("/dashboard/progress");
  await settle(page, 800);
  await waitProgressReady(page);
  await page.waitForTimeout(1000);
  await scrollTo(page, 200);
  const image = await snap(page, "bant-ilerleme-200__800x360__acik");
  const geo = await chromeGeometry(page);
  const report: Record<string, unknown> = { geo, leak: await leakReport(image, geo) };
  await goOffline(context, page);
  await snap(page, "cevrimdisi-ilerleme-200__800x360__acik");
  report.offline = await chromeGeometry(page);
  await context.setOffline(false);
  save("bant-kisa-pencere__800x360", report);
  await context.close();
});

// --- K-2: çevrimdışı şeridi (İlerleme dolu) ---------------------------------------------------------------------
for (const [key, theme] of [
  ["360", "acik"],
  ["393", "acik"],
  ["393", "koyu"],
  ["768", "acik"],
  ["1280", "acik"],
  ["1280", "koyu"],
] as const) {
  test(`sonra çevrimdışı İlerleme ${key} ${theme}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { theme, label: `sonra-cevrimdisi-${key}-${theme}` });
    const errors = collectErrors(page);
    await fakeBusyProgress(context);
    await page.goto("/dashboard/progress");
    await settle(page, 800);
    await waitShellReady(page);
    await waitProgressReady(page);
    await page.waitForTimeout(1000);
    await goOffline(context, page);
    const report: Record<string, unknown> = {};
    const top = await snap(page, `cevrimdisi-ilerleme-ust__${key}__${theme}`);
    const topGeo = await chromeGeometry(page);
    report.atRest = {
      geo: topGeo,
      mainTop: await page.evaluate(() => Math.round(document.querySelector("main")!.getBoundingClientRect().top)),
      leak: await leakReport(top, topGeo),
    };
    await scrollTo(page, 400);
    const scrolled = await snap(page, `cevrimdisi-ilerleme-400__${key}__${theme}`);
    const geo = await chromeGeometry(page);
    report.scrolled = { geo, leak: await leakReport(scrolled, geo) };
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForTimeout(2500);
    report.backOnline = await chromeGeometry(page);
    report.errors = errors;
    save(`cevrimdisi-ilerleme__${key}__${theme}`, report);
    await context.close();
  });
}

// --- A-1: Asistan yapışık başlığı + çevrimdışı şeridi (sahte geçmiş) -------------------------------------------------
async function probeAssistantHeader(page: Page) {
  return page.evaluate(() => {
    const res: Record<string, unknown> = { scrollY: Math.round(window.scrollY) };
    for (const name of ["Yeni sohbet", "Sohbet geçmişini aç"]) {
      const el = document.querySelector(`button[aria-label="${name}"]`) as HTMLElement | null;
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const points = [
        [r.left + r.width / 2, r.top + r.height / 2],
        [r.left + r.width / 2, r.top + 3],
        [r.left + r.width / 2, r.bottom - 3],
      ];
      res[name] = {
        rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
        hits: points.map(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return hit === el || el.contains(hit) ? "self" : `${hit?.tagName}.${String((hit as HTMLElement | null)?.className ?? "").slice(0, 60)}`;
        }),
      };
    }
    const strip = Array.from(document.querySelectorAll("[data-offline-strip]")).find((el) => el.getBoundingClientRect().height > 0);
    if (strip) {
      const r = strip.getBoundingClientRect();
      res.strip = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
    }
    return res;
  });
}

for (const [key, theme] of [
  ["393", "light"],
  ["393", "dark"],
  ["360", "light"],
  ["768", "light"],
] as const) {
  test(`sonra Asistan çevrimdışı ${key} ${theme}`, async ({ browser }) => {
    const { context, page } = await openAssistant(browser, ASSISTANT_VP[key], theme, { history: fakeHistory(FAKE_THREAD_ID) }, `sonra-asistan-${key}`);
    try {
      await gotoAssistant(page);
      const report: Record<string, unknown> = {};
      // Çevrimiçi, sona kaydırılmış: alt bölge (yazma alanı ile nav arası, nav altı).
      const online = await snap(page, `asistan-son__${key}__${theme}`);
      const onlineGeo = await chromeGeometry(page);
      report.online = { geo: onlineGeo, leak: await leakReport(online, onlineGeo) };
      await scrollTo(page, 900);
      const mid = await snap(page, `asistan-orta__${key}__${theme}`);
      const midGeo = await chromeGeometry(page);
      const composerBottom = await page.evaluate(() => {
        const form = document.querySelector("form");
        const forms = Array.from(document.querySelectorAll("form")).map((f) => f.getBoundingClientRect()).filter((r) => r.height > 30);
        const last = forms.sort((a, b) => b.bottom - a.bottom)[0];
        return form && last ? { top: last.top, bottom: last.bottom, left: last.left, right: last.right } : null;
      });
      report.mid = {
        geo: midGeo,
        composer: composerBottom,
        leak: await leakReport(mid, midGeo),
        composerToNav:
          composerBottom && midGeo.nav
            ? await luminance(mid, { x: 0, y: composerBottom.bottom + 1, w: midGeo.vw, h: midGeo.nav.top - composerBottom.bottom - 2 })
            : null,
      };
      await goOffline(context, page);
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }));
      await page.waitForTimeout(500);
      await snap(page, `asistan-cevrimdisi-son__${key}__${theme}`);
      report.offlineBottom = await probeAssistantHeader(page);
      await scrollTo(page, 600);
      await snap(page, `asistan-cevrimdisi-orta__${key}__${theme}`);
      report.offlineMiddle = await probeAssistantHeader(page);
      await scrollTo(page, 0);
      await snap(page, `asistan-cevrimdisi-ust__${key}__${theme}`);
      report.offlineTop = await probeAssistantHeader(page);
      report.offlineGeo = await chromeGeometry(page);
      await context.setOffline(false);
      save(`asistan__${key}__${theme}`, report);
    } finally {
      await context.close();
    }
  });
}

// --- Ortak panel: sabit başlık, gövde kayar; panel camı ----------------------------------------------------------
async function sheetState(page: Page) {
  return page.evaluate(() => {
    const sheet = document.querySelector('section.lm-sheet[data-state="open"]') as HTMLElement | null;
    if (!sheet) return null;
    const body = sheet.querySelector(".lm-sheet-body") as HTMLElement | null;
    const r = sheet.getBoundingClientRect();
    const pick = (sel: string) => {
      const el = sheet.querySelector(sel) as HTMLElement | null;
      if (!el) return null;
      const rr = el.getBoundingClientRect();
      const visible = rr.height > 0 && rr.top >= r.top - 1 && rr.bottom <= r.bottom + 1 && getComputedStyle(el).display !== "none";
      const hit = visible ? document.elementFromPoint(rr.left + rr.width / 2, rr.top + rr.height / 2) : null;
      return { top: Math.round(rr.top), h: Math.round(rr.height), visible, hitSelf: Boolean(hit && (hit === el || el.contains(hit))) };
    };
    return {
      sheet: { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) },
      body: body ? { scrollTop: Math.round(body.scrollTop), scrollHeight: body.scrollHeight, clientHeight: body.clientHeight } : null,
      handle: pick(".lm-sheet-handle"),
      title: pick(".lm-sheet-title"),
      close: pick(".lm-sheet-close"),
      background: getComputedStyle(sheet).backgroundImage.slice(0, 140),
      backdrop: getComputedStyle(sheet).backdropFilter,
    };
  });
}

async function scrollSheetBody(page: Page, to: "end" | number) {
  await page.evaluate((target) => {
    const body = document.querySelector('section.lm-sheet[data-state="open"] .lm-sheet-body') as HTMLElement | null;
    if (body) body.scrollTop = target === "end" ? body.scrollHeight : target;
  }, to);
  await page.waitForTimeout(400);
}

for (const [key, theme] of [
  ["393", "light"],
  ["393", "dark"],
  ["360", "light"],
] as const) {
  test(`sonra panel sohbet geçmişi ${key} ${theme}`, async ({ browser }) => {
    const { context, page } = await openAssistant(browser, ASSISTANT_VP[key], theme, { history: fakeHistory(FAKE_THREAD_ID) }, `sonra-panel-${key}`);
    try {
      await gotoAssistant(page);
      await page.locator('button[aria-label="Sohbet geçmişini aç"]').click();
      await page.waitForTimeout(900);
      const report: Record<string, unknown> = {};
      await snap(page, `panel-gecmis-ilk__${key}__${theme}`);
      report.first = await sheetState(page);
      await scrollSheetBody(page, "end");
      await snap(page, `panel-gecmis-son__${key}__${theme}`);
      report.end = await sheetState(page);
      save(`panel-gecmis__${key}__${theme}`, report);
    } finally {
      await context.close();
    }
  });
}

for (const [key, theme] of [
  ["393", "acik"],
  ["1280", "acik"],
  ["1280", "koyu"],
] as const) {
  test(`sonra panel haftalık ${key} ${theme}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { theme, label: `sonra-haftalik-${key}-${theme}` });
    await fakeBusyProgress(context);
    await fakeWeeklyReview(context, { fill: true, ai: "ai" });
    await page.goto("/dashboard/progress");
    await settle(page, 800);
    await waitProgressReady(page);
    await page.waitForTimeout(800);
    await page.getByRole("button", { name: /Haftalık değerlendirme/ }).click();
    await page.waitForTimeout(2500);
    const report: Record<string, unknown> = {};
    await snap(page, `panel-haftalik-ilk__${key}__${theme}`);
    report.first = await sheetState(page);
    await scrollSheetBody(page, "end");
    await snap(page, `panel-haftalik-son__${key}__${theme}`);
    report.end = await sheetState(page);
    save(`panel-haftalik__${key}__${theme}`, report);
    await context.close();
  });
}

// --- Lumi adası ve çip vuruş alanı (K-7), adanın kendi vuruş alanı ----------------------------------------------
async function hitExtent(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const hits = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      return Boolean(hit && (hit === el || el.contains(hit)));
    };
    let up = 0;
    while (up < 40 && hits(cx, cy - up - 1)) up += 1;
    let down = 0;
    while (down < 40 && hits(cx, cy + down + 1)) down += 1;
    return { box: [Math.round(r.width), Math.round(r.height)], hitHeight: up + down + 1, label: el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) };
  }, selector);
}

for (const [key, theme, path] of [
  ["393", "acik", "/dashboard/progress"],
  ["393", "koyu", "/dashboard/today"],
  ["360", "acik", "/dashboard/today"],
  ["768", "acik", "/dashboard/today"],
] as const) {
  test(`sonra Lumi adası ${key} ${theme} ${path}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { theme, label: `sonra-ada-${key}-${theme}` });
    await page.goto(path);
    await settle(page, 1000);
    await waitShellReady(page);
    await page.waitForFunction(() => /öneri/.test(document.querySelector('[class*="islandToggle"]')?.textContent ?? ""), undefined, { timeout: 30_000 }).catch(() => undefined);
    await page.waitForTimeout(1000);
    const name = path.split("/").pop();
    const report: Record<string, unknown> = {};
    report.toggleClosed = await hitExtent(page, '[data-open="false"] > [class*="islandToggle"]');
    await page.locator('[class*="islandToggle"]:visible').first().click();
    await page.waitForTimeout(1500);
    const image = await snap(page, `ada-acik-${name}__${key}__${theme}`);
    // Çipler ölçüm için işaretlenir (yalnız DOM özniteliği; uygulama verisine dokunmaz).
    const chipCount = await page.evaluate(() => {
      const chips = Array.from(document.querySelectorAll('[data-open="true"] .lm-chip'));
      chips.forEach((chip, i) => chip.setAttribute("data-audit-chip", String(i)));
      return chips.length;
    });
    report.chips = [];
    for (let i = 0; i < chipCount; i += 1) (report.chips as unknown[]).push(await hitExtent(page, `[data-audit-chip="${i}"]`));
    // Açık adanın gövdesinde (metin satırları arası) arkadaki sayfa yazısı: parlaklık aralığı.
    const island = await page.evaluate(() => {
      const r = document.querySelector('[data-open="true"][class*="island"]')?.getBoundingClientRect();
      return r ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
    });
    report.island = island;
    if (island) report.islandBottomStrip = await luminance(image, { x: island.left + 200, y: island.top + island.height - 22, w: island.width - 220, h: 12 });
    save(`ada__${key}__${theme}__${name}`, report);
    await context.close();
  });
}

// --- Kenar rayı "Ara" (K-10) ve komut paleti (K-9) ----------------------------------------------------------------
test("sonra kenar rayı Ara 1280 ve palet 393/1280", async ({ browser }) => {
  const report: Record<string, unknown> = {};
  {
    const { context, page } = await auditContext(browser, vp("1280"), { label: "sonra-ray-1280" });
    await page.goto("/dashboard/progress");
    await settle(page, 1200);
    await waitShellReady(page);
    await page.locator('aside[aria-label="Kenar menüsü"]').screenshot({ path: join(OUT, "ray-ara__1280__acik.png"), scale: "css" });
    report.search1280 = await hitExtent(page, 'aside[aria-label="Kenar menüsü"] button[aria-haspopup="dialog"]');
    await page.keyboard.press("Control+k");
    await page.waitForTimeout(800);
    await snap(page, "palet__1280__acik");
    await context.close();
  }
  {
    const { context, page } = await auditContext(browser, vp("393"), { label: "sonra-palet-393" });
    await page.goto("/dashboard/progress");
    await settle(page, 1200);
    await waitShellReady(page);
    await page.keyboard.press("Control+k");
    await page.waitForTimeout(900);
    await snap(page, "palet__393__acik");
    report.palette393 = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[role="option"] span.truncate')).map((el) => ({
        text: el.textContent,
        truncated: (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1,
      })),
    );
    await context.close();
  }
  save("ray-palet", report);
});

// --- B-14: alt nav'ın hidrasyon öncesi yedeği ölçülmüş düzenle aynı mı (JS kapalı ↔ açık, Gün Akışı) ---------------
for (const key of ["360", "393", "768"]) {
  test(`sonra nav yedeği ${key}`, async ({ browser }) => {
    const v = vp(key);
    const report: Record<string, unknown> = {};
    for (const js of [false, true]) {
      const { context } = await newLiveContext(browser, { ...contextOptions(v, "acik"), javaScriptEnabled: js, label: `sonra-nav-${key}-${js}` });
      const page = await context.newPage();
      await page.goto("/dashboard/day-flow");
      await settle(page, js ? 2500 : 800);
      const nav = page.locator('nav[aria-label="Ana menü"]');
      const box = await nav.boundingBox();
      if (box) {
        await snap(page, `nav-yedek-${js ? "olculmus" : "js-kapali"}__${key}__acik`, {
          x: 0,
          y: Math.max(0, box.y - 8),
          width: v.width,
          height: Math.min(v.height - Math.max(0, box.y - 8), box.height + 16),
        });
      }
      report[js ? "measured" : "preMeasure"] = await nav.evaluate((el) =>
        Array.from(el.querySelectorAll("a")).map((a) => {
          const r = a.getBoundingClientRect();
          return { label: a.getAttribute("aria-label"), left: Math.round(r.left * 10) / 10, width: Math.round(r.width * 10) / 10 };
        }),
      );
      await context.close();
    }
    save(`nav-yedek__${key}`, report);
  });
}

// --- Ayar ve kenar durumları: "Şeffaflığı azalt", uzun şerit metni, web başlığındaki ada, 320'de nav yedeği -------
test("sonra şeffaflığı azalt 393 (şerit, ada, panel)", async ({ browser }) => {
  const { context, page } = await auditContext(browser, vp("393"), { label: "sonra-seffaflik" });
  await context.addInitScript(() => {
    try {
      const current = JSON.parse(localStorage.getItem("lumimate:settings") || "{}") || {};
      localStorage.setItem("lumimate:settings", JSON.stringify({ ...current, reduceTransparency: true }));
    } catch {
      // depolama kapalı
    }
  });
  await fakeBusyProgress(context);
  await fakeWeeklyReview(context, { fill: true, ai: "ai" });
  await page.goto("/dashboard/progress");
  await settle(page, 800);
  await waitProgressReady(page);
  await page.waitForTimeout(800);
  await goOffline(context, page);
  await scrollTo(page, 300);
  await snap(page, "seffaflik-cevrimdisi-300__393__acik");
  await page.locator('[class*="islandToggle"]:visible').first().click();
  await page.waitForTimeout(1200);
  await snap(page, "seffaflik-ada__393__acik");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  await scrollTo(page, 0);
  await page.getByRole("button", { name: /Haftalık değerlendirme/ }).click();
  await page.waitForTimeout(2000);
  await scrollSheetBody(page, 300);
  await snap(page, "seffaflik-panel__393__acik");
  const report = {
    reduceTransparency: await page.evaluate(() => document.documentElement.dataset.reduceTransparency ?? null),
    sheet: await sheetState(page),
  };
  await context.setOffline(false);
  save("seffaflik__393", report);
  await context.close();
});

test("sonra uzun şerit metni 360", async ({ browser }) => {
  const { context, page } = await auditContext(browser, vp("360"), { label: "sonra-uzun-serit" });
  await fakeBusyProgress(context);
  await page.goto("/dashboard/progress");
  await settle(page, 800);
  await waitProgressReady(page);
  await goOffline(context, page);
  const before = await chromeGeometry(page);
  // Yalnız görüntü denemesi: şeridin başlığı en uzun gerçek metin türüyle değiştirilir (iki satıra sarar).
  await page.evaluate(() => {
    const title = document.querySelector("[data-offline-strip] span span") as HTMLElement | null;
    if (title) title.textContent = "Oturumun yenilenmeli · 12 değişiklik bekliyor · Değişikliklerin bu cihazda duruyor";
  });
  await page.waitForTimeout(500);
  const after = await chromeGeometry(page);
  const mainTop = await page.evaluate(() => Math.round(document.querySelector("main")!.getBoundingClientRect().top));
  await snap(page, "uzun-serit__360__acik");
  save("uzun-serit__360", { before: { strip: before.strip, topChrome: before.topChrome, offlineVar: before.offlineVar }, after: { strip: after.strip, topChrome: after.topChrome, offlineVar: after.offlineVar, mainTop } });
  await context.setOffline(false);
  await context.close();
});

test("sonra web başlığındaki Lumi adası 1280", async ({ browser }) => {
  const { context, page } = await auditContext(browser, vp("1280"), { label: "sonra-ada-web" });
  await page.goto("/dashboard/today");
  await settle(page, 1200);
  await waitShellReady(page);
  await page.waitForFunction(() => /öneri/.test(Array.from(document.querySelectorAll('[class*="islandToggle"]')).map((e) => e.textContent).join(" ")), undefined, { timeout: 30_000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  const report: Record<string, unknown> = { closed: await hitExtent(page, '[data-open="false"] > [class*="islandToggle"]') };
  await snap(page, "ada-web-kapali__1280__acik", { x: 640, y: 0, width: 640, height: 200 });
  await page.locator('[class*="islandToggle"]:visible').first().click();
  await page.waitForTimeout(1400);
  await snap(page, "ada-web-acik__1280__acik", { x: 640, y: 0, width: 640, height: 480 });
  save("ada-web__1280", report);
  await context.close();
});

test("sonra nav yedeği 320 (dar sahne)", async ({ browser }) => {
  const v = { key: "320", width: 320, height: 700, mobile: true, touch: true, dpr: 3 };
  const report: Record<string, unknown> = {};
  for (const js of [false, true]) {
    const { context } = await newLiveContext(browser, { ...contextOptions(v, "acik"), javaScriptEnabled: js, label: `sonra-nav-320-${js}` });
    const page = await context.newPage();
    await page.goto("/dashboard/today");
    await settle(page, js ? 2500 : 800);
    const nav = page.locator('nav[aria-label="Ana menü"]');
    const box = await nav.boundingBox();
    if (box) await snap(page, `nav-yedek-${js ? "olculmus" : "js-kapali"}__320__acik`, { x: 0, y: box.y - 8, width: 320, height: box.height + 16 });
    report[js ? "measured" : "preMeasure"] = await nav.evaluate((el) =>
      Array.from(el.querySelectorAll("a")).map((a) => {
        const r = a.getBoundingClientRect();
        return { left: Math.round(r.left * 10) / 10, width: Math.round(r.width * 10) / 10 };
      }),
    );
    await context.close();
  }
  save("nav-yedek__320", report);
});

// --- K-3: 404 -----------------------------------------------------------------------------------------------------
for (const [key, theme, clean] of [
  ["360", "acik", false],
  ["393", "acik", false],
  ["393", "koyu", false],
  ["768", "acik", false],
  ["1280", "acik", false],
  ["1280", "koyu", false],
  ["393", "acik", true],
] as const) {
  test(`sonra 404 ${key} ${theme}${clean ? " oturumsuz" : ""}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { theme: theme as Theme, label: `sonra-404-${key}`, clean });
    const suffix = `${key}__${theme}${clean ? "__oturumsuz" : ""}`;
    const report: Record<string, unknown> = {};
    for (const [name, path] of [
      ["kok", "/olmayan-sayfa"],
      ["dashboard", "/dashboard/olmayan-sayfa"],
    ] as const) {
      const response = await page.goto(path);
      await settle(page, 1200);
      await snap(page, `404-${name}__${suffix}`);
      report[name] = {
        status: response?.status(),
        url: new URL(page.url()).pathname,
        title: await page.title(),
        h1: await page.locator("h1").first().textContent().catch(() => null),
        appearance: await page.evaluate(() => document.documentElement.dataset.appearance ?? null),
        link: await hitExtent(page, 'main a[href="/"]'),
        hOverflow: await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      };
    }
    save(`404__${suffix}`, report);
    await context.close();
  });
}
