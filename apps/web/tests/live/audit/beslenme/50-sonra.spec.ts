// Beslenme UI düzeltmelerinin "sonra" doğrulaması: denetimdeki yüzeyler aynı sahte okuma/model cevaplarıyla yeniden
// çekilir, düzeltilen ölçüler tarayıcıda okunur. Görüntü ve ölçümler: .claude/arastirma/ui-denetim/sonra/beslenme/.
// Model ucu asla gerçek değildir (/api/nutrition/parse daima route.fulfill; kalkan geri kalan /api/nutrition/**'ı yutar).
//
// Seçim: SONRA_KEYS=sonuc,kayitli (yüzeyler), SONRA_VPS=393a,360a (genişlik + a/k tema). Boşsa RUNS'taki her şey.
import { test } from "../../fixtures.ts";
import { dismissIntroIfAny, gotoNutrition, openPage, type Theme, type Viewport, VIEWPORTS } from "./helpers.ts";
import { installFakeParse, installFakeReads, istanbulToday, PARSE_DUPLICATE, PARSE_MAIN, PARSE_MIXED } from "./fake-data.ts";
import { closeTopSheet, markTopDialog, openParsedDraft, step } from "./shared.ts";
import { type Ctx, dockCloseUp, file, probe, save, scrollRoot, shot } from "./sonra-kit.ts";

const SURFACES: Record<string, (ctx: Ctx) => Promise<unknown>> = {
  // N-01, N-02, N-04, N-07, N-08: Lumi sonucu taslak listesi.
  sonuc: async ({ page, vp, theme, today }) => {
    await installFakeReads(page, { filledDays: { [today]: "dolu" }, fillWeek: true });
    await installFakeParse(page, [PARSE_MAIN]);
    await gotoNutrition(page);
    await dismissIntroIfAny(page, vp, theme);
    await openParsedDraft(page);
    await page.waitForTimeout(700);
    await shot(page, "ogun-ekle-sonuc", vp, theme);
    await dockCloseUp(page, "ogun-ekle-sonuc", vp, theme);
    const top = await probe(page);
    await scrollRoot(page, null, "bottom");
    await shot(page, "ogun-ekle-sonuc", vp, theme, "__alt");
    const bottom = await probe(page);
    return { top, bottom: { root: (bottom as { root?: unknown }).root, dock: (bottom as { dock?: unknown }).dock } };
  },
  // N-01 karışık öğün + mükerrer (satırda öğün adı, uyarı satırı).
  karisik: async ({ page, vp, theme }) => {
    await installFakeParse(page, [PARSE_MIXED, PARSE_DUPLICATE]);
    await gotoNutrition(page);
    await dismissIntroIfAny(page, vp, theme);
    await openParsedDraft(page, "sabah simit, öğlen mercimek çorbası ve tavuk döner dürüm");
    const box = page.getByRole("dialog", { name: "Öğün ekle" }).locator("textarea");
    await box.fill("öğlen bir kase mercimek çorbası daha");
    await page.getByRole("button", { name: "Lumi ile ayrıştır" }).click();
    await page.getByText(/^4 kalem$/).first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(900);
    await shot(page, "karisik-mukerrer", vp, theme);
    const top = await probe(page);
    await scrollRoot(page, null, "bottom");
    await shot(page, "karisik-mukerrer", vp, theme, "__alt");
    return top;
  },
  // N-04 boş kutu.
  bos: async ({ page, vp, theme }) => {
    await gotoNutrition(page);
    await dismissIntroIfAny(page, vp, theme);
    await page.getByRole("button", { name: "Yazarak ekle" }).click();
    await page.getByRole("dialog", { name: "Öğün ekle" }).waitFor();
    await page.waitForTimeout(1200);
    await page.locator("textarea").first().blur();
    await page.waitForTimeout(300);
    await shot(page, "ogun-ekle-bos", vp, theme);
    return probe(page);
  },
  // N-05 "Kayıtlı" ile açılış (taslak yok).
  kayitli: async ({ page, vp, theme, today }) => {
    await installFakeReads(page, { filledDays: { [today]: "dolu" }, fillWeek: true, library: true });
    await gotoNutrition(page);
    await dismissIntroIfAny(page, vp, theme);
    await page.getByRole("button", { name: "Kayıtlı öğün, tarif ya da üründen ekle" }).click();
    await page.getByRole("dialog", { name: "Öğün ekle" }).waitFor();
    await page.waitForTimeout(2000);
    await shot(page, "ogun-ekle-kayitli", vp, theme);
    return probe(page);
  },
  // N-05 "Kayıtlı" ile açılış, korunan taslak varken (kayıtlılar taslağın altında).
  kayitliTaslak: async ({ page, vp, theme, today }) => {
    await installFakeReads(page, { filledDays: { [today]: "dolu" }, fillWeek: true, library: true });
    await installFakeParse(page, [PARSE_MAIN]);
    await gotoNutrition(page);
    await dismissIntroIfAny(page, vp, theme);
    await openParsedDraft(page);
    await closeTopSheet(page);
    await page.getByRole("button", { name: "Kayıtlı öğün, tarif ya da üründen ekle" }).click();
    await page.getByRole("dialog", { name: "Öğün ekle" }).waitFor();
    await page.waitForTimeout(2000);
    await shot(page, "ogun-ekle-kayitli-taslak", vp, theme);
    return probe(page);
  },
  // N-03, N-09: su kartı (dolu gün, 1.750 ml).
  gun: async ({ page, vp, theme, today }) => {
    await installFakeReads(page, { filledDays: { [today]: "dolu" }, fillWeek: true });
    await gotoNutrition(page);
    await dismissIntroIfAny(page, vp, theme);
    const card = page.locator('section[aria-labelledby="nutrition-water-title"]');
    await card.scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      const el = document.querySelector('section[aria-labelledby="nutrition-water-title"]');
      el?.scrollIntoView({ block: "center" });
    });
    await page.waitForTimeout(1400);
    await shot(page, "gun-dolu-su", vp, theme);
    await card.screenshot({ path: file("su-karti", vp, theme), scale: "device", animations: "disabled" });
    return page.evaluate(() => {
      const r1 = (n: number) => Math.round(n * 10) / 10;
      const card = document.querySelector('section[aria-labelledby="nutrition-water-title"]') as HTMLElement;
      const amount = card.querySelector(".text-lm-headline") as HTMLElement;
      const add = card.querySelector('button[aria-label$="ml su ekle"]') as HTMLElement;
      const undo = card.querySelector('button[aria-label="Son eklenen suyu geri al"]') as HTMLElement;
      const glass = card.querySelector('[class*="glass"][aria-hidden="true"]') as HTMLElement;
      const weight = document.querySelector('section[aria-labelledby="nutrition-weight-title"]') as HTMLElement | null;
      const cr = card.getBoundingClientRect();
      const ar = amount.getBoundingClientRect();
      const br = add.getBoundingClientRect();
      const ur = undo.getBoundingClientRect();
      const gr = glass.getBoundingClientRect();
      const docEl = document.scrollingElement || document.documentElement;
      return {
        card: { w: r1(cr.width), h: r1(cr.height), right: r1(cr.right) },
        weightCardH: weight ? r1(weight.getBoundingClientRect().height) : null,
        amount: { text: amount.textContent, w: r1(ar.width), h: r1(ar.height), right: r1(ar.right) },
        add: { w: r1(br.width), h: r1(br.height), left: r1(br.left), right: r1(br.right), top: r1(br.top) },
        undo: { left: r1(ur.left), top: r1(ur.top) },
        glass: { left: r1(gr.left), top: r1(gr.top), bottom: r1(gr.bottom) },
        sameRow: Math.abs(br.top + br.height / 2 - (gr.top + gr.height / 2)) < 30,
        amountInsideCard: ar.right <= cr.right - 1,
        horizontalOverflow: docEl.scrollWidth > docEl.clientWidth,
      };
    });
  },
  // N-06 öğün detayı makro açıklaması (Kahvaltı, Öğle).
  detay: async ({ page, vp, theme, today }) => {
    await installFakeReads(page, { filledDays: { [today]: "dolu" }, fillWeek: true });
    await gotoNutrition(page);
    await dismissIntroIfAny(page, vp, theme);
    const out: Record<string, unknown> = {};
    for (const meal of ["Kahvaltı", "Öğle", "Akşam"]) {
      await page.locator(`section[aria-label="Öğünler"] button[aria-label^="${meal}"]`).first().click();
      await page.getByRole("dialog").first().waitFor();
      await page.waitForTimeout(900);
      if (meal === "Öğle") await shot(page, "ogun-detay-ogle", vp, theme);
      out[meal] = ((await probe(page)) as { legends?: unknown }).legends;
      await closeTopSheet(page);
    }
    return out;
  },
  // N-10 "Tarifi sil" ikonu ve yazı arası.
  tarif: async ({ page, vp, theme, today }) => {
    await installFakeReads(page, { filledDays: { [today]: "dolu" }, library: true });
    await gotoNutrition(page);
    await dismissIntroIfAny(page, vp, theme);
    await page.getByRole("button", { name: "Kayıtlı öğün, tarif ya da üründen ekle" }).click();
    const dialog = page.getByRole("dialog", { name: "Öğün ekle" });
    await dialog.waitFor();
    await page.waitForTimeout(1500);
    await dialog.getByRole("button", { name: "Düzenle" }).nth(1).click();
    await page.waitForTimeout(600);
    await dialog.getByRole("button", { name: /Annemin mercimek çorbası/ }).first().click();
    await page.waitForTimeout(1500);
    await markTopDialog(page);
    await shot(page, "tarif-duzenle", vp, theme);
    const top = await probe(page);
    await scrollRoot(page, null, "bottom");
    await shot(page, "tarif-duzenle", vp, theme, "__alt");
    const gap = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) => (b.textContent || "").trim() === "Tarifi sil");
      if (!btn) return null;
      const svg = btn.querySelector("svg") as SVGElement;
      const range = document.createRange();
      const textNode = Array.from(btn.childNodes).find((n) => n.nodeType === Node.TEXT_NODE && (n.textContent || "").trim());
      if (!textNode) return null;
      range.selectNodeContents(textNode);
      const tr = range.getBoundingClientRect();
      return { iconToText: Math.round((tr.left - svg.getBoundingClientRect().right) * 10) / 10, columnGap: getComputedStyle(btn).columnGap };
    });
    return { top, gap };
  },
  // N-11 yükleniyor iskeleti ve yüklenince kayma.
  yukleniyor: async ({ page, vp, theme }) => {
    await installFakeReads(page, { dayDelayMs: 6000 });
    await page.goto("/dashboard/nutrition", { waitUntil: "domcontentloaded" });
    await page.locator('[aria-label="Beslenme verileri yükleniyor"]').waitFor({ timeout: 15_000 });
    await page.waitForTimeout(700);
    await shot(page, "yukleniyor", vp, theme);
    const read = () =>
      page.evaluate(() => {
        const ring = (document.querySelector('[aria-label="Beslenme verileri yükleniyor"] [class*="skeletonRing"]') ??
          document.querySelector('main [class*="ring"]:not([class*="ringDisc"])')) as HTMLElement | null;
        const methods = (document.querySelector('[aria-label="Beslenme verileri yükleniyor"] [class*="methods"]') ??
          document.querySelector('main [class*="methods"]')) as HTMLElement | null;
        const header = document.querySelector('main [class*="header"]') as HTMLElement | null;
        const title = document.getElementById("nutrition-title");
        const card = (document.querySelector('[aria-label="Beslenme verileri yükleniyor"] .glass-card') ??
          document.querySelector('section[aria-label="Öğünler"]')) as HTMLElement | null;
        const top = (el: Element | null) => (el ? Math.round(el.getBoundingClientRect().top + window.scrollY) : null);
        return { headerH: header ? Math.round(header.getBoundingClientRect().height) : null, titleTop: top(title), ringTop: top(ring), methodsTop: top(methods), mealsCardTop: top(card) };
      });
    const loading = await read();
    await page.locator('[aria-label="Beslenme verileri yükleniyor"]').waitFor({ state: "detached", timeout: 20_000 });
    await dismissIntroIfAny(page, vp, theme);
    await page.waitForTimeout(1500);
    await shot(page, "yuklendi", vp, theme);
    const loaded = await read();
    return { loading, loaded };
  },
};

const RUNS: [Viewport, Theme, string[]][] = [
  [VIEWPORTS.m393, "acik", ["sonuc", "karisik", "bos", "kayitli", "kayitliTaslak", "gun", "detay", "tarif", "yukleniyor"]],
  [VIEWPORTS.m360, "acik", ["sonuc", "karisik", "bos", "kayitli", "gun", "detay", "tarif", "yukleniyor"]],
  [VIEWPORTS.m412, "acik", ["sonuc", "karisik", "bos", "kayitli", "gun"]],
  [VIEWPORTS.t768, "acik", ["sonuc", "bos", "kayitli", "gun", "tarif"]],
  [VIEWPORTS.d1280, "acik", ["sonuc", "karisik", "bos", "kayitli", "kayitliTaslak", "gun", "tarif", "yukleniyor"]],
  [VIEWPORTS.m393, "koyu", ["sonuc", "kayitli", "gun", "detay", "tarif"]],
  [VIEWPORTS.d1280, "koyu", ["sonuc", "kayitli", "gun"]],
  // Sınır genişlikleri: 1024 (kenar çubuklu web, panel diyaloğa döner, çubuk 24 px), 430 (en geniş telefon).
  [{ name: "1024", width: 1024, height: 768, mobile: false }, "acik", ["sonuc", "gun"]],
  [{ name: "430", width: 430, height: 932, mobile: true }, "acik", ["sonuc", "gun"]],
];

const KEYS = process.env.SONRA_KEYS?.split(",").filter(Boolean) ?? null;
const VPS = process.env.SONRA_VPS?.split(",").filter(Boolean) ?? null;

for (const [vp, theme, keys] of RUNS) {
  const code = `${vp.name}${theme === "acik" ? "a" : "k"}`;
  if (VPS && !VPS.includes(code)) continue;
  const selected = keys.filter((key) => !KEYS || KEYS.includes(key));
  if (selected.length === 0) continue;
  test(`sonra ${vp.name} ${theme}`, async ({ browser }) => {
    test.setTimeout(900_000);
    const errors: string[] = [];
    const today = istanbulToday();
    for (const key of selected) {
      // Her yüzey kendi context'inde: taslak (sessionStorage) ve rota yamaları sızmasın.
      const { context, shield, page } = await openPage(browser, vp, theme, `sonra ${key}`);
      // Sayfa hataları (Next geliştirme rozetinin kaynağı): bizim yüzeyde bir hata olup olmadığı görülsün.
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => pageErrors.push(`pageerror: ${error.message.slice(0, 240)}`));
      page.on("console", (message) => {
        if (message.type() === "error") pageErrors.push(`console: ${message.text().slice(0, 240)}`);
      });
      await step(errors, key, async () => {
        const data = await SURFACES[key]({ page, vp, theme, today });
        save(key, vp, theme, data);
      });
      const blocked = shield.blocked.filter((b) => b.category !== "telemetry").map((b) => `${b.category} ${b.method} ${b.rpc ?? b.table ?? new URL(b.url).pathname}`);
      save(`_kalkan__${key}`, vp, theme, { blocked, pageErrors: [...new Set(pageErrors)].slice(0, 20) });
      // Gecikmeli okuma yamaları (ör. yükleniyor) context kapanırken uçuşta kalmasın.
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    }
    save("_hatalar", vp, theme, { errors });
  });
}
