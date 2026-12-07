// Plan denetimi ikinci tur: ekran görüntülerinde görülen aday kusurların tarayıcıda ölçülmesi (sentetik okuma verisi).
// Çalıştırma: npx playwright test --config tests/live/playwright.config.ts tests/live/audit/plan/plan-details.spec.ts \
//   --output ../../test-results/live-plan/artifacts --workers 2

import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { VIEWPORTS, openContext, saveData, settle, shot } from "./audit-kit.ts";
import { TODAY, installData } from "./plan-data.ts";

const WIDTHS = ["360", "393", "412", "768", "1280"];

function dialog(page: Page) {
  return page.locator('section[role="dialog"][data-state="open"]').last();
}

async function clickDay(page: Page, dateKey: string) {
  const day = page.locator(`[role="radio"][data-day="${dateKey}"]`).filter({ visible: true }).first();
  const box = await day.boundingBox();
  await day.click(box ? { position: { x: box.width / 2, y: Math.min(14, box.height / 2) } } : undefined);
  await page.waitForTimeout(700);
}

async function closeDialogs(page: Page) {
  for (let i = 0; i < 3; i += 1) {
    if ((await page.locator('section[role="dialog"][data-state="open"]').count()) === 0) break;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
  }
}

for (const id of WIDTHS) {
  const vp = VIEWPORTS[id];
  test(`Plan ölçüm ${id}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const out: Record<string, unknown> = {};
    const errors: string[] = [];
    const step = async (name: string, fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (error) {
        errors.push(`${name}: ${String(error).split("\n")[0]}`);
      }
    };
    const { context, page } = await openContext(browser, vp, "acik", `plan ölçüm ${id}`);
    await installData(context, { tasks: "synthetic", calendar: "synthetic" });
    await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
    await settle(page, 1800);

    try {
      // M1 / M14: ajanda satırı anatomisi.
      await step("ajanda", async () => {
        await clickDay(page, "2026-11-18");
        out.agenda = await page.evaluate(() => {
          const list = document.querySelector("#plan-agenda-title")?.closest("section")?.querySelector("ul");
          const listRect = list?.getBoundingClientRect();
          const rows = Array.from(list?.querySelectorAll(":scope > li") ?? []).map((li) => {
            const lr = li.getBoundingClientRect();
            const title = li.querySelector<HTMLElement>("[class*='rowTitle'], [class*='title']");
            const time = li.querySelector<HTMLElement>("[class*='rowTime'], [class*='time']");
            const tr = title?.getBoundingClientRect();
            const lh = title ? Number.parseFloat(getComputedStyle(title).lineHeight) : 0;
            return {
              text: (title?.textContent || "").slice(0, 40),
              rowH: Math.round(lr.height),
              titleX: tr ? Math.round(tr.left) : null,
              titleW: tr ? Math.round(tr.width) : null,
              titleLines: tr && lh ? Math.round(tr.height / lh) : null,
              timeX: time ? Math.round(time.getBoundingClientRect().left) : null,
            };
          });
          return { listW: listRect ? Math.round(listRect.width) : null, rows };
        });
        const meta = await page.$$eval("main [class*='metaText']", (els) =>
          els.map((el) => ({ text: (el.textContent || "").slice(0, 60), client: (el as HTMLElement).clientWidth, scroll: (el as HTMLElement).scrollWidth })),
        );
        out.eventMeta = meta;
      });

      // M2 / M3: şerit (telefon) ve ay ızgarası: seçili şişenin etikete uzaklığı, etkinlik halkasının konumu.
      await step("serit", async () => {
        if (vp.width >= 768) return;
        out.strip = await page.evaluate(() => {
          const btn = document.querySelector<HTMLElement>('[role="radio"][data-day="2026-11-18"]');
          if (!btn) return null;
          const label = btn.children[0] as HTMLElement;
          const vial = btn.children[1] as HTMLElement;
          const num = btn.children[2] as HTMLElement;
          const ring = num.querySelector("span") as HTMLElement | null;
          const l = label.getBoundingClientRect();
          const v = vial.getBoundingClientRect();
          const n = num.getBoundingClientRect();
          const r = ring?.getBoundingClientRect();
          return {
            labelBottom: Math.round(l.bottom * 10) / 10,
            vialTop: Math.round(v.top * 10) / 10,
            gapLabelToSelectedVial: Math.round((v.top - l.bottom) * 10) / 10,
            numBox: { w: Math.round(n.width), h: Math.round(n.height) },
            ring: r ? { w: r.width, h: r.height, dxFromNumRight: Math.round((n.right - r.right) * 10) / 10, dyFromNumTop: Math.round((r.top - n.top) * 10) / 10 } : null,
          };
        });
        const other = await page.evaluate(() => {
          const btn = document.querySelector<HTMLElement>('[role="radio"][data-day="2026-11-17"]');
          if (!btn) return null;
          const l = (btn.children[0] as HTMLElement).getBoundingClientRect();
          const v = (btn.children[1] as HTMLElement).getBoundingClientRect();
          return { gapLabelToVial: Math.round((v.top - l.bottom) * 10) / 10 };
        });
        out.stripUnselected = other;
        await shot(page, "olcum-serit-yakın", vp, "acik");
      });

      // M4: tekrarlı görev detayındaki "Tekrar" satırı.
      await step("tekrar-satiri", async () => {
        await clickDay(page, TODAY);
        await page.getByRole("button", { name: /Haftalık plan gözden geçirme.*Ayrıntıları aç/ }).click();
        await page.waitForTimeout(900);
        out.recurrenceRow = await page.evaluate(() => {
          const panel = Array.from(document.querySelectorAll('section[role="dialog"][data-state="open"]')).at(-1);
          if (!panel) return null;
          const rows = Array.from(panel.querySelectorAll<HTMLElement>("div.flex.min-h-\\[46px\\]"));
          const rec = rows.find((row) => (row.textContent || "").includes("Tekrar"));
          if (!rec) return { rows: rows.length };
          const value = rec.lastElementChild as HTMLElement;
          const label = rec.children[1] as HTMLElement;
          const card = rec.parentElement as HTMLElement;
          const rr = rec.getBoundingClientRect();
          const vr = value.getBoundingClientRect();
          const cr = card.getBoundingClientRect();
          return {
            rowH: Math.round(rr.height),
            valueLines: Math.round(vr.height / Number.parseFloat(getComputedStyle(value).lineHeight)),
            valueW: Math.round(vr.width),
            labelW: Math.round(label.getBoundingClientRect().width),
            valueBottomToCardBottom: Math.round((cr.bottom - vr.bottom) * 10) / 10,
            valueTopToRowTop: Math.round((vr.top - rr.top) * 10) / 10,
            cardPadding: getComputedStyle(card).padding,
          };
        });
        await dialog(page).getByRole("button", { name: "Tekrarı düzenle" }).click();
        await page.waitForTimeout(1500);
        // M5: tekrar günleri çipleri.
        out.weekdayChips = await page.$$eval('section[role="dialog"][data-state="open"] [aria-label="Tekrar günleri"] > *', (els) => {
          const rects = els.map((el) => el.getBoundingClientRect());
          const gaps = rects.slice(1).map((r, i) => (Math.abs(r.top - rects[i].top) < 2 ? Math.round((r.left - rects[i].right) * 10) / 10 : null));
          return { w: rects.map((r) => Math.round(r.width)), h: Math.round(rects[0]?.height ?? 0), rows: new Set(rects.map((r) => Math.round(r.top))).size, gaps };
        });
        await closeDialogs(page);
      });

      // M7 / M8: düzenleme formu: uzun ad alanı ve açıklama kutusu.
      await step("duzenle-alanlar", async () => {
        await page.getByRole("button", { name: /Kış lastiklerini.*Ayrıntıları aç/ }).click();
        await page.waitForTimeout(900);
        await dialog(page).getByRole("button", { name: "Düzenle", exact: true }).click();
        await page.waitForTimeout(1000);
        out.editFields = await page.evaluate(() => {
          const panel = Array.from(document.querySelectorAll('section[role="dialog"][data-state="open"]')).at(-1)!;
          const input = panel.querySelector<HTMLInputElement>("input:not([type])") || panel.querySelector<HTMLInputElement>("input[type='text']");
          const area = panel.querySelector<HTMLTextAreaElement>("textarea");
          const areaCs = area ? getComputedStyle(area) : null;
          let lastLineGap: number | null = null;
          if (area) {
            // Son satırın alt kenarı ile kutunun alt kenarı arası (kaydırma başta).
            const r = area.getBoundingClientRect();
            const lh = Number.parseFloat(areaCs!.lineHeight);
            const pt = Number.parseFloat(areaCs!.paddingTop);
            const visibleLines = (area.clientHeight - pt) / lh;
            lastLineGap = Math.round((visibleLines - Math.floor(visibleLines)) * lh * 10) / 10;
            void r;
          }
          return {
            title: input ? { clientW: input.clientWidth, scrollW: input.scrollWidth, valueLen: input.value.length, fontSize: getComputedStyle(input).fontSize } : null,
            description: area
              ? {
                  clientH: area.clientHeight,
                  scrollH: area.scrollHeight,
                  maxH: areaCs!.maxHeight,
                  padding: `${areaCs!.paddingTop} / ${areaCs!.paddingBottom}`,
                  lineHeight: areaCs!.lineHeight,
                  partialLastLinePx: lastLineGap,
                }
              : null,
          };
        });
        await shot(page, "olcum-duzenle-ust", vp, "acik");
        await closeDialogs(page);
      });

      // M12: hızlı ekleme çip satırı (Ayrıntılar alt satıra düşüyor mu).
      await step("hizli-ekle", async () => {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.getByRole("button", { name: "Görev ekle", exact: true }).filter({ visible: true }).first().click();
        await page.waitForTimeout(900);
        await dialog(page).locator("input").first().fill("yarın 15:00 dişçi randevusu");
        await page.waitForTimeout(600);
        out.quickRow = await page.evaluate(() => {
          const panel = Array.from(document.querySelectorAll('section[role="dialog"][data-state="open"]')).at(-1)!;
          const buttons = Array.from(panel.querySelectorAll<HTMLElement>("button")).filter((b) => /Tarih:|Saat:|Ayrıntılar/.test(b.getAttribute("aria-label") || b.textContent || ""));
          return buttons.map((b) => {
            const r = b.getBoundingClientRect();
            return { name: (b.getAttribute("aria-label") || b.textContent || "").slice(0, 30), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
          });
        });
        await closeDialogs(page);
      });

      // M10 / M11: ≥768 düzen: ajanda ve "Bu hafta" sütunları, pano kolonları.
      await step("genis-duzen", async () => {
        if (vp.width < 768) return;
        await clickDay(page, TODAY);
        out.wide = await page.evaluate(() => {
          const agenda = document.querySelector("#plan-agenda-title")?.closest("section") as HTMLElement | null;
          const load = agenda?.parentElement?.children[1] as HTMLElement | undefined;
          const a = agenda?.getBoundingClientRect();
          const l = load?.getBoundingClientRect();
          const cols = Array.from(document.querySelectorAll<HTMLElement>("main section[aria-label='Hafta görünümü'] [role='radio']")).map((c) => Math.round(c.getBoundingClientRect().width));
          const chipTitles = Array.from(document.querySelectorAll<HTMLElement>("main [data-task-id] > span:last-child")).map((t) => ({
            w: Math.round(t.getBoundingClientRect().width),
            clamped: t.scrollHeight > t.clientHeight + 1,
          }));
          return {
            agenda: a ? { x: Math.round(a.left), w: Math.round(a.width), h: Math.round(a.height) } : null,
            load: l ? { x: Math.round(l.left), w: Math.round(l.width), h: Math.round(l.height) } : null,
            emptyBesideAgenda: a && l ? Math.round(a.height - l.height) : null,
            boardCols: cols,
            chipTitleW: chipTitles.length ? Math.min(...chipTitles.map((c) => c.w)) : null,
            chipsClamped: chipTitles.filter((c) => c.clamped).length,
            chips: chipTitles.length,
          };
        });
      });

      // Ay görünümü (1280): ajanda ilk ekranda mı, gün seçince kayıyor mu.
      await step("ay-ajanda", async () => {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.getByRole("button", { name: "Ay", exact: true }).click();
        await page.waitForTimeout(900);
        const before = await page.evaluate(() => {
          const t = document.querySelector("#plan-agenda-title")!.getBoundingClientRect();
          return { agendaTitleTop: Math.round(t.top), vh: window.innerHeight, scrollY: Math.round(window.scrollY) };
        });
        await clickDay(page, "2026-11-25");
        await page.waitForTimeout(900);
        const after = await page.evaluate(() => {
          const t = document.querySelector("#plan-agenda-title")!.getBoundingClientRect();
          return { agendaTitleTop: Math.round(t.top), scrollY: Math.round(window.scrollY) };
        });
        out.monthAgenda = { before, after };
        await shot(page, "olcum-ay-gun-secimi", vp, "acik");
        await page.getByRole("button", { name: "Hafta", exact: true }).click();
        await page.waitForTimeout(600);
      });
    } finally {
      out.errors = errors;
      saveData(`detay-${id}.json`, out);
      await context.close();
    }

    // M9: takvim yenilenmeli notu ve alt gezinme.
    await step("yenile-notu", async () => {
      if (vp.width >= 1024) return;
      const ctx = await openContext(browser, vp, "acik", `plan ölçüm ${id} yenile`);
      await installData(ctx.context, { tasks: "synthetic", calendar: "needs_reauth" });
      await ctx.page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
      await settle(ctx.page, 1800);
      await ctx.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await ctx.page.waitForTimeout(500);
      const note = await ctx.page.evaluate(() => {
        const link = Array.from(document.querySelectorAll<HTMLElement>("main a")).find((a) => a.textContent?.trim() === "Ayarlar");
        const nav = document.querySelector("nav[aria-label='Ana menü']");
        const lr = link?.getBoundingClientRect();
        const nr = nav?.getBoundingClientRect();
        const cx = lr ? lr.left + lr.width / 2 : 0;
        const hitBottom = lr ? document.elementFromPoint(cx, lr.bottom - 2) : null;
        return {
          link: lr ? { top: Math.round(lr.top), bottom: Math.round(lr.bottom), h: Math.round(lr.height) } : null,
          navTop: nr ? Math.round(nr.top) : null,
          overlapPx: lr && nr ? Math.round(lr.bottom - nr.top) : null,
          bottomHit: hitBottom ? `${hitBottom.tagName} ${(hitBottom.getAttribute("aria-label") || hitBottom.textContent || "").slice(0, 30)}` : null,
          scrollY: Math.round(window.scrollY),
          maxScroll: document.documentElement.scrollHeight - window.innerHeight,
        };
      });
      await shot(ctx.page, "olcum-yenile-notu-alt", vp, "acik");
      saveData(`detay-${id}-yenile.json`, note);
      await ctx.context.close();
    });
  });
}
