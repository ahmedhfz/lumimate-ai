// Oturumsuz genel sayfalar: temiz context (oturum çerezi yok) + yazma kalkanı. Form gönderilmez, alan doldurulmaz.
import { test } from "../../fixtures.ts";
import {
  auditContext,
  measure,
  note,
  saveMeasure,
  scrollToBottom,
  settle,
  shieldSummary,
  shot,
  VIEWPORTS,
  vp,
  type Theme,
} from "./helpers.ts";

test.describe.configure({ mode: "parallel", timeout: 420_000 });

const PAGES: Array<[string, string]> = [
  ["giris", "/login"],
  ["kayit", "/signup"],
  ["sifre-unuttum", "/forgot-password"],
  ["sifre-sifirla", "/reset-password"],
  ["eposta-dogrula", "/verify-email"],
  ["eposta-dogrula-gonderildi", "/verify-email?email=ornek%40example.com&sent=1"],
  ["gizlilik", "/gizlilik"],
];

async function pagesAt(browser: import("@playwright/test").Browser, key: string, theme: Theme, pages = PAGES) {
  const { context, page, shield } = await auditContext(browser, vp(key), { theme, clean: true, label: `genel-${key}-${theme}` });
  const results: Record<string, unknown> = {};
  for (const [name, path] of pages) {
    const response = await page.goto(path);
    await settle(page, 1800);
    if (name === "giris" && new URL(page.url()).pathname !== "/login") {
      throw new Error(`Context oturumlu (giriş ${new URL(page.url()).pathname} adresine yönlendi); temiz değil.`);
    }
    const suffix = `${key}__${theme}`;
    await shot(page, `genel-${name}__${suffix}`);
    await shot(page, `genel-${name}-tam__${suffix}`, { fullPage: true });
    const m = await measure(page, { chrome: false });
    saveMeasure(`genel-${name}__${suffix}`, { status: response?.status(), finalUrl: new URL(page.url()).pathname, ...m });
    results[name] = { status: response?.status(), finalUrl: new URL(page.url()).pathname };
  }
  note({ test: `genel ${key} ${theme}`, results, blocked: shieldSummary(shield) });
  await context.close();
}

for (const v of VIEWPORTS) {
  test(`genel sayfalar ${v.key} açık`, async ({ browser }) => {
    await pagesAt(browser, v.key, "acik");
  });
}

for (const key of ["393", "1280"]) {
  test(`genel sayfalar ${key} koyu`, async ({ browser }) => {
    await pagesAt(browser, key, "koyu");
  });
}

// Yönlendirmeler ve oturumsuz 404.
test("genel yönlendirmeler ve 404 (oturumsuz)", async ({ browser }) => {
  const { context, page, shield } = await auditContext(browser, vp("393"), { clean: true, label: "genel-yonlendirme" });
  const out: Record<string, unknown> = {};
  for (const path of ["/", "/onboarding", "/privacy", "/dashboard/progress", "/olmayan-sayfa"]) {
    const response = await page.goto(path);
    await settle(page, 800);
    out[path] = { status: response?.status(), finalUrl: new URL(page.url()).pathname + new URL(page.url()).search };
  }
  await shot(page, "genel-404__393__acik");
  await page.goto("/login?next=%2Fdashboard%2Fprogress");
  await settle(page, 1200);
  await scrollToBottom(page);
  await shot(page, "genel-giris-son__393__acik");
  saveMeasure("genel-yonlendirmeler", out);
  note({ test: "genel yönlendirmeler", out, blocked: shieldSummary(shield) });
  await context.close();
});

// Kısa yatay telefon (yükseklik 360): giriş formu sığıyor mu.
test("genel giriş yatay telefon 800x360", async ({ browser }) => {
  const { context, page } = await auditContext(browser, { key: "800x360", width: 800, height: 360, mobile: true, touch: true, dpr: 3 }, { clean: true, label: "genel-yatay" });
  for (const [name, path] of [
    ["giris", "/login"],
    ["kayit", "/signup"],
  ] as const) {
    await page.goto(path);
    await settle(page, 1500);
    await shot(page, `genel-${name}__800x360__acik`);
    saveMeasure(`genel-${name}__800x360__acik`, await measure(page, { chrome: false }));
  }
  await context.close();
});
