// İlerleme ekranı: tüm genişlikler (açık), koyu tema, yoğunluk değerleri, dolu/boş/hata/yükleniyor durumları.
import { test } from "../../fixtures.ts";
import { delayProgressReads, fakeBusyProgress, fakeProgressErrors } from "./fakes.ts";
import {
  auditContext,
  measure,
  note,
  saveMeasure,
  scrollThrough,
  scrollToBottom,
  scrollToTop,
  settle,
  shieldSummary,
  shot,
  shotFullClean,
  VIEWPORTS,
  vp,
  waitProgressReady,
  type Density,
  type Theme,
} from "./helpers.ts";

test.describe.configure({ mode: "parallel", timeout: 300_000 });

const PATH = "/dashboard/progress";

async function capture(
  browser: import("@playwright/test").Browser,
  key: string,
  theme: Theme,
  name: string,
  opts: { density?: Density; setup?: (context: import("@playwright/test").BrowserContext) => Promise<void> } = {},
) {
  const { context, shield, page } = await auditContext(browser, vp(key), { theme, density: opts.density, label: `${name}-${key}-${theme}` });
  if (opts.setup) await opts.setup(context);
  await page.goto(PATH);
  await settle(page, 1200);
  const ready = await waitProgressReady(page);
  await page.waitForTimeout(1500);
  await scrollThrough(page);
  await scrollToTop(page);
  await page.waitForTimeout(600);
  const suffix = `${key}__${theme}${opts.density && opts.density !== "Dengeli" ? `__${opts.density}` : ""}`;
  await shot(page, `${name}__${suffix}`);
  await shotFullClean(page, `${name}-tam__${suffix}`);
  await scrollToBottom(page);
  await shot(page, `${name}-son__${suffix}`);
  await scrollToTop(page);
  const m = await measure(page);
  saveMeasure(`${name}__${suffix}`, { ready, ...m });
  note({ test: `${name} ${suffix}`, ready, blocked: shieldSummary(shield) });
  return { context, page, shield };
}

// 1) Gerçek veri, açık tema, bütün genişlikler.
for (const v of VIEWPORTS) {
  test(`ilerleme gerçek ${v.key} açık`, async ({ browser }) => {
    const { context } = await capture(browser, v.key, "acik", "ilerleme");
    await context.close();
  });
}

// 2) Koyu tema.
for (const key of ["360", "393", "1280"]) {
  test(`ilerleme gerçek ${key} koyu`, async ({ browser }) => {
    const { context } = await capture(browser, key, "koyu", "ilerleme");
    await context.close();
  });
}

// 3) Yoğunluk (393; Dengeli varsayılan, yukarıda).
for (const density of ["Rahat", "Kompakt"] as const) {
  test(`ilerleme gerçek 393 açık ${density}`, async ({ browser }) => {
    const { context } = await capture(browser, "393", "acik", "ilerleme", { density });
    await context.close();
  });
}

// 4) Dolu durum (sahte okuma cevabı): seri 8, 12.480 XP, dolu hafta, bellek notları.
for (const [key, theme] of [
  ["360", "acik"],
  ["393", "acik"],
  ["393", "koyu"],
  ["412", "acik"],
  ["768", "acik"],
  ["1024", "acik"],
  ["1280", "acik"],
  ["1280", "koyu"],
] as const) {
  test(`ilerleme dolu ${key} ${theme}`, async ({ browser }) => {
    const { context, page } = await capture(browser, key, theme, "ilerleme-dolu", { setup: fakeBusyProgress });
    // Son 7 gün: bir günü aç (satır içi özet).
    const bar = page.locator("button[data-date]").nth(4);
    if (await bar.count()) {
      await bar.scrollIntoViewIfNeeded();
      await bar.click();
      await page.waitForTimeout(700);
      await shot(page, `ilerleme-dolu-gunozet__${key}__${theme}`);
      saveMeasure(`ilerleme-dolu-gunozet__${key}__${theme}`, await measure(page, { chrome: false }));
    }
    await context.close();
  });
}

for (const density of ["Rahat", "Kompakt"] as const) {
  test(`ilerleme dolu 393 açık ${density}`, async ({ browser }) => {
    const { context } = await capture(browser, "393", "acik", "ilerleme-dolu", { density, setup: fakeBusyProgress });
    await context.close();
  });
}

// 5) Hata durumları (okumalar 500).
for (const key of ["393", "1280"]) {
  test(`ilerleme hata ${key}`, async ({ browser }) => {
    const { context } = await capture(browser, key, "acik", "ilerleme-hata", { setup: fakeProgressErrors });
    await context.close();
  });
}

// 6) Yükleniyor (iskelet): okumalar 8 sn gecikir.
for (const key of ["393", "1280"]) {
  test(`ilerleme yükleniyor ${key}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { label: `ilerleme-yukleniyor-${key}` });
    await delayProgressReads(context, 8000);
    await page.goto(PATH, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    await shot(page, `ilerleme-yukleniyor__${key}__acik`);
    saveMeasure(`ilerleme-yukleniyor__${key}__acik`, await measure(page, { probeTargets: false }));
    await context.close();
  });
}

// 7) Boş haftadaki "Görev ekle" paneli (açmak yazmaz; gönderilmez).
for (const key of ["393", "1280"]) {
  test(`ilerleme görev ekle paneli ${key}`, async ({ browser }) => {
    const { context, page, shield } = await auditContext(browser, vp(key), { label: `ilerleme-gorev-ekle-${key}` });
    await page.goto(PATH);
    await settle(page, 1800);
    const add = page.getByRole("button", { name: /Görev ekle|İlk görevini ekle/ }).first();
    if (await add.count()) {
      await add.scrollIntoViewIfNeeded();
      await add.click();
      await page.waitForTimeout(1000);
      await shot(page, `ilerleme-gorev-ekle-panel__${key}__acik`);
      saveMeasure(`ilerleme-gorev-ekle-panel__${key}__acik`, await measure(page, { scope: 'section.lm-sheet[role="dialog"][data-state="open"]', chrome: false }));
    } else {
      note({ test: `görev ekle ${key}`, info: "Görev ekle düğmesi yok (hafta dolu)" });
    }
    note({ test: `görev ekle ${key}`, blocked: shieldSummary(shield) });
    await context.close();
  });
}
