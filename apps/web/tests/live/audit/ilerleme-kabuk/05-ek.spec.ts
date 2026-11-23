// Ek ölçümler: masaüstü Lumi adası (Bugün başlığı), haftalık giriş satırının dar ekranda kırılması, " · " ayraçlı
// satırların satır başına düşen ayracı (haftalık panel ve Son 7 gün gün özeti).
import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { fakeBusyProgress, fakeWeeklyReview } from "./fakes.ts";
import { auditContext, measure, note, saveMeasure, settle, shieldSummary, shot, vp, waitProgressReady, waitShellReady } from "./helpers.ts";

test.describe.configure({ mode: "parallel", timeout: 300_000 });

/** " · " ayracıyla başlayan parça satırın en solunda mı (ayraç satır başına düşmüş). */
async function leadingSeparators(page: Page, containerSelector: string) {
  return page.evaluate((selector) => {
    const out: Array<Record<string, unknown>> = [];
    for (const container of Array.from(document.querySelectorAll(selector))) {
      const cr = container.getBoundingClientRect();
      if (cr.width < 2) continue;
      const parts = Array.from(container.children) as HTMLElement[];
      parts.forEach((part, index) => {
        if (index === 0) return;
        const r = part.getBoundingClientRect();
        const prev = parts[index - 1].getBoundingClientRect();
        // Yeni satıra geçen parça: üstü öncekinin altından aşağıda; ayraç (ilk karakter "·") satır başında kalır.
        if (r.top >= prev.bottom - 2 && (part.textContent ?? "").trim().startsWith("·")) {
          out.push({ text: (container.textContent ?? "").replace(/\s+/g, " ").trim(), part: part.textContent?.trim(), left: Math.round(r.left - cr.left) });
        }
      });
      // Tek metin düğümlü satırlar (gün özeti: "a · b" tek span içinde değil, ayrı span'lar).
    }
    return out;
  }, containerSelector);
}

for (const key of ["1024", "1280"]) {
  test(`masaüstü Lumi adası Bugün ${key}`, async ({ browser }) => {
    const { context, page, shield } = await auditContext(browser, vp(key), { label: `ek-ada-${key}` });
    await page.goto("/dashboard/today");
    await settle(page, 1000);
    await waitShellReady(page);
    const toggle = page.locator('[class*="_islandToggle"]:visible').first();
    await page.waitForFunction(() => /öneri/.test(Array.from(document.querySelectorAll('[class*="_islandToggle"]')).map((e) => e.textContent).join(" ")), undefined, { timeout: 30_000 }).catch(() => undefined);
    await page.waitForTimeout(1200);
    await shot(page, `kabuk-ada-kapali-bugun-masaustu__${key}__acik`);
    await toggle.click();
    await page.waitForTimeout(1400);
    await shot(page, `kabuk-ada-acik-bugun__${key}__acik`);
    const m = await measure(page, { scope: '[class*="_islandHeader"][data-open="true"]', chrome: false });
    const info = await page.evaluate(() => {
      const island = document.querySelector('[class*="_islandHeader"][data-open="true"]');
      const r = island?.getBoundingClientRect();
      return r ? { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), vw: document.documentElement.clientWidth } : null;
    });
    saveMeasure(`kabuk-ada-acik-bugun__${key}__acik`, { info, ...m });
    note({ test: `ek ada ${key}`, blocked: shieldSummary(shield) });
    await context.close();
  });
}

for (const key of ["360", "393", "412"]) {
  test(`haftalık giriş satırı ve ayraçlar ${key}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { label: `ek-ayrac-${key}` });
    await fakeBusyProgress(context);
    await page.goto("/dashboard/progress");
    await settle(page, 800);
    await waitProgressReady(page);
    await page.waitForTimeout(1200);
    const entry = await page.evaluate(() => {
      const button = Array.from(document.querySelectorAll("button")).find((b) => /Haftalık değerlendirme/.test(b.textContent ?? ""));
      if (!button) return null;
      const title = button.querySelector('[class*="_entryTitle"]') as HTMLElement | null;
      const pill = button.querySelector('[class*="_entryNew"]') as HTMLElement | null;
      const range = document.createRange();
      if (title?.firstChild) range.selectNodeContents(title.firstChild);
      const lines = title?.firstChild ? range.getClientRects().length : null;
      const tr = title?.getBoundingClientRect();
      const pr = pill?.getBoundingClientRect();
      const textRects = title?.firstChild ? Array.from(range.getClientRects()) : [];
      const textRight = textRects.length ? Math.max(...textRects.map((r) => r.right)) : null;
      return {
        titleLines: lines,
        titleBox: tr ? { w: Math.round(tr.width), h: Math.round(tr.height) } : null,
        pillLeftMinusTextRight: pr && textRight !== null ? Math.round(pr.left - textRight) : null,
        buttonH: Math.round(button.getBoundingClientRect().height),
      };
    });
    // Son 7 gün: Cuma'yı aç (5 / 7 görev · 100 XP).
    const bar = page.locator("button[data-date]").nth(4);
    await bar.scrollIntoViewIfNeeded();
    await bar.click();
    await page.waitForTimeout(800);
    const daySummary = await page.evaluate(() => {
      const text = document.querySelector('[class*="_daySummaryText"]');
      if (!text) return null;
      const parts = Array.from(text.children) as HTMLElement[];
      return parts.map((p) => {
        const r = p.getBoundingClientRect();
        return { text: p.textContent, top: Math.round(r.top), left: Math.round(r.left - text.getBoundingClientRect().left) };
      });
    });
    await shot(page, `ek-gunozet__${key}__acik`);
    await context.close();

    // Haftalık panel (sahte dolu sayı + sahte Lumi metni).
    const second = await auditContext(browser, vp(key), { label: `ek-ayrac-panel-${key}` });
    await fakeWeeklyReview(second.context, { fill: true, ai: "ai" });
    await second.page.goto("/dashboard/progress?review=week");
    await settle(second.page, 800);
    await second.page
      .locator('section.lm-sheet[role="dialog"][data-state="open"]')
      .filter({ hasText: /Gelecek hafta için/ })
      .waitFor({ timeout: 40_000 })
      .catch(() => undefined);
    await second.page.waitForTimeout(1000);
    const weekly = await leadingSeparators(second.page, '[class*="_rowDetail"]');
    saveMeasure(`ek-ayraclar__${key}`, { entry, daySummary, weeklyLeadingSeparators: weekly });
    await second.context.close();
  });
}
