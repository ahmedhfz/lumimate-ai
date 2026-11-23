// Beslenme matrisi: her genişlik/tema için ana yüzeyler. Dolu gün, hafta, kayıtlılar ve Lumi sonucu SAHTE okuma/model
// cevabıyla üretilir (fake-data.ts); boş gün, hedefler, kilo ve boş öğün ekleme gerçek veridir.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../../fixtures.ts";
import { dismissIntroIfAny, gotoNutrition, MEASURE_DIR, openPage, type Theme, type Viewport, VIEWPORTS } from "./helpers.ts";
import { installFakeParse, installFakeReads, istanbulToday, PARSE_MAIN } from "./fake-data.ts";
import { closeTopSheet, openParsedDraft, shootPage, shootSheet, step } from "./shared.ts";

const COMBOS: [Viewport, Theme][] = [
  [VIEWPORTS.m393, "acik"],
  [VIEWPORTS.m360, "acik"],
  [VIEWPORTS.m412, "acik"],
  [VIEWPORTS.t768, "acik"],
  [VIEWPORTS.d1280, "acik"],
  [VIEWPORTS.m393, "koyu"],
  [VIEWPORTS.d1280, "koyu"],
];

for (const [vp, theme] of COMBOS) {
  test(`matris ${vp.name} ${theme}`, async ({ browser }) => {
    test.setTimeout(900_000);
    const errors: string[] = [];
    const { context, shield, page } = await openPage(browser, vp, theme, "matris");
    const today = istanbulToday();
    const reset = async () => {
      await page.unrouteAll({ behavior: "ignoreErrors" });
    };

    await step(errors, "gun-bos", async () => {
      await reset();
      await gotoNutrition(page);
      await dismissIntroIfAny(page, vp, theme);
      await shootPage(page, "gun-bos", vp, theme);
    });

    await step(errors, "hedefler", async () => {
      await page.getByRole("button", { name: /^Hedefleri düzenle: Hedef/ }).click();
      await page.getByRole("dialog").first().waitFor();
      await shootSheet(page, "hedefler", vp, theme);
      await closeTopSheet(page);
    });

    await step(errors, "kilo", async () => {
      await page.getByRole("button", { name: "Kilo ekle" }).click();
      await page.getByRole("dialog").first().waitFor();
      await shootSheet(page, "kilo", vp, theme);
      await closeTopSheet(page);
    });

    await step(errors, "ogun-ekle-bos", async () => {
      await page.getByRole("button", { name: "Yazarak ekle" }).click();
      await page.getByRole("dialog", { name: "Öğün ekle" }).waitFor();
      await page.waitForTimeout(1200);
      await shootSheet(page, "ogun-ekle-bos", vp, theme);
      await closeTopSheet(page);
    });

    await step(errors, "gun-dolu", async () => {
      await reset();
      await installFakeReads(page, { filledDays: { [today]: "dolu" }, fillWeek: true });
      await gotoNutrition(page);
      await shootPage(page, "gun-dolu", vp, theme);
    });

    await step(errors, "ogun-detay", async () => {
      await page.locator('section[aria-label="Öğünler"] button[aria-label*="Ayrıntıları aç"]').first().click();
      await page.getByRole("dialog").first().waitFor();
      await shootSheet(page, "ogun-detay", vp, theme);
      await closeTopSheet(page);
    });

    await step(errors, "ogun-detay-ogle", async () => {
      // Uzun adlı kalem öğle öğününde.
      await page.locator('section[aria-label="Öğünler"] button[aria-label^="Öğle"]').first().click();
      await page.getByRole("dialog").first().waitFor();
      await shootSheet(page, "ogun-detay-ogle", vp, theme);
      await closeTopSheet(page);
    });

    await step(errors, "ogun-ekle-kayitli", async () => {
      await reset();
      await installFakeReads(page, { filledDays: { [today]: "dolu" }, fillWeek: true, library: true });
      await gotoNutrition(page);
      await page.getByRole("button", { name: "Kayıtlı öğün, tarif ya da üründen ekle" }).click();
      await page.getByRole("dialog", { name: "Öğün ekle" }).waitFor();
      await page.waitForTimeout(1500);
      await shootSheet(page, "ogun-ekle-kayitli", vp, theme);
      await closeTopSheet(page);
    });

    await step(errors, "ogun-ekle-sonuc", async () => {
      await reset();
      await installFakeReads(page, { filledDays: { [today]: "dolu" }, fillWeek: true });
      await installFakeParse(page, [PARSE_MAIN]);
      await gotoNutrition(page);
      await openParsedDraft(page);
      await shootSheet(page, "ogun-ekle-sonuc", vp, theme);
      await closeTopSheet(page);
      // Panel kapanınca taslak hapı ana ekranda.
      await shootPage(page, "taslak-hapi", vp, theme);
      // Taslak sessionStorage'da kalır; sonraki adımlar etkilenmesin.
      await page.evaluate(() => {
        for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
          const key = sessionStorage.key(i);
          if (key && /draft/i.test(key)) sessionStorage.removeItem(key);
        }
      });
    });

    await step(errors, "hafta", async () => {
      await reset();
      await installFakeReads(page, { filledDays: { [today]: "dolu" }, fillWeek: true, weights: true });
      await page.goto("/dashboard/nutrition?view=week", { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(1200);
      await shootPage(page, "hafta", vp, theme);
    });

    await step(errors, "hafta-bos", async () => {
      await reset();
      await page.goto("/dashboard/nutrition?view=week", { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(1200);
      await shootPage(page, "hafta-bos", vp, theme);
    });

    writeFileSync(
      join(MEASURE_DIR, `_matris__${vp.name}__${theme}.json`),
      JSON.stringify({ errors, blocked: shield.blocked.map((b) => `${b.category} ${b.method} ${b.rpc ?? b.table ?? new URL(b.url).pathname}`) }, null, 2),
    );
    await context.close();
  });
}
