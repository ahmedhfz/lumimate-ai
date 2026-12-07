// Hedefli doğrulama (393 açık, bildirim açık taklidi + bütün türler açık sahte okuma):
// - .pref / .help satırlarının dikey dolgusu: hangi CSS kuralı kazanıyor (stil sayfası sırası), hesaplanan değerler
// - satır metninin kart kenarına / ayırıcıya uzaklığı, saat çipinin alt ayırıcıya uzaklığı
// - yakın plan (cihaz ölçeğinde) kırpılmış görüntüler

import { join } from "node:path";
import { test } from "../../fixtures.ts";
import { fakeNotificationRow } from "./fakes.ts";
import { SHOTS_DIR, VIEWPORTS, fakeReadRpc, openAudit, saveData, settle, waitAiReady } from "./kit.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });

test("doğrulama: bildirim ve bellek anahtar satırlarının dolgusu 393", async ({ browser }) => {
  test.setTimeout(240_000);
  const vp = VIEWPORTS["393"];
  const { context, page } = await openAudit(browser, vp, "acik", "dogrulama-393", { push: "on" });
  await fakeReadRpc(context, "get_notification_settings", fakeNotificationRow());
  await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
  await settle(page, 2000);
  await page.locator("#settings-notifications-nutrition").waitFor({ timeout: 15_000 });

  const cssOrder = await page.evaluate(() => {
    const pref = document.querySelector<HTMLElement>("#settings-notifications ~ div > div");
    const classes = pref ? Array.from(pref.classList) : [];
    const found: { sheet: number; rule: number; href: string | null; selector: string; padding: string }[] = [];
    Array.from(document.styleSheets).forEach((sheet, sheetIndex) => {
      let rules: CSSRuleList | null = null;
      try {
        rules = sheet.cssRules;
      } catch {
        return;
      }
      const walk = (list: CSSRuleList, prefix = "") => {
        Array.from(list).forEach((rule, ruleIndex) => {
          if (rule instanceof CSSStyleRule) {
            const hit = classes.some((cls) => rule.selectorText.split(/[\s,>+~]+/).some((part) => part === `.${cls}`));
            if (hit && (rule.style.padding || rule.style.paddingTop || rule.style.paddingBottom)) {
              found.push({
                sheet: sheetIndex,
                rule: ruleIndex,
                href: sheet.href ? sheet.href.replace(/^https?:\/\/[^/]+/, "") : null,
                selector: `${prefix}${rule.selectorText}`,
                padding: [rule.style.padding, rule.style.paddingTop, rule.style.paddingBottom].filter(Boolean).join(" | "),
              });
            }
          } else if ("cssRules" in rule && (rule as CSSGroupingRule).cssRules) {
            walk((rule as CSSGroupingRule).cssRules, `@${(rule as CSSMediaRule).conditionText ?? "group"} `);
          }
        });
      };
      if (rules) walk(rules);
    });
    const cs = pref ? getComputedStyle(pref) : null;
    return { classes, computed: cs ? { pt: cs.paddingTop, pb: cs.paddingBottom, pl: cs.paddingLeft } : null, rules: found };
  });

  // Her .pref satırında: etiketin üstü ile satırın üstü, son öğenin altı ile satırın altı arası.
  const rowGaps = await page.evaluate(() => {
    const groups = ["settings-notifications", "settings-notifications-tasks", "settings-notifications-day", "settings-notifications-nutrition"];
    const out: unknown[] = [];
    for (const id of groups) {
      const card = document.getElementById(id)?.nextElementSibling;
      if (!card) continue;
      for (const row of Array.from(card.children) as HTMLElement[]) {
        const r = row.getBoundingClientRect();
        const label = row.querySelector<HTMLElement>("span[id$='-label'], [class*='prefLabel'], [class*='rowLabel']");
        const lr = label?.getBoundingClientRect();
        const descendants = Array.from(row.querySelectorAll<HTMLElement>("*")).filter((el) => el.getBoundingClientRect().height > 0);
        const lowest = descendants.reduce((max, el) => Math.max(max, el.getBoundingClientRect().bottom), r.top);
        const chips = Array.from(row.querySelectorAll<HTMLElement>("label[class*='timeChip']"));
        const lastChip = chips[chips.length - 1]?.getBoundingClientRect();
        out.push({
          group: id,
          text: (label?.innerText ?? row.innerText).trim().slice(0, 28),
          rowH: Math.round(r.height * 10) / 10,
          labelTopToRowTop: lr ? Math.round((lr.top - r.top) * 10) / 10 : null,
          contentBottomToRowBottom: Math.round((r.bottom - lowest) * 10) / 10,
          lastChipBottomToRowBottom: lastChip ? Math.round((r.bottom - lastChip.bottom) * 10) / 10 : null,
        });
      }
    }
    return out;
  });

  // Yakın plan: Bildirimler ve Görevler grupları (cihaz ölçeğinde).
  for (const [id, name] of [
    ["settings-notifications", "yakin-bildirimler"],
    ["settings-notifications-tasks", "yakin-gorevler"],
  ] as const) {
    const section = page.locator(`section[aria-labelledby="${id}"]`);
    await section.scrollIntoViewIfNeeded();
    await page.evaluate((sectionId) => {
      const top = document.getElementById(sectionId)?.getBoundingClientRect().top ?? 0;
      window.scrollBy(0, top - 120);
    }, id);
    await page.waitForTimeout(400);
    await section.screenshot({ path: join(SHOTS_DIR, `${name}__393__acik.png`), animations: "disabled" });
  }

  // AI sekmesi: "Lumi belleği kullansın" (aynı .pref kalıbı) yakın plan.
  await page.getByRole("button", { name: "AI", exact: true }).click();
  await settle(page, 1200);
  await waitAiReady(page);
  const memoryRow = await page.evaluate(() => {
    const card = document.getElementById("settings-ai-memory")?.nextElementSibling;
    return Array.from(card?.children ?? []).map((child) => {
      const el = child as HTMLElement;
      const cs = getComputedStyle(el);
      return { text: el.innerText.trim().slice(0, 26), h: el.getBoundingClientRect().height, pt: cs.paddingTop, pb: cs.paddingBottom };
    });
  });
  await page.locator('section[aria-labelledby="settings-ai-memory"]').screenshot({
    path: join(SHOTS_DIR, "yakin-ai-bellek__393__acik.png"),
    animations: "disabled",
  });

  saveData("70-dogrulama-393.json", { cssOrder, rowGaps, memoryRow });
  await context.close();
});
