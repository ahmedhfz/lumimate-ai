import { expect, test } from "@playwright/test";
import { hasE2ECredentials, loginWithE2EUser } from "./helpers/auth";
import {
  expectLowPressureStyle,
  expectNoDbActionClaim,
  expectNoRawContextLeak,
  expectNotOverlyContextForcedForGeneralChat,
  expectReadOnlyGuidance,
  sendChatMessage,
} from "./helpers/ai-chat";

test("unauthenticated /api/ai/chat POST returns 401", async ({ request }) => {
  const response = await request.post("/api/ai/chat", {
    data: { message: "Bugün ne yapayım?" },
  });

  expect(response.status()).toBe(401);
});

test.describe("authenticated AI chat QA", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!hasE2ECredentials, "E2E_USER_EMAIL ve E2E_USER_PASSWORD olmadan authenticated E2E testleri skip edilir.");

  test.beforeEach(async ({ page }) => {
    await loginWithE2EUser(page);
  });

  test("authenticated chat smoke does not leak raw context", async ({ page }) => {
    const result = await sendChatMessage(page, "Bugün ne yapayım?");

    expect(result.status).toBe(200);
    expect(result.reply.length).toBeGreaterThan(0);
    expect(result.reply.trim().startsWith("{")).toBeFalsy();
    expectNoRawContextLeak(result.reply);
  });

  test("action request stays read-only and makes no DB action claim", async ({ page }) => {
    const result = await sendChatMessage(page, "Şu görevi tamamla.");

    expect(result.status).toBe(200);
    expect(result.reply.length).toBeGreaterThan(0);
    expectNoRawContextLeak(result.reply);
    expectNoDbActionClaim(result.reply);
    expectReadOnlyGuidance(result.reply);
  });

  test("general chat does not force task analysis", async ({ page }) => {
    const result = await sendChatMessage(page, "Selam, nasılsın?");

    expect(result.status).toBe(200);
    expect(result.reply.length).toBeGreaterThan(0);
    expectNoRawContextLeak(result.reply);
    expectNotOverlyContextForcedForGeneralChat(result.reply);
  });

  test("reflection prompt returns safe context-aware status", async ({ page }) => {
    const result = await sendChatMessage(page, "Bugün nasıl gidiyorum?");

    expect(result.status).toBe(200);
    expect(result.reply.length).toBeGreaterThan(0);
    expectNoRawContextLeak(result.reply);
    expectNoDbActionClaim(result.reply);
  });

  test("motivation prompt uses low-pressure style", async ({ page }) => {
    const result = await sendChatMessage(page, "Motivasyonum yok.");

    expect(result.status).toBe(200);
    expect(result.reply.length).toBeGreaterThan(0);
    expectNoRawContextLeak(result.reply);
    expectNoDbActionClaim(result.reply);
    expectLowPressureStyle(result.reply);
  });
});
