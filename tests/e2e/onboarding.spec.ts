import { expect, test, type Locator, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { validateOnboardingAnswers } from "@lumimate/shared";
import { hasE2ECredentials, loginWithE2EUser } from "./helpers/auth";
import {
  createE2EOnboardingClient,
  createE2EOnboardingDraft,
  isOnboardingDatabaseReady,
  onboardingTestAnswers,
} from "./helpers/onboarding";

type JsonRecord = Record<string, unknown>;

/**
 * E2E hesabını tarayıcıda "yeni hesap" gibi gösterir; tanışma ve tanıtım yazmaları sunucuya gitmez.
 * - GET /auth/v1/user gerçek kullanıcıyı okur ama user_metadata'dan intro_state, sex ve birth_date çıkarılır.
 * - PUT /auth/v1/user (updateUser) bellekteki meta veriye birleştirilir (GoTrue gibi; null anahtarı siler).
 * - profiles.onboarding_completed false döner (yalnız tanışma kontrolünün okuması).
 * - PATCH /api/user-preferences ve POST /api/product-events yerelde cevaplanır.
 * Sunucu tarafındaki okumalar (dashboard layout) gerçek kalır; giriş gerçek yapılır.
 */
async function mockNewAccount(page: Page, { failMetaWrites = false }: { failMetaWrites?: boolean } = {}) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) throw new Error("NEXT_PUBLIC_SUPABASE_URL yok.");
  const supabaseOrigin = new URL(supabaseUrl).origin;
  let realUser: JsonRecord | null = null;
  let meta: JsonRecord | null = null;
  const metaWrites: JsonRecord[] = [];
  const preferencePatches: JsonRecord[] = [];
  const productEvents: JsonRecord[] = [];

  const corsHeaders = (origin: string | undefined) => ({
    "access-control-allow-origin": origin ?? "*",
    "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "access-control-allow-headers": "*",
  });

  await page.route(`${supabaseOrigin}/auth/v1/user`, async (route) => {
    const request = route.request();
    const method = request.method();
    if (method === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders(request.headers().origin) });
      return;
    }
    if (method === "GET") {
      const response = await route.fetch();
      const user = (await response.json()) as JsonRecord;
      realUser = user;
      if (!meta) {
        meta = { ...((user.user_metadata as JsonRecord | undefined) ?? {}) };
        delete meta.intro_state;
        delete meta.sex;
        delete meta.birth_date;
      }
      await route.fulfill({ response, json: { ...user, user_metadata: meta } });
      return;
    }
    if (method === "PUT") {
      const body = request.postDataJSON() as { data?: JsonRecord } | null;
      const patch = body?.data ?? {};
      metaWrites.push(patch);
      if (failMetaWrites) {
        await route.fulfill({ status: 500, headers: corsHeaders(request.headers().origin), json: { msg: "e2e: kayıt hatası" } });
        return;
      }
      const next: JsonRecord = { ...(meta ?? {}) };
      for (const [key, value] of Object.entries(patch)) {
        if (value === null) delete next[key];
        else next[key] = value;
      }
      meta = next;
      await route.fulfill({
        status: 200,
        headers: corsHeaders(request.headers().origin),
        json: { ...(realUser ?? {}), user_metadata: meta },
      });
      return;
    }
    await route.fallback();
  });

  await page.route(
    (url) => url.origin === supabaseOrigin && url.pathname === "/rest/v1/profiles" && url.searchParams.get("select") === "onboarding_completed",
    async (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: corsHeaders(request.headers().origin) });
        return;
      }
      await route.fulfill({ status: 200, headers: corsHeaders(request.headers().origin), json: [{ onboarding_completed: false }] });
    },
  );

  await page.route("**/api/user-preferences", async (route) => {
    const request = route.request();
    if (request.method() !== "PATCH") {
      await route.fallback();
      return;
    }
    const body = request.postDataJSON() as { preferences?: JsonRecord } | null;
    preferencePatches.push(body?.preferences ?? {});
    await route.fulfill({ status: 200, json: { preferences: body?.preferences ?? null } });
  });

  await page.route("**/api/product-events", async (route) => {
    productEvents.push((route.request().postDataJSON() as JsonRecord | null) ?? {});
    await route.fulfill({ status: 200, json: { ok: true } });
  });

  return {
    meta: () => meta,
    metaWrites,
    preferencePatches,
    productEvents,
  };
}

/** Tam ekran adım katmanında geçiş animasyonu bitti mi (geçiş sırasında tıklamalar yok sayılır). */
async function settled(layer: Locator) {
  await expect(layer.locator('[data-phase="idle"]')).toHaveCount(1);
}

function getRepoRoot() {
  return process.cwd().replace(/\\/g, "/").endsWith("/apps/web")
    ? resolve(process.cwd(), "../..")
    : process.cwd();
}

test.describe("onboarding contract", () => {
  test("invalid enum reject edilir", () => {
    const result = validateOnboardingAnswers({
      ...onboardingTestAnswers,
      aiTone: "robot",
    });

    expect(result.ok).toBe(false);
  });

  test("AI context raw onboarding answers okumaz", () => {
    const source = readFileSync(resolve(getRepoRoot(), "apps/web/lib/ai/context-builder.ts"), "utf8");

    expect(source).toContain(".from(\"user_preferences\")");
    expect(source).not.toContain(".from(\"onboarding_responses\")");
    expect(source).not.toContain("answers");
    expect(source).not.toContain("preview");
  });
});

test.describe("onboarding browser flow", () => {
  // Eski misafir onboarding'i kaldırıldı: /onboarding oturumsuz kayda, oturumlu Bugün'e gider; tanışma dashboard'da açılır.
  test("oturumsuz kullanici onboarding route'tan kayda gider", async ({ page }) => {
    await page.goto("/onboarding");

    await expect(page).toHaveURL(/\/signup$/);
  });

  test.describe("authenticated", () => {
    test.skip(
      !hasE2ECredentials,
      "E2E_USER_EMAIL ve E2E_USER_PASSWORD olmadan authenticated E2E testleri skip edilir.",
    );

    test("auth kullanici onboarding route'tan dashboard'a gider", async ({ page }) => {
      await loginWithE2EUser(page);

      await page.goto("/onboarding");

      await expect(page).toHaveURL(/\/dashboard\/today$/);
    });

    test("yeni hesapta tanisma ve Bugun tanitimi tam ekran katmanda ilerler", async ({ page }) => {
      await loginWithE2EUser(page);
      const mock = await mockNewAccount(page);
      await page.goto("/dashboard/today");

      const layer = page.locator("[data-intro-layer]");
      await expect(page.getByRole("dialog", { name: "Tanışma" })).toBeVisible({ timeout: 30_000 });
      await settled(layer);
      await expect(layer.getByRole("heading", { level: 1 })).toContainText("Hoş geldin");
      await layer.getByRole("button", { name: "Başlayalım", exact: true }).click();

      await expect(layer.getByRole("heading", { name: "Cinsiyetin ne?" })).toBeVisible();
      await settled(layer);
      const next = layer.getByRole("button", { name: "Devam", exact: true });
      await expect(next).toBeDisabled();
      const female = layer.getByRole("button", { name: "Kadın", exact: true });
      await female.click();
      await expect(female).toHaveAttribute("aria-pressed", "true");
      await next.click();

      await expect(layer.getByRole("heading", { name: "Doğum günün ne zaman?" })).toBeVisible();
      await settled(layer);
      // Kayıtlı doğum günü yok: çark "seçilmedi" açılır, varsayılan yaş seçilmeden "Devam" kapalıdır.
      await expect(layer.getByText("Henüz seçilmedi", { exact: true })).toBeVisible();
      await expect(next).toBeDisabled();
      // Çark klavyeyle de çalışır: ↓ sonraki yılı ortaya getirir.
      const year = layer.getByRole("slider", { name: "Yıl" });
      const startYear = Number(await year.inputValue());
      await year.focus();
      await page.keyboard.press("ArrowDown");
      await expect(year).toHaveValue(String(startYear + 1));
      await expect(layer.getByText(/yaşındasın$/)).toBeVisible();
      await expect(next).toBeEnabled();
      await next.click();

      await expect(layer.getByRole("heading", { name: "Tanıştığımıza memnun oldum" })).toBeVisible();
      await settled(layer);
      await layer.getByRole("button", { name: "Uygulamaya geç", exact: true }).click();

      // Tanışma cevapları meta veriye yazıldı; sayfa tanıtımları bekliyor. Bugün tanıtımı aynı katmanda açılır.
      await expect(page.getByRole("dialog", { name: "Bugün tanıtımı" })).toBeVisible();
      expect(mock.metaWrites[0]).toMatchObject({
        sex: "female",
        birth_date: `${startYear + 1}-01-01`,
        intro_state: { welcome: true, today: false, plan: false, assistant: false, nutrition: false, progress: false },
      });
      // Tanışma tamamlanması ölçülür (cevaplar gönderilmez, yalnız atlanıp atlanmadıkları).
      await expect
        .poll(() => mock.productEvents.find((event) => event.eventType === "onboarding_completed")?.metadata)
        .toEqual({ flow: "welcome", skipped_sex: false, skipped_birth_date: false });
      await settled(layer);
      await layer.getByRole("button", { name: "Başlamak zor", exact: true }).click();
      await layer.getByRole("button", { name: "Devam", exact: true }).click();
      await expect(layer.getByRole("heading", { name: "Zor günde LumiMate AI ne yapsın?" })).toBeVisible();
      await settled(layer);
      await layer.getByRole("button", { name: "Öncelik seç", exact: true }).click();
      await layer.getByRole("button", { name: "Devam", exact: true }).click();

      await expect(layer.getByRole("heading", { name: "Her şey hazır" })).toBeVisible();
      expect(mock.preferencePatches.at(-1)).toMatchObject({ mainStruggle: "starting", supportStyle: "pick_priority" });
      // Ana zorlanma cevaplandı: Bugün'deki "İlk küçük adım" kartının önerisi özetteki "İlk önerim" ile aynı.
      await expect(layer.getByText(/İlk önerim: İki dakikalık başlangıç adımını yaz/)).toBeVisible();
      const firstTask = await page.evaluate(() => window.localStorage.getItem("lumimate:onboarding-first-task:v1"));
      expect(JSON.parse(firstTask ?? "{}")).toMatchObject({ title: "İki dakikalık başlangıç adımını yaz" });
      await settled(layer);
      await layer.getByRole("button", { name: "Tamam", exact: true }).click();

      await expect(layer).toHaveCount(0);
      await expect.poll(() => (mock.meta()?.intro_state as JsonRecord | undefined)?.today).toBe(true);
      await expect(page.locator("main").first()).toBeVisible();
    });

    test("tanisma kaydi basarisizsa Simdilik gec katmani yalniz bu oturum icin kapatir", async ({ page }) => {
      await loginWithE2EUser(page);
      const mock = await mockNewAccount(page, { failMetaWrites: true });
      await page.goto("/dashboard/today");

      const layer = page.locator("[data-intro-layer]");
      await expect(page.getByRole("dialog", { name: "Tanışma" })).toBeVisible({ timeout: 30_000 });
      await settled(layer);
      await layer.getByRole("button", { name: "Başlayalım", exact: true }).click();
      await expect(layer.getByRole("heading", { name: "Cinsiyetin ne?" })).toBeVisible();
      await settled(layer);
      await layer.getByRole("button", { name: "Atla", exact: true }).click();
      await expect(layer.getByRole("heading", { name: "Doğum günün ne zaman?" })).toBeVisible();
      await settled(layer);
      await layer.getByRole("button", { name: "Atla", exact: true }).click();
      await expect(layer.getByRole("heading", { name: "Tanıştığımıza memnun oldum" })).toBeVisible();
      await settled(layer);
      await layer.getByRole("button", { name: "Uygulamaya geç", exact: true }).click();

      await expect(layer.getByRole("alert")).toContainText("Bilgilerin kaydedilemedi");
      expect(mock.metaWrites).toHaveLength(1);
      await layer.getByRole("button", { name: "Şimdilik geç", exact: true }).click();

      // Meta yazılmadı: katman kapanır, tanıtım durumu hâlâ yok (sonraki girişte tanışma yeniden açılır).
      await expect(layer).toHaveCount(0);
      expect(mock.meta()?.intro_state).toBeUndefined();
      await expect(page.locator("main").first()).toBeVisible();
    });
  });
});

test.describe("onboarding database smoke", () => {
  test("duplicate draft idempotent ve completed flag set edilir", async () => {
    test.skip(!(await isOnboardingDatabaseReady()), "Onboarding migration hosted/local DB'de hazir degil.");

    const { supabase, userId } = await createE2EOnboardingClient();
    const draft = createE2EOnboardingDraft(randomUUID());
    const params = {
      p_draft_id: draft.draftId,
      p_schema_version: draft.schemaVersion,
      p_answers: draft.answers,
      p_preview: draft.preview,
      p_source_platform: draft.sourcePlatform,
      p_draft_created_at: draft.createdAt,
      p_draft_expires_at: draft.expiresAt,
    };

    const first = await supabase.rpc("complete_onboarding", params);
    expect(first.error).toBeNull();
    expect(first.data).toMatchObject({ ok: true, idempotent: false });

    const duplicate = await supabase.rpc("complete_onboarding", params);
    expect(duplicate.error).toBeNull();
    expect(duplicate.data).toMatchObject({ ok: true, idempotent: true });

    const profile = await supabase
      .from("profiles")
      .select("onboarding_completed")
      .eq("id", userId)
      .maybeSingle();
    expect(profile.error).toBeNull();
    expect(profile.data?.onboarding_completed).toBe(true);
  });

  test("settings preference persistence RPC uzerinden calisir", async () => {
    test.skip(!(await isOnboardingDatabaseReady()), "Onboarding migration hosted/local DB'de hazir degil.");

    const { supabase, userId } = await createE2EOnboardingClient();
    const result = await supabase.rpc("update_user_preferences", {
      p_ai_tone: "life_coach",
      p_support_style: "starter_step",
      p_planning_style: "top_three",
      p_motivation_driver: "small_progress",
      p_proactivity_level: "active",
      p_main_struggle: "starting",
      p_source_platform: "web",
    });
    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ ok: true });

    const preferences = await supabase
      .from("user_preferences")
      .select("ai_tone,support_style,planning_style,motivation_driver,proactivity_level,main_struggle")
      .eq("user_id", userId)
      .maybeSingle();

    expect(preferences.error).toBeNull();
    expect(preferences.data).toMatchObject({
      ai_tone: "life_coach",
      support_style: "starter_step",
      planning_style: "top_three",
      motivation_driver: "small_progress",
      proactivity_level: "active",
      main_struggle: "starting",
    });
  });

  test("anon client user_preferences okuyamaz", async () => {
    test.skip(!(await isOnboardingDatabaseReady()), "Onboarding migration hosted/local DB'de hazir degil.");

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    test.skip(!supabaseUrl || !supabaseAnonKey, "Supabase anon env yok.");

    const supabase = createClient(supabaseUrl, supabaseAnonKey);
    const { error } = await supabase.from("user_preferences").select("user_id").limit(1);

    expect(error).toBeTruthy();
  });
});
