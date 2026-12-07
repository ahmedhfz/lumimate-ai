// UI denetimi düzeltmelerinin "sonra" doğrulaması (Ayarlar + İlerleme): görüntüler `.claude/arastirma/ui-denetim/sonra/
// ayarlar-ilerleme/`a, ölçümler gitignore'daki `test-results/fix-ayarlar-olcum/`a yazılır. Gizli değerler (anahtar ön eki,
// takvim adresi) görüntüde maskelenir. Ayrıca stil sırasına bağlı ezilme taraması (cssOrderConflicts).

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { repoRoot } from "../../paths.ts";
import { secretMasks } from "./kit.ts";

export const SONRA_DIR = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "sonra", "ayarlar-ilerleme");
// Playwright `--output` klasörünü her koşuda temizler: ölçümler onun dışında durur.
export const SONRA_DATA_DIR = join(repoRoot(), "test-results", "fix-ayarlar-olcum");

export async function sonraShot(page: Page, name: string, opts: { full?: boolean; locator?: ReturnType<Page["locator"]> } = {}) {
  mkdirSync(SONRA_DIR, { recursive: true });
  const path = join(SONRA_DIR, `${name}.png`);
  if (opts.locator) {
    await opts.locator.screenshot({ path, animations: "disabled", caret: "hide", mask: secretMasks(page), maskColor: "#ff00ff" });
  } else {
    await page.screenshot({
      path,
      fullPage: Boolean(opts.full),
      scale: "css",
      animations: "disabled",
      caret: "hide",
      mask: secretMasks(page),
      maskColor: "#ff00ff",
    });
  }
  return path;
}

export function saveSonra(name: string, data: unknown) {
  mkdirSync(SONRA_DATA_DIR, { recursive: true });
  writeFileSync(join(SONRA_DATA_DIR, name), JSON.stringify(data, null, 2));
}

/** networkidle bu hedefte oluşmaz; kısa bekleme + yazı tipleri. */
export async function pause(page: Page, ms = 900) {
  await page.evaluate(() => document.fonts?.ready).catch(() => undefined);
  await page.waitForTimeout(ms);
}

/**
 * Stil sırasına bağlı ezilme taraması: `rootSelector` altındaki her öğede, aynı özelliği EŞİT özgüllükle ve FARKLI
 * stil sayfalarından yazan kurallar (önemlilik aynı, değer farklı). Kazananı yalnız sayfaların yüklenme sırası belirler;
 * dev ile production arasında değişebilir. Aynı sayfadaki kurallar (kaynak sırası belirli) sayılmaz.
 */
export async function cssOrderConflicts(page: Page, rootSelectors: string[]) {
  return page.evaluate((selectors) => {
    type Rule = { sheet: number; order: number; selectorText: string; style: CSSStyleDeclaration; href: string };
    const rules: Rule[] = [];
    let order = 0;
    const walk = (list: CSSRuleList, sheet: number, href: string) => {
      for (const rule of Array.from(list)) {
        if (rule instanceof CSSStyleRule) {
          rules.push({ sheet, order: order++, selectorText: rule.selectorText, style: rule.style, href });
          if (rule.cssRules?.length) walk(rule.cssRules, sheet, href);
        } else if (rule instanceof CSSMediaRule) {
          if (window.matchMedia(rule.conditionText).matches) walk(rule.cssRules, sheet, href);
        } else if (rule instanceof CSSSupportsRule) {
          if (CSS.supports(rule.conditionText)) walk(rule.cssRules, sheet, href);
        } else if ("cssRules" in rule && (rule as CSSGroupingRule).cssRules) {
          walk((rule as CSSGroupingRule).cssRules, sheet, href);
        }
      }
    };
    Array.from(document.styleSheets).forEach((sheet, index) => {
      try {
        walk(sheet.cssRules, index, sheet.href ? sheet.href.replace(/^https?:\/\/[^/]+/, "") : `inline#${index}`);
      } catch {
        /* çapraz köken */
      }
    });

    const splitTop = (text: string, sep: string) => {
      const out: string[] = [];
      let depth = 0;
      let current = "";
      for (const ch of text) {
        if (ch === "(" || ch === "[") depth += 1;
        if (ch === ")" || ch === "]") depth -= 1;
        if (ch === sep && depth === 0) {
          out.push(current.trim());
          current = "";
        } else current += ch;
      }
      if (current.trim()) out.push(current.trim());
      return out;
    };
    const specificity = (selector: string): number[] => {
      let a = 0;
      let b = 0;
      let c = 0;
      let rest = selector;
      // :where() sıfır; :is/:not/:has en özgül argüman.
      rest = rest.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, "");
      rest = rest.replace(/:(is|not|has)\(((?:[^()]|\([^()]*\))*)\)/g, (_m, _n, inner: string) => {
        const best = splitTop(inner, ",")
          .map(specificity)
          .sort((x, y) => y[0] - x[0] || y[1] - x[1] || y[2] - x[2])[0] ?? [0, 0, 0];
        a += best[0];
        b += best[1];
        c += best[2];
        return " ";
      });
      a += (rest.match(/#[\w-]+/g) ?? []).length;
      b += (rest.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+(\([^)]*\))?/g) ?? []).length;
      c += (rest.match(/(^|[\s>+~(])[a-zA-Z][\w-]*/g) ?? []).length + (rest.match(/::[\w-]+/g) ?? []).length;
      return [a, b, c];
    };
    const cmp = (x: number[], y: number[]) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    const logical: Record<string, string> = {
      "padding-inline-start": "padding-left",
      "padding-inline-end": "padding-right",
      "padding-block-start": "padding-top",
      "padding-block-end": "padding-bottom",
      "margin-inline-start": "margin-left",
      "margin-inline-end": "margin-right",
      "margin-block-start": "margin-top",
      "margin-block-end": "margin-bottom",
      "inset-inline-start": "left",
      "inset-inline-end": "right",
      "inset-block-start": "top",
      "inset-block-end": "bottom",
    };
    const describe = (el: Element) => {
      const cls = typeof el.className === "string" ? el.className.split(/\s+/).filter(Boolean).slice(0, 4).join(".") : "";
      return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}`;
    };

    const found = new Map<string, Record<string, unknown>>();
    for (const selector of selectors) {
      for (const root of Array.from(document.querySelectorAll(selector))) {
        for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
          type Decl = { rule: Rule; spec: number[]; value: string; important: boolean; matched: string };
          const byProp = new Map<string, Decl[]>();
          for (const rule of rules) {
            let best: number[] | null = null;
            let matched = "";
            for (const part of splitTop(rule.selectorText, ",")) {
              if (part.includes("::")) continue;
              try {
                if (!el.matches(part)) continue;
              } catch {
                continue;
              }
              const spec = specificity(part);
              if (!best || cmp(spec, best) > 0) {
                best = spec;
                matched = part;
              }
            }
            if (!best) continue;
            for (let index = 0; index < rule.style.length; index += 1) {
              const raw = rule.style[index];
              if (raw.startsWith("--")) continue;
              const prop = logical[raw] ?? raw;
              const list = byProp.get(prop) ?? [];
              list.push({
                rule,
                spec: best,
                value: rule.style.getPropertyValue(raw).trim(),
                important: rule.style.getPropertyPriority(raw) === "important",
                matched,
              });
              byProp.set(prop, list);
            }
          }
          for (const [prop, decls] of byProp) {
            if (decls.length < 2) continue;
            const sorted = [...decls].sort(
              (x, y) => Number(x.important) - Number(y.important) || cmp(x.spec, y.spec) || x.rule.sheet - y.rule.sheet || x.rule.order - y.rule.order,
            );
            const winner = sorted[sorted.length - 1];
            for (const decl of sorted.slice(0, -1)) {
              if (decl.important !== winner.important || cmp(decl.spec, winner.spec) !== 0) continue;
              if (decl.rule.sheet === winner.rule.sheet || decl.value === winner.value) continue;
              const key = `${prop}|${winner.matched}|${decl.matched}`;
              const entry = found.get(key) ?? {
                property: prop,
                winner: `${winner.matched} { ${winner.value} } @${winner.rule.href}`,
                loser: `${decl.matched} { ${decl.value} } @${decl.rule.href}`,
                element: describe(el),
                count: 0,
              };
              entry.count = (entry.count as number) + 1;
              found.set(key, entry);
            }
          }
        }
      }
    }
    return Array.from(found.values());
  }, rootSelectors);
}
