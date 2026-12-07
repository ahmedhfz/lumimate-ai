// Ek durumlar: hedef aşımı, geçmiş gün, hedef yok, yükleniyor, hata, arama, cümle, barkod no, düşünüyor, ayrıştırma
// hatası, "Bunu mu demek istedin?", karışık + mükerrer taslak, tarif, kayıt toast'ı, ses, kalem düzenleme.
// Dolu veri ve Lumi sonucu SAHTE (fake-data.ts); arama gerçek GET /api/nutrition/search (AI yok).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { gotoNutrition, measure, MEASURE_DIR, openPage, shoot, type Theme, type Viewport, VIEWPORTS } from "./helpers.ts";
import { installFakeParse, installFakeReads, istanbulToday, PARSE_DUPLICATE, PARSE_MAIN, PARSE_MIXED } from "./fake-data.ts";
import { closeTopSheet, markTopDialog, openParsedDraft, shootPage, shootSheet, step } from "./shared.ts";

type Ctx = { page: Page; vp: Viewport; theme: Theme; today: string; errors: string[] };
type Surface = [string, (ctx: Ctx) => Promise<void>];

const typeInBox = async (page: Page, text: string) => {
  await page.getByRole("button", { name: "Yazarak ekle" }).click();
  const box = page.getByRole("dialog", { name: "Öğün ekle" }).locator("textarea");
  await box.waitFor({ state: "visible" });
  await box.fill(text);
};

const SURFACES: Record<string, Surface> = {
  fazla: ["gun-fazla", async ({ page, vp, theme, today }) => {
    await installFakeReads(page, { filledDays: { [today]: "fazla" }, fillWeek: true });
    await gotoNutrition(page);
    await shootPage(page, "gun-fazla", vp, theme);
  }],
  gecmis: ["gecmis-gun", async ({ page, vp, theme }) => {
    await installFakeReads(page, { filledDays: { [istanbulToday(-1)]: "dolu" }, fillWeek: true });
    await gotoNutrition(page);
    await page.getByRole("button", { name: "Önceki gün" }).click();
    await page.waitForTimeout(1800);
    await shootPage(page, "gecmis-gun", vp, theme);
  }],
  hedefYok: ["hedef-yok", async ({ page, vp, theme }) => {
    await installFakeReads(page, { noProfile: true });
    await gotoNutrition(page);
    await shootPage(page, "hedef-yok", vp, theme);
    const setup = page.getByRole("button", { name: "Hedeflerini kuralım" });
    if (await setup.isVisible()) {
      await setup.click();
      await page.waitForTimeout(1500);
      await shoot(page, "tanitim-beslenme", vp, theme);
      await measure(page, `tanitim-beslenme__${vp.name}__${theme}`);
    }
  }],
  yukleniyor: ["yukleniyor", async ({ page, vp, theme }) => {
    await installFakeReads(page, { dayDelayMs: 7000 });
    await page.goto("/dashboard/nutrition", { waitUntil: "domcontentloaded" });
    await page.locator('[aria-label="Beslenme verileri yükleniyor"]').waitFor({ timeout: 15_000 });
    await page.waitForTimeout(800);
    await shoot(page, "yukleniyor", vp, theme);
  }],
  hata: ["hata", async ({ page, vp, theme }) => {
    await installFakeReads(page, { dayError: true });
    await page.goto("/dashboard/nutrition", { waitUntil: "domcontentloaded" });
    await page.getByText("Beslenme verileri alınamadı.").first().waitFor({ timeout: 20_000 });
    await page.waitForTimeout(800);
    await shootPage(page, "hata", vp, theme);
  }],
  arama: ["ogun-ekle-arama", async ({ page, vp, theme }) => {
    await gotoNutrition(page);
    await typeInBox(page, "yumurta");
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    await shootSheet(page, "ogun-ekle-arama", vp, theme);
    await closeTopSheet(page);
  }],
  cumle: ["ogun-ekle-cumle", async ({ page, vp, theme }) => {
    await gotoNutrition(page);
    await typeInBox(page, "öğlen 2 lahmacun, 1 ayran ve yarım porsiyon künefe");
    await page.waitForTimeout(800);
    await shootSheet(page, "ogun-ekle-cumle", vp, theme);
    await closeTopSheet(page);
  }],
  barkodNo: ["ogun-ekle-barkod-no", async ({ page, vp, theme }) => {
    await gotoNutrition(page);
    await typeInBox(page, "8690504012345");
    await page.waitForTimeout(800);
    await shootSheet(page, "ogun-ekle-barkod-no", vp, theme);
    await closeTopSheet(page);
  }],
  dusunuyor: ["ogun-ekle-dusunuyor", async ({ page, vp, theme }) => {
    await installFakeParse(page, [PARSE_MAIN], 9000);
    await gotoNutrition(page);
    await typeInBox(page, "sabah menemen, 3 haşlanmış yumurta, kaşarlı sucuklu tost");
    await page.getByRole("button", { name: "Lumi ile ayrıştır" }).click();
    await page.waitForTimeout(2200);
    await shootSheet(page, "ogun-ekle-dusunuyor", vp, theme);
    await closeTopSheet(page);
  }],
  parseHata: ["ogun-ekle-hata", async ({ page, vp, theme }) => {
    // Sahte cevap yok: kalkan /api/nutrition/parse'ı 503 ile yutar (gerçek modele gitmez); hata düzeni görünür.
    await gotoNutrition(page);
    await typeInBox(page, "sabah menemen ve 2 çay");
    await page.getByRole("button", { name: "Lumi ile ayrıştır" }).click();
    await page.waitForTimeout(2500);
    await shootSheet(page, "ogun-ekle-hata", vp, theme);
    await closeTopSheet(page);
  }],
  alternatif: ["alternatif", async ({ page, vp, theme }) => {
    await installFakeParse(page, [PARSE_MAIN]);
    await gotoNutrition(page);
    await openParsedDraft(page);
    await page.getByRole("button", { name: "Haşlanmış yumurta. Başka bir eşleşme seç" }).click();
    await page.waitForTimeout(900);
    await shootSheet(page, "alternatif", vp, theme);
    await closeTopSheet(page);
    await closeTopSheet(page);
  }],
  karisik: ["karisik-mukerrer", async ({ page, vp, theme }) => {
    await installFakeParse(page, [PARSE_MIXED, PARSE_DUPLICATE]);
    await gotoNutrition(page);
    await openParsedDraft(page, "sabah simit, öğlen mercimek çorbası ve tavuk döner dürüm");
    const box = page.getByRole("dialog", { name: "Öğün ekle" }).locator("textarea");
    await box.fill("öğlen bir kase mercimek çorbası daha");
    await page.getByRole("button", { name: "Lumi ile ayrıştır" }).click();
    await page.getByText(/^4 kalem$/).first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(900);
    await shootSheet(page, "karisik-mukerrer", vp, theme);
    await closeTopSheet(page);
  }],
  tarif: ["tarif-yeni", async ({ page, vp, theme }) => {
    await gotoNutrition(page);
    await page.getByRole("button", { name: "Yazarak ekle" }).click();
    await page.getByRole("dialog", { name: "Öğün ekle" }).waitFor();
    await page.getByRole("button", { name: /Ev yemeği tarifi oluştur/ }).click();
    await page.waitForTimeout(1000);
    await shootSheet(page, "tarif-yeni", vp, theme);
    await closeTopSheet(page);
  }],
  tarifDuzenle: ["tarif-duzenle", async ({ page, vp, theme, today }) => {
    await installFakeReads(page, { filledDays: { [today]: "dolu" }, library: true });
    await gotoNutrition(page);
    await page.getByRole("button", { name: "Kayıtlı öğün, tarif ya da üründen ekle" }).click();
    await page.getByRole("dialog", { name: "Öğün ekle" }).waitFor();
    await page.waitForTimeout(1500);
    // Tariflerin başlığındaki "Düzenle" (ikinci Düzenle), sonra ilk tarif.
    const dialog = page.getByRole("dialog", { name: "Öğün ekle" });
    await dialog.getByRole("button", { name: "Düzenle" }).nth(1).click();
    await page.waitForTimeout(600);
    await markTopDialog(page);
    await shoot(page, "kayitli-duzenle-kipi", vp, theme);
    await dialog.getByRole("button", { name: /Annemin mercimek çorbası/ }).first().click();
    await page.waitForTimeout(1500);
    await shootSheet(page, "tarif-duzenle", vp, theme);
    await closeTopSheet(page);
  }],
  dock: ["dock-olcum", async ({ page, vp, theme }) => {
    // Taslak çubuğu (sticky) ile panelin alt kenarı arası: kaydırma en üstteyken altından içerik görünüyor mu?
    await installFakeParse(page, [PARSE_MAIN]);
    await gotoNutrition(page);
    await openParsedDraft(page);
    await markTopDialog(page);
    const read = () =>
      page.evaluate(() => {
        const sheet = document.querySelector("[data-audit-root]") as HTMLElement;
        const dock = sheet.querySelector('[class*="draftDock"]') as HTMLElement | null;
        const s = sheet.getBoundingClientRect();
        const d = dock?.getBoundingClientRect();
        // Çubuğun altında kalan şeritte görünen metin düğümleri.
        const below: string[] = [];
        if (d) {
          const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const t = (n.textContent || "").trim();
            if (!t || !n.parentElement || dock!.contains(n.parentElement)) continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            for (const r of Array.from(range.getClientRects())) {
              if (r.bottom > d.bottom + 1 && r.top < s.bottom) below.push(t.slice(0, 40));
            }
          }
        }
        return {
          scrollTop: sheet.scrollTop,
          sheetBottom: Math.round(s.bottom),
          dockTop: d ? Math.round(d.top) : null,
          dockBottom: d ? Math.round(d.bottom) : null,
          gapUnderDock: d ? Math.round(s.bottom - d.bottom) : null,
          textBelowDock: [...new Set(below)].slice(0, 6),
        };
      });
    const atTop = await read();
    await page.evaluate(() => {
      const sheet = document.querySelector("[data-audit-root]") as HTMLElement;
      sheet.scrollTop = sheet.scrollHeight;
    });
    await page.waitForTimeout(400);
    const atBottom = await read();
    writeFileSync(join(MEASURE_DIR, `dock-olcum__${vp.name}__${theme}.json`), JSON.stringify({ atTop, atBottom }, null, 2));
    await page.evaluate(() => {
      (document.querySelector("[data-audit-root]") as HTMLElement).scrollTop = 0;
    });
    await page.waitForTimeout(300);
    const box = await page.evaluate(() => {
      const r = (document.querySelector("[data-audit-root]") as HTMLElement).getBoundingClientRect();
      return { x: r.left, y: Math.max(0, r.bottom - 160), width: r.width, height: Math.min(160, r.height) };
    });
    await page.screenshot({ path: join(MEASURE_DIR, "..", `dock-yakin__${vp.name}__${theme}.png`), clip: box, scale: "device", animations: "disabled" });
  }],
  toast: ["kayit-toast", async ({ page, vp, theme }) => {
    await installFakeParse(page, [PARSE_MAIN]);
    await gotoNutrition(page);
    await openParsedDraft(page);
    // Kayıt RPC'si (add_meal_entries) kalkanda yutulur; yalnız sonuç bildirimi görünür.
    await page.getByRole("button", { name: /Kahvaltıya ekle ·/ }).click();
    await page.waitForTimeout(1300);
    await shoot(page, "kayit-toast", vp, theme);
    await measure(page, `kayit-toast__${vp.name}__${theme}`);
  }],
  ses: ["ses", async ({ page, vp, theme }) => {
    await gotoNutrition(page);
    const voice = page.getByRole("button", { name: "Söyle: sesle ekle" });
    await voice.click();
    await page.waitForTimeout(2500);
    await shootSheet(page, "ses", vp, theme);
    await closeTopSheet(page);
  }],
  kalemDuzenle: ["kalem-duzenle", async ({ page, vp, theme, today }) => {
    await installFakeReads(page, { filledDays: { [today]: "dolu" }, fillWeek: true });
    await gotoNutrition(page);
    await page.locator('section[aria-label="Öğünler"] button[aria-label^="Öğle"]').first().click();
    await page.getByRole("dialog").first().waitFor();
    await page.waitForTimeout(600);
    await page.getByRole("dialog").first().getByRole("button", { name: /düzenle$/ }).first().click();
    await page.waitForTimeout(1000);
    await shootSheet(page, "kalem-duzenle", vp, theme);
    await closeTopSheet(page);
  }],
};

const RUNS: [Viewport, Theme, string[]][] = [
  [VIEWPORTS.m393, "acik", Object.keys(SURFACES)],
  [VIEWPORTS.m360, "acik", ["fazla", "hedefYok", "arama", "karisik", "tarif", "kalemDuzenle", "alternatif", "dusunuyor", "dock"]],
  [VIEWPORTS.d1280, "acik", ["hedefYok", "hata", "arama", "alternatif", "tarif", "toast", "ses", "kalemDuzenle", "karisik", "dock"]],
  [VIEWPORTS.t768, "acik", ["arama", "tarif", "kalemDuzenle", "fazla", "dock"]],
  [VIEWPORTS.m412, "acik", ["arama", "karisik", "tarif", "dock"]],
  [VIEWPORTS.m393, "koyu", ["fazla", "hedefYok", "arama", "alternatif", "tarif", "kalemDuzenle", "ses", "karisik", "hata"]],
];

for (const [vp, theme, keys] of RUNS) {
  test(`ekstra ${vp.name} ${theme}`, async ({ browser }) => {
    test.setTimeout(1_200_000);
    const errors: string[] = [];
    const today = istanbulToday();
    for (const key of keys) {
      const [name, fn] = SURFACES[key];
      // Her yüzey kendi context'inde (sessionStorage taslağı ve rota yamaları sızmasın).
      const { context, shield, page } = await openPage(browser, vp, theme, `ekstra ${name}`);
      await step(errors, name, () => fn({ page, vp, theme, today, errors }));
      const blocked = shield.blocked.filter((b) => b.category !== "telemetry").map((b) => `${b.category} ${b.method} ${b.rpc ?? b.table ?? new URL(b.url).pathname}`);
      writeFileSync(join(MEASURE_DIR, `_ekstra__${name}__${vp.name}__${theme}.json`), JSON.stringify({ blocked }, null, 2));
      await context.close();
    }
    writeFileSync(join(MEASURE_DIR, `_ekstra__${vp.name}__${theme}.json`), JSON.stringify({ errors }, null, 2));
  });
}
