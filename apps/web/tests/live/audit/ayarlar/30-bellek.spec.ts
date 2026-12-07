// Lumi'nin belleği paneli dolu bir belgeyle (GET /api/ai/memory ve /versions okumaları sahte cevapla; uydurma içerik).
// Belge, Düzenle, Geçmiş ve "Belleği temizle" satır içi onayı (yalnız açılır, "Temizle"ye basılmaz; Vazgeç). Ek durumlar
// (393): bellek kapalı, eski kayıt taşıma (POST kalkanda kalır), okuma hatası ve `?open=memory` derin bağlantısı.

import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { fakeMemory, fakeMemoryVersions } from "./fakes.ts";
import {
  OPEN_SHEET,
  VIEWPORTS,
  closeSheet,
  fakeRead,
  measure,
  openAudit,
  saveData,
  scrollSheetToEnd,
  settle,
  shieldSummary,
  shot,
  waitAiReady,
  waitSheet,
  type Theme,
  type ViewportSpec,
} from "./kit.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });

const COMBOS: [string, Theme][] = [
  ["393", "acik"],
  ["360", "acik"],
  ["412", "acik"],
  ["768", "acik"],
  ["1280", "acik"],
  ["393", "koyu"],
  ["1280", "koyu"],
];

async function snap(page: Page, name: string, vp: ViewportSpec, theme: Theme, store: Record<string, unknown>) {
  await shot(page, `${name}-ilk`, vp, theme);
  const first = await measure(page, { scope: "sheet" });
  let end: unknown = null;
  if ((first.sheet as { scrollable?: boolean } | null)?.scrollable) {
    await scrollSheetToEnd(page);
    await shot(page, `${name}-son`, vp, theme);
    end = await measure(page, { scope: "sheet" });
  }
  store[name] = { first, end };
}

for (const [vpId, theme] of COMBOS) {
  test(`bellek dolu (sahte) ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const vp = VIEWPORTS[vpId];
    const { context, page, shield } = await openAudit(browser, vp, theme, `bellek-${vpId}-${theme}`);
    await fakeRead(context, "**/api/ai/memory", fakeMemory());
    await fakeRead(context, "**/api/ai/memory/versions", fakeMemoryVersions());
    const store: Record<string, unknown> = {};

    await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
    await settle(page, 1200);
    await waitAiReady(page);
    await shot(page, "ai-bellek-sahte-ilk", vp, theme);
    store.ai = await measure(page, { scope: "page" });

    await page.getByRole("button", { name: /^Lumi'nin belleği/ }).click();
    await waitSheet(page);
    await snap(page, "bellek-sahte", vp, theme, store);

    const sheet = page.locator(OPEN_SHEET);
    // Belleği temizle: yalnız satır içi onayı açar (yazmaz); Vazgeç ile kapanır.
    await sheet.getByRole("button", { name: "Belleği temizle", exact: true }).click();
    await page.waitForTimeout(500);
    await scrollSheetToEnd(page);
    await shot(page, "bellek-sahte-temizle-onay", vp, theme);
    store.temizleOnay = await measure(page, { scope: "sheet" });
    await sheet.locator('[role="group"][aria-label="Belleği temizle"]').getByRole("button", { name: "Vazgeç", exact: true }).click();
    await page.waitForTimeout(400);

    await sheet.getByRole("button", { name: "Düzenle", exact: true }).click();
    await page.waitForTimeout(700);
    await page.evaluate((selector) => {
      const node = document.querySelector<HTMLElement>(selector);
      if (node) node.scrollTop = 0;
    }, OPEN_SHEET);
    await snap(page, "bellek-sahte-duzenle", vp, theme, store);
    store.textarea = await page.evaluate(() => {
      const area = document.querySelector<HTMLTextAreaElement>(".lm-sheet textarea");
      if (!area) return null;
      const r = area.getBoundingClientRect();
      return { h: r.height, w: r.width, scrollHeight: area.scrollHeight, clientHeight: area.clientHeight, fontSize: getComputedStyle(area).fontSize };
    });
    await sheet.getByRole("button", { name: "Vazgeç", exact: true }).click();
    await page.waitForTimeout(500);

    await sheet.getByRole("button", { name: "Geçmiş", exact: true }).click();
    await page.waitForTimeout(1200);
    await page.evaluate((selector) => {
      const node = document.querySelector<HTMLElement>(selector);
      if (node) node.scrollTop = 0;
    }, OPEN_SHEET);
    await snap(page, "bellek-sahte-gecmis", vp, theme, store);
    await sheet.getByRole("button", { name: "Belleğe dön" }).click();
    await page.waitForTimeout(400);
    await closeSheet(page);

    store.shield = shieldSummary(shield);
    saveData(`30-bellek-${vpId}-${theme}.json`, store);
    await context.close();
  });
}

test("bellek durumları 393 açık (kapalı, taşıma, hata, derin bağlantı)", async ({ browser }) => {
  test.setTimeout(300_000);
  const vp = VIEWPORTS["393"];
  const store: Record<string, unknown> = {};

  // Bellek kapalı
  {
    const { context, page } = await openAudit(browser, vp, "acik", "bellek-kapali");
    await fakeRead(context, "**/api/ai/memory", fakeMemory({ enabled: false }));
    await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
    await settle(page, 1200);
    await waitAiReady(page);
    await shot(page, "ai-bellek-kapali", vp, "acik");
    await page.getByRole("button", { name: /^Lumi'nin belleği/ }).click();
    await waitSheet(page);
    await shot(page, "bellek-kapali-ilk", vp, "acik");
    store.kapali = await measure(page, { scope: "sheet" });
    await context.close();
  }

  // Eski kayıtlar taşınmamış: panel açılınca POST migrate dener (kalkan 503 döner); panel ve toast nasıl görünüyor.
  {
    const { context, page, shield } = await openAudit(browser, vp, "acik", "bellek-tasima");
    await fakeRead(context, "**/api/ai/memory", fakeMemory({ needsMigration: true }));
    await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
    await settle(page, 2500);
    await page.getByRole("button", { name: /^Lumi'nin belleği/ }).click();
    await waitSheet(page);
    await page.waitForTimeout(1500);
    await shot(page, "bellek-tasima-ilk", vp, "acik");
    store.tasima = await measure(page, { scope: "sheet" });
    store.tasimaToast = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('[role="status"], [role="alert"]'))
        .map((el) => ({ text: el.innerText.trim().slice(0, 120), rect: el.getBoundingClientRect().toJSON() }))
        .filter((item) => item.text),
    );
    store.tasimaShield = shieldSummary(shield);
    await context.close();
  }

  // Okuma hatası
  {
    const { context, page } = await openAudit(browser, vp, "acik", "bellek-hata");
    await fakeRead(context, "**/api/ai/memory", { error: "Bellek yüklenemedi." }, { status: 500 });
    await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
    await settle(page, 2500);
    await shot(page, "ai-bellek-hata", vp, "acik");
    await page.getByRole("button", { name: /^Lumi'nin belleği/ }).click();
    await waitSheet(page);
    await shot(page, "bellek-hata-ilk", vp, "acik");
    store.hata = await measure(page, { scope: "sheet" });
    await context.close();
  }

  // Derin bağlantı: ?tab=ai-memory&open=memory panelı doğrudan açar (sahte dolu belge).
  {
    const { context, page } = await openAudit(browser, vp, "acik", "bellek-derin");
    await fakeRead(context, "**/api/ai/memory", fakeMemory());
    await page.goto("/dashboard/settings?tab=ai-memory&open=memory", { waitUntil: "domcontentloaded" });
    await settle(page, 1200);
    await waitAiReady(page);
    const open = await page.locator(OPEN_SHEET).count();
    store.derin = { open, url: page.url().replace(/^https?:\/\/[^/]+/, "") };
    await shot(page, "bellek-derin-baglanti", vp, "acik");
    await context.close();
  }

  saveData("30-bellek-durumlar-393.json", store);
});
