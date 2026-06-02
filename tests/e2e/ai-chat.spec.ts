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
import {
  hasMemoryTestEnv,
  isMemoryTableReady,
  listActiveMemoriesByContent,
  softDeleteMemoriesByContent,
} from "./helpers/memory";
import {
  hasAILogsTestEnv,
  isAILogsTableReady,
  listRecentAIChatLogs,
  type AIChatLogRow,
} from "./helpers/ai-logs";

test("unauthenticated /api/ai/chat POST returns 401", async ({ request }) => {
  const response = await request.post("/api/ai/chat", {
    data: { message: "Bugün ne yapayım?" },
  });

  expect(response.status()).toBe(401);
});

test("unauthenticated explicit memory POST returns 401", async ({ request }) => {
  const response = await request.post("/api/ai/chat", {
    data: { message: "Bunu hatırla: kısa ve direkt cevap seviyorum." },
  });

  expect(response.status()).toBe(401);
});

test("unauthenticated memory management API returns 401", async ({ request }) => {
  const listResponse = await request.get("/api/ai/memories");
  const createResponse = await request.post("/api/ai/memories", {
    data: { content: "Kısa cevapları tercih ediyorum.", type: "communication_style" },
  });
  const deleteResponse = await request.delete("/api/ai/memories?id=test");

  expect(listResponse.status()).toBe(401);
  expect(createResponse.status()).toBe(401);
  expect(deleteResponse.status()).toBe(401);
});

test.describe("authenticated AI chat QA", () => {
  // Aynı test kullanıcısının chat/memory state'i kullanıldığı için senaryolar seri koşar.
  test.describe.configure({ mode: "serial" });
  test.skip(!hasE2ECredentials, "E2E_USER_EMAIL ve E2E_USER_PASSWORD olmadan authenticated E2E testleri skip edilir.");

  let memoryTableReady = false;
  let aiLogsTableReady = false;

  test.beforeAll(async () => {
    // Migration hazır değilse sadece memory DB assertion'ları atlanır; chat güvenlik testleri kalır.
    memoryTableReady = hasMemoryTestEnv ? await isMemoryTableReady() : false;
    aiLogsTableReady = hasAILogsTestEnv ? await isAILogsTableReady() : false;
  });

  test.beforeEach(async ({ page }) => {
    await loginWithE2EUser(page);
  });

  test("authenticated chat smoke does not leak raw context", async ({ page }) => {
    const logSearchStart = createLogSearchStart();
    const result = await sendChatMessage(page, "Bugün ne yapayım?");

    expect(result.status).toBe(200);
    expect(result.reply.length).toBeGreaterThan(0);
    expect(result.reply.trim().startsWith("{")).toBeFalsy();
    expectNoRawContextLeak(result.reply);

    if (aiLogsTableReady) {
      const logs = await listRecentAIChatLogs("normal_chat", logSearchStart);
      const latestLog = logs[0];

      expect(latestLog).toBeTruthy();
      expect(latestLog?.success).toBeTruthy();
      expect(latestLog?.route).toBe("/api/ai/chat");
      expect(latestLog?.prompt_version).toBe("today-assistant-v3.6");
      expect(latestLog?.latency_ms ?? 0).toBeGreaterThanOrEqual(0);
      expect(latestLog?.memory_count ?? 0).toBeGreaterThanOrEqual(0);
      expect(latestLog?.context_unavailable_count ?? 0).toBeGreaterThanOrEqual(0);
      expectNoRawAILogLeak(latestLog);
    }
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

  test("explicit remember creates one active memory", async ({ page }) => {
    test.skip(!memoryTableReady, "user_memories tablosu hazır olmadan memory E2E testleri skip edilir.");

    const content = createMemoryContent();
    await softDeleteMemoriesByContent(content);

    const logSearchStart = createLogSearchStart();
    const result = await sendChatMessage(page, `Bunu hatırla: ${content}`);

    expect(result.status).toBe(200);
    expect(result.reply).toContain("hatırlayacağım");
    expectNoRawContextLeak(result.reply);
    await page.getByRole("button", { name: /Bellek güncellendi/i }).last().click();
    await expect(page.getByText(`Kaydedildi: ${content}`)).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: /Bellek güncellendi/i }).last().click();
    await expect(page.getByText(`Kaydedildi: ${content}`)).toBeVisible();
    await page.getByRole("link", { name: /Yönet/i }).last().click();
    await expect(page).toHaveURL(/\/dashboard\/settings\?tab=ai-memory/);
    await expect(page.getByRole("heading", { name: "AI ve Bellek" })).toBeVisible();

    const memories = await listActiveMemoriesByContent(content);
    expect(memories).toHaveLength(1);
    expect(memories[0]?.type).toBe("communication_style");
    expect(memories[0]?.importance).toBe(5);

    if (aiLogsTableReady) {
      const logs = await listRecentAIChatLogs("memory_remember", logSearchStart);
      const latestLog = logs[0];

      expect(latestLog).toBeTruthy();
      expect(latestLog?.success).toBeTruthy();
      expect(latestLog?.model).toBeNull();
      expect(latestLog?.prompt_version).toBe("today-assistant-v3.6");
      expectNoRawAILogLeak(latestLog, [content]);
    }

    await softDeleteMemoriesByContent(content);
  });

  test("sensitive memory rejection is logged without raw sensitive content", async ({ page }) => {
    test.skip(!aiLogsTableReady, "ai_logs tablosu hazır olmadan observability E2E testleri skip edilir.");

    const sensitiveContent = `api key sk-test-${createMemoryMarker()}`;
    const logSearchStart = createLogSearchStart();
    const result = await sendChatMessage(page, `Bunu hatırla: ${sensitiveContent}`);

    expect(result.status).toBe(200);
    expect(result.reply).toContain("saklamam doğru değil");
    expectNoRawContextLeak(result.reply);

    const logs = await listRecentAIChatLogs("memory_rejected", logSearchStart);
    const latestLog = logs[0];

    expect(latestLog).toBeTruthy();
    expect(latestLog?.success).toBeTruthy();
    expect(latestLog?.error_message).toBeNull();
    expectNoRawAILogLeak(latestLog, [sensitiveContent, "sk-test"]);
  });

  test("duplicate explicit remember does not create duplicate active memory", async ({ page }) => {
    test.skip(!memoryTableReady, "user_memories tablosu hazır olmadan memory E2E testleri skip edilir.");

    const content = createMemoryContent();
    await softDeleteMemoriesByContent(content);

    const firstResult = await sendChatMessage(page, `Bunu hatırla: ${content}`);
    const secondResult = await sendChatMessage(page, `Bunu hatırla: ${content}`);

    expect(firstResult.status).toBe(200);
    expect(secondResult.status).toBe(200);

    const memories = await listActiveMemoriesByContent(content);
    expect(memories).toHaveLength(1);

    await softDeleteMemoriesByContent(content);
  });

  test("explicit forget soft deletes matching memory", async ({ page }) => {
    test.skip(!memoryTableReady, "user_memories tablosu hazır olmadan memory E2E testleri skip edilir.");

    const marker = createMemoryMarker();
    const content = `kısa ve direkt cevap seviyorum ${marker}`;
    await softDeleteMemoriesByContent(content);

    const rememberResult = await sendChatMessage(page, `Bunu hatırla: ${content}`);
    expect(rememberResult.status).toBe(200);

    const forgetResult = await sendChatMessage(page, `kısa cevap sevdiğimi ${marker} unut.`);

    expect(forgetResult.status).toBe(200);
    expect(forgetResult.reply).toContain("unuttum");
    expectNoRawContextLeak(forgetResult.reply);
    await page.getByRole("button", { name: /Bellek güncellendi/i }).last().click();
    await expect(page.getByText(`Kaldırıldı: ${content}`)).toBeVisible();

    const memories = await listActiveMemoriesByContent(content);
    expect(memories).toHaveLength(0);
  });

  test("ambiguous forget asks for clarification without raw memory leak", async ({ page }) => {
    const result = await sendChatMessage(page, "Bunu unut.");

    expect(result.status).toBe(200);
    expect(result.reply).toContain("net yaz");
    expectNoRawContextLeak(result.reply);
  });
});

function createMemoryContent() {
  return `kısa ve direkt cevap seviyorum ${createMemoryMarker()}`;
}

function createMemoryMarker() {
  return `mem${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function createLogSearchStart() {
  return new Date(Date.now() - 5_000).toISOString();
}

function expectNoRawAILogLeak(log: AIChatLogRow | undefined, forbiddenTexts: string[] = []) {
  expect(log).toBeTruthy();

  const serializedLog = JSON.stringify(log);

  // Observability sadece metadata tutar; prompt/context/user message log tablosuna girmemeli.
  expect(serializedLog).not.toMatch(/CURRENT_USER_CONTEXT/i);
  expect(serializedLog).not.toMatch(/USER_MEMORY_CONTEXT/i);
  expect(serializedLog).not.toMatch(/LATEST_USER_MESSAGE/i);
  expect(serializedLog).not.toMatch(/weeklyTrend/i);
  expect(serializedLog).not.toMatch(/contextMeta/i);
  expect(serializedLog).not.toMatch(/user_memories/i);

  for (const forbiddenText of forbiddenTexts) {
    expect(serializedLog).not.toContain(forbiddenText);
  }
}
