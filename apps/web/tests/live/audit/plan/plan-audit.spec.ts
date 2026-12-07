// Plan ekranı görsel denetimi: her genişlik/tema için yüzeyleri açar, ekran görüntüsü alır, tarayıcıda ölçer.
// Hiçbir veri yazmaz: yazma istekleri kalkanda yutulur; okuma cevapları (sentetik veri) plan-data.ts'te.
// Çalıştırma (apps/web içinden):
//   npx playwright test --config tests/live/playwright.config.ts tests/live/audit/plan/plan-audit.spec.ts \
//     --output ../../test-results/live-plan/artifacts --workers 2
// Filtre: PLAN_AUDIT_ONLY="393-acik,1280-koyu"

import type { Locator, Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { VIEWPORTS, boxes, measure, openContext, saveData, settle, shot, type Theme, type ViewportSpec } from "./audit-kit.ts";
import { LONG_TITLE, LONG_WORD_TITLE, TODAY, installData, rowByTitle } from "./plan-data.ts";

const MATRIX: Array<[string, Theme]> = [
  ["393", "acik"],
  ["393", "koyu"],
  ["360", "acik"],
  ["412", "acik"],
  ["768", "acik"],
  ["1280", "acik"],
  ["1280", "koyu"],
];

const only = (process.env.PLAN_AUDIT_ONLY || "").split(",").filter(Boolean);
const parts = (process.env.PLAN_AUDIT_PARTS || "real,synthetic,states").split(",");
const EXTRA_STATES = new Set(["393-acik", "393-koyu", "1280-acik", "360-acik", "768-acik"]);

function openDialog(page: Page) {
  return page.locator('section[role="dialog"][data-state="open"]').last();
}

/** Açık paneli (ya da sayfayı) kaydırır: 0 üst, 0.5 orta, 1 alt. Kaydırılabilir mi bilgisini döner. */
async function scrollDialog(page: Page, ratio: number) {
  return page.evaluate((r) => {
    const panels = Array.from(document.querySelectorAll('section[role="dialog"][data-state="open"]'));
    const panel = panels.at(-1) as HTMLElement | undefined;
    if (!panel) return null;
    const candidates = [panel, ...Array.from(panel.querySelectorAll<HTMLElement>("*"))];
    const scroller = candidates.find((el) => {
      const cs = getComputedStyle(el);
      return (cs.overflowY === "auto" || cs.overflowY === "scroll") && el.scrollHeight > el.clientHeight + 1;
    });
    const rect = panel.getBoundingClientRect();
    if (!scroller) return { scrollable: false, panelTop: Math.round(rect.top), panelBottom: Math.round(rect.bottom), panelH: Math.round(rect.height), vh: window.innerHeight };
    scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) * r;
    return {
      scrollable: true,
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
      panelTop: Math.round(rect.top),
      panelBottom: Math.round(rect.bottom),
      panelH: Math.round(rect.height),
      vh: window.innerHeight,
    };
  }, ratio);
}

async function closeDialogs(page: Page) {
  for (let i = 0; i < 3; i += 1) {
    if ((await page.locator('section[role="dialog"][data-state="open"]').count()) === 0) break;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
  }
}

async function visible(locator: Locator) {
  return locator.filter({ visible: true }).first();
}

/** Gün düğmesine başlık hizasından tıklar (≥768 panoda kolonun ortasındaki görev çipi görevi açar). */
async function clickDay(page: Page, dateKey: string) {
  const day = await visible(page.locator(`[role="radio"][data-day="${dateKey}"]`));
  const box = await day.boundingBox();
  await day.click(box ? { position: { x: box.width / 2, y: Math.min(14, box.height / 2) } } : undefined);
  await page.waitForTimeout(700);
}

async function introCheck(page: Page, vp: ViewportSpec, theme: Theme, log: Record<string, unknown>) {
  const intro = page.locator('[role="dialog"][aria-modal="true"]').filter({ visible: true }).filter({ hasNot: page.locator(".lm-sheet-handle") });
  const count = await page.getByRole("dialog").count();
  log.introDialogs = count;
  if (count > 0) {
    await shot(page, "tanitim", vp, theme);
    const names = await page.getByRole("dialog").evaluateAll((els) => els.map((el) => (el.textContent || "").slice(0, 100)));
    log.introText = names;
    for (const label of ["Şimdilik geç", "Şimdilik kapat", "Kapat"]) {
      const button = page.getByRole("button", { name: label }).filter({ visible: true });
      if (await button.count()) {
        await button.first().click();
        await page.waitForTimeout(800);
        break;
      }
    }
  }
  void intro;
}

for (const [vpId, theme] of MATRIX) {
  const key = `${vpId}-${theme}`;
  if (only.length && !only.includes(key)) continue;
  const vp = VIEWPORTS[vpId];

  test(`Plan ${key}`, async ({ browser }) => {
    test.setTimeout(420_000);
    const log: Record<string, unknown> = {};
    const errors: string[] = [];
    const step = async (name: string, fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (error) {
        const message = `${name}: ${String(error).split("\n").slice(0, 3).join(" | ")}`;
        errors.push(message);
        console.log(`[plan ${key}] HATA ${message}`);
      }
    };

    try {
      await runAll();
    } finally {
      log.errors = errors;
      saveData(`${key}.json`, log);
      console.log(`[plan ${key}] bitti, hata: ${errors.length}`);
    }

    async function runAll() {
    // ---------- A. Gerçek veri (hesap bu aralıkta boş) ----------
    if (parts.includes("real")) {
      const { context, shield, page } = await openContext(browser, vp, theme, `plan ${key} gerçek`);
      await step("gercek-hafta", async () => {
        await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
        await settle(page, 1500);
        await introCheck(page, vp, theme, log);
        await shot(page, "gercek-hafta", vp, theme);
        await shot(page, "gercek-hafta", vp, theme, { full: true, suffix: "tam" });
        log.gercekHafta = await measure(page);
      });
      await step("gercek-ay", async () => {
        await page.getByRole("button", { name: "Ay", exact: true }).click();
        await settle(page, 700);
        await shot(page, "gercek-ay", vp, theme);
        await shot(page, "gercek-ay", vp, theme, { full: true, suffix: "tam" });
        log.gercekAy = await measure(page);
      });
      log.gercekBlocked = shield.blocked.map((b) => `${b.category} ${b.method} ${b.rpc ?? b.table ?? new URL(b.url).pathname}`);
      await context.close();
    }

    // ---------- B. Sentetik dolu hafta ----------
    if (parts.includes("synthetic")) {
      const { context, shield, page } = await openContext(browser, vp, theme, `plan ${key} sentetik`);
      await installData(context, { tasks: "synthetic", calendar: "synthetic" });

      await step("hafta", async () => {
        await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
        await settle(page, 1800);
        await introCheck(page, vp, theme, log);
        await shot(page, "hafta", vp, theme);
        await shot(page, "hafta", vp, theme, { full: true, suffix: "tam" });
        log.hafta = await measure(page);
        log.haftaPeriod = await boxes(page, "main h2, main header, main [role='radiogroup']", ["font-size", "gap"]);
        log.haftaNav = await boxes(page, "main button[aria-label^='Önceki'], main button[aria-label^='Sonraki'], main button[aria-label='Bugüne dön']");
      });

      await step("hafta-alt", async () => {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(500);
        await shot(page, "hafta", vp, theme, { suffix: "alt" });
        log.haftaAlt = await page.evaluate(() => {
          const nav = document.querySelector("nav[aria-label='Ana menü']");
          const rows = Array.from(document.querySelectorAll("main li, main section"));
          const last = rows.at(-1);
          return {
            navTop: nav ? Math.round(nav.getBoundingClientRect().top) : null,
            lastBottom: last ? Math.round(last.getBoundingClientRect().bottom) : null,
            mainBottom: Math.round(document.querySelector("main")!.getBoundingClientRect().bottom),
            vh: window.innerHeight,
          };
        });
        await page.evaluate(() => window.scrollTo(0, 0));
      });

      await step("pano-gorev", async () => {
        if (vp.width < 768) return;
        const chip = page.locator(`[data-task-id="${rowByTitle(LONG_WORD_TITLE).id}"]`).filter({ visible: true }).first();
        await chip.click();
        await page.waitForTimeout(900);
        await shot(page, "pano-gorev", vp, theme);
        log.panoGorev = await measure(page, 'section[role="dialog"][data-state="open"]');
        await closeDialogs(page);
        log.panoCols = await boxes(page, "main [role='radiogroup'] > [role='radio']");
        log.panoItems = await boxes(page, "main [data-task-id], main [data-event-key]", ["font-size", "line-height"]);
      });

      await step("yogun-gun", async () => {
        await clickDay(page, "2026-11-18");
        await shot(page, "yogun-gun", vp, theme);
        await shot(page, "yogun-gun", vp, theme, { full: true, suffix: "tam" });
        log.yogunGun = await measure(page);
        log.yogunRows = await boxes(page, "main ul li", ["padding-top"]);
      });

      await step("uzun-kelime", async () => {
        await clickDay(page, "2026-11-19");
        await shot(page, "uzun-kelime", vp, theme, { full: true, suffix: "tam" });
        log.uzunKelime = await measure(page);
      });

      await step("bos-gun", async () => {
        await clickDay(page, "2026-11-21");
        await shot(page, "bos-gun", vp, theme, { full: true, suffix: "tam" });
      });

      await step("gorev-detay", async () => {
        await clickDay(page, TODAY);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.getByRole("button", { name: /Kış lastiklerini.*Ayrıntıları aç/ }).click();
        await page.waitForTimeout(900);
        await shot(page, "gorev-detay", vp, theme);
        log.gorevDetay = await measure(page, 'section[role="dialog"][data-state="open"]');
        log.gorevDetayScroll = await scrollDialog(page, 1);
        await page.waitForTimeout(300);
        await shot(page, "gorev-detay", vp, theme, { suffix: "alt" });
      });

      await step("gorev-detay-ertele", async () => {
        await openDialog(page).getByRole("button", { name: "Ertele" }).click();
        await page.waitForTimeout(600);
        log.erteleScroll = await scrollDialog(page, 1);
        await page.waitForTimeout(300);
        await shot(page, "gorev-detay-ertele", vp, theme);
        log.ertele = await measure(page, 'section[role="dialog"][data-state="open"]');
      });

      await step("gorev-duzenle", async () => {
        await scrollDialog(page, 0);
        await openDialog(page).getByRole("button", { name: "Düzenle", exact: true }).click();
        await page.waitForTimeout(1000);
        await scrollDialog(page, 0);
        await shot(page, "gorev-duzenle", vp, theme);
        log.duzenle = await measure(page, 'section[role="dialog"][data-state="open"]');
        log.duzenleScroll = await scrollDialog(page, 0.5);
        await page.waitForTimeout(300);
        await shot(page, "gorev-duzenle", vp, theme, { suffix: "orta" });
        await scrollDialog(page, 1);
        await page.waitForTimeout(300);
        await shot(page, "gorev-duzenle", vp, theme, { suffix: "alt" });
        log.duzenleAlt = await measure(page, 'section[role="dialog"][data-state="open"]');
      });

      await step("gorev-duzenle-tarih", async () => {
        await scrollDialog(page, 0);
        const pick = openDialog(page).getByRole("button", { name: /^(Seç|\d+ \S+)$/ }).first();
        await pick.click();
        await page.waitForTimeout(700);
        await openDialog(page).getByRole("group", { name: "Gün seç" }).scrollIntoViewIfNeeded();
        await shot(page, "gorev-duzenle-tarih", vp, theme);
        log.duzenleTarih = await measure(page, 'section[role="dialog"][data-state="open"]');
      });
      await closeDialogs(page);

      await step("tekrarli-detay", async () => {
        await page.getByRole("button", { name: /Haftalık plan gözden geçirme.*Ayrıntıları aç/ }).click();
        await page.waitForTimeout(900);
        await shot(page, "tekrarli-detay", vp, theme);
        log.tekrarliDetay = await measure(page, 'section[role="dialog"][data-state="open"]');
        await openDialog(page).getByRole("button", { name: "Tekrarı durdur" }).click();
        await page.waitForTimeout(500);
        log.tekrarDurdurScroll = await scrollDialog(page, 1);
        await page.waitForTimeout(300);
        await shot(page, "tekrarli-durdur-onay", vp, theme);
        log.tekrarDurdur = await measure(page, 'section[role="dialog"][data-state="open"]');
      });

      await step("tekrar-duzenle", async () => {
        await scrollDialog(page, 0);
        await openDialog(page).getByRole("button", { name: "Tekrarı düzenle" }).click();
        await page.waitForTimeout(1500);
        await scrollDialog(page, 0);
        await shot(page, "tekrar-duzenle", vp, theme);
        log.tekrarDuzenle = await measure(page, 'section[role="dialog"][data-state="open"]');
        log.tekrarDuzenleScroll = await scrollDialog(page, 0.55);
        await page.waitForTimeout(300);
        await shot(page, "tekrar-duzenle", vp, theme, { suffix: "orta" });
        await scrollDialog(page, 1);
        await page.waitForTimeout(300);
        await shot(page, "tekrar-duzenle", vp, theme, { suffix: "alt" });
        log.tekrarDuzenleAlt = await measure(page, 'section[role="dialog"][data-state="open"]');
      });
      await closeDialogs(page);

      await step("gorev-ekle", async () => {
        await page.evaluate(() => window.scrollTo(0, 0));
        const add = page.getByRole("button", { name: "Görev ekle", exact: true }).filter({ visible: true }).first();
        await add.click();
        await page.waitForTimeout(1000);
        await shot(page, "gorev-ekle", vp, theme);
        log.ekle = await measure(page, 'section[role="dialog"][data-state="open"]');
        const title = openDialog(page).locator("input").first();
        await title.fill("yarın 15:00 dişçi randevusu her hafta");
        await page.waitForTimeout(700);
        await shot(page, "gorev-ekle-yazili", vp, theme);
        log.ekleYazili = await measure(page, 'section[role="dialog"][data-state="open"]');
      });

      await step("gorev-ekle-ayrintilar", async () => {
        await openDialog(page).getByRole("button", { name: /Ayrıntılar/ }).click();
        await page.waitForTimeout(800);
        await shot(page, "gorev-ekle-ayrintilar", vp, theme);
        log.ekleAyrintiScroll = await scrollDialog(page, 0.5);
        await page.waitForTimeout(300);
        await shot(page, "gorev-ekle-ayrintilar", vp, theme, { suffix: "orta" });
        log.ekleAyrinti = await measure(page, 'section[role="dialog"][data-state="open"]');
        await scrollDialog(page, 1);
        await page.waitForTimeout(300);
        await shot(page, "gorev-ekle-ayrintilar", vp, theme, { suffix: "alt" });
        log.ekleAyrintiAlt = await measure(page, 'section[role="dialog"][data-state="open"]');
      });
      await closeDialogs(page);

      await step("gorev-ekle-gune", async () => {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.getByRole("button", { name: "Bu güne görev ekle" }).click();
        await page.waitForTimeout(900);
        await openDialog(page).getByRole("button", { name: /Ayrıntılar/ }).click();
        await page.waitForTimeout(600);
        // Tekrar: aylık ve haftalık seçimleri (yalnız form durumu).
        const monthly = openDialog(page).getByRole("button", { name: "Her ay", exact: true });
        await monthly.scrollIntoViewIfNeeded();
        await monthly.click();
        await page.waitForTimeout(400);
        await shot(page, "tekrar-aylik", vp, theme);
        const weekly = openDialog(page).getByRole("button", { name: "Seçili günler", exact: true }).first();
        await weekly.click();
        await page.waitForTimeout(400);
        await openDialog(page).getByRole("group", { name: "Tekrar günleri" }).scrollIntoViewIfNeeded();
        await shot(page, "tekrar-haftalik", vp, theme);
        log.tekrarHaftalik = await measure(page, 'section[role="dialog"][data-state="open"]');
        log.tekrarChips = await boxes(page, 'section[role="dialog"][data-state="open"] [role="group"] > *', ["font-size"]);
      });
      await closeDialogs(page);

      await step("takvim-etkinlik", async () => {
        await page.evaluate(() => window.scrollTo(0, 0));
        const row = page.getByRole("button", { name: /Diş hekimi kontrolü/ }).filter({ visible: true }).first();
        await row.scrollIntoViewIfNeeded();
        await row.click();
        await page.waitForTimeout(900);
        await shot(page, "takvim-etkinlik", vp, theme);
        log.takvimEtkinlik = await measure(page, 'section[role="dialog"][data-state="open"]');
      });
      await closeDialogs(page);

      await step("takvim-tum-gun", async () => {
        const row = page.getByRole("button", { name: /Antalya tatili/ }).filter({ visible: true }).first();
        await row.scrollIntoViewIfNeeded();
        await row.click();
        await page.waitForTimeout(900);
        await shot(page, "takvim-tum-gun", vp, theme);
      });
      await closeDialogs(page);

      await step("ay", async () => {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.getByRole("button", { name: "Ay", exact: true }).click();
        await page.waitForTimeout(900);
        await shot(page, "ay", vp, theme);
        await shot(page, "ay", vp, theme, { full: true, suffix: "tam" });
        log.ay = await measure(page);
        log.ayCells = await boxes(page, "main [role='radio'][data-day='2026-11-18'], main [role='radio'][data-day='2026-11-22']");
      });

      await step("ay-yogun", async () => {
        await clickDay(page, "2026-11-18");
        await shot(page, "ay-yogun", vp, theme, { full: true, suffix: "tam" });
      });

      await step("toast", async () => {
        if (!["393-acik", "1280-acik", "393-koyu"].includes(key)) return;
        await page.getByRole("button", { name: "Hafta", exact: true }).click();
        await clickDay(page, TODAY);
        await page.getByRole("button", { name: "Çamaşırları katla: tamamla" }).click();
        await page.waitForTimeout(900);
        await shot(page, "toast", vp, theme);
        log.toast = await measure(page);
      });

      log.sentetikBlocked = shield.blocked.map((b) => `${b.category} ${b.method} ${b.rpc ?? b.table ?? new URL(b.url).pathname}`);
      await context.close();
    }

    // ---------- C. Durumlar: derin bağlantı, yükleniyor, hata, takvim yenilenmeli ----------
    if (parts.includes("states") && EXTRA_STATES.has(key)) {
      await step("derin-baglanti", async () => {
        const { context, page } = await openContext(browser, vp, theme, `plan ${key} derin`);
        await installData(context, { tasks: "synthetic", calendar: "synthetic" });
        const task = rowByTitle(LONG_TITLE);
        await page.goto(`/dashboard/plan?task=${task.id}&date=2026-11-18`, { waitUntil: "domcontentloaded" });
        await settle(page, 1800);
        await shot(page, "derin-baglanti", vp, theme);
        log.derin = await measure(page, 'section[role="dialog"][data-state="open"]');
        log.derinScroll = await scrollDialog(page, 1);
        await page.waitForTimeout(300);
        await shot(page, "derin-baglanti", vp, theme, { suffix: "alt" });
        await context.close();
      });

      await step("yukleniyor", async () => {
        const { context, page } = await openContext(browser, vp, theme, `plan ${key} yükleniyor`);
        await installData(context, { tasks: "synthetic", calendar: "synthetic", delayMs: 9000 });
        await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(2500);
        await shot(page, "yukleniyor", vp, theme);
        await shot(page, "yukleniyor", vp, theme, { full: true, suffix: "tam" });
        await context.close();
      });

      await step("hata", async () => {
        const { context, page } = await openContext(browser, vp, theme, `plan ${key} hata`);
        await installData(context, { tasks: "error", calendar: "real" });
        await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
        await settle(page, 2500);
        await shot(page, "hata", vp, theme);
        await shot(page, "hata", vp, theme, { full: true, suffix: "tam" });
        log.hata = await measure(page);
        await context.close();
      });

      await step("takvim-yenile", async () => {
        const { context, page } = await openContext(browser, vp, theme, `plan ${key} takvim yenile`);
        await installData(context, { tasks: "synthetic", calendar: "needs_reauth" });
        await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
        await settle(page, 1800);
        await shot(page, "takvim-yenile", vp, theme, { full: true, suffix: "tam" });
        log.takvimYenile = await measure(page);
        await context.close();
      });

      void LONG_WORD_TITLE;
    }
    }
  });
}
