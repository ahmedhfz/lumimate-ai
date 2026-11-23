// Bulguların hedefli ölçümleri (getBoundingClientRect / computed style). Dolu gün ve Lumi sonucu SAHTE (fake-data.ts).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../../fixtures.ts";
import { gotoNutrition, MEASURE_DIR, openPage, shoot, type Viewport, VIEWPORTS } from "./helpers.ts";
import { installFakeParse, installFakeReads, istanbulToday, PARSE_MAIN, PARSE_MIXED } from "./fake-data.ts";
import { closeTopSheet, markTopDialog, openParsedDraft, step } from "./shared.ts";

for (const vp of [VIEWPORTS.m360, VIEWPORTS.m393, VIEWPORTS.m412, VIEWPORTS.t768, VIEWPORTS.d1280] as Viewport[]) {
  test(`ölçüm ${vp.name}`, async ({ browser }) => {
    test.setTimeout(600_000);
    const out: Record<string, unknown> = {};
    const errors: string[] = [];
    const today = istanbulToday();
    const { context, page } = await openPage(browser, vp, "acik", "olcum");

    await step(errors, "sayfa", async () => {
      await installFakeReads(page, { filledDays: { [today]: "dolu" }, fillWeek: true });
      await gotoNutrition(page);
      out.page = await page.evaluate(() => {
        const r = (n: number) => Math.round(n * 10) / 10;
        const water = document.querySelector('section[aria-labelledby="nutrition-water-title"]');
        const amount = water?.querySelector("p[aria-live] > span:not(.sr-only)") as HTMLElement | null;
        const addBtn = water?.querySelector('button[aria-label^="+"]') as HTMLElement | null;
        const s = amount ? getComputedStyle(amount) : null;
        const week = Array.from(document.querySelectorAll("section")).find((sec) => sec.querySelector("h2")?.textContent?.trim() === "Son 7 gün");
        const values = week
          ? Array.from(week.querySelectorAll("*")).filter((el) => el.children.length === 0 && /^\d\.\d{3}$/.test((el.textContent || "").trim()))
          : [];
        const vr = values.map((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const b = range.getBoundingClientRect();
          return { t: (el.textContent || "").trim(), left: r(b.left), right: r(b.right), fs: getComputedStyle(el).fontSize };
        });
        const gaps = vr.slice(1).map((v, i) => r(v.left - vr[i].right));
        return {
          waterCard: water ? r(water.getBoundingClientRect().width) : null,
          waterAmount: amount && s ? { text: amount.textContent, w: r(amount.getBoundingClientRect().width), h: r(amount.getBoundingClientRect().height), lh: s.lineHeight, whiteSpace: s.whiteSpace } : null,
          waterAddButton: addBtn ? { w: r(addBtn.getBoundingClientRect().width), h: r(addBtn.getBoundingClientRect().height) } : null,
          weekValues: vr,
          weekValueGaps: gaps,
          minWeekGap: gaps.length ? Math.min(...gaps) : null,
        };
      });
    });

    await step(errors, "detay-makro", async () => {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await installFakeReads(page, { filledDays: { [today]: "fazla" }, fillWeek: true });
      await gotoNutrition(page);
      const result: Record<string, unknown> = {};
      for (const meal of ["Kahvaltı", "Öğle", "Akşam"]) {
        await page.locator(`section[aria-label="Öğünler"] button[aria-label^="${meal}"]`).first().click();
        await page.getByRole("dialog").first().waitFor();
        await page.waitForTimeout(700);
        await markTopDialog(page);
        result[meal] = await page.evaluate(() => {
          const root = document.querySelector("[data-audit-root]")!;
          const legend = Array.from(root.querySelectorAll("p")).find((p) => /Protein/.test(p.textContent || "") && /Yağ/.test(p.textContent || ""));
          if (!legend) return null;
          const rect = legend.getBoundingClientRect();
          const items = Array.from(legend.children).map((c) => Math.round(c.getBoundingClientRect().top));
          return { text: legend.textContent, w: Math.round(rect.width), h: Math.round(rect.height), rows: new Set(items).size };
        });
        await closeTopSheet(page);
      }
      out.detailLegend = result;
    });

    await step(errors, "bos-kutu", async () => {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await gotoNutrition(page);
      await page.getByRole("button", { name: "Yazarak ekle" }).click();
      await page.getByRole("dialog", { name: "Öğün ekle" }).waitFor();
      await page.waitForTimeout(800);
      out.emptyBox = await page.evaluate(() => {
        const ta = document.querySelector('[role="dialog"] textarea') as HTMLTextAreaElement | null;
        if (!ta) return null;
        const s = getComputedStyle(ta);
        const lh = parseFloat(s.lineHeight);
        const box = ta.closest("div.relative") as HTMLElement | null;
        return { taW: Math.round(ta.getBoundingClientRect().width), taH: Math.round(ta.getBoundingClientRect().height), lh, lines: Math.round((ta.getBoundingClientRect().height / lh) * 10) / 10, boxH: box ? Math.round(box.getBoundingClientRect().height) : null, placeholder: ta.placeholder, fieldSizing: s.getPropertyValue("field-sizing") };
      });
      out.sheetGlass = await page.evaluate(() => {
        const sheet = document.querySelector(".lm-sheet") as HTMLElement | null;
        if (!sheet) return null;
        const s = getComputedStyle(sheet);
        return { backdropFilter: s.backdropFilter || s.getPropertyValue("-webkit-backdrop-filter"), background: s.backgroundColor, backgroundImage: s.backgroundImage.slice(0, 120) };
      });
      await closeTopSheet(page);
    });

    await step(errors, "taslak", async () => {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await installFakeParse(page, [PARSE_MAIN, PARSE_MIXED]);
      await gotoNutrition(page);
      await openParsedDraft(page);
      await markTopDialog(page);
      out.draftRows = await page.evaluate(() => {
        const root = document.querySelector("[data-audit-root]")!;
        const rows = Array.from(root.querySelectorAll("li")).filter((li) => li.querySelector('button[data-remove]'));
        return rows.map((li) => {
          const main = li.firstElementChild as HTMLElement;
          const name = main.querySelector(".line-clamp-3") as HTMLElement | null;
          const s = name ? getComputedStyle(name) : null;
          const alt = main.querySelector("button") as HTMLElement | null;
          return {
            name: name?.textContent,
            colW: Math.round(main.getBoundingClientRect().width),
            nameLines: name && s ? Math.round((name.getBoundingClientRect().height / parseFloat(s.lineHeight)) * 10) / 10 : null,
            clipped: name ? name.scrollHeight > name.clientHeight + 1 : null,
            altButtonH: alt ? Math.round(alt.getBoundingClientRect().height) : null,
            rowH: Math.round(li.getBoundingClientRect().height),
          };
        });
      });
      out.slotChips = await page.evaluate(() => {
        const group = document.querySelector('[data-audit-root] [role="group"][aria-label="Öğün"]');
        return group
          ? Array.from(group.querySelectorAll("button")).map((b) => {
              const r = b.getBoundingClientRect();
              const inner = Array.from(b.querySelectorAll("*")).reduce((acc, el) => Math.max(acc, el.getBoundingClientRect().right), 0);
              const innerLeft = Array.from(b.children).reduce((acc, el) => Math.min(acc, el.getBoundingClientRect().left), Infinity);
              return { label: b.textContent, w: Math.round(r.width), h: Math.round(r.height), padL: Math.round(innerLeft - r.left), padR: Math.round(r.right - inner) };
            })
          : null;
      });
      await shoot(page, "olcum-taslak", vp, "acik");
    });

    await step(errors, "kayitli-ust", async () => {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await installFakeReads(page, { library: true });
      await gotoNutrition(page);
      await page.getByRole("button", { name: "Kayıtlı öğün, tarif ya da üründen ekle" }).click();
      await page.getByRole("dialog", { name: "Öğün ekle" }).waitFor();
      await page.waitForTimeout(1800);
      await markTopDialog(page);
      out.savedOpen = await page.evaluate(() => {
        const root = document.querySelector("[data-audit-root]") as HTMLElement;
        const sr = root.getBoundingClientRect();
        const pick = (sel: string) => {
          const el = root.querySelector(sel) as HTMLElement | null;
          if (!el) return null;
          const r = el.getBoundingClientRect();
          const visible = r.height > 0 && getComputedStyle(el).display !== "none";
          return { top: Math.round(r.top), bottom: Math.round(r.bottom), visible, inView: visible && r.bottom > sr.top && r.top < sr.bottom };
        };
        return { scrollTop: root.scrollTop, sheetTop: Math.round(sr.top), title: pick(".lm-sheet-title"), handle: pick(".lm-sheet-handle"), close: pick(".lm-sheet-close") };
      });
    });

    await step(errors, "tarif-sil", async () => {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await installFakeReads(page, { library: true });
      await gotoNutrition(page);
      await page.getByRole("button", { name: "Kayıtlı öğün, tarif ya da üründen ekle" }).click();
      const dialog = page.getByRole("dialog", { name: "Öğün ekle" });
      await dialog.waitFor();
      await page.waitForTimeout(1500);
      await dialog.getByRole("button", { name: "Düzenle" }).nth(1).click();
      await dialog.getByRole("button", { name: /Annemin mercimek çorbası/ }).first().click();
      await page.waitForTimeout(1500);
      out.recipeDelete = await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll("button")).find((b) => (b.textContent || "").trim() === "Tarifi sil");
        if (!btn) return null;
        const icon = btn.querySelector("svg");
        const range = document.createRange();
        const textNode = Array.from(btn.childNodes).find((n) => n.nodeType === 3 && (n.textContent || "").trim());
        if (!icon || !textNode) return { w: Math.round(btn.getBoundingClientRect().width), h: Math.round(btn.getBoundingClientRect().height) };
        range.selectNodeContents(textNode);
        const gap = range.getBoundingClientRect().left - icon.getBoundingClientRect().right;
        const s = getComputedStyle(btn);
        return { w: Math.round(btn.getBoundingClientRect().width), h: Math.round(btn.getBoundingClientRect().height), iconTextGap: Math.round(gap * 10) / 10, columnGap: s.columnGap, display: s.display, cls: btn.className.slice(0, 120) };
      });
    });

    writeFileSync(join(MEASURE_DIR, `_olcum__${vp.name}.json`), JSON.stringify({ errors, ...out }, null, 2));
    await context.close();
  });
}
