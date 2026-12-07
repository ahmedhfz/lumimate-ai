// Keşif: Beslenme sayfasının canlı verideki durumu (profil, bugünkü öğünler, tanıtım katmanı) ve DOM özeti.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../../fixtures.ts";
import { dismissIntroIfAny, gotoNutrition, measure, MEASURE_DIR, openPage, shoot, VIEWPORTS } from "./helpers.ts";

test("keşif 393 açık", async ({ browser }) => {
  const vp = VIEWPORTS.m393;
  const { context, shield, page } = await openPage(browser, vp, "acik", "kesif");
  await gotoNutrition(page);
  const intro = await dismissIntroIfAny(page, vp, "acik");
  await shoot(page, "kesif-ilk", vp, "acik");
  await shoot(page, "kesif-ilk", vp, "acik", { full: true });
  const snapshot = await page.locator("body").ariaSnapshot();
  const info = await page.evaluate(() => {
    const doc = document.scrollingElement!;
    const scrollers = Array.from(document.querySelectorAll("*"))
      .filter((el) => {
        const s = getComputedStyle(el);
        return (s.overflowY === "auto" || s.overflowY === "scroll") && el.scrollHeight > el.clientHeight + 1;
      })
      .map((el) => ({ tag: el.tagName, cls: String((el as HTMLElement).className).slice(0, 80), sh: el.scrollHeight, ch: el.clientHeight }));
    return { url: location.href, docSh: doc.scrollHeight, docCh: doc.clientHeight, scrollers, appearance: document.documentElement.dataset.appearance };
  });
  await measure(page, "kesif-393-acik");
  writeFileSync(join(MEASURE_DIR, "kesif-snapshot.yml"), `${JSON.stringify({ intro, info }, null, 2)}\n\n${snapshot}`);
  writeFileSync(join(MEASURE_DIR, "kesif-shield.json"), JSON.stringify(shield.blocked, null, 2));
  await context.close();
});
