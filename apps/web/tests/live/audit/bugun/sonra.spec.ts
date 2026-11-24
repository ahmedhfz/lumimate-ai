// Bugün + Gün Akışı düzeltmelerinin "sonra" doğrulaması (UI denetimi B-1 … B-15). Denetimdeki uydurma okuma
// cevaplarını (data.ts) ve kalkanlı context'i (lib.ts openScenario) yeniden kullanır; yazmalar kalkanda yutulur.
// Görüntüler: <repo>/.claude/arastirma/ui-denetim/sonra/gorevler/bugun-*.png; ölçümler: test-results/fix-gorevler-olcum/.
// Çalıştırma (apps/web içinden, yerel sunucu açıkken):
//   $env:LIVE_BASE_URL="http://localhost:3001"; npx playwright test --config tests/live/playwright.config.ts \
//     tests/live/audit/bugun/sonra.spec.ts --output ../../test-results/fix-gorevler --workers 2
// Filtre: SONRA_ONLY="393-acik,1280-koyu"

import type { Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";
import { AFTERNOON, ALL_DONE, ALL_MISSED, CALENDAR_ACTIVE, EVENING, FULL_DAY } from "./data.ts";
import { closeSheet, contrastScan, dialogInfo, measure, openScenario, settle, type Theme, type Width } from "./lib.ts";

const OUT = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "sonra", "gorevler");
const DATA = join(repoRoot(), "test-results", "fix-gorevler-olcum");
mkdirSync(OUT, { recursive: true });
mkdirSync(DATA, { recursive: true });

test.describe.configure({ mode: "parallel" });

const CELLS: Array<{ width: Width; theme: Theme }> = [
  { width: "360", theme: "acik" },
  { width: "393", theme: "acik" },
  { width: "412", theme: "acik" },
  { width: "768", theme: "acik" },
  { width: "1280", theme: "acik" },
  { width: "393", theme: "koyu" },
  { width: "1280", theme: "koyu" },
];
const only = (process.env.SONRA_ONLY || "").split(",").filter(Boolean);

// "Sonra"da uzun başlık (denetimdeki ek.spec ile aynı) + Kaçırılanlar'da uzun başlık zaten var.
const DAY = FULL_DAY.map((row) =>
  row.title === "Market alışverişi" ? { ...row, title: "Market alışverişi: süt, yumurta, deterjan, kedi maması ve meyve" } : row,
);

async function snap(page: Page, name: string, width: Width, theme: Theme) {
  await page.screenshot({ path: join(OUT, `bugun-${name}__${width}__${theme}.png`), animations: "disabled", caret: "hide", scale: "css" });
}

function save(name: string, value: unknown) {
  writeFileSync(join(DATA, `${name}.json`), JSON.stringify(value, null, 2));
}

async function click(page: Page, locator: ReturnType<Page["locator"]>) {
  const target = locator.filter({ visible: true }).first();
  await target.scrollIntoViewIfNeeded();
  await target.click();
}

/** Metin kutularının satır/kırpılma bilgisi: seçicideki her öğe için genişlik, satır sayısı, kırpık mı. */
async function textBoxes(page: Page, selector: string) {
  return page.$$eval(selector, (els) =>
    els
      .filter((el) => el.getBoundingClientRect().width > 0)
      .map((el) => {
        const he = el as HTMLElement;
        const cs = getComputedStyle(el);
        const lh = parseFloat(cs.lineHeight) || 21;
        return {
          text: (el.textContent || "").trim().slice(0, 40),
          w: Math.round(el.getBoundingClientRect().width),
          lines: Math.round(he.getBoundingClientRect().height / lh),
          clipped: he.scrollHeight > he.clientHeight + 1 || he.scrollWidth > he.clientWidth + 1,
        };
      }),
  );
}

for (const { width, theme } of CELLS) {
  const key = `${width}-${theme}`;
  if (only.length && !only.includes(key)) continue;

  test(`sonra Bugün ${key}`, async ({ browser }) => {
    test.setTimeout(10 * 60_000);
    const log: Record<string, unknown> = {};
    const notes: string[] = [];
    const step = async (name: string, run: () => Promise<unknown>) => {
      try {
        await run();
      } catch (error) {
        notes.push(`HATA ${name}: ${(error as Error).message.split("\n")[0]}`);
      }
    };

    // 1) Dolu gün 14:30: Sonra listesi, odak kartı, paneller, görev düzenle, görev ekle.
    {
      const s = await openScenario(browser, width, theme, "sonra-dolu", { clock: AFTERNOON, tasks: DAY, calendar: CALENDAR_ACTIVE });
      const { page } = s;
      const consoleErrors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error" || message.type() === "warning") consoleErrors.push(`${message.type()}: ${message.text().slice(0, 300)}`);
      });
      log.consoleErrors = consoleErrors;
      await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      await settle(page, 2500);
      await step("ust", () => snap(page, "dolu-ust", width, theme));
      await step("sonra", async () => {
        const section = page.locator('[aria-label="Sonraki görevler"]').first();
        await section.scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);
        await snap(page, "sonra-liste", width, theme);
        log.sonraTitles = await textBoxes(page, '[aria-label="Sonraki görevler"] li button > span:nth-child(2) > span:first-child');
        log.focusActions = await page.$$eval('[aria-label="Sıradaki görev"] button', (els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { name: (el.getAttribute("aria-label") || (el as HTMLElement).innerText).slice(0, 40), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
          }),
        );
      });
      await step("kacirilanlar", async () => {
        await click(page, page.getByRole("button", { name: /^Kaçırılanlar:/ }));
        await page.locator('[role="dialog"]:visible').last().waitFor();
        await page.waitForTimeout(900);
        await snap(page, "kacirilanlar", width, theme);
        log.kacirilanTitles = await textBoxes(page, '[role="dialog"] li button > span:nth-child(2) > span:first-child');
        await closeSheet(page);
      });
      await step("dunden-kalanlar", async () => {
        await click(page, page.getByRole("button", { name: /kalanlar:/ }));
        await page.locator('[role="dialog"]:visible').last().waitFor();
        await page.waitForTimeout(900);
        await snap(page, "dunden-kalanlar", width, theme);
        log.dundenClose = (await measure(page, '[role="dialog"]')).closePairs;
        await closeSheet(page);
      });
      await step("gorev-duzenle", async () => {
        await click(page, page.locator('[aria-label="Sıradaki görev"] button[aria-label$="Ayrıntıları aç"]'));
        await page.locator('[role="dialog"]:visible').last().waitFor();
        await page.waitForTimeout(800);
        await click(page, page.locator('[role="dialog"] button').filter({ hasText: /^Düzenle$/ }));
        await page.waitForTimeout(1200);
        await snap(page, "gorev-duzenle", width, theme);
        log.duzenle = await dialogInfo(page);
        log.duzenleClose = (await measure(page, '[role="dialog"]')).closePairs;
        log.duzenleTitle = await page.evaluate(() => {
          const field = document.querySelector('section[role="dialog"][data-state="open"] form > label textarea, section[role="dialog"][data-state="open"] form > label input[type="text"]') as HTMLElement | null;
          if (!field) return null;
          const r = field.getBoundingClientRect();
          return { tag: field.tagName, h: Math.round(r.height), scrollH: field.scrollHeight, clientH: field.clientHeight };
        });
        // Kaydırılmış orta: eylem satırı yapışkan mı, altından geçen içerik nasıl görünüyor.
        await page.evaluate(() => {
          const sheet = document.querySelector('section[role="dialog"][data-state="open"]') as HTMLElement | null;
          if (sheet) sheet.scrollTop = (sheet.scrollHeight - sheet.clientHeight) / 2;
        });
        await page.waitForTimeout(400);
        await snap(page, "gorev-duzenle-orta", width, theme);
        log.duzenleOrta = await dialogInfo(page);
        await closeSheet(page);
      });
      await step("gorev-ekle", async () => {
        if ((await page.locator('[role="dialog"]:visible').count()) > 0) await closeSheet(page);
        const add = width === "1280" ? page.getByRole("button", { name: "Görev ekle", exact: true }) : page.getByRole("button", { name: "Görev ekle", exact: true });
        await click(page, add);
        await page.locator('[role="dialog"]:visible').last().waitFor();
        await page.waitForTimeout(800);
        await page.locator('section[role="dialog"][data-state="open"] input[type="text"]').first().fill("yarın 15:00 dişçi randevusu");
        await page.waitForTimeout(600);
        await snap(page, "gorev-ekle", width, theme);
        log.ekleRow = await page.$$eval('section[role="dialog"][data-state="open"] form > div:nth-of-type(1) > *', (els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { text: (el as HTMLElement).innerText.slice(0, 20), y: Math.round(r.top), h: Math.round(r.height) };
          }),
        );
        log.ekleChips = (await measure(page, '[role="dialog"]')).smallTargets.map((t) => `${t.name} ${t.hitW}x${t.hitH}`);
        await page.locator('section[role="dialog"][data-state="open"]').getByRole("button", { name: "Ayrıntılar", exact: true }).click();
        await page.waitForTimeout(700);
        await snap(page, "gorev-ekle-ayrintilar", width, theme);
        log.ekleAyrintilar = await dialogInfo(page);
        await closeSheet(page);
      });
      await s.close();
    }

    // 2) Akşam 21:15: kısa odak başlığı ("Günlük yaz") dokunma alanı ve Günü kapat paneli.
    {
      const s = await openScenario(browser, width, theme, "sonra-aksam", { clock: EVENING, tasks: DAY, calendar: CALENDAR_ACTIVE });
      const { page } = s;
      await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      await settle(page, 2500);
      await step("aksam", async () => {
        await snap(page, "aksam-ust", width, theme);
        const m = await measure(page, '[aria-label="Sıradaki görev"]');
        log.focusTitleHit = m.targets.filter((t) => /Ayrıntıları aç/.test(t.name)).map((t) => `${t.name} vis ${t.rect.w}x${t.rect.h} hit ${t.hitW}x${t.hitH}`);
      });
      await step("gunu-kapat", async () => {
        await click(page, page.getByRole("button", { name: /^Günü kapat:/ }));
        await page.locator('[role="dialog"]:visible').last().waitFor();
        await page.waitForTimeout(900);
        await snap(page, "gunu-kapat", width, theme);
        log.gunuKapatTitles = await textBoxes(page, '[role="dialog"] label > span:nth-of-type(3) > span:first-child');
        log.gunuKapatClose = (await measure(page, '[role="dialog"]')).closePairs;
      });
      await s.close();
    }

    // 3) Durumlar: bitti, hepsi kaçırıldı, hata.
    for (const state of [
      { name: "tamam", options: { clock: AFTERNOON, tasks: ALL_DONE }, wait: 2500 },
      { name: "kacirilan", options: { clock: AFTERNOON, tasks: ALL_MISSED }, wait: 2500 },
      { name: "hata", options: { tasks: "error" as const }, wait: 6000 },
    ]) {
      const s = await openScenario(browser, width, theme, `sonra-${state.name}`, state.options);
      const { page } = s;
      await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      await settle(page, state.wait);
      await step(state.name, () => snap(page, state.name, width, theme));
      if (state.name === "kacirilan") {
        await step("kacirilan-olcum", async () => {
          log.missedRow = await page.$$eval('[aria-label="Sıradaki görev"] button', (els) =>
            els.map((el) => {
              const r = el.getBoundingClientRect();
              return { name: (el.getAttribute("aria-label") || (el as HTMLElement).innerText).slice(0, 30), y: Math.round(r.top), h: Math.round(r.height) };
            }),
          );
        });
      }
      await s.close();
    }

    save(`bugun__${key}`, { log, notes });
  });

  test(`sonra Gün Akışı ${key}`, async ({ browser }) => {
    test.setTimeout(10 * 60_000);
    const log: Record<string, unknown> = {};
    const notes: string[] = [];
    const step = async (name: string, run: () => Promise<unknown>) => {
      try {
        await run();
      } catch (error) {
        notes.push(`HATA ${name}: ${(error as Error).message.split("\n")[0]}`);
      }
    };
    const s = await openScenario(browser, width, theme, "sonra-ga", { clock: AFTERNOON, tasks: DAY });
    const { page } = s;
    await page.goto("/dashboard/day-flow", { waitUntil: "domcontentloaded" });
    await settle(page, 2500);
    await step("ust", async () => {
      await snap(page, "ga-ust", width, theme);
      log.snake = await textBoxes(page, 'section[aria-label="Akış haritası"] button > span:first-child > span:first-child');
      log.grid = await textBoxes(page, 'section[aria-label="Bugünün görevleri"] li button > span:first-child > span:first-child');
      log.header = (await measure(page, "main header")).closePairs;
    });
    await step("son", async () => {
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }));
      await page.waitForTimeout(500);
      await snap(page, "ga-son", width, theme);
      log.legend = await page.$$eval('ul[aria-label="Renkler"] li', (els) =>
        els.filter((el) => el.getBoundingClientRect().width > 0).map((el) => ({ text: (el as HTMLElement).innerText, y: Math.round(el.getBoundingClientRect().top) })),
      );
    });
    if (width === "393" || width === "1280") {
      await step("kontrast", async () => {
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }));
        await page.waitForTimeout(300);
        const top = await contrastScan(page);
        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }));
        await page.waitForTimeout(500);
        const bottom = await contrastScan(page);
        const fmt = (rows: Awaited<ReturnType<typeof contrastScan>>) =>
          rows.filter((row) => row.contrast < 4.5).map((row) => `${row.contrast} | ${row.fontSize}px | ${row.color} on ${row.bg} | ${row.text}`);
        log.kontrastUst = fmt(top);
        log.kontrastSon = fmt(bottom);
        log.kontrastHedef = [...top, ...bottom].filter((row) => /Hedef|Şimdi/.test(row.text)).map((row) => `${row.contrast} | ${row.color} | ${row.text}`);
      });
    }
    await step("dun", async () => {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }));
      await click(page, page.getByRole("button", { name: "Önceki gün" }));
      await settle(page, 1500);
      await snap(page, "ga-dun", width, theme);
      log.dunHeader = await page.$$eval("main header p, main header button", (els) =>
        els.filter((el) => el.getBoundingClientRect().width > 0).map((el) => {
          const r = el.getBoundingClientRect();
          return { text: (el.getAttribute("aria-label") || (el as HTMLElement).innerText).slice(0, 30), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
        }),
      );
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }));
      await page.waitForTimeout(500);
      log.dunLegend = await page.$$eval('ul[aria-label="Renkler"] li', (els) =>
        els.filter((el) => el.getBoundingClientRect().width > 0).map((el) => ({ text: (el as HTMLElement).innerText, y: Math.round(el.getBoundingClientRect().top) })),
      );
    });
    await s.close();
    save(`gunakisi__${key}`, { log, notes });
  });
}
