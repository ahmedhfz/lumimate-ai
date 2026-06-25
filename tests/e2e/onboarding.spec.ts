import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  onboardingSteps,
  validateOnboardingAnswers,
} from "@lumimate/shared";
import { hasE2ECredentials, loginWithE2EUser } from "./helpers/auth";
import {
  createE2EOnboardingClient,
  createE2EOnboardingDraft,
  isOnboardingDatabaseReady,
  onboardingTestAnswers,
} from "./helpers/onboarding";

const onboardingDraftStorageKey = "lumimate:onboarding-draft:v1";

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
  test("guest draft restore ve deterministic preview calisir", async ({ page }) => {
    await page.goto("/onboarding");

    for (const [index, step] of onboardingSteps.entries()) {
      const option = onboardingTestAnswers[step.id];
      await page.getByTestId(`onboarding-option-${step.id}-${option}`).click();

      if (index < onboardingSteps.length - 1) {
        await page.getByRole("button", { name: "Devam" }).click();
      }
    }

    await expect(page.getByTestId("onboarding-preview")).toBeVisible();

    const storedDraft = await page.evaluate((key) => window.localStorage.getItem(key), onboardingDraftStorageKey);
    expect(storedDraft).not.toBeNull();

    await page.reload();

    await expect(page.getByTestId("onboarding-preview")).toBeVisible();
    await expect(page.getByTestId("onboarding-signup")).toBeVisible();
    await expect(page.getByTestId("onboarding-login")).toBeVisible();
  });

  test.describe("authenticated redirects", () => {
    test.skip(
      !hasE2ECredentials,
      "E2E_USER_EMAIL ve E2E_USER_PASSWORD olmadan authenticated E2E testleri skip edilir.",
    );

    test("auth kullanici onboarding route'tan dashboard'a gider", async ({ page }) => {
      await loginWithE2EUser(page);

      await page.goto("/onboarding");

      await expect(page).toHaveURL(/\/dashboard\/today$/);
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
