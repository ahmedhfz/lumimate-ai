// Uygulama kabuğu: alt nav, üst bar, kenar rayı, profil satırı, Lumi adası, çevrimdışı şeridi, tanıtım katmanı,
// komut paleti, kısayollar paneli, toast, 404. Sekmelerin İÇERİĞİ denetlenmez; yalnız kabukla ilişkisi.
import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { fakeIntroState } from "./fakes.ts";
import {
  auditContext,
  measure,
  note,
  saveMeasure,
  scrollToBottom,
  scrollToTop,
  settle,
  shieldSummary,
  shot,
  SHOTS,
  vp,
  waitProgressReady,
  waitShellReady,
  type Density,
  type Theme,
} from "./helpers.ts";
import { join } from "node:path";

test.describe.configure({ mode: "parallel", timeout: 420_000 });

const TABS: Array<[string, string]> = [
  ["bugun", "/dashboard/today"],
  ["gunakisi", "/dashboard/day-flow"],
  ["plan", "/dashboard/plan"],
  ["asistan", "/dashboard/companion"],
  ["beslenme", "/dashboard/nutrition"],
  ["ilerleme", "/dashboard/progress"],
  ["ayarlar", "/dashboard/settings"],
];

async function navCrop(page: Page, name: string) {
  const box = await page.locator('nav[aria-label="Ana menü"]').boundingBox();
  if (!box) return;
  const v = page.viewportSize()!;
  const clip = { x: 0, y: Math.max(0, box.y - 70), width: v.width, height: Math.min(v.height - Math.max(0, box.y - 70), box.height + 90) };
  await page.screenshot({ path: join(SHOTS, `${name}.png`), clip, scale: "css" });
}

async function topCrop(page: Page, name: string) {
  const v = page.viewportSize()!;
  await page.screenshot({ path: join(SHOTS, `${name}.png`), clip: { x: 0, y: 0, width: v.width, height: 130 }, scale: "css" });
}

/** Sekmeler: üst (ilk ekran), son (sayfa sonu, alt nav ile ilişki), nav kırpması; kabuk ölçümü. */
async function tabsAt(browser: import("@playwright/test").Browser, key: string, theme: Theme, density: Density | undefined, tabs = TABS) {
  const { context, page, shield } = await auditContext(browser, vp(key), { theme, density, label: `kabuk-sekmeler-${key}-${theme}` });
  const suffix = `${key}__${theme}${density && density !== "Dengeli" ? `__${density}` : ""}`;
  const mobileShell = vp(key).width < 1024;
  for (const [name, path] of tabs) {
    await page.goto(path);
    await settle(page, 1000);
    const ready = await waitShellReady(page);
    if (name === "ilerleme") await waitProgressReady(page);
    await page.waitForTimeout(1500);
    await shot(page, `kabuk-${name}__${suffix}`);
    if (mobileShell) {
      await topCrop(page, `kabuk-ustbar-${name}__${suffix}`);
      await navCrop(page, `kabuk-nav-${name}__${suffix}`);
      await scrollToBottom(page);
      await shot(page, `kabuk-${name}-son__${suffix}`);
      await scrollToTop(page);
    }
    const m = await measure(page, { probeTargets: false });
    saveMeasure(`kabuk-${name}__${suffix}`, {
      ready,
      url: m.url,
      hOverflow: m.hOverflow,
      chrome: m.chrome,
      textOverlapsWithChrome: m.textOverlaps,
    });
  }
  note({ test: `kabuk sekmeler ${suffix}`, blocked: shieldSummary(shield) });
  await context.close();
}

for (const key of ["360", "393", "412", "768", "1023", "1024", "1280"]) {
  test(`kabuk sekmeler ${key} açık`, async ({ browser }) => {
    await tabsAt(browser, key, "acik", undefined);
  });
}

for (const key of ["393", "1280"]) {
  test(`kabuk sekmeler ${key} koyu`, async ({ browser }) => {
    await tabsAt(browser, key, "koyu", undefined, TABS.filter(([name]) => ["bugun", "ilerleme", "ayarlar", "asistan"].includes(name)));
  });
}

for (const density of ["Rahat", "Kompakt"] as const) {
  test(`kabuk sekmeler 393 ${density}`, async ({ browser }) => {
    await tabsAt(browser, "393", "acik", density, TABS.filter(([name]) => ["bugun", "ilerleme", "beslenme"].includes(name)));
  });
}

// Kenar rayı profil satırı ve "Ara" (≥1024).
for (const key of ["1024", "1280"]) {
  test(`kabuk kenar rayı ${key}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { label: `kabuk-ray-${key}` });
    await page.goto("/dashboard/settings");
    await settle(page, 1800);
    const aside = page.locator('aside[aria-label="Kenar menüsü"]');
    await aside.screenshot({ path: join(SHOTS, `kabuk-ray-ayarlarda__${key}__acik.png`), scale: "css" });
    const m = await measure(page, { scope: 'aside[aria-label="Kenar menüsü"]', chrome: false });
    saveMeasure(`kabuk-ray__${key}__acik`, m);
    // Kısa pencere: ray normal akışa döner (≤679 px yükseklik).
    await page.setViewportSize({ width: vp(key).width, height: 640 });
    await page.goto("/dashboard/progress");
    await settle(page, 1500);
    await shot(page, `kabuk-ray-kisa-pencere__${key}x640__acik`);
    await scrollToBottom(page);
    await shot(page, `kabuk-ray-kisa-pencere-son__${key}x640__acik`);
    await context.close();
  });
}

// Lumi adası (üst bar ortası; Bugün'de selam).
for (const [key, theme, path, name] of [
  ["360", "acik", "/dashboard/progress", "ilerleme"],
  ["393", "acik", "/dashboard/progress", "ilerleme"],
  ["393", "koyu", "/dashboard/progress", "ilerleme"],
  ["412", "acik", "/dashboard/progress", "ilerleme"],
  ["768", "acik", "/dashboard/progress", "ilerleme"],
  ["1023", "acik", "/dashboard/progress", "ilerleme"],
  ["360", "acik", "/dashboard/today", "bugun"],
  ["393", "acik", "/dashboard/today", "bugun"],
  ["1280", "acik", "/dashboard/today", "bugun"],
  ["1024", "acik", "/dashboard/today", "bugun"],
] as const) {
  test(`kabuk Lumi adası ${name} ${key} ${theme}`, async ({ browser }) => {
    const { context, page, shield } = await auditContext(browser, vp(key), { theme, label: `kabuk-ada-${name}-${key}` });
    await page.goto(path);
    await settle(page, 1000);
    await waitShellReady(page);
    await page.waitForFunction(() => /öneri|Günaydın|İyi/.test(document.querySelector('[class*="_islandToggle"]')?.textContent ?? ""), undefined, { timeout: 30_000 }).catch(() => undefined);
    await page.waitForTimeout(1200);
    const toggle = page.locator('[class*="_islandToggle"]:visible').first();
    await topCrop(page, `kabuk-ada-kapali-${name}__${key}__${theme}`);
    const closed = await toggle.boundingBox();
    await toggle.click();
    await page.waitForTimeout(1400);
    await shot(page, `kabuk-ada-acik-${name}__${key}__${theme}`);
    const info = await page.evaluate(() => {
      const island = document.querySelector('[class*="_island"][data-open="true"]');
      const body = island?.querySelector('[class*="_islandBody"]');
      const r = island?.getBoundingClientRect();
      const b = body?.getBoundingClientRect();
      const buttons = Array.from(island?.querySelectorAll("button, a") ?? []).map((el) => {
        const rr = el.getBoundingClientRect();
        return { label: el.getAttribute("aria-label") || (el as HTMLElement).innerText.trim().slice(0, 40), w: Math.round(rr.width), h: Math.round(rr.height), x: Math.round(rr.left), y: Math.round(rr.top) };
      });
      return {
        vw: document.documentElement.clientWidth,
        island: r ? { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width) } : null,
        body: b ? { left: Math.round(b.left), right: Math.round(b.right), width: Math.round(b.width), height: Math.round(b.height) } : null,
        text: (island as HTMLElement | null)?.innerText.slice(0, 600) ?? null,
        buttons,
      };
    });
    const m = await measure(page, { scope: '[class*="_island"][data-open="true"]', chrome: false });
    saveMeasure(`kabuk-ada-acik-${name}__${key}__${theme}`, { closedToggle: closed, info, ...m });
    note({ test: `ada ${name} ${key} ${theme}`, blocked: shieldSummary(shield) });
    await context.close();
  });
}

// Çevrimdışı şeridi: sayfa açıldıktan sonra ağ kesilir.
for (const [key, theme, path, name] of [
  ["393", "acik", "/dashboard/progress", "ilerleme"],
  ["393", "koyu", "/dashboard/progress", "ilerleme"],
  ["360", "acik", "/dashboard/today", "bugun"],
  ["768", "acik", "/dashboard/progress", "ilerleme"],
  ["1280", "acik", "/dashboard/progress", "ilerleme"],
  ["1280", "koyu", "/dashboard/today", "bugun"],
] as const) {
  test(`kabuk çevrimdışı ${name} ${key} ${theme}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { theme, label: `kabuk-cevrimdisi-${key}` });
    await page.goto(path);
    await settle(page, 2000);
    await context.setOffline(true);
    await page.waitForTimeout(2500);
    await shot(page, `kabuk-cevrimdisi-${name}__${key}__${theme}`);
    const strip = await page.evaluate(() => {
      const el = document.querySelector("[data-offline-strip]");
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { text: (el as HTMLElement).innerText, top: Math.round(r.top), height: Math.round(r.height), width: Math.round(r.width), left: Math.round(r.left), position: cs.position, fontSize: cs.fontSize };
    });
    // Kaydırınca yapışkan kalıyor mu.
    await page.evaluate(() => window.scrollTo({ top: 400, behavior: "instant" as ScrollBehavior }));
    await page.waitForTimeout(600);
    await shot(page, `kabuk-cevrimdisi-kaydirilmis-${name}__${key}__${theme}`);
    const stripScrolled = await page.evaluate(() => {
      const el = document.querySelector("[data-offline-strip]");
      const r = el?.getBoundingClientRect();
      return r ? { top: Math.round(r.top), bottom: Math.round(r.bottom) } : null;
    });
    const m = await measure(page, { scope: "[data-offline-strip]", chrome: false });
    saveMeasure(`kabuk-cevrimdisi-${name}__${key}__${theme}`, { strip, stripScrolled, ...m });
    await context.setOffline(false);
    await context.close();
  });
}

// Tanıtım katmanı: getUser cevabında İlerleme tanıtımı "bekliyor" yapılır (yalnız okuma cevabı; Atla/Devam'a basılmaz).
for (const [key, theme] of [
  ["360", "acik"],
  ["393", "acik"],
  ["393", "koyu"],
  ["412", "acik"],
  ["768", "acik"],
  ["1024", "acik"],
  ["1280", "acik"],
] as const) {
  test(`kabuk tanıtım İlerleme ${key} ${theme}`, async ({ browser }) => {
    const { context, page, shield } = await auditContext(browser, vp(key), { theme, label: `kabuk-tanitim-${key}` });
    await fakeIntroState(context, { welcome: true, today: true, plan: true, assistant: true, nutrition: true, progress: false });
    await page.goto("/dashboard/progress");
    await settle(page, 3000);
    const layer = page.locator("[data-intro-layer]");
    const count = await layer.count();
    await shot(page, `kabuk-tanitim-ilerleme__${key}__${theme}`);
    if (count) {
      const m = await measure(page, { scope: "[data-intro-layer]", chrome: false });
      const scroll = await page.evaluate(() => {
        const el = document.querySelector("[data-intro-layer] [class*='_scroller']");
        return el ? { scrollHeight: el.scrollHeight, clientHeight: el.clientHeight } : null;
      });
      saveMeasure(`kabuk-tanitim-ilerleme__${key}__${theme}`, { scroll, ...m });
      if (scroll && scroll.scrollHeight > scroll.clientHeight + 1) {
        await page.evaluate(() => {
          const el = document.querySelector("[data-intro-layer] [class*='_scroller']");
          if (el) el.scrollTop = el.scrollHeight;
        });
        await page.waitForTimeout(400);
        await shot(page, `kabuk-tanitim-ilerleme-son__${key}__${theme}`);
      }
    }
    note({ test: `tanıtım ${key} ${theme}`, layer: count, blocked: shieldSummary(shield) });
    await context.close();
  });
}

// Tanışma (welcome) ilk adımı: yalnız görüntü.
for (const key of ["360", "393", "1280"]) {
  test(`kabuk tanışma ilk adım ${key}`, async ({ browser }) => {
    const { context, page, shield } = await auditContext(browser, vp(key), { label: `kabuk-tanisma-${key}` });
    await fakeIntroState(context, { welcome: false });
    await page.goto("/dashboard/today");
    await settle(page, 3000);
    await shot(page, `kabuk-tanisma__${key}__acik`);
    if (await page.locator("[data-intro-layer]").count()) {
      saveMeasure(`kabuk-tanisma__${key}__acik`, await measure(page, { scope: "[data-intro-layer]", chrome: false }));
    }
    note({ test: `tanışma ${key}`, blocked: shieldSummary(shield) });
    await context.close();
  });
}

// Komut paleti ve klavye kısayolları paneli.
for (const [key, theme] of [
  ["393", "acik"],
  ["768", "acik"],
  ["1280", "acik"],
  ["1280", "koyu"],
] as const) {
  test(`kabuk palet ve kısayollar ${key} ${theme}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { theme, label: `kabuk-palet-${key}` });
    await page.goto("/dashboard/progress");
    await settle(page, 1800);
    await page.keyboard.press("Control+k");
    await page.waitForTimeout(800);
    await shot(page, `kabuk-palet__${key}__${theme}`);
    saveMeasure(`kabuk-palet__${key}__${theme}`, await measure(page, { scope: '[role="dialog"][class*="_palette"]', chrome: false }));
    await page.keyboard.type("gö");
    await page.waitForTimeout(700);
    await shot(page, `kabuk-palet-arama__${key}__${theme}`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.type("?");
    await page.waitForTimeout(900);
    await shot(page, `kabuk-kisayollar__${key}__${theme}`);
    saveMeasure(`kabuk-kisayollar__${key}__${theme}`, await measure(page, { scope: 'section.lm-sheet[role="dialog"][data-state="open"]', chrome: false }));
    await context.close();
  });
}

// Toast: Ayarlar > "Görünümü varsayılana döndür" (yalnız localStorage yazar) -> "Geri al"lı toast.
for (const [key, theme] of [
  ["360", "acik"],
  ["393", "acik"],
  ["393", "koyu"],
  ["768", "acik"],
  ["1280", "acik"],
] as const) {
  test(`kabuk toast ${key} ${theme}`, async ({ browser }) => {
    const { context, page, shield } = await auditContext(browser, vp(key), { theme, label: `kabuk-toast-${key}` });
    await page.goto("/dashboard/settings");
    await settle(page, 1800);
    const reset = page.getByRole("button", { name: /Görünümü varsayılana döndür/ });
    await reset.scrollIntoViewIfNeeded();
    await reset.click();
    await page.waitForTimeout(900);
    await shot(page, `kabuk-toast__${key}__${theme}`);
    const toast = await page.evaluate(() => {
      const host = document.querySelector(".lm-toast");
      const r = host?.getBoundingClientRect();
      const nav = document.querySelector('nav[aria-label="Ana menü"]')?.getBoundingClientRect();
      const buttons = Array.from(host?.querySelectorAll("button") ?? []).map((b) => {
        const rr = b.getBoundingClientRect();
        return { label: b.getAttribute("aria-label") || b.textContent?.trim(), w: Math.round(rr.width), h: Math.round(rr.height) };
      });
      return {
        text: (host as HTMLElement | undefined)?.innerText ?? null,
        rect: r ? { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) } : null,
        navTop: nav ? Math.round(nav.top) : null,
        buttons,
      };
    });
    const toastMeasure = await measure(page, { scope: ".lm-toast", chrome: false });
    saveMeasure(`kabuk-toast__${key}__${theme}`, { toast, smallTargets: toastMeasure.smallTargets, truncated: toastMeasure.truncated });
    note({ test: `toast ${key} ${theme}`, blocked: shieldSummary(shield) });
    await context.close();
  });
}

// 404.
for (const [key, theme] of [
  ["360", "acik"],
  ["393", "acik"],
  ["393", "koyu"],
  ["768", "acik"],
  ["1280", "acik"],
] as const) {
  test(`kabuk 404 ${key} ${theme}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { theme, label: `kabuk-404-${key}` });
    const res1 = await page.goto("/dashboard/olmayan-sayfa");
    await settle(page, 1200);
    await shot(page, `kabuk-404-dashboard__${key}__${theme}`);
    const m1 = await measure(page, { chrome: false });
    const res2 = await page.goto("/olmayan-sayfa");
    await settle(page, 1200);
    await shot(page, `kabuk-404-kok__${key}__${theme}`);
    const m2 = await measure(page, { chrome: false });
    saveMeasure(`kabuk-404__${key}__${theme}`, { dashboardStatus: res1?.status(), rootStatus: res2?.status(), m1, m2 });
    await context.close();
  });
}
