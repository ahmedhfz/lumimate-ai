// Birden çok Google hesabı: Ayarlar › Bağlantılar › Google Takvim'in hesap durumları ve panelleri (yalnız OKUMA
// cevapları sahte; içerik uydurma, fakes.ts › CalendarScenario). Veri yazan düğmeye basılmaz: "Varsayılan yap",
// "Kaldır" onayı, "Devam et" (Google'a gider) ve "Kaydet" denenmez; paneller yalnız açılıp kapatılır.
// Görüntüler shots/ayarlar/coklu-*, ölçümler test-results/live-ayarlar/olcum/90-*.
// Çalıştırma (yerel): LIVE_BASE_URL=http://localhost:3001 npx playwright test --config tests/live/playwright.config.ts
//   audit/ayarlar/90-coklu-hesap.spec.ts --workers 2

import type { BrowserContext, Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import {
  type CalendarScenario,
  fakeCalendarConnection,
  fakeCalendarFeed,
  fakeCalendarList,
  fakePersonalApiKeys,
  fakeUsage,
  fakeWeatherLocation,
} from "./fakes.ts";
import {
  VIEWPORTS,
  closeSheet,
  fakeRead,
  fakeReadRpc,
  measure,
  openAudit,
  saveData,
  scrollSheetToEnd,
  shieldSummary,
  shot,
  waitAiReady,
  waitSheet,
  type Theme,
  type ViewportSpec,
} from "./kit.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });

async function installFakes(context: BrowserContext, scenario: CalendarScenario) {
  await fakeRead(context, "**/api/integrations/google-calendar", fakeCalendarConnection(scenario));
  await fakeRead(context, "**/api/integrations/google-calendar/calendars", fakeCalendarList(scenario), { methods: ["POST"] });
  await fakeReadRpc(context, "get_calendar_feed", fakeCalendarFeed());
  await fakeReadRpc(context, "list_personal_api_keys", fakePersonalApiKeys());
  await fakeRead(context, "**/api/weather/location", fakeWeatherLocation());
  await fakeRead(context, "**/api/ai/usage", fakeUsage(3));
}

/** Panel görüntüsü (ilk ekran, kayıyorsa son) ve ölçümü. */
async function sheetShots(page: Page, name: string, vp: ViewportSpec, theme: Theme, store: Record<string, unknown>) {
  await waitSheet(page);
  await shot(page, `${name}-ilk`, vp, theme);
  const first = await measure(page, { scope: "sheet" });
  let end: unknown = null;
  if ((first.sheet as { scrollable?: boolean } | null)?.scrollable) {
    await scrollSheetToEnd(page);
    await shot(page, `${name}-son`, vp, theme);
    end = await measure(page, { scope: "sheet" });
  }
  store[name] = { first, end };
  await closeSheet(page);
}

/**
 * Hesap listesindeki vuruş alanları: "İzin ver" metin düğmesinin ::after ile büyüyen alanı eylem düğmeleriyle (aynı ya da
 * komşu satırda) üst üste biniyor mu; her bloğun (hesap satırı, izin notu, "Hesap ekle") yüksekliği.
 */
async function accountRowMetrics(page: Page) {
  return page.evaluate(() => {
    const list = document.querySelector<HTMLElement>('ul[aria-label="Bağlı Google hesapları"]');
    const container = list?.parentElement;
    if (!list || !container) return null;
    const mask = (text: string) => text.replace(/[^\s@]+@[^\s@]+/g, "<e-posta>");
    const hitBox = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      const after = getComputedStyle(el, "::after");
      const px = (v: string) => (v === "auto" || after.content === "none" ? 0 : parseFloat(v) || 0);
      return { top: r.top + px(after.top), bottom: r.bottom - px(after.bottom), left: r.left + px(after.left), right: r.right - px(after.right) };
    };
    const blocks = [...Array.from(list.children), ...Array.from(container.children).filter((el) => el !== list)] as HTMLElement[];
    const controls = Array.from(container.querySelectorAll<HTMLElement>("button, a")).map((el) => ({
      name: mask(el.getAttribute("aria-label") ?? el.innerText.trim()),
      box: hitBox(el),
    }));
    const overlaps: unknown[] = [];
    for (let i = 0; i < controls.length; i += 1) {
      for (let j = i + 1; j < controls.length; j += 1) {
        const a = controls[i].box;
        const b = controls[j].box;
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 0 && h > 0) overlaps.push({ a: controls[i].name, b: controls[j].name, w: Math.round(w), h: Math.round(h) });
      }
    }
    return {
      blocks: blocks.map((block) => ({ tag: block.tagName.toLowerCase(), height: Math.round(block.getBoundingClientRect().height) })),
      controls: controls.map((entry) => ({
        name: entry.name,
        hitH: Math.round(entry.box.bottom - entry.box.top),
        hitW: Math.round(entry.box.right - entry.box.left),
      })),
      overlaps,
    };
  });
}

// Her senaryo 393'te açık ve koyu; kritik olanlar 360 (en dar telefon), 768 ve 1280'de de.
const COMBOS: [CalendarScenario, string, Theme][] = [
  ["none", "393", "acik"],
  ["none", "393", "koyu"],
  ["active", "393", "acik"],
  ["active", "393", "koyu"],
  ["active", "1280", "acik"],
  ["two", "393", "acik"],
  ["two", "393", "koyu"],
  ["two", "360", "acik"],
  ["two", "1280", "acik"],
  ["three", "393", "acik"],
  ["three", "393", "koyu"],
  ["three", "360", "acik"],
  ["three", "768", "acik"],
  ["three", "1280", "acik"],
  ["three", "1280", "koyu"],
  ["needs_reauth", "393", "acik"],
  ["needs_reauth", "393", "koyu"],
  ["partial", "393", "acik"],
  ["partial", "393", "koyu"],
];

for (const [scenario, vpId, theme] of COMBOS) {
  test(`çok hesap ${scenario} ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const vp = VIEWPORTS[vpId];
    const { context, page, shield } = await openAudit(browser, vp, theme, `coklu-${scenario}-${vpId}-${theme}`);
    await installFakes(context, scenario);
    const store: Record<string, unknown> = { scenario };
    const name = (surface: string) => `coklu-${scenario}-${surface}`;

    await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
    await waitAiReady(page);
    const section = page.locator('section[aria-labelledby="settings-ai-connections"]');
    await section.waitFor({ timeout: 60_000 });
    await section.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await shot(page, name("baglantilar"), vp, theme);
    const box = await section.boundingBox();
    if (box) await shot(page, name("baglantilar-yakin"), vp, theme, { clip: { x: 0, y: Math.max(0, box.y - 8), width: vp.width, height: Math.min(box.height + 16, vp.height) } });
    store.page = await measure(page, { scope: "page" });
    store.rows = await accountRowMetrics(page);

    if (scenario === "none") {
      await page.getByRole("button", { name: "Bağla: Google Takvim" }).click();
      await sheetShots(page, name("bagla"), vp, theme, store);
    }

    if (scenario !== "none" && scenario !== "needs_reauth") {
      await page.getByRole("button", { name: "Plan ve Bugün'deki takvimleri seç" }).click();
      await sheetShots(page, name("takvimler"), vp, theme, store);
    }

    if (scenario !== "none" && scenario !== "partial") {
      // Varsayılan (ya da tek) hesabın kaldırma onayı: birden çok hesapta yerine geçecek hesabı da söyler.
      await page.getByRole("button", { name: /^Kaldır: / }).first().click();
      await sheetShots(page, name("kaldir"), vp, theme, store);
    }

    if (scenario === "two" || scenario === "active") {
      await page.getByRole("button", { name: /^İzin ver: Google Görevler/ }).first().click();
      await sheetShots(page, name("gorev-izni"), vp, theme, store);
    }

    if (scenario === "two") {
      await page.getByRole("button", { name: "Hesap ekle: Google Takvim" }).click();
      await sheetShots(page, name("hesap-ekle"), vp, theme, store);
    }

    if (scenario === "three" || scenario === "needs_reauth") {
      await page.getByRole("button", { name: /^Yeniden bağla: / }).first().click();
      await sheetShots(page, name("yeniden-bagla"), vp, theme, store);
    }

    store.shield = shieldSummary(shield);
    saveData(`90-coklu-${scenario}-${vpId}-${theme}.json`, store);
    await context.close();
  });
}
