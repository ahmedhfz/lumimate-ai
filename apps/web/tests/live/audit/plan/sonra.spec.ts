// Plan düzeltmelerinin "sonra" doğrulaması (UI denetimi P-1 … P-17). Denetimdeki sentetik okuma cevaplarını
// (plan-data.ts) ve kalkanlı context'i (audit-kit.ts openContext) yeniden kullanır; yazmalar kalkanda yutulur.
// Görüntüler: <repo>/.claude/arastirma/ui-denetim/sonra/gorevler/plan-*.png; ölçümler: test-results/fix-gorevler-olcum/.
// Çalıştırma (apps/web içinden, yerel sunucu açıkken):
//   $env:LIVE_BASE_URL="http://localhost:3001"; npx playwright test --config tests/live/playwright.config.ts \
//     tests/live/audit/plan/sonra.spec.ts --output ../../test-results/fix-gorevler --workers 2
// Filtre: SONRA_ONLY="393-acik,1280-koyu"

import type { Locator, Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";
import { VIEWPORTS, measure, openContext, settle, type Theme, type ViewportSpec } from "./audit-kit.ts";
import { TODAY, installData } from "./plan-data.ts";

const OUT = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "sonra", "gorevler");
const DATA = join(repoRoot(), "test-results", "fix-gorevler-olcum");
mkdirSync(OUT, { recursive: true });
mkdirSync(DATA, { recursive: true });

test.describe.configure({ mode: "parallel" });

const MATRIX: Array<[string, Theme]> = [
  ["360", "acik"],
  ["393", "acik"],
  ["412", "acik"],
  ["768", "acik"],
  ["1280", "acik"],
  ["393", "koyu"],
  ["1280", "koyu"],
];
// 1440: ajanda yan sütunda (320 px) — dar satır düzeni kapsayıcı sorgusuyla orada da seçilmeli. Yalnız SONRA_ONLY ile.
const EXTRA: Record<string, ViewportSpec> = { "1440": { id: "1440", width: 1440, height: 900, phone: false, touch: false, dpr: 1 } };
const only = (process.env.SONRA_ONLY || "").split(",").filter(Boolean);
if (only.includes("1440-acik")) MATRIX.push(["1440", "acik"]);
const CLOCK = new Date(`${TODAY}T19:30:00+03:00`);

function openDialog(page: Page) {
  return page.locator('section[role="dialog"][data-state="open"]').last();
}

async function snap(page: Page, name: string, vp: ViewportSpec, theme: Theme, full = false) {
  await page.screenshot({ path: join(OUT, `plan-${name}__${vp.id}__${theme}.png`), fullPage: full, animations: "disabled", caret: "hide", scale: "css" });
}

async function scrollDialog(page: Page, ratio: number) {
  await page.evaluate((r) => {
    const panel = Array.from(document.querySelectorAll<HTMLElement>('section[role="dialog"][data-state="open"]')).at(-1);
    if (panel) panel.scrollTop = (panel.scrollHeight - panel.clientHeight) * r;
  }, ratio);
  await page.waitForTimeout(300);
}

async function closeDialogs(page: Page) {
  for (let i = 0; i < 3; i += 1) {
    if ((await page.locator('section[role="dialog"][data-state="open"]').count()) === 0) break;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
  }
}

async function first(locator: Locator) {
  return locator.filter({ visible: true }).first();
}

async function clickDay(page: Page, dateKey: string) {
  const day = await first(page.locator(`[role="radio"][data-day="${dateKey}"]`));
  const box = await day.boundingBox();
  await day.click(box ? { position: { x: box.width / 2, y: Math.min(14, box.height / 2) } } : undefined);
  await page.waitForTimeout(700);
}

for (const [vpId, theme] of MATRIX) {
  const key = `${vpId}-${theme}`;
  if (only.length && !only.includes(key)) continue;
  const vp = VIEWPORTS[vpId] ?? EXTRA[vpId];

  test(`sonra Plan ${key}`, async ({ browser }) => {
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

    {
      const { context, page } = await openContext(browser, vp, theme, `plan-sonra ${key}`);
      await installData(context, { tasks: "synthetic", calendar: "synthetic" });
      const consoleErrors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error" || message.type() === "warning") consoleErrors.push(`${message.type()}: ${message.text().slice(0, 300)}`);
      });
      log.consoleErrors = consoleErrors;
      // Sentetik veri denetim gününe (22 Kasım, Pazar akşamı) göre kurulu: bugün o gün olsun.
      await page.clock.setFixedTime(CLOCK);
      await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
      await settle(page, 1800);

      await step("hafta", async () => {
        await snap(page, "hafta", vp, theme);
        // Şerit: seçili şişenin üstü ile gün kısaltmasının altı arası (P-4) ve etkinlik noktası (P-11).
        log.strip = await page.evaluate(() =>
          Array.from(document.querySelectorAll('[role="radiogroup"] > [role="radio"]'))
            .filter((el) => el.getBoundingClientRect().width > 0 && el.querySelector("span")?.textContent)
            .slice(0, 7)
            .map((el) => {
              const spans = el.querySelectorAll(":scope > span");
              const wd = spans[0]?.getBoundingClientRect();
              const vial = spans[1]?.getBoundingClientRect();
              return { day: el.getAttribute("data-day"), checked: el.getAttribute("aria-checked"), gap: wd && vial ? Math.round((vial.top - wd.bottom) * 10) / 10 : null };
            }),
        );
      });

      await step("yogun-gun", async () => {
        await clickDay(page, "2026-11-18");
        await page.waitForTimeout(400);
        await snap(page, "yogun-gun", vp, theme, true);
        // Ajanda: ad sütununun başladığı x ve genişliği (P-1, P-2, P-9), satır sayıları.
        log.agenda = await page.evaluate(() => {
          const list = document.querySelector("#plan-agenda-title")?.closest("section")?.querySelector("ul");
          if (!list) return null;
          const card = list.getBoundingClientRect();
          return {
            cardW: Math.round(card.width),
            rows: Array.from(list.querySelectorAll(":scope > li")).map((li) => {
              const title = li.querySelector('[class*="rowTitle"], [class*="title"]') as HTMLElement | null;
              const r = title?.getBoundingClientRect();
              const lh = title ? parseFloat(getComputedStyle(title).lineHeight) || 21 : 21;
              const meta = li.querySelector('[class*="rowMeta"], [class*="meta"]') as HTMLElement | null;
              const mr = meta && getComputedStyle(meta).display !== "none" ? meta.getBoundingClientRect() : null;
              return {
                text: (title?.textContent || "").slice(0, 28),
                x: r ? Math.round(r.left - card.left) : null,
                w: r ? Math.round(r.width) : null,
                lines: r ? Math.round(r.height / lh) : null,
                metaLines: mr ? Math.round(mr.height / 18) : null,
                rowH: Math.round(li.getBoundingClientRect().height),
              };
            }),
          };
        });
        const sideCols = await page.evaluate(() => {
          const agenda = document.querySelector("#plan-agenda-title")?.closest("section");
          const side = agenda?.parentElement;
          return side
            ? Array.from(side.children).map((el) => {
                const r = el.getBoundingClientRect();
                return { x: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) };
              })
            : null;
        });
        log.sideCols = sideCols;
      });

      await step("bugun-ajanda", async () => {
        await clickDay(page, TODAY);
        await page.waitForTimeout(400);
        const agenda = page.locator("#plan-agenda-title");
        await agenda.scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        await snap(page, "bugun-ajanda", vp, theme);
        log.eventMeta = await page.$$eval('[class*="metaText"]', (els) =>
          els.filter((el) => el.getBoundingClientRect().width > 0).map((el) => {
            const he = el as HTMLElement;
            return { text: (el.textContent || "").slice(0, 50), lines: Math.round(he.getBoundingClientRect().height / 18), clipped: he.scrollHeight > he.clientHeight + 1 };
          }),
        );
      });

      await step("tekrarli-detay", async () => {
        await page.getByRole("button", { name: /Haftalık plan gözden geçirme.*Ayrıntıları aç/ }).first().click();
        await page.waitForTimeout(1000);
        await snap(page, "tekrarli-detay", vp, theme);
        log.infoRows = await page.evaluate(() => {
          const dialog = document.querySelector('section[role="dialog"][data-state="open"]');
          const rows = Array.from(dialog?.querySelectorAll(".glass-tint > div") ?? []).filter((el) => el.getBoundingClientRect().width > 0);
          return rows.map((row) => {
            const r = row.getBoundingClientRect();
            const value = row.lastElementChild?.getBoundingClientRect();
            return { text: (row.textContent || "").slice(0, 50), h: Math.round(r.height), top: value ? Math.round((value.top - r.top) * 10) / 10 : null, bottom: value ? Math.round((r.bottom - value.bottom) * 10) / 10 : null };
          });
        });
        await closeDialogs(page);
      });

      await step("gorev-duzenle", async () => {
        await page.getByRole("button", { name: /Kış lastiklerini.*Ayrıntıları aç/ }).first().click();
        await page.waitForTimeout(900);
        log.detayZaman = await openDialog(page).locator("p").first().innerText().catch(() => null);
        await snap(page, "gorev-detay", vp, theme);
        await openDialog(page).getByRole("button", { name: "Düzenle", exact: true }).click();
        await page.waitForTimeout(1200);
        await scrollDialog(page, 0);
        await snap(page, "gorev-duzenle", vp, theme);
        log.duzenleTitle = await page.evaluate(() => {
          const field = document.querySelector('section[role="dialog"][data-state="open"] textarea') as HTMLTextAreaElement | null;
          if (!field) return null;
          const r = field.getBoundingClientRect();
          return { h: Math.round(r.height), scrollH: field.scrollHeight, clientH: field.clientHeight, lh: getComputedStyle(field).lineHeight };
        });
        log.duzenleDesc = await page.evaluate(() => {
          const areas = document.querySelectorAll('section[role="dialog"][data-state="open"] textarea');
          const field = areas[areas.length - 1] as HTMLTextAreaElement | undefined;
          if (!field) return null;
          const cs = getComputedStyle(field);
          return { h: Math.round(field.getBoundingClientRect().height), lh: cs.lineHeight, pt: cs.paddingTop, scrollH: field.scrollHeight };
        });
        log.duzenleKaydet = await page.evaluate(() => {
          const dialog = document.querySelector('section[role="dialog"][data-state="open"]') as HTMLElement | null;
          const submit = dialog?.querySelector('button[type="submit"]')?.getBoundingClientRect();
          const d = dialog?.getBoundingClientRect();
          return submit && d ? { submitTop: Math.round(submit.top), submitBottom: Math.round(submit.bottom), dialogBottom: Math.round(d.bottom), vh: window.innerHeight } : null;
        });
        log.duzenleClose = (await measure(page, 'section[role="dialog"][data-state="open"]')).close;
        await scrollDialog(page, 0.5);
        await snap(page, "gorev-duzenle-orta", vp, theme);
        await scrollDialog(page, 1);
        await snap(page, "gorev-duzenle-alt", vp, theme);
        await closeDialogs(page);
      });

      await step("tekrar-haftalik", async () => {
        await page.evaluate(() => window.scrollTo(0, 0));
        await (await first(page.getByRole("button", { name: "Bu güne görev ekle" }))).click();
        await page.waitForTimeout(900);
        await openDialog(page).getByRole("button", { name: /Ayrıntılar/ }).click();
        await page.waitForTimeout(600);
        const weekly = openDialog(page).getByRole("button", { name: "Seçili günler", exact: true }).first();
        await weekly.scrollIntoViewIfNeeded();
        await weekly.click();
        await page.waitForTimeout(400);
        await openDialog(page).getByRole("group", { name: "Tekrar günleri" }).scrollIntoViewIfNeeded();
        await snap(page, "tekrar-haftalik", vp, theme);
        log.tekrarGunleri = await page.$$eval('section[role="dialog"][data-state="open"] [role="group"][aria-label="Tekrar günleri"] > *', (els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { x: Math.round(r.left), w: Math.round(r.width * 10) / 10, h: Math.round(r.height) };
          }),
        );
        await closeDialogs(page);
      });

      await step("ay", async () => {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.getByRole("button", { name: "Ay", exact: true }).click();
        await page.waitForTimeout(900);
        await snap(page, "ay", vp, theme);
        await page.getByRole("button", { name: "Hafta", exact: true }).click();
        await page.waitForTimeout(600);
      });
      await context.close();
    }

    // Boş hafta (gerçek veri: hesap boş) ≥768'de: ajanda tek başına (P-15).
    if (vp.width >= 768) {
      const { context, page } = await openContext(browser, vp, theme, `plan-sonra-bos ${key}`);
      await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
      await settle(page, 1800);
      await step("bos-hafta", async () => {
        await snap(page, "bos-hafta", vp, theme);
        log.bosAjanda = await page.evaluate(() => {
          const title = document.querySelector("#plan-agenda-title")?.getBoundingClientRect();
          const add = document.querySelector('button[aria-label="Bu güne görev ekle"]')?.getBoundingClientRect();
          return title && add ? { titleX: Math.round(title.left), addX: Math.round(add.left) } : null;
        });
      });
      await context.close();
    }

    // Hızlı ekleme 360'ta: iki özet çipi ve "Ayrıntılar" tek satırda mı (P-8).
    if (vp.width <= 393) {
      const { context, page } = await openContext(browser, vp, theme, `plan-sonra-ekle ${key}`);
      await installData(context, { tasks: "synthetic", calendar: "synthetic" });
      await page.clock.setFixedTime(CLOCK);
      await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
      await settle(page, 1500);
      await step("gorev-ekle-yazili", async () => {
        await (await first(page.getByRole("button", { name: "Görev ekle", exact: true }))).click();
        await page.waitForTimeout(900);
        await openDialog(page).locator("input").first().fill("yarın 15:00 dişçi randevusu her hafta");
        await page.waitForTimeout(700);
        await snap(page, "gorev-ekle-yazili", vp, theme);
        log.ekleRow = await page.$$eval('section[role="dialog"][data-state="open"] form > div:first-of-type > *', (els) =>
          els.map((el) => ({ text: (el as HTMLElement).innerText.slice(0, 20), y: Math.round(el.getBoundingClientRect().top) })),
        );
      });
      await context.close();
    }

    writeFileSync(join(DATA, `plan__${key}.json`), JSON.stringify({ log, notes }, null, 2));
  });
}
