// Öğün kamerası: Chromium sahte kamera (test deseni) ile canlı görünüm, modlar, analiz ve sonuç. Tabak/etiket
// analizi /api/nutrition/parse'a gider: burada SAHTE cevapla doldurulur (gerçek uca asla gitmez).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { measure, MEASURE_DIR, openPage, shoot, type Theme, type Viewport, VIEWPORTS } from "./helpers.ts";
import { PARSE_PLATE } from "./fake-data.ts";
import { step } from "./shared.ts";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

const LABEL = {
  kind: "label",
  label: {
    product_name: "Eti Burçak Bisküvi (Tam Tahıllı, Şekersiz Sütlü Kakaolu Yeni Seri)",
    serving_grams: 25,
    per_100_unit: "g",
    per_100: { kcal: 472, protein_g: 8.4, carbs_g: 65.6, fat_g: 19.2 },
    per_serving: { kcal: 118, protein_g: 2.1, carbs_g: 16.4, fat_g: 4.8 },
    notes: null,
  },
};

async function fakeParse(page: Page, delayMs: number) {
  await page.route("**/api/nutrition/parse", async (route) => {
    const kind = JSON.parse(route.request().postData() || "{}").kind;
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(kind === "label" ? LABEL : PARSE_PLATE) });
  });
}

async function openCamera(page: Page) {
  await page.goto("/dashboard/nutrition?add=meal&method=camera", { waitUntil: "domcontentloaded" });
  await page.getByRole("dialog", { name: "Öğün kamerası" }).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(2500);
}

const RUNS: [Viewport, Theme, boolean][] = [
  [VIEWPORTS.m393, "acik", true],
  [VIEWPORTS.m360, "acik", true],
  [VIEWPORTS.m412, "acik", false],
  [VIEWPORTS.t768, "acik", false],
  [VIEWPORTS.d1280, "acik", true],
  [VIEWPORTS.m393, "koyu", true],
];

for (const [vp, theme, results] of RUNS) {
  test(`kamera ${vp.name} ${theme}`, async ({ browser }) => {
    test.setTimeout(600_000);
    const errors: string[] = [];
    const { context, shield, page } = await openPage(browser, vp, theme, "kamera");
    await context.grantPermissions(["camera", "microphone"]).catch(() => undefined);
    await fakeParse(page, 3500);

    await step(errors, "kamera-foto", async () => {
      await openCamera(page);
      await shoot(page, "kamera-foto", vp, theme);
      await measure(page, `kamera-foto__${vp.name}__${theme}`, '[aria-label="Öğün kamerası"]');
    });
    await step(errors, "kamera-barkod", async () => {
      await page.getByRole("tab", { name: "Barkod" }).click();
      await page.waitForTimeout(1200);
      await shoot(page, "kamera-barkod", vp, theme);
      await measure(page, `kamera-barkod__${vp.name}__${theme}`, '[aria-label="Öğün kamerası"]');
    });
    await step(errors, "kamera-etiket", async () => {
      await page.getByRole("tab", { name: "Etiket" }).click();
      await page.waitForTimeout(1200);
      await shoot(page, "kamera-etiket", vp, theme);
    });
    if (results) {
      await step(errors, "kamera-sonuc", async () => {
        await page.getByRole("tab", { name: "Fotoğraf" }).click();
        await page.waitForTimeout(1200);
        await page.getByRole("button", { name: "Tabağın fotoğrafını çek" }).click();
        await page.waitForTimeout(1500);
        await shoot(page, "kamera-analiz", vp, theme);
        await page.getByRole("region", { name: "Kamera sonucu" }).or(page.locator('[aria-label="Kamera sonucu"]')).first().waitFor({ timeout: 20_000 });
        await page.waitForTimeout(1200);
        await shoot(page, "kamera-sonuc", vp, theme);
        await measure(page, `kamera-sonuc__${vp.name}__${theme}`, '[aria-label="Kamera sonucu"]');
        const scrolls = await page.evaluate(() => {
          const el = document.querySelector('[aria-label="Kamera sonucu"]') as HTMLElement | null;
          if (!el) return null;
          const info = { sh: el.scrollHeight, ch: el.clientHeight, top: Math.round(el.getBoundingClientRect().top), bottom: Math.round(el.getBoundingClientRect().bottom) };
          el.scrollTop = el.scrollHeight;
          return info;
        });
        writeFileSync(join(MEASURE_DIR, `kamera-sonuc__${vp.name}__${theme}__panel.json`), JSON.stringify(scrolls, null, 2));
        if (scrolls && scrolls.sh > scrolls.ch + 20) {
          await page.waitForTimeout(500);
          await shoot(page, "kamera-sonuc", vp, theme, { suffix: "__alt" });
        }
      });
      await step(errors, "kamera-etiket-sonuc", async () => {
        await openCamera(page);
        await page.getByRole("tab", { name: "Etiket" }).click();
        await page.waitForTimeout(1200);
        await page.getByRole("button", { name: "Etiketin fotoğrafını çek" }).click();
        await page.locator('[aria-label="Kamera sonucu"]').first().waitFor({ timeout: 20_000 });
        await page.waitForTimeout(1200);
        await shoot(page, "kamera-etiket-sonuc", vp, theme);
        await measure(page, `kamera-etiket-sonuc__${vp.name}__${theme}`, '[aria-label="Kamera sonucu"]');
      });
    }
    const blocked = shield.blocked.filter((b) => b.category !== "telemetry").map((b) => `${b.category} ${b.method} ${b.rpc ?? b.table ?? new URL(b.url).pathname}`);
    writeFileSync(join(MEASURE_DIR, `_kamera__${vp.name}__${theme}.json`), JSON.stringify({ errors, blocked }, null, 2));
    await context.close();
  });
}
