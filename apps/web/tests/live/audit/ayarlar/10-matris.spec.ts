// Ayarlar: gerçek veriyle ana matris. Her genişlik/tema için Genel ve AI sekmesi (ilk ekran + tam sayfa) ve gerçek
// verideki her panel (profil, çıkış onayı, Lumi'nin belleği + geçmiş, AI tercihleri, Google Takvim'i bağla, takvim adresi,
// hava durumu şehri, ana ekran kısayolları). Veri yazan düğmelere basılmaz: "Çıkış yap" panelinde yalnız "Vazgeç",
// Google'da "Devam" yok, kaydet/oluştur yok. Arama alanına yazmak yalnız okuma isteği atar.

import type { Locator, Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import {
  OPEN_SHEET,
  VIEWPORTS,
  bottomClearance,
  closeSheet,
  measure,
  openAudit,
  saveData,
  scrollSheetToEnd,
  settingsLayout,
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

const ALL_PREFS = ["AI tonu", "Ana zorlanma", "Planlama", "Motivasyon", "Proaktiflik", "Destek biçimi"];

type Store = Record<string, unknown>;

async function sheetSurface(
  page: Page,
  vp: ViewportSpec,
  theme: Theme,
  store: Store,
  name: string,
  open: () => Promise<void>,
  opts: { captureText?: boolean; during?: () => Promise<void>; close?: (sheet: Locator) => Promise<void> } = {},
) {
  await open();
  const sheet = await waitSheet(page);
  await shot(page, `${name}-ilk`, vp, theme);
  const first = await measure(page, { scope: "sheet", captureText: opts.captureText });
  let end: unknown = null;
  if ((first.sheet as { scrollable?: boolean } | null)?.scrollable) {
    await scrollSheetToEnd(page);
    await shot(page, `${name}-son`, vp, theme);
    end = await measure(page, { scope: "sheet", captureText: opts.captureText });
  }
  store[name] = { first, end };
  if (opts.during) await opts.during();
  if (opts.close) await opts.close(sheet);
  else await closeSheet(page);
  await page.locator(OPEN_SHEET).first().waitFor({ state: "detached", timeout: 5_000 }).catch(() => undefined);
}

for (const [vpId, theme] of COMBOS) {
  test(`matris ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(600_000);
    const vp = VIEWPORTS[vpId];
    const { context, page, shield } = await openAudit(browser, vp, theme, `matris-${vpId}-${theme}`);
    const store: Store = {};
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message.slice(0, 200)));

    // --- Genel sekmesi
    await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
    await settle(page, 1800);
    store.introVisible = await page.locator('[role="dialog"][aria-modal="true"]:not(.lm-sheet)').evaluateAll((nodes) =>
      nodes.some((node) => {
        const r = node.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(node).visibility !== "hidden";
      }),
    );
    await shot(page, "genel-ilk", vp, theme);
    await shot(page, "genel-tam", vp, theme, { full: true });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(500);
    await shot(page, "genel-son", vp, theme);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    store.genel = await measure(page, { scope: "page" });
    store.genelLayout = await settingsLayout(page);
    store.genelBottom = await bottomClearance(page);

    await sheetSurface(page, vp, theme, store, "profil", () => page.getByRole("button", { name: /profili düzenle/ }).click());
    await sheetSurface(page, vp, theme, store, "cikis", () => page.locator("main").getByRole("button", { name: "Çıkış yap", exact: true }).click(), {
      close: async (sheet) => {
        await sheet.getByRole("button", { name: "Vazgeç", exact: true }).click();
      },
    });

    // --- AI sekmesi
    await page.getByRole("button", { name: "AI", exact: true }).click();
    await settle(page, 1200);
    await waitAiReady(page);
    await shot(page, "ai-ilk", vp, theme);
    await shot(page, "ai-tam", vp, theme, { full: true });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(500);
    await shot(page, "ai-son", vp, theme);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    store.ai = await measure(page, { scope: "page" });
    store.aiLayout = await settingsLayout(page);
    store.aiBottom = await bottomClearance(page);

    // Lumi'nin belleği (gerçek): belge görünümü, sonra Geçmiş (GET sürümler). Metin kaydedilmez.
    await sheetSurface(page, vp, theme, store, "bellek", () => page.getByRole("button", { name: /^Lumi'nin belleği/ }).click(), {
      captureText: false,
      during: async () => {
        const history = page.locator(OPEN_SHEET).getByRole("button", { name: "Geçmiş", exact: true });
        if (await history.isEnabled().catch(() => false)) {
          await history.click();
          await page.waitForTimeout(1500);
          await shot(page, "bellek-gecmis-ilk", vp, theme);
          store.bellekGecmis = await measure(page, { scope: "sheet", captureText: false });
          await scrollSheetToEnd(page);
          await shot(page, "bellek-gecmis-son", vp, theme);
          await page.locator(OPEN_SHEET).getByRole("button", { name: "Belleğe dön" }).click();
          await page.waitForTimeout(400);
        }
      },
    });

    const prefs = (vpId === "393" && theme === "acik") || (vpId === "1280" && theme === "acik") ? ALL_PREFS : ["AI tonu", "Planlama"];
    for (const pref of prefs) {
      const slug = pref
        .toLocaleLowerCase("tr-TR")
        .replace(/ı/g, "i")
        .replace(/ç/g, "c")
        .replace(/ş/g, "s")
        .replace(/ğ/g, "g")
        .replace(/ö/g, "o")
        .replace(/ü/g, "u")
        .replace(/\s+/g, "-");
      await sheetSurface(page, vp, theme, store, `tercih-${slug}`, () =>
        page.getByRole("button", { name: new RegExp(`^${pref}:`) }).click(),
      );
    }

    const connect = page.getByRole("button", { name: "Bağla: Google Takvim" });
    if (await connect.count()) {
      await sheetSurface(page, vp, theme, store, "gtakvim-bagla", () => connect.click());
    }
    await sheetSurface(page, vp, theme, store, "takvim-adresi", () =>
      page.getByRole("button", { name: /^Takvim adresini (kur|yönet)$/ }).click(),
    );
    await sheetSurface(page, vp, theme, store, "hava", () => page.getByRole("button", { name: /^Hava durumu (için şehir seç|şehrini değiştir)/ }).click(), {
      during: async () => {
        const sheet = page.locator(OPEN_SHEET);
        await sheet.getByLabel("Şehir ara").fill("İst");
        await sheet.locator('ul[aria-label="Şehirler"] li').first().waitFor({ timeout: 10_000 }).catch(() => undefined);
        await page.waitForTimeout(600);
        await shot(page, "hava-arama", vp, theme);
        store.havaArama = await measure(page, { scope: "sheet" });
      },
    });
    await sheetSurface(page, vp, theme, store, "kisayol", () =>
      page.getByRole("button", { name: /^Ana ekran kısayollarını (kur|yönet)$/ }).click(),
    );

    store.pageErrors = errors;
    store.shield = shieldSummary(shield);
    saveData(`10-matris-${vpId}-${theme}.json`, store);
    await context.close();
  });
}
