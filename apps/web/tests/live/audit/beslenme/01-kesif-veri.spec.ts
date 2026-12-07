// Keşif 2: okuma cevaplarının biçimi (gün, hafta, son öğünler, kayıtlılar) ve öğün ekleme panelinin gerçek veriyle hali.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../../fixtures.ts";
import { gotoNutrition, openPage, shoot, VIEWPORTS } from "./helpers.ts";

const DUMP = process.env.BESLENME_DUMP_DIR || join(process.cwd(), "..", "..", "test-results", "live-beslenme", "dump");

test("keşif veri 393", async ({ browser }) => {
  const vp = VIEWPORTS.m393;
  const { context, page } = await openPage(browser, vp, "acik", "kesif-veri");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(DUMP, { recursive: true });
  let n = 0;
  page.on("response", async (response) => {
    const url = response.url();
    if (!/\/rest\/v1\//.test(url) || response.request().method() !== "GET" && !/\/rpc\/get_/.test(url)) return;
    try {
      const body = await response.text();
      n += 1;
      const name = url.split("/rest/v1/")[1].split("?")[0].replace(/\//g, "_");
      writeFileSync(join(DUMP, `${String(n).padStart(2, "0")}-${name}.json`), `${url}\n${response.request().postData() ?? ""}\n${body.slice(0, 20000)}`);
    } catch {
      // yok say
    }
  });
  await gotoNutrition(page);
  await page.getByRole("button", { name: "Yazarak ekle" }).click();
  await page.waitForTimeout(2500);
  await shoot(page, "kesif-ogun-ekle", vp, "acik");
  await page.getByRole("button", { name: "Kapat" }).last().click();
  await page.waitForTimeout(800);
  // Önceki günlere bak (30 güne kadar): öğün kaydı olan gün var mı?
  const prev = page.getByRole("button", { name: "Önceki gün" });
  const found: string[] = [];
  for (let i = 0; i < 30; i += 1) {
    if (!(await prev.isEnabled())) break;
    await prev.click();
    await page.waitForTimeout(700);
    const rows = await page.locator('section[aria-label="Öğünler"] button[aria-label*="Ayrıntıları aç"]').count();
    if (rows > 0) found.push(`${i + 1} gün önce: ${rows} öğün`);
  }
  writeFileSync(join(DUMP, "gecmis-gunler.txt"), found.join("\n") || "yok");
  await context.close();
});
