// Asistan: durumlar. Yükleniyor / geçmiş hatası / yanıt alınamadı (sahte geçmiş), gönderilemedi (GERÇEK kalkan: POST
// /api/ai/chat 503), yazıyor-araç-akış-durdur (sayfa içi SAHTE akış; ağa hiçbir şey gitmez), AI hakkı az / bitti (sahte
// /api/ai/usage), çok satırlı yazma alanı ve sayaç, hızlı komut, klavye (kısa pencere), çevrimdışı.

import { test } from "../../fixtures.ts";
import { FAKE_FAIL_THREAD_ID, FAKE_THREAD_ID, USAGE, fakeHistory, todayKey } from "./fake-data.ts";
import { VIEWPORTS, capture, gotoAssistant, openAssistant, shotName, type Theme, type Viewport } from "./helpers.ts";

const V360 = VIEWPORTS["360"];
const V393 = VIEWPORTS["393"];
const V1280 = VIEWPORTS["1280"];
const LIGHT: Theme = "light";

const MULTILINE = [
  "Yarın için şunları ekle:",
  "- Sabah 8'de koşu",
  "- 10:00 diş randevusu",
  "- Öğlen annemi ara",
  "- 15:00 rapor taslağı",
  "- Akşam market alışverişi",
  "- 22:00 kitap okuma",
].join("\n");

function both(fn: (vp: Viewport, theme: Theme) => void, list: [Viewport, Theme][]) {
  for (const [vp, theme] of list) fn(vp, theme);
}

both(
  (vp, theme) =>
    test(`yükleniyor ve geçmiş hatası ${vp.name} ${theme}`, async ({ browser }) => {
      let mode: "slow" | "error" = "slow";
      const { context, page } = await openAssistant(browser, vp, theme, {
        history: () =>
          mode === "slow"
            ? { delayMs: 9000, body: { threadId: null, threads: [], messages: [] } }
            : { status: 500, body: { error: "internal" } },
      });
      try {
        await page.goto("/dashboard/companion", { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(2500);
        await capture(page, shotName("yukleniyor", vp, theme));
        mode = "error";
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForTimeout(3000);
        await capture(page, shotName("gecmis-hatasi", vp, theme));
      } finally {
        await context.close();
      }
    }),
  [
    [V393, LIGHT],
    [V1280, LIGHT],
    [V393, "dark"],
  ],
);

both(
  (vp, theme) =>
    test(`yanıt alınamadı (sahte geçmiş) ${vp.name} ${theme}`, async ({ browser }) => {
      const { context, page } = await openAssistant(browser, vp, theme, { history: fakeHistory(FAKE_FAIL_THREAD_ID) });
      try {
        await gotoAssistant(page);
        await capture(page, shotName("yanit-alinamadi", vp, theme));
      } finally {
        await context.close();
      }
    }),
  [
    [V360, LIGHT],
    [V393, LIGHT],
    [V1280, LIGHT],
  ],
);

both(
  (vp, theme) =>
    test(`gönderilemedi (kalkan 503) ${vp.name} ${theme}`, async ({ browser }) => {
      const { context, page, shield } = await openAssistant(browser, vp, theme);
      try {
        await gotoAssistant(page);
        // Hızlı komut: metni yazma alanına doldurur (göndermez).
        await page.getByRole("group", { name: "Hızlı komutlar" }).getByRole("button").nth(1).click();
        await page.waitForTimeout(400);
        await capture(page, shotName("hizli-komut-doldu", vp, theme));
        const box = page.getByRole("textbox", { name: "Mesaj" });
        await box.fill("Bugün için kısa bir plan yapalım; önce en önemli üç işi sırala, sonra araya mola koy.");
        await page.getByRole("button", { name: "Mesaj gönder" }).click();
        await page.waitForTimeout(2500);
        await capture(page, shotName("gonderilemedi", vp, theme));
        const chat = shield.blocked.filter((b) => b.url.includes("/api/ai/chat"));
        console.log(`[asistan] gönderim kalkanda: ${chat.map((b) => `${b.method} ${b.fakeStatus}`).join(", ")}`);
      } finally {
        await context.close();
      }
    }),
  [
    [V360, LIGHT],
    [V393, LIGHT],
    [V1280, LIGHT],
    [V393, "dark"],
  ],
);

both(
  (vp, theme) =>
    test(`yazıyor / araç / akış / durdur (sayfa içi sahte akış) ${vp.name} ${theme}`, async ({ browser }) => {
      const { context, page } = await openAssistant(browser, vp, theme, { streamChat: true, history: fakeHistory("audit-t3") });
      const today = todayKey();
      const thread = { id: "audit-t3", title: "Su takibi", threadDate: today, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      const usage = { limit: 5, used: 1, remaining: 4, resetsAt: new Date(Date.now() + 3 * 3_600_000).toISOString() };
      try {
        await gotoAssistant(page);
        await page.getByRole("textbox", { name: "Mesaj" }).fill("Bu hafta sonu İzmir'de ne yapabilirim? Hava nasıl olacak?");
        await page.getByRole("button", { name: "Mesaj gönder" }).click();
        await page.waitForTimeout(800);
        await capture(page, shotName("yaziyor", vp, theme));
        await page.waitForTimeout(6000);
        await capture(page, shotName("yaziyor-uzun", vp, theme));
        await page.evaluate(
          ({ thread, usage }) => {
            const w = window as unknown as { __lmPush: (e: string, d: unknown) => void };
            w.__lmPush("start", { threadId: thread.id, thread, usage });
            w.__lmPush("tool_start", { id: "t1", label: "Web'de arıyor…" });
          },
          { thread, usage },
        );
        await page.waitForTimeout(500);
        await capture(page, shotName("arac-calisiyor", vp, theme));
        await page.evaluate(() => {
          const w = window as unknown as { __lmPush: (e: string, d: unknown) => void };
          w.__lmPush("delta", { text: "Hafta sonu İzmir'de hava güneşli görünüyor. Cumartesi sabah Kordon'da yürüyüş, öğleden sonra" });
        });
        await page.waitForTimeout(500);
        await capture(page, shotName("akis", vp, theme));
        await page.evaluate(() => {
          const w = window as unknown as { __lmPush: (e: string, d: unknown) => void };
          w.__lmPush("tool_start", { id: "t2", label: "Görevlere bakıyor…" });
        });
        await page.waitForTimeout(400);
        await capture(page, shotName("akis-arac", vp, theme));
        // Durdur (akış iptal edilir; "Durduruldu").
        await page.waitForTimeout(700);
        await page.getByRole("button", { name: "Yanıtı durdur" }).click();
        await page.waitForTimeout(800);
        await capture(page, shotName("durduruldu", vp, theme));
      } finally {
        await context.close();
      }
    }),
  [
    [V360, LIGHT],
    [V393, LIGHT],
    [V1280, LIGHT],
    [V393, "dark"],
  ],
);

both(
  (vp, theme) =>
    test(`AI hakkı az ve bitti ${vp.name} ${theme}`, async ({ browser }) => {
      for (const level of ["low", "out"] as const) {
        const { context, page } = await openAssistant(browser, vp, theme, { usage: USAGE[level] });
        try {
          await gotoAssistant(page);
          await capture(page, shotName(`hak-${level === "low" ? "az" : "bitti"}`, vp, theme));
          if (level === "out") {
            const { context: c2, page: p2 } = await openAssistant(browser, vp, theme, {
              usage: USAGE.out,
              history: fakeHistory(FAKE_THREAD_ID),
            });
            try {
              await gotoAssistant(p2);
              await capture(p2, shotName("hak-bitti-sohbet", vp, theme));
            } finally {
              await c2.close();
            }
          }
        } finally {
          await context.close();
        }
      }
    }),
  [
    [V360, LIGHT],
    [V393, LIGHT],
    [V1280, LIGHT],
    [V393, "dark"],
  ],
);

both(
  (vp, theme) =>
    test(`çok satırlı yazma alanı, sayaç ve klavye ${vp.name} ${theme}`, async ({ browser }) => {
      const { context, page } = await openAssistant(browser, vp, theme, { history: fakeHistory(FAKE_THREAD_ID) });
      const desktop = vp.width >= 1024;
      try {
        await gotoAssistant(page);
        const box = page.getByRole("textbox", { name: "Mesaj" });
        await box.fill(MULTILINE);
        await page.waitForTimeout(400);
        if (!desktop) await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
        await page.waitForTimeout(300);
        await capture(page, shotName("cok-satir", vp, theme));
        await box.fill("Uzun bir metin. ".repeat(68).slice(0, 1080));
        await page.waitForTimeout(400);
        await capture(page, shotName("sayac", vp, theme));
        if (!desktop) {
          await box.fill("Yarın için şunları ekle:\n- 10:00 diş randevusu\n- Akşam market");
          await page.setViewportSize({ width: vp.width, height: 450 });
          await box.focus();
          await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
          await page.waitForTimeout(500);
          await capture(page, shotName("klavye-cok-satir", vp, theme));
        }
      } finally {
        await context.close();
      }
    }),
  [
    [V360, LIGHT],
    [V393, LIGHT],
    [V1280, LIGHT],
  ],
);

both(
  (vp, theme) =>
    test(`klavye boş sohbet ${vp.name} ${theme}`, async ({ browser }) => {
      const { context, page } = await openAssistant(browser, { ...vp, height: 450 }, theme);
      try {
        await gotoAssistant(page);
        await capture(page, shotName("klavye-bos", vp, theme));
        await page.getByRole("textbox", { name: "Mesaj" }).focus();
        await page.waitForTimeout(400);
        await capture(page, shotName("klavye-bos-odak", vp, theme));
      } finally {
        await context.close();
      }
    }),
  [
    [V360, LIGHT],
    [V393, LIGHT],
  ],
);

both(
  (vp, theme) =>
    test(`çevrimdışı ${vp.name} ${theme}`, async ({ browser }) => {
      const { context, page } = await openAssistant(browser, vp, theme, { history: fakeHistory(FAKE_THREAD_ID) });
      try {
        await gotoAssistant(page);
        await context.setOffline(true);
        await page.evaluate(() => window.dispatchEvent(new Event("offline")));
        await page.waitForTimeout(2500);
        await capture(page, shotName("cevrimdisi", vp, theme));
        // Onay bekleyen kart ("İnternet gerekli" notu).
        const pending = page.locator('[data-action-kind="pending"]').first();
        if (await pending.count()) {
          await pending.scrollIntoViewIfNeeded();
          await page.waitForTimeout(300);
          await capture(page, shotName("cevrimdisi-onay-karti", vp, theme));
        }
        await context.setOffline(false);
      } finally {
        await context.close();
      }
    }),
  [
    [V393, LIGHT],
    [V1280, LIGHT],
  ],
);
