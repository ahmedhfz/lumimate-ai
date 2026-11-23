// Matriste ≥768 hafta görüntüleri içerik oturmadan alınmıştı: daha uzun bekleyip yeniden çekilir (sahte dolu hafta).
import { test } from "../../fixtures.ts";
import { openPage, type Theme, type Viewport, VIEWPORTS } from "./helpers.ts";
import { installFakeReads, istanbulToday } from "./fake-data.ts";
import { shootPage } from "./shared.ts";

const RUNS: [Viewport, Theme][] = [
  [VIEWPORTS.t768, "acik"],
  [VIEWPORTS.d1280, "acik"],
  [VIEWPORTS.d1280, "koyu"],
];

for (const [vp, theme] of RUNS) {
  test(`hafta yeniden ${vp.name} ${theme}`, async ({ browser }) => {
    const { context, page } = await openPage(browser, vp, theme, "hafta-yeniden");
    await installFakeReads(page, { filledDays: { [istanbulToday()]: "dolu" }, fillWeek: true, weights: true });
    await page.goto("/dashboard/nutrition?view=week", { waitUntil: "domcontentloaded" });
    await page.getByText("Günlük ortalama · bugün hariç").first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(2500);
    await shootPage(page, "hafta", vp, theme);
    await context.close();
  });
}
