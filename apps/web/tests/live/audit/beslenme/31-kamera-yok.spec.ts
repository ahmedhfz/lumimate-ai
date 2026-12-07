// Kamera yok / izin yok: sahte cihaz bayrağı olmadan headless Chromium'da getUserMedia başarısız olur; kullanıcının
// "Kamera izni verilmedi / açılamadı" ekranı (galeriden seç, numarayı yaz) görünür.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../../fixtures.ts";
import { measure, MEASURE_DIR, openPage, shoot, type Theme, type Viewport, VIEWPORTS } from "./helpers.ts";
import { step } from "./shared.ts";

const RUNS: [Viewport, Theme][] = [
  [VIEWPORTS.m393, "acik"],
  [VIEWPORTS.m360, "acik"],
  [VIEWPORTS.d1280, "acik"],
];

for (const [vp, theme] of RUNS) {
  test(`kamera yok ${vp.name} ${theme}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const errors: string[] = [];
    const { context, page } = await openPage(browser, vp, theme, "kamera-yok");
    // Headless'ta cihazsız getUserMedia izin isteminde asılı kalır ("Kamera açılıyor…"); kullanıcının izni reddettiği
    // durum tarayıcı tarafında taklit edilir (yalnız istemci, ağ isteği yok).
    if (process.env.KAMERA_RED === "1") {
      await context.addInitScript(() => {
        const deny = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
        if (navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: deny, configurable: true });
      });
    }
    await step(errors, "kamera-yok-foto", async () => {
      await page.goto("/dashboard/nutrition?add=meal&method=camera", { waitUntil: "domcontentloaded" });
      await page.getByRole("dialog", { name: "Öğün kamerası" }).waitFor({ timeout: 30_000 });
      await page.waitForTimeout(3500);
      const tag = process.env.KAMERA_RED === "1" ? "kamera-red" : "kamera-yok";
      await shoot(page, `${tag}-foto`, vp, theme);
      await measure(page, `${tag}-foto__${vp.name}__${theme}`, '[aria-label="Öğün kamerası"]');
    });
    await step(errors, "kamera-yok-barkod", async () => {
      await page.getByRole("tab", { name: "Barkod" }).click({ timeout: 5000 }).catch(async () => {
        // Kamera kapalıyken sekmeler görünmeyebilir: barkod kipine "Numarayı yaz" katmanından gidilemez; ekran olduğu gibi.
      });
      await page.waitForTimeout(1200);
      await shoot(page, process.env.KAMERA_RED === "1" ? "kamera-red-barkod" : "kamera-yok-barkod", vp, theme);
    });
    writeFileSync(join(MEASURE_DIR, `_kamera-yok__${vp.name}__${theme}.json`), JSON.stringify({ errors }, null, 2));
    await context.close();
  });
}
