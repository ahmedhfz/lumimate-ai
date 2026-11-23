// Ayarlar UI denetimi düzeltmelerinin "sonra" doğrulaması (S-1 … S-12). Yalnız okuma cevapları sahte; veri yazan
// düğmeye basılmaz (taşıma POST'u kalkanda 503 alır). Görüntüler sonra/ayarlar-ilerleme/, ölçümler
// test-results/fix-ayarlar-olcum/. Yerelde VAPID anahtarı yoksa bildirim "açık" durumu üretilemez (S-1 sentetik ölçülür).
// Çalıştırma (yerel): LIVE_BASE_URL=http://localhost:3001 npx playwright test --config tests/live/playwright.config.ts
//   audit/ayarlar/80-sonra.spec.ts --workers 2 --output ../../test-results/fix-ayarlar

import type { BrowserContext, Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import {
  type CalendarScenario,
  fakeCalendarConnection,
  fakeCalendarFeed,
  fakeCalendarList,
  fakeMemory,
  fakeMemoryVersions,
  fakeNotificationRow,
  fakePersonalApiKeys,
  fakeUsage,
  fakeWeatherLocation,
} from "./fakes.ts";
import { OPEN_SHEET, VIEWPORTS, closeSheet, fakeRead, fakeReadRpc, openAudit, waitAiReady, waitSheet, type Theme } from "./kit.ts";
import { cssOrderConflicts, pause, saveSonra, sonraShot } from "./sonra-kit.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });

// --- Ölçümler ------------------------------------------------------------------------------------------------------

/** Bildirim gruplarındaki her satırın dikey payları (S-1) ve saat çipinin sonraki satıra uzaklığı. */
async function notificationRowGaps(page: Page) {
  return page.evaluate(() => {
    const round = (n: number) => Math.round(n * 10) / 10;
    const groups = ["settings-notifications", "settings-notifications-tasks", "settings-notifications-day", "settings-notifications-nutrition"];
    const rows: unknown[] = [];
    for (const id of groups) {
      const card = document.getElementById(id)?.nextElementSibling;
      if (!card) continue;
      const children = Array.from(card.children) as HTMLElement[];
      children.forEach((row, index) => {
        const r = row.getBoundingClientRect();
        const cs = getComputedStyle(row);
        const label = row.querySelector<HTMLElement>("span[id$='-label'], [class*='prefLabel'], [class*='rowLabel']");
        const lr = label?.getBoundingClientRect();
        const visible = Array.from(row.querySelectorAll<HTMLElement>("*")).filter((el) => el.getBoundingClientRect().height > 0 && !el.closest(".sr-only"));
        const lowest = visible.reduce((max, el) => Math.max(max, el.getBoundingClientRect().bottom), r.top);
        const chips = Array.from(row.querySelectorAll<HTMLElement>("label[class*='timeChip']"));
        const lastChip = chips[chips.length - 1]?.getBoundingClientRect();
        const next = children[index + 1];
        const nextTarget = next?.querySelector<HTMLElement>("button, [role=switch], label[class*='timeChip']") ?? (next?.matches("button") ? next : null);
        rows.push({
          group: id,
          text: (label?.innerText ?? row.innerText).trim().slice(0, 28),
          rowH: round(r.height),
          padTop: cs.paddingTop,
          padBottom: cs.paddingBottom,
          padLeft: cs.paddingLeft,
          labelTopToRowTop: lr ? round(lr.top - r.top) : null,
          contentBottomToRowBottom: round(r.bottom - lowest),
          lastChipBottomToRowBottom: lastChip ? round(r.bottom - lastChip.bottom) : null,
          lastChipToNextTarget: lastChip && nextTarget ? round(nextTarget.getBoundingClientRect().top - lastChip.bottom) : null,
        });
      });
    }
    return rows;
  });
}

/** Bir kartın (section > h2 + kart) satırlarının dolguları. */
async function cardRows(page: Page, sectionId: string) {
  return page.evaluate((id) => {
    const card = document.getElementById(id)?.nextElementSibling;
    return Array.from(card?.children ?? []).map((child) => {
      const el = child as HTMLElement;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const lowest = Array.from(el.querySelectorAll<HTMLElement>("*"))
        .filter((node) => node.getBoundingClientRect().height > 0 && !node.closest(".sr-only"))
        .reduce((max, node) => Math.max(max, node.getBoundingClientRect().bottom), r.top);
      const highest = Array.from(el.querySelectorAll<HTMLElement>("*"))
        .filter((node) => node.getBoundingClientRect().height > 0 && !node.closest(".sr-only"))
        .reduce((min, node) => Math.min(min, node.getBoundingClientRect().top), r.bottom);
      return {
        text: el.innerText.replace(/\s+/g, " ").trim().slice(0, 40),
        h: Math.round(r.height * 10) / 10,
        pt: cs.paddingTop,
        pb: cs.paddingBottom,
        pl: cs.paddingLeft,
        contentTopInset: Math.round((highest - r.top) * 10) / 10,
        contentBottomInset: Math.round((r.bottom - lowest) * 10) / 10,
      };
    });
  }, sectionId);
}

async function scrollToSection(page: Page, id: string, offset = 110) {
  await page.evaluate(
    ({ sectionId, top }) => {
      const el = document.getElementById(sectionId);
      if (el) window.scrollBy(0, el.getBoundingClientRect().top - top);
    },
    { sectionId: id, top: offset },
  );
  await page.waitForTimeout(450);
}

/** Kaynak bağlantılarının (::after ile büyütülmüş) vuruş alanları ve çakışmaları (S-5). */
async function sourceHitAreas(page: Page, scope: string) {
  return page.evaluate((selector) => {
    const root = document.querySelector(selector);
    const links = Array.from(root?.querySelectorAll<HTMLElement>("a[class*='sourceLink']") ?? []);
    const areas = links.map((link) => {
      const r = link.getBoundingClientRect();
      const after = getComputedStyle(link, "::after");
      const px = (v: string) => (v === "auto" ? 0 : parseFloat(v));
      const hit = { top: r.top + px(after.top), bottom: r.bottom - px(after.bottom), left: r.left + px(after.left), right: r.right - px(after.right) };
      return { text: link.textContent?.replace(/\(yeni sekmede açılır\)/, "").trim(), box: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }, hit };
    });
    const overlaps: unknown[] = [];
    for (let i = 0; i < areas.length; i += 1) {
      for (let j = i + 1; j < areas.length; j += 1) {
        const a = areas[i].hit;
        const b = areas[j].hit;
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 0 && h > 0) overlaps.push({ a: areas[i].text, b: areas[j].text, w: Math.round(w), h: Math.round(h) });
      }
    }
    const lineTops = Array.from(new Set(areas.map((area) => area.box.y)));
    return {
      areas: areas.map((area) => ({ ...area, hitH: Math.round(area.hit.bottom - area.hit.top), hitW: Math.round(area.hit.right - area.hit.left) })),
      lines: lineTops.length,
      overlaps,
    };
  }, scope);
}

async function installFilledFakes(context: BrowserContext, calendar: CalendarScenario, usageRemaining: number) {
  await fakeRead(context, "**/api/integrations/google-calendar", fakeCalendarConnection(calendar));
  await fakeRead(context, "**/api/integrations/google-calendar/calendars", fakeCalendarList(calendar), { methods: ["POST"] });
  await fakeReadRpc(context, "get_calendar_feed", fakeCalendarFeed());
  await fakeReadRpc(context, "list_personal_api_keys", fakePersonalApiKeys());
  await fakeRead(context, "**/api/weather/location", fakeWeatherLocation());
  await fakeRead(context, "**/api/ai/usage", fakeUsage(usageRemaining));
  await fakeRead(context, "**/api/ai/memory", fakeMemory());
  await fakeRead(context, "**/api/ai/memory/versions", fakeMemoryVersions());
}

// --- S-1: bildirim ve bellek anahtar satırlarının dolgusu --------------------------------------------------------

const S1_COMBOS: [string, Theme][] = [
  ["393", "acik"],
  ["393", "koyu"],
  ["360", "acik"],
  ["768", "acik"],
  ["1280", "acik"],
];

for (const [vpId, theme] of S1_COMBOS) {
  test(`S-1 dolgu ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const vp = VIEWPORTS[vpId];
    const { context, page } = await openAudit(browser, vp, theme, `sonra-s1-${vpId}-${theme}`, { push: "on" });
    await fakeReadRpc(context, "get_notification_settings", fakeNotificationRow());
    await fakeRead(context, "**/api/ai/memory", fakeMemory());
    await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
    await page.locator("#settings-notifications").waitFor({ timeout: 30_000 });
    await pause(page, 2000);

    // Yerelde NEXT_PUBLIC_VAPID_PUBLIC_KEY yok: cihaz durumu "unconfigured", yalnız "Bu cihazda bildirimler" satırı
    // görünür. Gerçek .item + .pref satırı ölçülür; diğer kalıplar (.help, .placeholder, py-[12px]) aynı sınıflarla kartın
    // içine geçici öğe olarak eklenip gerçek stil sayfalarıyla hesaplanan dolguları ölçülür (sentetik).
    const rows = await notificationRowGaps(page);
    const synthetic = await syntheticItemPadding(page);
    const conflictsGeneral = await cssOrderConflicts(page, ["main"]);
    const suffix = `${vpId}__${theme}`;
    await scrollToSection(page, "settings-notifications");
    await sonraShot(page, `S1-bildirimler-yakin__${suffix}`, { locator: page.locator('section[aria-labelledby="settings-notifications"]') });
    await sonraShot(page, `S1-genel-bildirim-ekran__${suffix}`);

    // AI sekmesi: "Lumi belleği kullansın" (aynı .pref kalıbı)
    await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
    await waitAiReady(page);
    const memoryRows = await cardRows(page, "settings-ai-memory");
    await sonraShot(page, `S1-ai-bellek-yakin__${suffix}`, { locator: page.locator('section[aria-labelledby="settings-ai-memory"]') });
    const conflictsAi = await cssOrderConflicts(page, ["main"]);

    saveSonra(`s1-${vpId}-${theme}.json`, { rows, synthetic, memoryRows, conflictsGeneral, conflictsAi });
    await context.close();
  });
}

/**
 * Bildirim kartına gerçek modül sınıflarıyla geçici satırlar ekler (.item + .pref/.help/.placeholder, .item + py-[12px])
 * ve hesaplanan dolguları döner; sonra kaldırır. Sınıf adları sayfadaki stil kurallarından okunur.
 */
async function syntheticItemPadding(page: Page) {
  return page.evaluate(() => {
    const deviceRow = document.getElementById("settings-notifications")?.nextElementSibling?.firstElementChild as HTMLElement | null;
    if (!deviceRow) return { error: "kart yok" };
    const classes = Array.from(deviceRow.classList);
    const itemClass = classes.find((cls) => /_item$/.test(cls)) ?? null;
    const prefClass = classes.find((cls) => /_pref$/.test(cls)) ?? null;
    const prefix = prefClass?.replace(/pref$/, "") ?? "";
    const exists = (cls: string) =>
      Array.from(document.styleSheets).some((sheet) => {
        try {
          return Array.from(sheet.cssRules).some((rule) => rule instanceof CSSStyleRule && rule.selectorText === `.${cls}`);
        } catch {
          return false;
        }
      });
    const variants: [string, string[]][] = [
      ["item+pref", [itemClass ?? "", prefClass ?? ""]],
      ["item+help", [itemClass ?? "", `${prefix}help`]],
      ["item+placeholder", [itemClass ?? "", `${prefix}placeholder`]],
      ["item+py-[12px]", [itemClass ?? "", "py-[12px]"]],
    ];
    const card = deviceRow.parentElement as HTMLElement;
    const out = variants.map(([name, list]) => {
      const el = document.createElement("div");
      el.className = list.filter(Boolean).join(" ");
      el.textContent = "denetim";
      card.appendChild(el);
      const cs = getComputedStyle(el);
      const result = { name, classes: el.className, classRulesExist: list.filter(Boolean).map((cls) => ({ cls, rule: cls.startsWith("py-") ? "tailwind" : exists(cls) })), pt: cs.paddingTop, pb: cs.paddingBottom, pl: cs.paddingLeft, pr: cs.paddingRight };
      el.remove();
      return result;
    });
    return { itemClass, prefClass, variants: out };
  });
}

// --- Dolu AI sekmesi: S-2, S-3, S-4, S-5, S-6, S-7 ---------------------------------------------------------------

const AI_COMBOS: [string, Theme][] = [
  ["393", "acik"],
  ["360", "acik"],
  ["412", "acik"],
  ["768", "acik"],
  ["1280", "acik"],
  ["393", "koyu"],
  ["1280", "koyu"],
];

for (const [vpId, theme] of AI_COMBOS) {
  test(`AI dolu ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(360_000);
    const vp = VIEWPORTS[vpId];
    const suffix = `${vpId}__${theme}`;
    const { context, page } = await openAudit(browser, vp, theme, `sonra-ai-${vpId}-${theme}`);
    await installFilledFakes(context, "active", 1);
    const store: Record<string, unknown> = {};

    await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
    await waitAiReady(page);
    // Paylaşılan dev sunucusu yükteyken okumalar geç gelebiliyor: bağlantı satırları dolana kadar bekle.
    await page.getByRole("button", { name: "Plan ve Bugün'deki takvimleri seç" }).waitFor({ timeout: 60_000 });
    await pause(page, 600);
    await scrollToSection(page, "settings-ai-connections", 90);
    await sonraShot(page, `S4-baglantilar__${suffix}`);
    await sonraShot(page, `S4-S5-baglantilar-yakin__${suffix}`, { locator: page.locator('section[aria-labelledby="settings-ai-connections"]') });
    store.s4WeatherAlt = await page.evaluate(() => {
      const remove = document.querySelector<HTMLElement>('main button[aria-label="Hava durumu şehrini kaldır"]');
      const primary = remove?.previousElementSibling as HTMLElement | null;
      if (!remove || !primary) return null;
      const a = primary.getBoundingClientRect();
      const b = remove.getBoundingClientRect();
      return { horizontal: Math.round((b.left - a.right) * 10) / 10, vertical: Math.round((b.top - a.bottom) * 10) / 10, primary: primary.innerText.trim() };
    });
    store.s5Row = await sourceHitAreas(page, 'section[aria-labelledby="settings-ai-connections"]');
    store.conflictsAi = await cssOrderConflicts(page, ["main"]);

    // S-2: Plan ve Bugün takvim seçimi (12 sahte takvim, uzun adlar)
    await page.getByRole("button", { name: "Plan ve Bugün'deki takvimleri seç" }).click();
    await waitSheet(page);
    await page.locator(`${OPEN_SHEET} input[type=checkbox]`).first().waitFor({ state: "attached", timeout: 15_000 });
    await pause(page, 500);
    await sonraShot(page, `S2-takvimler-ilk__${suffix}`);
    store.s2 = await page.evaluate((selector) => {
      const sheet = document.querySelector(selector);
      const names = Array.from(sheet?.querySelectorAll<HTMLElement>("label span.text-lm-body") ?? []);
      return names.map((el) => {
        const cs = getComputedStyle(el);
        const lines = Math.round(el.getBoundingClientRect().height / parseFloat(cs.lineHeight));
        return {
          name: el.textContent?.replace(/[^\s@]+@[^\s@]+/g, "<e-posta>").slice(0, 40),
          lines,
          clipped: el.scrollWidth > el.clientWidth + 1 || cs.textOverflow === "ellipsis",
          rowH: Math.round(el.closest("label")?.getBoundingClientRect().height ?? 0),
        };
      });
    }, OPEN_SHEET);
    store.s2Conflicts = await cssOrderConflicts(page, [OPEN_SHEET]);
    await sheetToEnd(page);
    await sonraShot(page, `S2-S3-takvimler-son__${suffix}`);
    store.s3Display = await sheetEnd(page);
    await closeSheet(page);

    // S-7 + S-3: Takvim adresi
    await page.getByRole("button", { name: "Takvim adresini yönet" }).click();
    await waitSheet(page);
    await pause(page, 400);
    await sonraShot(page, `S7-takvim-adresi-ilk__${suffix}`);
    store.s7 = await page.evaluate((selector) => {
      const sheet = document.querySelector(selector);
      const row = sheet?.querySelector<HTMLElement>("[class*='apiKey']");
      if (!row) return null;
      const cs = getComputedStyle(row);
      return { borderTopColor: cs.borderTopColor, borderTopWidth: cs.borderTopWidth, previous: row.previousElementSibling?.className ?? null };
    }, OPEN_SHEET);
    await sheetToEnd(page);
    await sonraShot(page, `S3-takvim-adresi-son__${suffix}`);
    store.s3Feed = await sheetEnd(page);
    await closeSheet(page);

    // S-5: hava durumu şehri paneli
    await page.getByRole("button", { name: /^Hava durumu şehrini değiştir/ }).click();
    await waitSheet(page);
    await pause(page, 400);
    await sheetToEnd(page);
    await sonraShot(page, `S5-hava-panel__${suffix}`);
    store.s5Sheet = await sourceHitAreas(page, OPEN_SHEET);
    await closeSheet(page);

    // S-6 + S-3: kısayollar, "Nasıl kurulur" açık
    await page.getByRole("button", { name: "Ana ekran kısayollarını yönet" }).click();
    await waitSheet(page);
    await page.locator(OPEN_SHEET).getByRole("button", { name: "Nasıl kurulur" }).click();
    await pause(page, 500);
    // Yerelde köken kısa (http://localhost:3001); canlıdaki uzunluğu görmek için yalnız köken metni değiştirilir
    // (<wbr> kırılma noktaları bileşenin ürettiği gibi kalır). Simülasyon.
    store.s6OriginSwapped = await page.evaluate((selector) => {
      let swapped = 0;
      const sheet = document.querySelector(selector);
      for (const code of Array.from(sheet?.querySelectorAll<HTMLElement>("[class*='apiExampleRow'] > code") ?? [])) {
        const first = code.firstChild;
        if (first?.nodeType === Node.TEXT_NODE && /^https?:\/\/localhost(:\d+)?\//.test(first.textContent ?? "")) {
          first.textContent = (first.textContent ?? "").replace(/^https?:\/\/localhost(:\d+)?\//, "https://app.lumimateai.com/");
          swapped += 1;
        }
      }
      return swapped;
    }, OPEN_SHEET);
    await pause(page, 200);
    await page.evaluate((selector) => {
      const panel = document.querySelector<HTMLElement>(selector);
      const sheet = panel?.querySelector<HTMLElement>(".lm-sheet-body") ?? panel;
      const example = sheet?.querySelector<HTMLElement>("[class*='apiExample']");
      if (sheet && example) sheet.scrollTop += example.getBoundingClientRect().top - sheet.getBoundingClientRect().top - 20;
    }, OPEN_SHEET);
    await pause(page, 400);
    await sonraShot(page, `S6-kisayol-ornekler__${suffix}`);
    store.s6 = await page.evaluate((selector) => {
      const sheet = document.querySelector(selector);
      return Array.from(sheet?.querySelectorAll<HTMLElement>("[class*='apiExampleRow'] > code") ?? []).map((code) => {
        // Karakter karakter satırlara ayır (hangi noktadan kırıldığı görünsün).
        const lines = new Map<number, string>();
        const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node.textContent ?? "";
          for (let index = 0; index < text.length; index += 1) {
            const range = document.createRange();
            range.setStart(node, index);
            range.setEnd(node, index + 1);
            const top = Math.round(range.getBoundingClientRect().top);
            lines.set(top, (lines.get(top) ?? "") + text[index]);
          }
        }
        const parts = Array.from(lines.values()).map((line) => line.replace(/^https?:\/\/[^/]+/, "<köken>"));
        return { lines: parts.length, parts, width: Math.round(code.getBoundingClientRect().width) };
      });
    }, OPEN_SHEET);
    await sheetToEnd(page);
    await sonraShot(page, `S3-kisayol-son__${suffix}`);
    store.s3Shortcuts = await sheetEnd(page);
    await closeSheet(page);

    // S-3: Lumi'nin belleği (dolu belge) sonu ve Geçmiş sonu
    await page.getByRole("button", { name: /^Lumi'nin belleği/ }).click();
    await waitSheet(page);
    await pause(page, 400);
    await sheetToEnd(page);
    await sonraShot(page, `S3-bellek-son__${suffix}`);
    store.s3Memory = await sheetEnd(page);
    await page.locator(OPEN_SHEET).getByRole("button", { name: "Geçmiş", exact: true }).click();
    await page.locator(OPEN_SHEET).getByRole("list", { name: "Bellek sürümleri" }).waitFor({ timeout: 15_000 });
    await pause(page, 400);
    await sheetToEnd(page);
    await sonraShot(page, `S3-S8-bellek-gecmis-son__${suffix}`);
    store.s3History = await sheetEnd(page);
    await closeSheet(page);

    saveSonra(`ai-dolu-${vpId}-${theme}.json`, store);
    await context.close();
  });
}

/** Açık panelin kaydırma kabı: ortak Sheet artık gövdeyi kaydırır (.lm-sheet-body); eski yapıda panelin kendisi. */
async function sheetToEnd(page: Page) {
  await page.evaluate((selector) => {
    const sheet = document.querySelector<HTMLElement>(selector);
    const scroller = sheet?.querySelector<HTMLElement>(".lm-sheet-body") ?? sheet;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, OPEN_SHEET);
  await page.waitForTimeout(450);
}

/** Panelin sonuna kaydırılmışken görünen son düğme ve başlıktaki Kapat'ın konumu (S-3). */
async function sheetEnd(page: Page) {
  return page.evaluate((selector) => {
    const panel = document.querySelector<HTMLElement>(selector);
    const sheet = panel?.querySelector<HTMLElement>(".lm-sheet-body") ?? panel;
    if (!panel || !sheet) return null;
    const sr = panel.getBoundingClientRect();
    const buttons = Array.from(sheet.querySelectorAll<HTMLElement>("button")).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== "none";
    });
    const last = buttons[buttons.length - 1];
    const close = panel.querySelector<HTMLElement>('button[aria-label="Kapat"]');
    const cr = close?.getBoundingClientRect();
    const lr = last?.getBoundingClientRect();
    return {
      scrollable: sheet.scrollHeight > sheet.clientHeight + 1,
      lastButton: last ? { text: last.innerText.trim().slice(0, 30), visibleInPanel: lr!.top >= sr.top && lr!.bottom <= sr.bottom + 1, y: Math.round(lr!.top) } : null,
      closeButton: cr && cr.width > 0 ? { y: Math.round(cr.top), visibleInPanel: cr.top >= sr.top && cr.bottom <= sr.bottom } : null,
    };
  }, OPEN_SHEET);
}

// --- S-4 dikey: yeniden bağlanmalı (360/393) ----------------------------------------------------------------------

for (const vpId of ["360", "393"]) {
  test(`S-4 yeniden bağlanmalı ${vpId}`, async ({ browser }) => {
    test.setTimeout(180_000);
    const vp = VIEWPORTS[vpId];
    const { context, page } = await openAudit(browser, vp, "acik", `sonra-reauth-${vpId}`);
    await installFilledFakes(context, "needs_reauth", 0);
    await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
    await waitAiReady(page);
    await scrollToSection(page, "settings-ai-connections", 90);
    await sonraShot(page, `S4-yeniden-baglan-yakin__${vpId}__acik`, { locator: page.locator('section[aria-labelledby="settings-ai-connections"]') });
    const gap = await page.evaluate(() => {
      // Hesap satırının ikincil "Kaldır"ı (hava durumunun "Kaldır"ı ile karışmasın diye erişilebilir adla).
      const second = document.querySelector<HTMLElement>('main button[aria-label^="Kaldır: "]');
      const first = second?.previousElementSibling as HTMLElement | null;
      if (!second || !first) return null;
      const a = first.getBoundingClientRect();
      const b = second.getBoundingClientRect();
      return { first: first.innerText.trim(), horizontal: Math.round((b.left - a.right) * 10) / 10, vertical: Math.round((b.top - a.bottom) * 10) / 10 };
    });
    saveSonra(`s4-reauth-${vpId}.json`, { gap });
    await context.close();
  });
}

// --- S-10: AI sekmesi okuma hataları (393, 360) ------------------------------------------------------------------

for (const vpId of ["393", "360"]) {
  test(`S-10 AI hatalar ${vpId}`, async ({ browser }) => {
    test.setTimeout(180_000);
    const vp = VIEWPORTS[vpId];
    const { context, page } = await openAudit(browser, vp, "acik", `sonra-hata-${vpId}`);
    await fakeRead(context, "**/api/user-preferences", { error: "x" }, { status: 500 });
    await fakeRead(context, "**/api/integrations/google-calendar", { error: "x" }, { status: 500 });
    await fakeRead(context, "**/api/weather/location", { error: "x" }, { status: 500 });
    await fakeRead(context, "**/api/ai/memory", { error: "Bellek yüklenemedi." }, { status: 500 });
    await fakeRead(context, "**/api/ai/usage", { error: "x" }, { status: 500 });
    await fakeReadRpc(context, "get_calendar_feed", { code: "XX000", message: "denetim", details: null, hint: null }, 400);
    await fakeReadRpc(context, "list_personal_api_keys", { code: "XX000", message: "denetim", details: null, hint: null }, 400);
    await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
    await page.getByText("Hava durumu şehri yüklenemedi.").waitFor({ timeout: 30_000 });
    await pause(page, 1500);
    await sonraShot(page, `S10-ai-hatalar-tam__${vpId}__acik`, { full: true });
    const errors = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("main [role=alert]")).map((alert) => {
        const row = alert.parentElement as HTMLElement;
        const title = alert.querySelector("p");
        const button = row.querySelector("button");
        const tr = title?.getBoundingClientRect();
        const br = button?.getBoundingClientRect();
        const rr = row.getBoundingClientRect();
        const cs = getComputedStyle(row);
        return {
          title: title?.textContent,
          titleLines: tr ? Math.round(tr.height / 21) : null,
          buttonBelowText: tr && br ? br.top >= tr.bottom - 1 : null,
          buttonLeftToTextLeft: tr && br ? Math.round(br.left - tr.left) : null,
          pt: cs.paddingTop,
          pb: cs.paddingBottom,
          contentTop: tr ? Math.round(Math.min(tr.top, br?.top ?? tr.top) - rr.top) : null,
          contentBottom: br ? Math.round(rr.bottom - br.bottom) : null,
        };
      }),
    );
    saveSonra(`s10-ai-hatalar-${vpId}.json`, { errors });
    await context.close();
  });
}

// --- S-11: eski bellek taşıma başarısız (POST kalkanda 503) ------------------------------------------------------

test("S-11 bellek taşıma hatası 393", async ({ browser }) => {
  test.setTimeout(180_000);
  const vp = VIEWPORTS["393"];
  const { context, page, shield } = await openAudit(browser, vp, "acik", "sonra-tasima");
  await fakeRead(context, "**/api/ai/memory", fakeMemory({ needsMigration: true }));
  await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
  await waitAiReady(page);
  await page.getByRole("button", { name: /^Lumi'nin belleği/ }).click();
  await waitSheet(page);
  await page.locator(`${OPEN_SHEET} [role=alert]`).waitFor({ timeout: 20_000 });
  await pause(page, 6500); // toast (5 sn) kalksın: panelin kendi durumu görünsün
  await sonraShot(page, "S11-bellek-tasima-hata__393__acik");
  const state = await page.evaluate((selector) => {
    const sheet = document.querySelector(selector);
    const alert = sheet?.querySelector<HTMLElement>("[role=alert]");
    const retry = Array.from(sheet?.querySelectorAll<HTMLElement>("button") ?? []).find((el) => el.innerText.trim() === "Tekrar dene");
    const spinner = sheet?.querySelector("[role=status] .lm-spin");
    return { alert: alert?.innerText ?? null, retry: Boolean(retry), spinner: Boolean(spinner) };
  }, OPEN_SHEET);
  saveSonra("s11-tasima-393.json", {
    state,
    blocked: shield.blocked.filter((entry) => entry.category === "app-ai").map((entry) => ({ method: entry.method, path: new URL(entry.url).pathname })),
  });
  await context.close();
});

// --- S-9: AI tercihi diyaloğu (1280) ------------------------------------------------------------------------------

for (const [vpId, theme] of [
  ["1280", "acik"],
  ["1280", "koyu"],
  ["393", "acik"],
] as [string, Theme][]) {
  test(`S-9 AI tonu ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(180_000);
    const vp = VIEWPORTS[vpId];
    const { context, page } = await openAudit(browser, vp, theme, `sonra-ton-${vpId}-${theme}`);
    await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
    await waitAiReady(page);
    await page.getByRole("button", { name: /^AI tonu: / }).click();
    await waitSheet(page);
    await pause(page, 600);
    await sonraShot(page, `S9-ai-tonu__${vpId}__${theme}`);
    const opts = await page.evaluate((selector) => {
      const sheet = document.querySelector<HTMLElement>(selector);
      return {
        sheetW: Math.round(sheet?.getBoundingClientRect().width ?? 0),
        options: Array.from(sheet?.querySelectorAll<HTMLElement>("button[aria-pressed]") ?? []).map((button) => {
          const desc = button.querySelector<HTMLElement>("[class*='optDesc']");
          const cs = desc ? getComputedStyle(desc) : null;
          return {
            w: Math.round(button.getBoundingClientRect().width),
            h: Math.round(button.getBoundingClientRect().height),
            descFont: cs ? `${cs.fontSize}/${cs.lineHeight}` : null,
            descLines: desc && cs ? Math.round(desc.getBoundingClientRect().height / parseFloat(cs.lineHeight)) : null,
          };
        }),
      };
    }, OPEN_SHEET);
    saveSonra(`s9-ton-${vpId}-${theme}.json`, opts);
    await closeSheet(page);
    // Planlama (açıklamalı ikinci tercih) ve açıklamasız bir tercih (md kalmalı)
    for (const [pattern, name] of [
      [/^Planlama: /, "S9-planlama"],
      [/^Motivasyon: /, "S9-aciklamasiz"],
    ] as const) {
      const row = page.getByRole("button", { name: pattern }).first();
      if (!(await row.count())) continue;
      await row.click();
      await waitSheet(page);
      await pause(page, 500);
      await sonraShot(page, `${name}__${vpId}__${theme}`);
      await closeSheet(page);
    }
    await context.close();
  });
}

// --- S-12: profil satırı iskeleti ---------------------------------------------------------------------------------

test("S-12 profil iskeleti 393", async ({ browser }) => {
  test.setTimeout(180_000);
  const vp = VIEWPORTS["393"];
  const { context, page } = await openAudit(browser, vp, "acik", "sonra-profil");
  await context.route("**/rest/v1/profiles*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, 6_000));
    return route.fallback();
  });
  await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
  const card = page.locator("main button[aria-haspopup=dialog]").first();
  await card.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1200);
  const measureCard = () =>
    page.evaluate(() => {
      const button = document.querySelector<HTMLElement>("main button[aria-haspopup=dialog]");
      const heading = Array.from(document.querySelectorAll<HTMLElement>("main h2")).find((el) => el.textContent?.trim() === "Deneyim");
      return {
        busy: button?.getAttribute("aria-busy"),
        h: Math.round((button?.getBoundingClientRect().height ?? 0) * 10) / 10,
        deneyimTop: Math.round((heading?.getBoundingClientRect().top ?? 0) * 10) / 10,
      };
    });
  const loading = await measureCard();
  await sonraShot(page, "S12-profil-iskelet__393__acik");
  await page.waitForFunction(() => !document.querySelector("main button[aria-busy=true]"), undefined, { timeout: 30_000 });
  await page.waitForTimeout(800);
  const loaded = await measureCard();
  await sonraShot(page, "S12-profil-yuklendi__393__acik");
  saveSonra("s12-profil-393.json", { loading, loaded });
  await context.close();
});
