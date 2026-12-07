// Asistan: SAHTE geçmişle uzun sohbet ve bütün kart türleri (eylem: yapıldı / onay bekliyor / yapılamadı / sessiz,
// WhatsApp taslağı, Google Takvim, bellek güncellendi kartı, bellek notu, web kaynakları, uzun metin, liste, tablo, kod,
// bağlantı). GET /api/ai/chat route.fulfill ile sahte; başka hiçbir istek değişmez (yazmalar kalkanda).

import { test } from "../../fixtures.ts";
import { FAKE_THREAD_ID, fakeHistory } from "./fake-data.ts";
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
  test(`sahte kartlar ${vp.name} ${theme}`, async ({ browser }) => {
    const { context, page } = await openAssistant(
      browser,
      vp,
      theme,
      { history: fakeHistory(FAKE_THREAD_ID) },
      `asistan-kartlar-${vp.name}-${theme}`,
    );
    const desktop = vp.width >= 1024;
    try {
      await gotoAssistant(page, { settle: 1500 });
      await capture(page, shotName("kartlar", vp, theme, "son"), { fullPage: !desktop });

      // Baştan sona dilimler (mobil: sayfa; web: sohbet kartının içi).
      const total = await page.evaluate((isDesktop) => {
        if (isDesktop) {
          const log = document.querySelector('[aria-label="Mesajlar"]') as HTMLElement;
          return { scroll: log.scrollHeight, view: log.clientHeight };
        }
        return { scroll: document.documentElement.scrollHeight, view: window.innerHeight };
      }, desktop);
      const step = desktop ? Math.max(200, total.view - 80) : Math.max(250, total.view - 330);
      let index = 0;
      for (let y = 0; y < total.scroll - total.view + step; y += step) {
        await page.evaluate(
          ({ top, isDesktop }) => {
            if (isDesktop) {
              const log = document.querySelector('[aria-label="Mesajlar"]') as HTMLElement;
              log.scrollTop = top;
            } else {
              window.scrollTo({ top, behavior: "instant" });
            }
          },
          { top: y, isDesktop: desktop },
        );
        await page.waitForTimeout(250);
        index += 1;
        await capture(page, shotName("kartlar", vp, theme, `dilim${String(index).padStart(2, "0")}`));
        if (index > 14) break;
      }

      // Bellek notu (sohbetteki "Bellek güncellendi" hapı) açılınca.
      const memoryPill = page.getByRole("button", { name: "Bellek güncellendi" }).first();
      if (await memoryPill.count()) {
        await memoryPill.scrollIntoViewIfNeeded();
        await memoryPill.click();
        await page.waitForTimeout(500);
        await capture(page, shotName("kartlar-bellek-notu", vp, theme));
      }

      // "Yeniden yanıtla" onay satırı (yalnız arayüz; "Yanıtla"ya basılmaz).
      const regen = page.getByRole("button", { name: "Yeniden yanıtla" }).last();
      if (await regen.count()) {
        if (desktop) {
          await page.evaluate(() => {
            const log = document.querySelector('[aria-label="Mesajlar"]') as HTMLElement;
            log.scrollTop = log.scrollHeight;
          });
        } else {
          await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
        }
        await page.waitForTimeout(300);
        await regen.click();
        await page.waitForTimeout(400);
        await capture(page, shotName("kartlar-yeniden-yanitla", vp, theme));
      }

      // Kısa pencere (klavye açıkken daralan görünüm taklidi): yazma alanına odak.
      if (!desktop) {
        await page.setViewportSize({ width: vp.width, height: 450 });
        await page.getByRole("textbox", { name: "Mesaj" }).focus();
        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
        await page.waitForTimeout(500);
        await capture(page, shotName("kartlar-klavye", vp, theme));
        await page.evaluate(() => window.scrollBy({ top: -260, behavior: "instant" }));
        await page.waitForTimeout(300);
        await shoot(page, shotName("kartlar-klavye-yukari", vp, theme));
      } else {
        await page.setViewportSize({ width: vp.width, height: 600 });
        await page.waitForTimeout(500);
        await capture(page, shotName("kartlar-kisa-pencere", vp, theme));
      }
    } finally {
      await context.close();
    }
  });
}
