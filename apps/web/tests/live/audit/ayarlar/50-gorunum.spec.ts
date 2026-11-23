// Görünüm ayarlarının her değeri (yalnız bu context'in localStorage'ı): yoğunluk Rahat/Dengeli/Kompakt, şeffaflığı azalt,
// hareketi azalt. 393'te Genel + AI tam sayfa; Kompakt ayrıca 360'ta. Son test: "Görünümü varsayılana döndür" (yalnız
// localStorage) toast'ı sayfa sonundaki satırların üstüne biniyor mu.

import { test } from "../../fixtures.ts";
import {
  VIEWPORTS,
  bottomClearance,
  measure,
  openAudit,
  saveData,
  settingsLayout,
  settle,
  shieldSummary,
  shot,
  waitAiReady,
  type LocalSettings,
} from "./kit.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });

const VARIANTS: [string, string, LocalSettings][] = [
  ["393", "rahat", { density: "Rahat" }],
  ["393", "dengeli", { density: "Dengeli" }],
  ["393", "kompakt", { density: "Kompakt" }],
  ["360", "kompakt", { density: "Kompakt" }],
  ["393", "seffaflik-azalt", { reduceTransparency: true }],
  ["393", "hareket-azalt", { reduceMotion: true }],
];

for (const [vpId, slug, settings] of VARIANTS) {
  test(`görünüm ${slug} ${vpId}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const vp = VIEWPORTS[vpId];
    const { context, page, shield } = await openAudit(browser, vp, "acik", `gorunum-${slug}-${vpId}`, { settings });
    await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
    await settle(page, 2000);
    await shot(page, `gorunum-${slug}-genel-ilk`, vp, "acik");
    await shot(page, `gorunum-${slug}-genel-tam`, vp, "acik", { full: true });
    const genel = await measure(page, { scope: "page" });
    const genelLayout = await settingsLayout(page);
    await page.getByRole("button", { name: "AI", exact: true }).click();
    await settle(page, 1200);
    await waitAiReady(page);
    await shot(page, `gorunum-${slug}-ai-tam`, vp, "acik", { full: true });
    const ai = await measure(page, { scope: "page" });
    const aiLayout = await settingsLayout(page);
    saveData(`50-gorunum-${slug}-${vpId}.json`, { genel, genelLayout, ai, aiLayout, shield: shieldSummary(shield) });
    await context.close();
  });
}

test("görünümü varsayılana döndür toast'ı 393", async ({ browser }) => {
  test.setTimeout(180_000);
  const vp = VIEWPORTS["393"];
  const { context, page } = await openAudit(browser, vp, "acik", "gorunum-toast-393", { push: "off" });
  await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
  await settle(page, 2000);
  await page.getByRole("button", { name: "Görünümü varsayılana döndür" }).click();
  await page.waitForTimeout(400);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(700);
  await shot(page, "gorunum-sifirla-toast-sayfa-sonu", vp, "acik");
  const toast = await page.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll<HTMLElement>("body *")).filter((el) => {
      const cs = getComputedStyle(el);
      return cs.position === "fixed" && /varsayılana döndü/.test(el.innerText || "") && el.getBoundingClientRect().height < 140;
    });
    const el = candidates[candidates.length - 1];
    return el ? el.getBoundingClientRect().toJSON() : null;
  });
  const bottom = await page.evaluate(() => {
    const main = document.querySelector("main");
    const buttons = Array.from(main?.querySelectorAll<HTMLElement>("button") ?? []).filter((b) => b.getBoundingClientRect().height > 0);
    const last = buttons.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];
    const nav = document.querySelector('nav[aria-label="Ana menü"]')?.getBoundingClientRect();
    return { last: last?.getBoundingClientRect().toJSON(), lastText: last?.innerText.trim().slice(0, 30), nav: nav?.toJSON() };
  });
  const clearance = await bottomClearance(page);
  saveData("50-gorunum-toast-393.json", { toast, bottom, clearance });
  await context.close();
});
