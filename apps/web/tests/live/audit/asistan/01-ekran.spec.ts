// Asistan: gerçek veriyle ekran (boş sohbet / karşılama, gerçek geçmiş sohbet, gerçek sohbet geçmişi paneli).
// Yalnız okuma: sohbet seçimi GET /api/ai/chat; gönderim yok.

import { test } from "../../fixtures.ts";
import { VIEWPORTS, capture, gotoAssistant, openAssistant, shotName, shoot, type Theme, type Viewport } from "./helpers.ts";

const MATRIX: [Viewport, Theme][] = [
  [VIEWPORTS["360"], "light"],
  [VIEWPORTS["393"], "light"],
  [VIEWPORTS["412"], "light"],
  [VIEWPORTS["768"], "light"],
  [VIEWPORTS["1280"], "light"],
  [VIEWPORTS["393"], "dark"],
  [VIEWPORTS["1280"], "dark"],
];

for (const [vp, theme] of MATRIX) {
  test(`gerçek veri ${vp.name} ${theme}`, async ({ browser }) => {
    const { context, page, shield } = await openAssistant(browser, vp, theme, {}, `asistan-gercek-${vp.name}-${theme}`);
    const desktop = vp.width >= 1024;
    try {
      await gotoAssistant(page);
      const intro = await page.locator('.lm-root:not([inert]) [role="dialog"], [aria-modal="true"]:not(.lm-sheet)').count();
      await capture(page, shotName("bos", vp, theme), { fullPage: !desktop, extra: { intro } });

      // Gerçek sohbet geçmişi paneli.
      if (desktop) {
        await page.getByRole("button", { name: "Tüm sohbet geçmişi" }).click();
      } else {
        await page.getByRole("button", { name: "Sohbet geçmişini aç" }).click();
      }
      await page.locator('.lm-sheet[data-state="open"]').waitFor();
      await page.waitForTimeout(700);
      await capture(page, shotName("gecmis-panel-gercek", vp, theme));

      // Gerçek eski sohbet: panelden seçilir (GET).
      const row = page.locator("[data-chat-history-thread-id]").first();
      if (await row.count()) {
        await row.click();
        await page.locator('.lm-sheet[data-state="open"]').waitFor({ state: "detached", timeout: 3000 }).catch(() => undefined);
        await page
          .waitForFunction(() => !document.querySelector('[aria-label="Mesajlar"][aria-busy="true"]'), undefined, { timeout: 15_000 })
          .catch(() => undefined);
        await page.waitForTimeout(1200);
        await capture(page, shotName("gercek-sohbet", vp, theme, "son"), { fullPage: !desktop });
        if (desktop) {
          await page.evaluate(() => {
            const log = document.querySelector('[aria-label="Mesajlar"]');
            if (log) log.scrollTop = 0;
          });
        } else {
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
        }
        await page.waitForTimeout(400);
        await capture(page, shotName("gercek-sohbet", vp, theme, "bas"));
        if (!desktop) {
          // Orta: üst başlık altında kayan içerik.
          await page.evaluate(() => window.scrollTo({ top: 420, behavior: "instant" }));
          await page.waitForTimeout(300);
          await shoot(page, shotName("gercek-sohbet", vp, theme, "orta"));
        }
      }
      console.log(`[asistan] ${vp.name}/${theme} kalkan: ${shield.blocked.map((b) => `${b.category}:${b.rpc ?? new URL(b.url).pathname}`).join(", ")}`);
    } finally {
      await context.close();
    }
  });
}
