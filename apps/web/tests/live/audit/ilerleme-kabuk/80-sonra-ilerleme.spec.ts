// İlerleme UI denetimi düzeltmelerinin "sonra" doğrulaması (K-4, K-5, K-6; K-8 yalnız kayıt için görüntü). Dolu durum
// sahte OKUMA cevaplarıyla (fakes.ts); haftalık değerlendirmenin model ucu asla gerçek uca gitmez (sahte metin).
// Görüntüler .claude/arastirma/ui-denetim/sonra/ayarlar-ilerleme/, ölçümler test-results/fix-ayarlar-olcum/.

import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { cssOrderConflicts, pause, saveSonra, sonraShot } from "../ayarlar/sonra-kit.ts";
import { fakeBusyProgress, fakeWeeklyReview } from "./fakes.ts";
import { auditContext, vp, waitProgressReady, type Density, type Theme } from "./helpers.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });

const OPEN_SHEET = 'section[role="dialog"].lm-sheet[data-state="open"]';

/** " · " ayraçlı parça satırları: her görsel satırın ilk görünen karakteri ayraç mı? (K-4) */
async function separatorLines(page: Page, scope: string, partClassSuffix: string) {
  return page.evaluate(({ root, suffix }) => {
    const parts = Array.from(document.querySelectorAll<HTMLElement>(`${root} span`)).filter((el) =>
      Array.from(el.classList).some((cls) => cls.endsWith(suffix)),
    );
    const byClip = new Map<HTMLElement, HTMLElement[]>();
    for (const part of parts) {
      const clip = part.closest("p") as HTMLElement | null;
      if (!clip) continue;
      byClip.set(clip, [...(byClip.get(clip) ?? []), part]);
    }
    return Array.from(byClip.entries()).map(([clip, list]) => {
      const cr = clip.getBoundingClientRect();
      const lines = new Map<number, { text: string; sepVisibleAtStart: boolean }>();
      for (const part of list) {
        const pr = part.getBoundingClientRect();
        const sep = part.firstElementChild as HTMLElement | null;
        const sr = sep?.getBoundingClientRect();
        const top = Math.round(pr.top);
        const text = (part.textContent ?? "").replace(/\s+/g, " ").trim();
        const entry = lines.get(top);
        if (!entry) {
          // Satırın ilk parçası: ayraç kırpma alanında mı (sağ kenarı kabın sol kenarında ya da solunda)?
          const sepVisibleAtStart = Boolean(sr && sr.right > cr.left + 1);
          lines.set(top, { text, sepVisibleAtStart });
        } else entry.text += ` ${text}`;
      }
      return { lines: Array.from(lines.values()), clipLeft: Math.round(cr.left), clipW: Math.round(cr.width) };
    });
  }, { root: scope, suffix: partClassSuffix });
}

/** Dar ekranı taklit: ayraçlı paragrafları geçici olarak daraltır (kırılma zorlanır), ölçer, görüntü alır, geri alır. */
async function forcedNarrow(page: Page, scope: string, paragraphSuffix: string, partSuffix: string, width: number, shotName: string) {
  await page.evaluate(
    ({ root, suffix, w }) => {
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(`${root} p`))) {
        if (Array.from(el.classList).some((cls) => cls.endsWith(suffix))) el.style.maxWidth = `${w}px`;
      }
    },
    { root: scope, suffix: paragraphSuffix, w: width },
  );
  await page.waitForTimeout(200);
  const result = await separatorLines(page, scope, partSuffix);
  await sonraShot(page, shotName);
  await page.evaluate(
    ({ root, suffix }) => {
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(`${root} p`))) {
        if (Array.from(el.classList).some((cls) => cls.endsWith(suffix))) el.style.maxWidth = "";
      }
    },
    { root: scope, suffix: paragraphSuffix },
  );
  return result;
}

/** Haftalık değerlendirme giriş satırı: başlık satır sayısı, "Yeni" hapı ile metnin bitişi arası (K-5). */
async function entryTitle(page: Page) {
  return page.evaluate(() => {
    const button = Array.from(document.querySelectorAll<HTMLElement>("main button[aria-haspopup=dialog]")).find((el) =>
      el.textContent?.includes("Haftalık değerlendirme"),
    );
    if (!button) return null;
    const title = button.querySelector<HTMLElement>("[class*='entryTitle']");
    const pill = button.querySelector<HTMLElement>("[class*='entryNew']");
    const tail = button.querySelector<HTMLElement>("[class*='entryTitleTail']");
    const textNode = Array.from(tail?.childNodes ?? []).find((node) => node.nodeType === 3);
    let textRight: number | null = null;
    let textTop: number | null = null;
    if (textNode) {
      const range = document.createRange();
      range.selectNodeContents(textNode);
      const rects = Array.from(range.getClientRects());
      const last = rects[rects.length - 1];
      textRight = last?.right ?? null;
      textTop = last?.top ?? null;
    }
    const pr = pill?.getBoundingClientRect();
    const tr = title?.getBoundingClientRect();
    // Tek satır için gereken genişlik: metin (pill hariç) + aralık + hap.
    const probe = document.createElement("span");
    probe.textContent = "Haftalık değerlendirme";
    probe.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap";
    title?.appendChild(probe);
    const textW = probe.getBoundingClientRect().width;
    probe.remove();
    return {
      textW: Math.round(textW * 10) / 10,
      pillW: pr ? Math.round(pr.width * 10) / 10 : null,
      needForOneLine: pr ? Math.round((textW + 8 + pr.width) * 10) / 10 : null,
      rowH: Math.round(button.getBoundingClientRect().height),
      titleLines: tr ? Math.round(tr.height / 21) : null,
      titleW: tr ? Math.round(tr.width) : null,
      pill: Boolean(pill),
      pillGapToText: pr && textRight !== null ? Math.round(pr.left - textRight) : null,
      pillSameLineAsText: pr && textTop !== null ? Math.abs(pr.top + pr.height / 2 - (textTop + 10.5)) < 6 : null,
      pillVerticalOffset: pr && textTop !== null ? Math.round((pr.top + pr.height / 2 - (textTop + 10.5)) * 10) / 10 : null,
    };
  });
}

/** "Son 7 gün" çubukları: genişlik, komşu arası, kart kenarına uzaklık (K-6). */
async function bars(page: Page) {
  return page.evaluate(() => {
    const list = Array.from(document.querySelectorAll<HTMLElement>("main button[data-date]"));
    const card = list[0]?.closest("section, article, div[class*='card']") as HTMLElement | null;
    const cr = card?.getBoundingClientRect();
    const rects = list.map((el) => el.getBoundingClientRect());
    return {
      count: list.length,
      widths: rects.map((r) => Math.round(r.width * 10) / 10),
      heights: rects.map((r) => Math.round(r.height)),
      gaps: rects.slice(1).map((r, index) => Math.round((r.left - rects[index].right) * 10) / 10),
      firstToCardLeft: cr && rects[0] ? Math.round((rects[0].left - cr.left) * 10) / 10 : null,
      lastToCardRight: cr && rects.length ? Math.round((cr.right - rects[rects.length - 1].right) * 10) / 10 : null,
    };
  });
}

const COMBOS: { key: string; theme: Theme; density: Density }[] = [
  { key: "360", theme: "acik", density: "Dengeli" },
  { key: "393", theme: "acik", density: "Dengeli" },
  { key: "412", theme: "acik", density: "Dengeli" },
  { key: "393", theme: "koyu", density: "Dengeli" },
  { key: "360", theme: "acik", density: "Kompakt" },
  { key: "360", theme: "acik", density: "Rahat" },
  { key: "768", theme: "acik", density: "Dengeli" },
  { key: "1280", theme: "acik", density: "Dengeli" },
];

for (const combo of COMBOS) {
  const id = `${combo.key}__${combo.theme}${combo.density === "Dengeli" ? "" : `__${combo.density}`}`;
  test(`ilerleme sonra ${id}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const { context, page } = await auditContext(browser, vp(combo.key), {
      theme: combo.theme,
      density: combo.density,
      label: `sonra-ilerleme-${id}`,
    });
    await fakeBusyProgress(context);
    const weekly = await fakeWeeklyReview(context, { fill: true, ai: "ai" });
    const store: Record<string, unknown> = {};

    await page.goto("/dashboard/progress", { waitUntil: "domcontentloaded" });
    store.ready = await waitProgressReady(page);
    await pause(page, 1500);
    store.entry = await entryTitle(page);
    store.bars = await bars(page);
    await sonraShot(page, `K5-ilerleme-ilk__${id}`);

    // K-6 + K-4b: Son 7 gün, en dolu gün açık
    await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>("main button[data-date]")?.closest("section, article") as HTMLElement | null;
      if (card) window.scrollBy(0, card.getBoundingClientRect().top - 110);
    });
    await pause(page, 500);
    const busiest = await page.evaluate(() => {
      const list = Array.from(document.querySelectorAll<HTMLElement>("main button[data-date]"));
      const values = list.map((el) => Number(el.querySelector("[class*='barValue']")?.textContent || 0));
      return list[values.indexOf(Math.max(...values))]?.dataset.date ?? null;
    });
    if (busiest) await page.locator(`main button[data-date="${busiest}"]`).click();
    await pause(page, 700);
    store.daySummary = await separatorLines(page, "main", "_daySummaryPart");
    await sonraShot(page, `K4-K6-son7gun__${id}`, { locator: page.locator("main button[data-date]").first().locator("xpath=ancestor::section[1]") });
    store.conflictsMain = await cssOrderConflicts(page, ["main"]);

    // K-4a: haftalık değerlendirme paneli (sahte dolu sayılar + sahte Lumi metni)
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }));
    await pause(page, 300);
    const entry = page.locator("main button[aria-haspopup=dialog]", { hasText: "Haftalık değerlendirme" });
    await entry.click();
    await page.locator(`${OPEN_SHEET} ul[aria-label="Haftanın sayıları"]`).waitFor({ timeout: 30_000 });
    await pause(page, 1500);
    store.weeklyRows = await separatorLines(page, OPEN_SHEET, "_rowPart");
    await sonraShot(page, `K4-haftalik-panel__${id}`);
    if (combo.key === "393" && combo.theme === "acik") {
      // Bu haftanın verisiyle Kalori satırı 360'ta da tek satıra sığabiliyor: kırılmayı zorlayıp ayraç kırpmasını ölç.
      store.weeklyRowsForced = await forcedNarrow(page, OPEN_SHEET, "_rowDetail", "_rowPart", 150, `K4-haftalik-zorla-dar__${id}`);
    }
    store.conflictsSheet = await cssOrderConflicts(page, [OPEN_SHEET]);
    store.aiRequests = weekly.aiRequests.length;

    saveSonra(`ilerleme-${id}.json`, store);
    await context.close();
  });
}
