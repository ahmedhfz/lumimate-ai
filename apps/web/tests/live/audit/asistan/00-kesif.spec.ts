// Asistan denetimi: keşif. Gerçek hesabın sohbet listesini ve her sohbetin geçmişini YALNIZ OKUR (GET /api/ai/chat),
// hangi sohbette hangi kart türü (eylem, kaynak, bellek, uzun metin) olduğunu özetler. Model çağrısı yok.

import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../paths.ts";
import { expect, newLiveContext, test } from "../../fixtures.ts";

const outDir = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "shots", "asistan");

test("keşif: sohbet listesi ve kart türleri", async ({ browser }) => {
  mkdirSync(outDir, { recursive: true });
  const { context, shield } = await newLiveContext(browser, {
    viewport: { width: 393, height: 873 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    reducedMotion: "reduce",
    label: "asistan-kesif",
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lumimate:settings", JSON.stringify({ appearanceMode: "Aydınlık" }));
    } catch {}
  });
  const page = await context.newPage();
  await page.goto("/dashboard/companion", { waitUntil: "domcontentloaded" });
  expect(new URL(page.url()).pathname).toBe("/dashboard/companion");
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(1500);

  const intro = await page.locator('[role="dialog"][aria-modal="true"]').count();
  await page.screenshot({ path: join(outDir, "_kesif__393__light.png") });

  const summary = await page.evaluate(async () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
    const first = await fetch(`/api/ai/chat?date=${today}`).then((r) => r.json());
    const threads = (first.threads ?? []) as { id: string; title: string; threadDate: string }[];
    const out: Record<string, unknown>[] = [];
    for (const thread of threads.slice(0, 60)) {
      const data = await fetch(`/api/ai/chat?date=${thread.threadDate}&threadId=${thread.id}`).then((r) => r.json());
      const messages = (data.messages ?? []) as {
        role: string;
        content: string;
        actions?: { domain?: string; status?: string; risk?: string; clientLink?: unknown; diff?: unknown[]; lines?: unknown[] }[];
        sources?: unknown[];
        memoryAction?: { status?: string } | null;
      }[];
      const actions = messages.flatMap((m) => m.actions ?? []);
      out.push({
        id: thread.id,
        date: thread.threadDate,
        titleLen: (thread.title ?? "").length,
        msgs: messages.length,
        maxLen: Math.max(0, ...messages.map((m) => m.content.length)),
        lines: Math.max(0, ...messages.map((m) => m.content.split("\n").length)),
        hasList: messages.some((m) => /\n\s*([-*•]|\d+\.)\s/.test(m.content)),
        hasBold: messages.some((m) => m.content.includes("**")),
        hasUrl: messages.some((m) => /https?:\/\//.test(m.content)),
        hasTable: messages.some((m) => /\|.*\|/.test(m.content)),
        hasCode: messages.some((m) => m.content.includes("```")),
        sources: messages.reduce((n, m) => n + (m.sources?.length ?? 0), 0),
        memory: messages.filter((m) => m.memoryAction).length,
        actions: actions.map((a) => `${a.domain}/${a.status}/${a.risk}${a.clientLink ? "/link" : ""}${a.diff?.length ? `/diff${a.diff.length}` : ""}`),
      });
    }
    return { today, threadCount: threads.length, todayMsgs: (first.messages ?? []).length, todayThread: first.threadId, threads: out };
  });

  const usage = await page.evaluate(async () => fetch("/api/ai/usage").then((r) => r.json()).catch(() => null));
  writeFileSync(
    join(repoRoot(), "test-results", "live-asistan-kesif.json"),
    JSON.stringify({ intro, usage, ...summary, blocked: shield.blocked.map((b) => `${b.category} ${b.method} ${b.rpc ?? b.table ?? new URL(b.url).pathname}`) }, null, 2),
  );
  await context.close();
});
