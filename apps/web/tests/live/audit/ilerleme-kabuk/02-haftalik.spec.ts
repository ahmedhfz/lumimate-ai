// Haftalık değerlendirme paneli: gerçek (bu hafta ve önceki haftalar), sahte dolu sayı + sahte Lumi metni, yükleniyor,
// hata, Lumi yazıyor. Model ucu hiçbir koşulda gerçek uca gitmez (kalkan 503 ya da fakes.ts'in sahte cevabı).
import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { fakeWeeklyReview, type WeeklyFakeOptions } from "./fakes.ts";
import { auditContext, measure, note, saveMeasure, settle, shieldSummary, shot, VIEWPORTS, vp, waitProgressReady, type Theme } from "./helpers.ts";

test.describe.configure({ mode: "parallel", timeout: 300_000 });

const DIALOG = 'section.lm-sheet[role="dialog"][data-state="open"]';

/** Panel içeriği hazır: öneri ya da hata metni göründü (en çok 40 sn). */
async function waitSheetReady(page: Page) {
  try {
    await page
      .locator(DIALOG)
      .filter({ hasText: /Gelecek hafta için|yüklenemedi/ })
      .waitFor({ timeout: 40_000 });
    await page.waitForTimeout(1200);
    return true;
  } catch {
    return false;
  }
}

async function openReview(page: Page) {
  await page.goto("/dashboard/progress");
  await settle(page, 800);
  await waitProgressReady(page);
  await page.getByRole("button", { name: /Haftalık değerlendirme/ }).click();
  await page.waitForTimeout(800);
  return waitSheetReady(page);
}

/** Panelin kendi kaydırıcısı: içeriği sona kaydırır; kaydırılabilir mi bilgisini döner. */
async function scrollSheet(page: Page, to: "end" | "start") {
  return page.evaluate(
    ({ selector, to }) => {
      const dialog = document.querySelector(selector);
      if (!dialog) return null;
      const candidates = [dialog, ...Array.from(dialog.querySelectorAll("*"))];
      const scroller = candidates.find((el) => {
        const cs = getComputedStyle(el);
        return ["auto", "scroll"].includes(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
      });
      const r = dialog.getBoundingClientRect();
      const info = {
        dialog: { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height), width: Math.round(r.width), left: Math.round(r.left) },
        viewportH: window.innerHeight,
        scrollable: Boolean(scroller),
        scrollHeight: scroller ? scroller.scrollHeight : null,
        clientHeight: scroller ? scroller.clientHeight : null,
      };
      if (scroller) scroller.scrollTop = to === "end" ? scroller.scrollHeight : 0;
      return info;
    },
    { selector: DIALOG, to },
  );
}

async function captureSheet(page: Page, name: string) {
  await shot(page, name);
  const info = await scrollSheet(page, "end");
  await page.waitForTimeout(400);
  if (info?.scrollable) await shot(page, `${name.replace("__", "-son__")}`);
  const m = await measure(page, { scope: DIALOG, chrome: false });
  saveMeasure(name, { sheet: info, ...m });
  await scrollSheet(page, "start");
  return info;
}

// 1) Gerçek veri (bu hafta boş: kural tabanlı metin, model çağrısı yok), bütün genişlikler açık.
for (const v of VIEWPORTS) {
  test(`haftalık gerçek ${v.key} açık`, async ({ browser }) => {
    const { context, page, shield } = await auditContext(browser, vp(v.key), { label: `haftalik-${v.key}` });
    await openReview(page);
    await captureSheet(page, `haftalik__${v.key}__acik`);
    note({ test: `haftalık gerçek ${v.key}`, blocked: shieldSummary(shield) });
    await context.close();
  });
}

for (const key of ["393", "1280"]) {
  test(`haftalık gerçek ${key} koyu`, async ({ browser }) => {
    const { context, page, shield } = await auditContext(browser, vp(key), { theme: "koyu", label: `haftalik-${key}-koyu` });
    await openReview(page);
    await captureSheet(page, `haftalik__${key}__koyu`);
    note({ test: `haftalık gerçek ${key} koyu`, blocked: shieldSummary(shield) });
    await context.close();
  });
}

// 2) Gerçek veri, önceki haftalar: verisi olan haftada otomatik POST /api/ai/weekly-review atılır; kalkan yutmalı (503)
// ve panel kural tabanlı metne düşmeli. "Lumi ile yaz"a BASILMAZ.
test("haftalık gerçek önceki haftalar 393 (kalkan kontrolü)", async ({ browser }) => {
  const { context, page, shield } = await auditContext(browser, vp("393"), { label: "haftalik-onceki-393" });
  const aiPosts: string[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/ai/weekly-review") aiPosts.push(`${req.method()} ${req.postData() ?? ""}`);
  });
  const aiResponses: string[] = [];
  page.on("response", async (res) => {
    if (new URL(res.url()).pathname === "/api/ai/weekly-review")
      aiResponses.push(`${res.status()} shield=${res.headers()["x-lumimate-write-shield"] ?? "-"}`);
  });
  await openReview(page);
  for (let i = 1; i <= 4; i += 1) {
    await page.getByRole("button", { name: "Önceki hafta" }).click();
    await page.waitForTimeout(1500);
    await waitSheetReady(page);
    await shot(page, `haftalik-onceki${i}__393__acik`);
  }
  saveMeasure("haftalik-onceki4__393__acik", await measure(page, { scope: DIALOG, chrome: false }));
  note({ test: "haftalık önceki haftalar", aiPosts, aiResponses, blocked: shieldSummary(shield), text: (await page.locator(DIALOG).innerText()).slice(0, 1200) });
  await context.close();
});

// 3) Sahte: dolu sayılar + Lumi metni (route.fulfill; "sahte cevapla üretildi").
async function fakeCase(browserKey: string, theme: Theme, options: WeeklyFakeOptions, name: string, browser: import("@playwright/test").Browser, waitMs = 2600) {
  const { context, page, shield } = await auditContext(browser, vp(browserKey), { theme, label: `${name}-${browserKey}-${theme}` });
  const fake = await fakeWeeklyReview(context, options);
  await page.goto("/dashboard/progress?review=week");
  await settle(page, 600);
  await page.waitForTimeout(waitMs);
  if (options.ai !== "slow") await waitSheetReady(page);
  const info = await captureSheet(page, `${name}__${browserKey}__${theme}`);
  note({ test: `${name} ${browserKey} ${theme}`, aiRequests: fake.aiRequests, sheet: info, blocked: shieldSummary(shield) });
  return { context, page };
}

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
  test(`haftalık sahte dolu+Lumi ${key} ${theme}`, async ({ browser }) => {
    const { context } = await fakeCase(key, theme, { fill: true, ai: "ai" }, "haftalik-sahte-lumi", browser);
    await context.close();
  });
}

for (const density of ["Rahat", "Kompakt"] as const) {
  test(`haftalık sahte dolu+Lumi 393 ${density}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp("393"), { density, label: `haftalik-sahte-${density}` });
    await fakeWeeklyReview(context, { fill: true, ai: "ai" });
    await page.goto("/dashboard/progress?review=week");
    await settle(page, 600);
    await waitSheetReady(page);
    await captureSheet(page, `haftalik-sahte-lumi__393__acik__${density}`);
    await context.close();
  });
}

// Dolu sayılar, Lumi'ye ulaşılamadı (503): kural tabanlı metin + not + "Lumi ile yaz".
for (const key of ["393", "1280"]) {
  test(`haftalık sahte dolu+ulaşılamadı ${key}`, async ({ browser }) => {
    const { context } = await fakeCase(key, "acik", { fill: true, ai: "fail" }, "haftalik-sahte-kural", browser);
    await context.close();
  });
}

// Lumi yazıyor (cevap 15 sn gecikir): iskelet + "Lumi haftana bakıyor…".
test("haftalık sahte Lumi yazıyor 393", async ({ browser }) => {
  const { context } = await fakeCase("393", "acik", { fill: true, ai: "slow" }, "haftalik-sahte-yaziyor", browser, 1500);
  await context.close();
});

// Yükleniyor ve hata.
test("haftalık yükleniyor 393", async ({ browser }) => {
  const { context, page } = await auditContext(browser, vp("393"), { label: "haftalik-yukleniyor" });
  await fakeWeeklyReview(context, { delayMs: 10_000 });
  await page.goto("/dashboard/progress?review=week");
  await page.waitForTimeout(3500);
  await shot(page, "haftalik-yukleniyor__393__acik");
  await context.close();
});

for (const key of ["393", "1280"]) {
  test(`haftalık hata ${key}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { label: `haftalik-hata-${key}` });
    await fakeWeeklyReview(context, { error: true });
    await page.goto("/dashboard/progress?review=week");
    await settle(page, 800);
    await waitSheetReady(page);
    await captureSheet(page, `haftalik-hata__${key}__acik`);
    await context.close();
  });
}
