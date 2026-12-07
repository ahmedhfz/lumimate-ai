// Ortak panel (Sheet): panelin kendisi kaydırılamaz, yalnız gövde kayar. Üç uzun panelde (Beslenme "Öğün ekle"
// taslaklı, Bugün "Görevi düzenle", Ayarlar "Lumi'nin belleği") 393 ve 1280'de ölçülür:
// - panelin scrollHeight === clientHeight (taşma yok), gövde kayıyor,
// - gövdedeki derin bir öğeye scrollIntoView / focus() ve bir sr-only öğeye scrollIntoView sonrası panel scrollTop 0
//   ve başlık yerinde.
// Karşılaştırma için aynı sayfada eski kurallar (.lm-sheet overflow:hidden, gövde position:static) geçici stille
// yeniden kurulup aynı ölçüm tekrarlanır ("eski"). Yazma yok: dolu durumlar okuma cevaplarının sahtesiyle.
// Koşu: LIVE_BASE_URL=http://localhost:3001 npm run test:live -- audit/ilerleme-kabuk/07-panel-kaydirma.spec.ts --workers 2

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";
import { fakeMemory } from "../ayarlar/fakes.ts";
import { fakeRead } from "../ayarlar/kit.ts";
import { installFakeParse, PARSE_MAIN } from "../beslenme/fake-data.ts";
import { gotoNutrition } from "../beslenme/helpers.ts";
import { openParsedDraft } from "../beslenme/shared.ts";
import { AFTERNOON, FULL_DAY } from "../bugun/data.ts";
import { openScenario } from "../bugun/lib.ts";
import { auditContext, settle, vp } from "./helpers.ts";

test.describe.configure({ mode: "parallel", timeout: 240_000 });

const OUT = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "sonra", "kabuk");
const OLD_RULES = ".lm-sheet{overflow:hidden!important}.lm-sheet-body{position:static!important}";

function save(name: string, data: unknown) {
  mkdirSync(join(OUT, "_olcum"), { recursive: true });
  writeFileSync(join(OUT, "_olcum", `${name}.json`), JSON.stringify(data, null, 2));
}

async function snap(page: Page, name: string) {
  await page
    .evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => ((el as HTMLElement).style.display = "none")))
    .catch(() => undefined);
  await page.screenshot({ path: join(OUT, `${name}.png`), scale: "css", animations: "disabled" });
}

/** Açık en üstteki panelde ölçüm + kaydırma denemeleri (ölçümden sonra gövde başa döner). */
async function probe(page: Page) {
  return page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const sheets = Array.from(document.querySelectorAll<HTMLElement>('section.lm-sheet[data-state="open"]'));
    const sheet = sheets.at(-1);
    if (!sheet) return null;
    const head = sheet.querySelector<HTMLElement>(".lm-sheet-head")!;
    const body = sheet.querySelector<HTMLElement>(".lm-sheet-body")!;
    const state = () => ({
      sheetScrollTop: Math.round(sheet.scrollTop),
      bodyScrollTop: Math.round(body.scrollTop),
      headTop: Math.round(head.getBoundingClientRect().top - sheet.getBoundingClientRect().top),
    });
    const base = {
      sheet: { scrollHeight: sheet.scrollHeight, clientHeight: sheet.clientHeight, overflow: getComputedStyle(sheet).overflowY },
      body: { scrollHeight: body.scrollHeight, clientHeight: body.clientHeight, position: getComputedStyle(body).position },
      srOnly: body.querySelectorAll(".sr-only").length,
      rest: state(),
    };
    const focusables = Array.from(body.querySelectorAll<HTMLElement>("button, input, textarea, select, a[href]")).filter(
      (el) => el.getClientRects().length > 0 && !el.closest("[inert]"),
    );
    const deep = focusables.at(-1) ?? null;
    const reset = async () => {
      sheet.scrollTop = 0;
      body.scrollTop = 0;
      await frame();
    };
    const results: Record<string, unknown> = { deep: deep ? `${deep.tagName} «${(deep.getAttribute("aria-label") || deep.textContent || "").trim().slice(0, 40)}»` : null };
    if (deep) {
      deep.scrollIntoView({ block: "start", behavior: "instant" as ScrollBehavior });
      await frame();
      results.scrollIntoView = state();
      await reset();
      deep.focus();
      await frame();
      results.focus = state();
      (document.activeElement as HTMLElement | null)?.blur();
      await reset();
    }
    const sr = body.querySelector<HTMLElement>(".sr-only");
    if (sr) {
      sr.scrollIntoView({ block: "end", behavior: "instant" as ScrollBehavior });
      await frame();
      results.srOnlyScrollIntoView = state();
      await reset();
    }
    return { ...base, ...results };
  });
}

async function measureBoth(page: Page, name: string) {
  await page.waitForTimeout(600);
  await snap(page, `panel-kaydirma-${name}`);
  const now = await probe(page);
  const style = await page.addStyleTag({ content: OLD_RULES });
  await page.waitForTimeout(200);
  const old = await probe(page);
  await style.evaluate((node) => (node as Element).remove());
  await page.waitForTimeout(200);
  const after = await probe(page);
  save(`panel-kaydirma-${name}`, { yeni: now, eski: old, yeniTekrar: after });
}

for (const key of ["393", "1280"] as const) {
  test(`panel kaydırma Beslenme öğün ekle taslaklı ${key}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { label: `panel-kaydirma-beslenme-${key}` });
    await installFakeParse(page, [PARSE_MAIN]);
    await gotoNutrition(page);
    await openParsedDraft(page);
    await measureBoth(page, `beslenme-taslak__${key}`);
    await context.close();
  });

  test(`panel kaydırma Bugün görevi düzenle ${key}`, async ({ browser }) => {
    const scenario = await openScenario(browser, key, "acik", `panel-kaydirma-bugun-${key}`, { tasks: FULL_DAY, clock: AFTERNOON });
    const { page } = scenario;
    await page.goto("/dashboard/today");
    await settle(page, 2000);
    const details = page.locator('[aria-label="Sıradaki görev"] button[aria-label$="Ayrıntıları aç"]').filter({ visible: true }).first();
    await details.click();
    await page.locator('section.lm-sheet[data-state="open"]').waitFor();
    await page.waitForTimeout(700);
    await page.locator('[role="dialog"] button').filter({ hasText: /^Düzenle$/ }).filter({ visible: true }).first().click();
    await page.waitForTimeout(900);
    await measureBoth(page, `bugun-duzenle__${key}`);
    await scenario.close();
  });

  test(`panel kaydırma Ayarlar bellek ${key}`, async ({ browser }) => {
    const { context, page } = await auditContext(browser, vp(key), { label: `panel-kaydirma-bellek-${key}` });
    await fakeRead(context, "**/api/ai/memory", fakeMemory());
    await page.goto("/dashboard/settings?tab=ai-memory&open=memory");
    await page.locator('section.lm-sheet[data-state="open"]').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await measureBoth(page, `ayarlar-bellek__${key}`);
    await context.close();
  });
}
