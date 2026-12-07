// Test hesabı: Google Takvim ekranları (yalnız okuma). `npm run test:live:test-account -- calendar-screens.spec.ts`.
//
// Ayarlar → AI → Bağlantılar: bağlı hesaplar, "Plan ve Bugün" takvim listesi (panel açılır, liste Google'dan okunur,
// "Kaydet"e basılmaz), Google Görevler izni notu. Plan ve Bugün'de etkinlik katmanı. Bağlantı yoksa bunu kaydeder ve
// geçer: bağlanmak (Google girişi) kullanıcının işidir. Bağlantıyı koparan, varsayılanı değiştiren ya da seçimi kaydeden
// hiçbir düğmeye basılmaz; spec ayrıca böyle bir isteğin hiç gönderilmediğini denetler (kalkan DELETE'i zaten keser).
//
// Görüntüler `.claude/arastirma/test-hesabi/` altına (repoya girmez). Hesap e-postası ayarlar görüntülerinde görünür
// (arayüzün parçası); loglara ve dosya adlarına e-posta, takvim adı ya da etkinlik başlığı yazılmaz, yalnız sayılar.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Browser, Page, Request, Response } from "@playwright/test";
import { expect, newTestAccountContext, testAccountTest as test, type VerifiedTestAccount } from "../fixtures.ts";
import { repoRoot } from "../paths.ts";

const SHOTS = join(repoRoot(), ".claude", "arastirma", "test-hesabi");
mkdirSync(SHOTS, { recursive: true });

const CONNECTION = "/api/integrations/google-calendar";
const CALENDARS = `${CONNECTION}/calendars`;
const EVENTS = `${CONNECTION}/events`;

type Variant = { name: string; width: number; height: number; mobile: boolean; theme: "acik" | "koyu" };
const VARIANTS: Variant[] = [
  { name: "393", width: 393, height: 873, mobile: true, theme: "acik" },
  { name: "393", width: 393, height: 873, mobile: true, theme: "koyu" },
  { name: "1280", width: 1280, height: 800, mobile: false, theme: "acik" },
];

type ConnectionBody = {
  enabled?: boolean;
  accounts?: Array<{ status?: string; isDefault?: boolean; capabilities?: { calendar?: boolean; tasks?: boolean }; calendarIds?: unknown[] | null }>;
  maxAccounts?: number;
};

type EventsBody = {
  enabled?: boolean;
  status?: string;
  accounts?: Array<{ status?: string; hidden?: boolean; partial?: boolean; error?: string | null }>;
  events?: Array<{ allDay?: boolean; start?: { date?: string } }>;
  calendars?: unknown[];
  partial?: boolean;
  truncated?: boolean;
  hidden?: boolean;
};

const pathIs = (path: string, method: string) => (response: Response) =>
  new URL(response.url()).pathname === path && response.request().method() === method;

async function openVariant(browser: Browser, testAccount: VerifiedTestAccount, variant: Variant, label: string) {
  const { context, shield } = await newTestAccountContext(browser, testAccount, {
    viewport: { width: variant.width, height: variant.height },
    isMobile: variant.mobile,
    hasTouch: variant.mobile,
    deviceScaleFactor: variant.mobile ? 3 : 1,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    reducedMotion: "reduce",
    label: `takvim ${label} ${variant.name} ${variant.theme}`,
  });
  // Tema yalnız tarayıcıda (localStorage), sunucuya yazılmaz.
  await context.addInitScript((mode: string) => {
    try {
      const raw = window.localStorage.getItem("lumimate:settings");
      const stored = raw ? JSON.parse(raw) : {};
      stored.appearanceMode = mode;
      window.localStorage.setItem("lumimate:settings", JSON.stringify(stored));
    } catch {
      // yok say
    }
  }, variant.theme === "koyu" ? "Karanlık" : "Aydınlık");
  const page = await context.newPage();
  page.setDefaultTimeout(25_000);
  return { context, shield, page };
}

/** Takvim bağlantısını değiştiren her istek (PUT seçim, PATCH varsayılan, DELETE kaldır, POST bağlan). */
function watchCalendarWrites(page: Page) {
  const writes: string[] = [];
  page.on("request", (request: Request) => {
    const path = new URL(request.url()).pathname;
    if (!path.startsWith(CONNECTION)) return;
    const method = request.method();
    if (method === "GET") return;
    if (method === "POST" && (path === CALENDARS || path === EVENTS)) return;
    writes.push(`${method} ${path}`);
  });
  return writes;
}

function shot(name: string, variant: Variant) {
  return join(SHOTS, `${name}__${variant.name}__${variant.theme}.png`);
}

function summarizeConnection(body: ConnectionBody) {
  const accounts = body.accounts ?? [];
  return {
    enabled: body.enabled === true,
    accounts: accounts.length,
    statuses: accounts.map((account) => account.status ?? "?"),
    tasks: accounts.map((account) => (account.capabilities?.tasks ? "var" : "yok")),
    selection: accounts.map((account) => (account.calendarIds === null || account.calendarIds === undefined ? "varsayılan" : `${account.calendarIds.length} seçili`)),
    maxAccounts: body.maxAccounts ?? null,
  };
}

function summarizeEvents(body: EventsBody, todayKey: string) {
  const events = body.events ?? [];
  return {
    status: body.status ?? "?",
    accounts: (body.accounts ?? []).map((account) => `${account.status ?? "?"}${account.hidden ? "/gizli" : ""}${account.error ? `/${account.error}` : ""}`),
    events: events.length,
    today: events.filter((event) => event.start?.date === todayKey).length,
    calendars: body.calendars?.length ?? 0,
    partial: body.partial === true,
    truncated: body.truncated === true,
    hidden: body.hidden === true,
  };
}

function istanbulToday() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

test.describe.configure({ mode: "serial" });

test("Ayarlar › Google Takvim: bağlı hesaplar, takvim listesi ve Görevler izni (393 açık/koyu, 1280)", async ({ browser, testAccount }) => {
  test.setTimeout(240_000);

  for (const variant of VARIANTS) {
    const { context, shield, page } = await openVariant(browser, testAccount, variant, "ayarlar");
    try {
      const writes = watchCalendarWrites(page);
      const connection = page.waitForResponse(pathIs(CONNECTION, "GET"), { timeout: 30_000 });
      await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
      expect(new URL(page.url()).pathname, "Giriş ekranına düştü: test oturumu geçersiz").toBe("/dashboard/settings");
      const response = await connection;
      expect(response.status(), "Takvim bağlantı durumu okunamadı").toBeLessThan(400);
      const summary = summarizeConnection((await response.json()) as ConnectionBody);
      console.log(`[takvim] ${variant.name} ${variant.theme} bağlantı: ${JSON.stringify(summary)}`);

      // Ayarlar → AI → "Bağlantılar" bölümü (Google Takvim, takvim adresi, hava, kişisel API).
      const section = page.getByRole("region", { name: "Bağlantılar" });
      await expect(section).toBeVisible();
      await section.scrollIntoViewIfNeeded();
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(600);
      await section.screenshot({ path: shot("takvim-ayarlar", variant), scale: "css", animations: "disabled" });

      if (!summary.enabled) {
        test.info().annotations.push({ type: "takvim", description: "Özellik sunucuda kapalı: bölüm gösterilmiyor." });
        break;
      }
      if (summary.accounts === 0) {
        test.info().annotations.push({ type: "takvim", description: "Test hesabında Google Takvim bağlı değil; bağlanmaya çalışılmadı." });
        await expect(page.getByRole("button", { name: /Google Takvim/ }).first()).toBeVisible();
        console.log("[takvim] test hesabında Google Takvim bağlı DEĞİL; ekranlar ve Plan/Bugün denetimi atlandı.");
        break;
      }

      const list = page.getByRole("list", { name: "Bağlı Google hesapları" });
      await expect(list).toBeVisible();
      await expect(list.getByRole("listitem")).toHaveCount(summary.accounts);

      // "Plan ve Bugün" takvim seçimi paneli: açılır (liste Google'dan okunur), "Kaydet"e basılmadan kapatılır.
      const display = page.getByRole("button", { name: "Plan ve Bugün'deki takvimleri seç" });
      if (await display.isVisible()) {
        const calendars = page.waitForResponse(pathIs(CALENDARS, "POST"), { timeout: 30_000 });
        await display.click();
        const calendarsResponse = await calendars;
        const sheet = page.getByRole("dialog").last();
        await expect(sheet).toBeVisible();
        const body = (await calendarsResponse.json().catch(() => null)) as { accounts?: Array<{ calendars?: unknown[] }> } | null;
        const counts = body?.accounts?.map((account) => account.calendars?.length ?? 0) ?? [];
        console.log(`[takvim] ${variant.name} ${variant.theme} takvim listesi: HTTP ${calendarsResponse.status()}, hesap başına takvim ${JSON.stringify(counts)}, kutu ${await sheet.getByRole("checkbox").count()}`);
        await page.waitForTimeout(600);
        await page.screenshot({ path: shot("takvim-liste", variant), scale: "css", animations: "disabled" });
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
      } else {
        test.info().annotations.push({ type: "takvim", description: "Etkin hesap yok: 'Takvimler' satırı görünmüyor." });
      }

      expect(writes, "Takvim bağlantısını değiştiren istek gönderildi").toEqual([]);
      expect(shield.violations).toEqual([]);
      expect(shield.passed.filter((entry) => entry.path.includes(CONNECTION)), "Takvim yazması geçti").toEqual([]);
    } finally {
      await context.close();
    }
  }
});

test("Plan ve Bugün: Google Takvim etkinlikleri görünür (393 açık, 1280)", async ({ browser, testAccount }) => {
  test.setTimeout(180_000);
  const todayKey = istanbulToday();

  for (const variant of [VARIANTS[0], VARIANTS[2]]) {
    const { context, shield, page } = await openVariant(browser, testAccount, variant, "plan-bugun");
    try {
      const writes = watchCalendarWrites(page);

      const todayEvents = page.waitForResponse(pathIs(EVENTS, "POST"), { timeout: 30_000 });
      await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      expect(new URL(page.url()).pathname).toBe("/dashboard/today");
      const todayResponse = await todayEvents;
      const today = summarizeEvents((await todayResponse.json().catch(() => ({}))) as EventsBody, todayKey);
      console.log(`[takvim] Bugün ${variant.name}: HTTP ${todayResponse.status()} ${JSON.stringify(today)}`);

      if (today.status === "not_connected") {
        test.info().annotations.push({ type: "takvim", description: "Bağlı hesap yok: Plan/Bugün etkinlik katmanı boş." });
        console.log("[takvim] bağlı hesap yok: Plan/Bugün etkinlik denetimi atlandı.");
        break;
      }

      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(800);
      const todaySection = page.getByRole("region", { name: "Bugün takvimde" });
      const todayVisible = await todaySection.isVisible();
      console.log(`[takvim] Bugün ${variant.name}: "Takvimde" bölümü ${todayVisible ? "görünüyor" : "yok"}`);
      if (todayVisible) {
        await todaySection.scrollIntoViewIfNeeded();
        await todaySection.screenshot({ path: shot("takvim-bugun-bolum", variant), scale: "css", animations: "disabled" });
      }
      await page.screenshot({ path: shot("takvim-bugun", variant), fullPage: true, scale: "css", animations: "disabled" });

      const planEvents = page.waitForResponse(pathIs(EVENTS, "POST"), { timeout: 30_000 });
      await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
      const planResponse = await planEvents.catch(() => null);
      if (planResponse) {
        const plan = summarizeEvents((await planResponse.json().catch(() => ({}))) as EventsBody, todayKey);
        console.log(`[takvim] Plan ${variant.name}: HTTP ${planResponse.status()} ${JSON.stringify(plan)}`);
      } else {
        console.log(`[takvim] Plan ${variant.name}: etkinlik isteği gelmedi (önbellekten olabilir)`);
      }
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(800);
      await page.screenshot({ path: shot("takvim-plan", variant), fullPage: true, scale: "css", animations: "disabled" });

      expect(writes, "Takvim bağlantısını değiştiren istek gönderildi").toEqual([]);
      expect(shield.violations).toEqual([]);
    } finally {
      await context.close();
    }
  }
});
