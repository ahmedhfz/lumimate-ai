// Teşhis: sahte dolu hafta verisiyle ≥768'de hafta görünümü iskelette kalıyor mu, neden (konsol, istekler)?
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../../fixtures.ts";
import { MEASURE_DIR, openPage, shoot, VIEWPORTS } from "./helpers.ts";
import { installFakeReads, istanbulToday } from "./fake-data.ts";

const CASES = [
  { vp: VIEWPORTS.d1280, label: "hafta-dolu", opts: { fillWeek: true, weights: true } },
  { vp: VIEWPORTS.d1280, label: "hafta-yalniz-kalori", opts: { fillWeek: true } },
  { vp: VIEWPORTS.d1280, label: "hafta-yalniz-kilo", opts: { weights: true } },
  { vp: VIEWPORTS.m393, label: "hafta-dolu", opts: { fillWeek: true, weights: true } },
];

for (const c of CASES) {
  test(`hafta teşhis ${c.label} ${c.vp.name}`, async ({ browser }) => {
    const { context, page } = await openPage(browser, c.vp, "acik", "hafta-teshis");
    const consoleLines: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") consoleLines.push(`${m.type()}: ${m.text().slice(0, 300)}`);
    });
    page.on("pageerror", (e) => consoleLines.push(`pageerror: ${e.message.slice(0, 300)}`));
    const requests: string[] = [];
    page.on("requestfinished", async (r) => {
      if (/rest\/v1/.test(r.url())) requests.push(`${r.method()} ${r.url().split("/rest/v1/")[1].slice(0, 160)} ${(await r.response())?.status()}`);
    });
    page.on("requestfailed", (r) => requests.push(`FAILED ${r.url().slice(0, 160)} ${r.failure()?.errorText}`));
    await installFakeReads(page, { ...c.opts, filledDays: { [istanbulToday()]: "dolu" } });
    await page.goto("/dashboard/nutrition?view=week", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(9000);
    await shoot(page, `teshis-${c.label}`, c.vp, "acik");
    const state = await page.evaluate(() => ({
      text: (document.querySelector("main")?.textContent || "").replace(/\s+/g, " ").slice(0, 400),
      busy: Array.from(document.querySelectorAll('[role="status"], [aria-busy="true"]')).map((el) => el.getAttribute("aria-label") || el.textContent?.slice(0, 60)),
    }));
    writeFileSync(join(MEASURE_DIR, `_teshis__${c.label}__${c.vp.name}.json`), JSON.stringify({ state, consoleLines, requests }, null, 2));
    await context.close();
  });
}
