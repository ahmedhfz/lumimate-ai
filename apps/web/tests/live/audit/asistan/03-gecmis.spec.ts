// Asistan: sohbet geçmişi paneli ve web "Sohbetler" kartı, SAHTE uzun sohbet listesiyle (12 sohbet, 7 tarih grubu,
// uzun adlar). Arama, eşleşmeyen arama, etkin satırda yeniden adlandırma alanı ve silme onayı yalnız arayüz olarak açılır
// ("Adı kaydet" / "Sil"e basılmaz).

import { test } from "../../fixtures.ts";
import { FAKE_THREAD_ID, fakeHistory } from "./fake-data.ts";
import { VIEWPORTS, capture, gotoAssistant, openAssistant, shotName, type Theme, type Viewport } from "./helpers.ts";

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
  test(`geçmiş paneli ${vp.name} ${theme}`, async ({ browser }) => {
    const { context, page } = await openAssistant(
      browser,
      vp,
      theme,
      { history: fakeHistory(FAKE_THREAD_ID) },
      `asistan-gecmis-${vp.name}-${theme}`,
    );
    const desktop = vp.width >= 1024;
    const sheet = page.locator('.lm-sheet[data-state="open"]');
    try {
      await gotoAssistant(page);
      if (desktop) {
        // Web kenar kartı: uzun liste + "Senden öğrenilenler".
        await capture(page, shotName("sohbetler-karti", vp, theme));
        const active = page.locator('[data-chat-thread-id][data-active="true"]');
        await page.getByRole("button", { name: /sohbetini yeniden adlandır/ }).first().click();
        await page.waitForTimeout(300);
        await capture(page, shotName("sohbetler-karti-yeniden-adlandir", vp, theme));
        await page.keyboard.press("Escape");
        await page.waitForTimeout(200);
        await page.getByRole("button", { name: /sohbetini sil/ }).first().click();
        await page.waitForTimeout(300);
        await capture(page, shotName("sohbetler-karti-sil-onayi", vp, theme));
        await page.getByRole("button", { name: "Vazgeç" }).first().click();
        void active;
        await page.getByRole("button", { name: "Tüm sohbet geçmişi" }).click();
      } else {
        await page.getByRole("button", { name: "Sohbet geçmişini aç" }).click();
      }
      await sheet.waitFor();
      await page.waitForTimeout(700);
      await capture(page, shotName("gecmis-panel", vp, theme));

      // Panelin içi kayıyor mu: en alta in.
      await sheet.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await page.waitForTimeout(300);
      await capture(page, shotName("gecmis-panel", vp, theme, "alt"));
      await sheet.evaluate((el) => {
        el.scrollTop = 0;
      });

      // Etkin satırda yeniden adlandırma ve silme onayı (panel içi).
      await sheet.getByRole("button", { name: /sohbetini yeniden adlandır/ }).click();
      await page.waitForTimeout(300);
      await capture(page, shotName("gecmis-panel-yeniden-adlandir", vp, theme));
      await sheet.getByRole("button", { name: "Vazgeç" }).click();
      await page.waitForTimeout(200);
      await sheet.getByRole("button", { name: /sohbetini sil/ }).click();
      await page.waitForTimeout(300);
      await capture(page, shotName("gecmis-panel-sil-onayi", vp, theme));
      await sheet.getByRole("button", { name: "Vazgeç" }).click();

      // Arama ve eşleşmeyen arama.
      await sheet.getByRole("searchbox", { name: "Sohbetlerde ara" }).fill("plan");
      await page.waitForTimeout(300);
      await capture(page, shotName("gecmis-panel-arama", vp, theme));
      await sheet.getByRole("searchbox", { name: "Sohbetlerde ara" }).fill("zzzz");
      await page.waitForTimeout(300);
      await capture(page, shotName("gecmis-panel-arama-yok", vp, theme));
      await sheet.getByRole("searchbox", { name: "Sohbetlerde ara" }).fill("");

      // Tarih grubu kapalı.
      await sheet.locator("[data-chat-history-date-group] > button").first().click();
      await page.waitForTimeout(300);
      await capture(page, shotName("gecmis-panel-grup-kapali", vp, theme));
    } finally {
      await context.close();
    }
  });
}
