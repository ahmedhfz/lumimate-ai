import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { newLiveContext } from "../../apps/web/tests/live/fixtures.ts";
import { hasE2ECredentials, loginWithE2EUser } from "./helpers/auth";

type ResponsiveViewport = {
  name: string;
  width: number;
  height: number;
};

type StorageState = Exclude<BrowserContextOptions["storageState"], string | undefined>;

// Tailwind breakpoint sınırlarını (sm 640, md 768, lg 1024, xl 1280, 2xl 1536) ve yaygın cihazları kapsar.
const VIEWPORTS: ResponsiveViewport[] = [
  { name: "m320", width: 320, height: 568 },
  { name: "m360", width: 360, height: 740 },
  { name: "m390", width: 390, height: 844 },
  { name: "m430", width: 430, height: 932 },
  { name: "t768", width: 768, height: 1024 },
  { name: "t820", width: 820, height: 1180 },
  { name: "t1024", width: 1024, height: 768 },
  { name: "d1280", width: 1280, height: 800 },
  { name: "d1440", width: 1440, height: 900 },
  { name: "d1536", width: 1536, height: 864 },
  { name: "d1920", width: 1920, height: 1080 },
];

// "/" ve "/onboarding" yalnız yönlendirir (auth-session ve onboarding spec'leri doğrular); ölçülecek sayfaları yok.
const PUBLIC_ROUTES = [
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/gizlilik",
];

// /dashboard/streak, /reports ve /suggestions İlerleme'ye yönlendiği için matriste yok (yönlendirme testte hata sayılır).
const DASHBOARD_ROUTES = [
  "/dashboard/today",
  "/dashboard/day-flow",
  "/dashboard/plan",
  "/dashboard/companion",
  "/dashboard/nutrition",
  "/dashboard/progress",
  "/dashboard/settings",
];

// Opsiyonel: ekran görüntüsü + ölçüm JSON'u yazılacak klasör ve route/viewport filtreleri.
const outputDir = process.env.RESPONSIVE_OUTPUT_DIR;
const authStatePath = process.env.RESPONSIVE_AUTH_STATE;
// Kayıtlı canlı oturum (`npm run session:login`, docs/AI_QA_PLAYWRIGHT.md): dashboard route'ları o oturumla ve yazma
// kalkanı altında açılır; E2E kimlik bilgisi gerekmez, oturum düşerse yeniden giriş denenmez (test düşer).
const liveSession = process.env.RESPONSIVE_LIVE_SESSION === "1";
const routeFilter = parseList(process.env.RESPONSIVE_ROUTES);
const viewportFilter = parseList(process.env.RESPONSIVE_VIEWPORTS);

const viewports = VIEWPORTS.filter((viewport) => !viewportFilter || viewportFilter.includes(viewport.name));

let cachedAuthState: StorageState | undefined;

test.describe("responsive layout", () => {
  // 13 route × 11 viewport (~143 test, birkaç dakika); hosted release smoke'u uzatmamak için açıkça istenince koşar.
  test.skip(process.env.RESPONSIVE_E2E !== "1", "Responsive matris yalnız RESPONSIVE_E2E=1 ile koşar.");

  test.describe("public routes", () => {
    for (const route of selectRoutes(PUBLIC_ROUTES)) {
      for (const viewport of viewports) {
        test(`${route} @ ${viewport.name}`, async ({ browser }) => {
          const context = await browser.newContext(contextOptions(viewport, projectStorageState()));

          try {
            await checkRoute(await openRoute(context, route), route, viewport);
          } finally {
            await context.close();
          }
        });
      }
    }
  });

  test.describe("dashboard routes", () => {
    test.skip(
      !liveSession && !hasE2ECredentials,
      "E2E_USER_EMAIL ve E2E_USER_PASSWORD olmadan authenticated E2E testleri skip edilir.",
    );

    for (const route of selectRoutes(DASHBOARD_ROUTES)) {
      for (const viewport of viewports) {
        test(`${route} @ ${viewport.name}`, async ({ browser }) => {
          if (liveSession) {
            const { context } = await newLiveContext(browser, { ...contextOptions(viewport), label: `${route} @ ${viewport.name}` });

            try {
              await checkRoute(await openRoute(context, route), route, viewport);
            } finally {
              await context.close();
            }
            return;
          }

          let context = await browser.newContext(contextOptions(viewport, await getAuthState(browser)));

          try {
            let opened = await openRoute(context, route);

            // Paylaşılan session başka bir run'da yenilenip geçersizleştiyse bir kez tekrar login olunur.
            if (new URL(opened.page.url()).pathname === "/login") {
              await context.close();
              context = await browser.newContext(contextOptions(viewport, await getAuthState(browser, true)));
              opened = await openRoute(context, route);
            }

            await checkRoute(opened, route, viewport);
          } finally {
            await context.close();
          }
        });
      }
    }
  });
});

async function openRoute(context: BrowserContext, route: string) {
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text().slice(0, 300));
  });
  page.on("pageerror", (error) => pageErrors.push(error.message.slice(0, 300)));

  const status = await gotoAndSettle(page, route);

  return { page, consoleErrors, pageErrors, status };
}

async function checkRoute(
  { page, consoleErrors, pageErrors, status }: Awaited<ReturnType<typeof openRoute>>,
  route: string,
  viewport: ResponsiveViewport,
) {
  const label = `${route} @ ${viewport.name}`;
  const finalPath = new URL(page.url()).pathname;

  // Hata sayfası veya yönlendirme ölçülüp yeşil sayılmasın: önce hedef sayfanın gerçekten açıldığı doğrulanır.
  expect(status, `${label}: HTTP ${status}`).toBeLessThan(400);
  expect(finalPath, `${label}: beklenmeyen yönlendirme`).toBe(route);
  await expect(page.locator("main").first(), `${label}: sayfa içeriği render edilmedi`).toBeVisible();

  const metrics = await measureLayout(page, viewport.width <= 1024);

  if (outputDir) {
    const baseName = `${routeSlug(route)}__${viewport.name}`;
    mkdirSync(outputDir, { recursive: true });
    await page.screenshot({ path: join(outputDir, `${baseName}.png`) });
    await page.screenshot({ path: join(outputDir, `${baseName}__full.png`), fullPage: true });
    writeFileSync(
      join(outputDir, `${baseName}.json`),
      JSON.stringify({ route, finalPath, status, viewport, ...metrics, consoleErrors, pageErrors }, null, 2),
    );
  }

  expect(pageErrors, `${label}: yakalanmamış sayfa hatası`).toEqual([]);
  expect(metrics.pageOverflow, `${label}: sayfa yatayda ${metrics.pageOverflow}px taşıyor`).toBeLessThanOrEqual(1);
  expect(metrics.clippedContent, `${label}: viewport dışında kırpılan metin/kontrol var`).toEqual([]);
}

async function gotoAndSettle(page: Page, route: string) {
  const response = await page.goto(route, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);

  return response?.status() ?? null;
}

async function measureLayout(page: Page, isTouch: boolean) {
  return page.evaluate((touch) => {
    const root = document.documentElement;
    const viewportWidth = root.clientWidth;
    const interactiveSelector =
      "a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=tab], [tabindex]:not([tabindex='-1'])";

    const describe = (element: Element) => {
      const id = element.id ? `#${element.id}` : "";
      const testId = element.getAttribute("data-testid");
      const label = element.getAttribute("aria-label");
      const className = typeof element.className === "string" ? element.className.trim().split(/\s+/).slice(0, 6).join(".") : "";
      const text = (element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60);

      return [
        `${element.tagName.toLowerCase()}${id}${className ? `.${className}` : ""}`,
        testId ? `[data-testid=${testId}]` : "",
        label ? `[aria-label=${label}]` : "",
        text ? `"${text}"` : "",
      ].filter(Boolean).join(" ");
    };

    const isVisible = (element: Element) => {
      const style = getComputedStyle(element);
      return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0;
    };

    const hasOwnText = (element: Element) =>
      Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent || "").trim());

    const offenders: Array<{ element: Element; left: number; right: number; clippedBy: string | null }> = [];

    for (const element of Array.from(document.body.querySelectorAll("*"))) {
      const rect = element.getBoundingClientRect();

      if (rect.width < 1 || rect.height < 1) continue;
      if (rect.right <= viewportWidth + 1 && rect.left >= -1) continue;
      if (!isVisible(element) || element.closest("[aria-hidden='true'], [inert]")) continue;

      let clippedBy: string | null = null;
      let insideScroller = false;
      let offCanvas = false;

      for (let current: Element | null = element; current && current !== document.body; current = current.parentElement) {
        const style = getComputedStyle(current);

        // Fixed katmanlar ata overflow'undan kaçar; tamamen ekran dışındaysa kapalı off-canvas sayılır.
        if (style.position === "fixed") {
          const fixedRect = current.getBoundingClientRect();
          offCanvas = fixedRect.right <= 0 || fixedRect.left >= viewportWidth;
          break;
        }

        if (current === element) continue;

        if (style.overflowX === "auto" || style.overflowX === "scroll") {
          insideScroller = true;
          break;
        }

        if (style.overflowX === "hidden" || style.overflowX === "clip") {
          clippedBy = describe(current);
          break;
        }
      }

      if (insideScroller || offCanvas) continue;

      offenders.push({ element, left: Math.round(rect.left), right: Math.round(rect.right), clippedBy });
    }

    const offenderSet = new Set(offenders.map((offender) => offender.element));
    const topLevelOffenders = offenders.filter((offender) => !offender.element.parentElement || !offenderSet.has(offender.element.parentElement));

    const toReport = (offender: (typeof offenders)[number]) => ({
      element: describe(offender.element),
      left: offender.left,
      right: offender.right,
      clippedBy: offender.clippedBy,
    });

    // Kırpılan metin veya etkileşimli kontrol gerçek içerik kaybıdır; dekoratif katmanlar raporda kalır.
    const clippedContent = offenders
      .filter((offender) => offender.element.matches(interactiveSelector) || hasOwnText(offender.element))
      .map(toReport)
      .slice(0, 15);

    const smallTapTargets = touch
      ? Array.from(document.querySelectorAll(interactiveSelector))
          .filter((element) => isVisible(element) && !element.closest("[aria-hidden='true'], [inert]"))
          .map((element) => ({ element, rect: element.getBoundingClientRect() }))
          .filter(({ rect }) => rect.width >= 1 && rect.height >= 1 && (rect.width < 44 || rect.height < 44))
          .slice(0, 25)
          .map(({ element, rect }) => ({ element: describe(element), width: Math.round(rect.width), height: Math.round(rect.height) }))
      : [];

    // iOS Safari 16px altı input'a odaklanınca sayfayı zoom'lar.
    const smallInputs = touch
      ? Array.from(document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea"))
          .filter((element) => isVisible(element) && parseFloat(getComputedStyle(element).fontSize) < 16)
          .slice(0, 10)
          .map((element) => ({ element: describe(element), fontSize: getComputedStyle(element).fontSize }))
      : [];

    return {
      viewportWidth,
      documentScrollWidth: Math.max(root.scrollWidth, document.body.scrollWidth),
      pageOverflow: Math.max(root.scrollWidth, document.body.scrollWidth) - viewportWidth,
      documentHeight: root.scrollHeight,
      clippedContent,
      overflowingElements: topLevelOffenders.map(toReport).slice(0, 25),
      smallTapTargets,
      smallInputs,
    };
  }, isTouch);
}

async function getAuthState(browser: Browser, forceLogin = false) {
  if (!forceLogin && cachedAuthState) return cachedAuthState;

  if (!forceLogin && authStatePath && existsSync(authStatePath)) {
    cachedAuthState = JSON.parse(readFileSync(authStatePath, "utf8")) as StorageState;
    return cachedAuthState;
  }

  const context = await browser.newContext(contextOptions(VIEWPORTS[VIEWPORTS.length - 1], projectStorageState()));

  try {
    await loginWithE2EUser(await context.newPage());
    cachedAuthState = await context.storageState();
  } finally {
    await context.close();
  }

  if (authStatePath) {
    mkdirSync(dirname(authStatePath), { recursive: true });
    writeFileSync(authStatePath, JSON.stringify(cachedAuthState));
  }

  return cachedAuthState;
}

function contextOptions(viewport: ResponsiveViewport, storageState?: StorageState): BrowserContextOptions {
  return {
    baseURL: test.info().project.use.baseURL,
    storageState,
    viewport: { width: viewport.width, height: viewport.height },
    isMobile: viewport.width < 1024,
    hasTouch: viewport.width <= 1024,
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
  };
}

function projectStorageState() {
  const storageState = test.info().project.use.storageState;
  return typeof storageState === "object" ? storageState : undefined;
}

function selectRoutes(routes: string[]) {
  return routes.filter((route) => !routeFilter || routeFilter.includes(route));
}

function routeSlug(route: string) {
  return route === "/" ? "home" : route.replace(/^\//, "").replace(/\//g, "-");
}

function parseList(value?: string) {
  const items = value?.split(",").map((item) => item.trim()).filter(Boolean);
  return items && items.length > 0 ? items : undefined;
}
