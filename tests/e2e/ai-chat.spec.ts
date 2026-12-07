import { expect, test, type Page, type Response } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { hasE2ECredentials, loginWithE2EUser } from "./helpers/auth";
import {
  expectLowPressureStyle,
  expectNoDbActionClaim,
  expectNoRawContextLeak,
  expectNotOverlyContextForcedForGeneralChat,
  openAssistant,
} from "./helpers/ai-chat";
import { hasMemoryTestEnv, isMemoryTableReady, readMemoryDocument, restoreMemoryContent } from "./helpers/memory";
import {
  hasAILogsTestEnv,
  isAILogsTableReady,
  listRecentAIChatLogs,
  type AIChatLogRow,
} from "./helpers/ai-logs";
import {
  TODAY_ASSISTANT_PROMPT_VERSION,
  TODAY_ASSISTANT_WEB_PROMPT_VERSION,
} from "../../apps/web/lib/ai/today-assistant.ts";

/**
 * Normal sohbet logunun sürümü hedef ortamın `AI_WEB_SEARCH_ENABLED` bayrağına bağlıdır: kapalıyken taban sürüm, açıkken
 * (canlı) web ekli sürüm. Spec hangi ortama koştuğunu bilmediği için ikisini de kabul eder; ikisi de uygulamanın
 * sabitlerinden gelir, sürüm artınca test kendiliğinden izler. Bellek komutlarının logu her zaman taban sürümü yazar.
 */
const NORMAL_CHAT_PROMPT_VERSIONS = [TODAY_ASSISTANT_PROMPT_VERSION, TODAY_ASSISTANT_WEB_PROMPT_VERSION];

/**
 * `POST /api/ai/chat` aynı köken ister (tarayıcı fetch'i `Origin` gönderir; Playwright `request` göndermez). Oturum
 * denetimi önce geldiği için oturumsuz istek başlıksız da 401 alır; başlık, testin köken reddine takılmadan oturum
 * denetimini ölçtüğünü garanti eder.
 */
function sameOriginHeaders(baseURL: string | undefined) {
  return { Origin: new URL(baseURL ?? "http://localhost:3000").origin };
}

test("unauthenticated /api/ai/chat POST returns 401", async ({ request, baseURL }) => {
  const response = await request.post("/api/ai/chat", {
    headers: sameOriginHeaders(baseURL),
    data: { message: "Bugün ne yapayım?" },
  });

  expect(response.status()).toBe(401);
});

test("unauthenticated explicit memory POST returns 401", async ({ request, baseURL }) => {
  const response = await request.post("/api/ai/chat", {
    headers: sameOriginHeaders(baseURL),
    data: { message: "Bunu hatırla: kısa ve direkt cevap seviyorum." },
  });

  expect(response.status()).toBe(401);
});

test("unauthenticated chat thread create returns 401", async ({ request }) => {
  const response = await request.post("/api/ai/chat/threads", {
    data: { date: "2026-06-07" },
  });

  expect(response.status()).toBe(401);
});

test("unauthenticated chat thread rename and delete return 401", async ({ request }) => {
  const threadId = "11111111-1111-4111-8111-111111111111";
  const renameResponse = await request.patch("/api/ai/chat/threads", { data: { threadId, title: "Ad" } });
  const deleteResponse = await request.delete(`/api/ai/chat/threads?threadId=${threadId}`);

  expect(renameResponse.status()).toBe(401);
  expect(deleteResponse.status()).toBe(401);
});

test("unauthenticated AI usage read returns 401", async ({ request }) => {
  const response = await request.get("/api/ai/usage");

  expect(response.status()).toBe(401);
});

test("unauthenticated memory API returns 401", async ({ request }) => {
  const responses = await Promise.all([
    request.get("/api/ai/memory"),
    request.post("/api/ai/memory", { data: { action: "migrate" } }),
    request.put("/api/ai/memory", { data: { content: "## Tercihler\n- Kısa cevap istiyor.", expectedVersion: 0 } }),
    request.patch("/api/ai/memory", { data: { enabled: false } }),
    request.get("/api/ai/memory/versions"),
    request.post("/api/ai/memory/versions", { data: { version: 1, expectedVersion: 0 } }),
  ]);

  for (const response of responses) expect(response.status()).toBe(401);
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
    await openAssistant(page);
  });

  test("authenticated chat smoke does not leak raw context", async ({ page }) => {
    const logSearchStart = createLogSearchStart();
    const result = await sendChatMessage(page, "Bugün ne yapayım?");

    expectProviderChatOkOrSkip(result);
    expect(result.reply.length).toBeGreaterThan(0);
    expect(result.reply.trim().startsWith("{")).toBeFalsy();
    expectNoRawContextLeak(result.reply);

    if (aiLogsTableReady) {
      const logs = await listRecentAIChatLogs("normal_chat", logSearchStart);
      const latestLog = logs[0];

      expect(latestLog).toBeTruthy();
      expect(latestLog?.success).toBeTruthy();
      expect(latestLog?.route).toBe("/api/ai/chat");
      expect(NORMAL_CHAT_PROMPT_VERSIONS).toContain(latestLog?.prompt_version);
      expect(latestLog?.latency_ms ?? 0).toBeGreaterThanOrEqual(0);
      expect(latestLog?.memory_count ?? 0).toBeGreaterThanOrEqual(0);
      expect(latestLog?.context_unavailable_count ?? 0).toBeGreaterThanOrEqual(0);
      expectNoRawAILogLeak(latestLog);
    }
  });

  test("cross-origin chat POST with a valid session is rejected before quota and storage", async ({ page }) => {
    // `page.request` tarayıcı bağlamının oturum çerezlerini taşır: geçerli oturumla başka siteden gelen istek 403 alır.
    const response = await page.request.post("/api/ai/chat", {
      headers: { Origin: "https://evil.example" },
      data: { message: "Bugün ne yapayım?" },
    });

    expect(response.status()).toBe(403);
    expect(await response.json()).toEqual({ error: "İstek kaynağı doğrulanamadı." });
  });

  test("chat history sidebar creates titled threads and toggles same-day group", async ({ page }) => {
    // "Yeni sohbet" boş kayıt açmaz; sohbet ilk mesajla sunucuda oluşur ve listeye o zaman girer.
    await startNewChatFromUI(page);
    const firstTitle = "Odak planimi netlestir";
    const firstResult = await sendChatMessage(page, firstTitle);

    expectProviderChatOkOrSkip(firstResult);
    const firstThread = { id: firstResult.threadId, threadDate: firstResult.threadDate };
    expect(firstThread.id).toBeTruthy();
    await expect(page.locator(`[data-chat-thread-id="${firstThread.id}"]`)).toHaveAttribute(
      "data-chat-thread-title",
      firstTitle,
    );

    await startNewChatFromUI(page);
    const secondTitle = "Enerji molasi planla";
    const secondResult = await sendChatMessage(page, secondTitle);

    expectProviderChatOkOrSkip(secondResult);
    const secondThread = { id: secondResult.threadId, threadDate: secondResult.threadDate };
    expect(firstThread.id).not.toBe(secondThread.id);
    expect(firstThread.threadDate).toBe(secondThread.threadDate);

    const todayGroup = page.locator(`[data-chat-date-group="${firstThread.threadDate}"]`);
    await expect(todayGroup.locator(`[data-chat-thread-id="${firstThread.id}"]`)).toBeVisible();
    await expect(todayGroup.locator(`[data-chat-thread-id="${secondThread.id}"]`)).toBeVisible();
    await expect(todayGroup.locator(`[data-chat-thread-id="${secondThread.id}"]`)).toHaveAttribute(
      "data-chat-thread-title",
      secondTitle,
    );

    await todayGroup.locator("button").first().click();
    await expect(todayGroup.locator(`[data-chat-thread-id="${firstThread.id}"]`)).toBeHidden();

    await todayGroup.locator("button").first().click();
    await todayGroup.locator(`[data-chat-thread-id="${firstThread.id}"]`).click();
    await expect(todayGroup.locator(`[data-chat-thread-id="${firstThread.id}"]`)).toHaveAttribute("aria-current", "true");
  });

  test("chat history panel opens and closes on mobile", async ({ page }) => {
    // <1024'te geçmiş kenar listesi yerine alttan açılan paneldir (role="dialog").
    await page.setViewportSize({ width: 390, height: 844 });
    const openButton = page.getByRole("button", { name: "Sohbet geçmişini aç" });
    const historyPanel = page.getByRole("dialog", { name: "Sohbet geçmişi" });

    await expect(openButton).toBeVisible();
    await expect(historyPanel).toBeHidden();
    await openButton.click();
    await expect(historyPanel).toBeVisible();
    await expect(historyPanel.getByRole("button", { name: "Yeni sohbet" })).toBeVisible();

    // Telefonda da başlıkta X ("Kapat") vardır; tutamaç yalnız sürükleme tutacağıdır (ekran okuyucuya kapalı).
    await historyPanel.getByRole("button", { name: "Kapat", exact: true }).click();
    await expect(historyPanel).toBeHidden();
    await expect(openButton).toBeFocused();

    await openButton.click();
    await expect(historyPanel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(historyPanel).toBeHidden();
  });

  test("task add shows an undoable card; undo removes it; delete waits for approval and changes nothing until approved", async ({ page }) => {
    // Gerçek sağlayıcı ve araçlarla koşar; veri kalıcı kirlenmez: eklenen görev "Geri al" ile, kalırsa `finally` ile
    // uygulamanın silme RPC'siyle arşivlenir.
    test.skip(!hasTaskTestEnv, "Supabase test env'i olmadan görev eylemi E2E testi skip edilir.");
    const title = `E2E görev ${createMemoryMarker()}`;

    try {
      const addResult = await sendChatMessage(page, `Bugüne "${title}" adlı bir görev ekle.`);
      expectProviderChatOkOrSkip(addResult);
      expectNoRawContextLeak(addResult.reply);
      expect(addResult.actions.some((action) => action.domain === "tasks" && action.status === "applied")).toBeTruthy();
      expect(addResult.changed).toContain("tasks");
      await expect.poll(() => countTasksByTitle(title)).toBe(1);

      const undoButton = page.getByRole("button", { name: "Geri al" }).first();
      await expect(undoButton).toBeVisible();

      // Silme onay ister: kart görünür, onaylanmadan veri değişmez; "Vazgeç" ile kapanır.
      const deleteResult = await sendChatMessage(page, `"${title}" görevini sil.`);
      expectProviderChatOkOrSkip(deleteResult);
      expect(deleteResult.actions.some((action) => action.status === "pending")).toBeTruthy();
      const approveButtons = page.getByRole("button", { name: "Onayla" });
      await expect(approveButtons.last()).toBeVisible();
      const pendingCards = await approveButtons.count();
      expect(await countTasksByTitle(title)).toBe(1);
      await page.getByRole("button", { name: "Vazgeç" }).last().click();
      await expect(approveButtons).toHaveCount(pendingCards - 1);
      expect(await countTasksByTitle(title)).toBe(1);

      // Eklemeyi geri al: görev kalkar.
      await undoButton.click();
      await expect.poll(() => countTasksByTitle(title)).toBe(0);
    } finally {
      // Temizlik hatası yutulmaz ama testin asıl hatasını da gölgelemez: yumuşak denetim testi başarısız sayar.
      const cleanupError = await archiveTasksByTitle(title).then(
        () => null,
        (error: unknown) => (error instanceof Error ? error.message : JSON.stringify(error)),
      );
      expect.soft(cleanupError, `"${title}" görevi temizlenemedi; elle silinmeli`).toBeNull();
    }
  });

  test("general chat does not force task analysis", async ({ page }) => {
    const result = await sendChatMessage(page, "Selam, nasılsın?");

    expectProviderChatOkOrSkip(result);
    expect(result.reply.length).toBeGreaterThan(0);
    expectNoRawContextLeak(result.reply);
    expectNotOverlyContextForcedForGeneralChat(result.reply);
  });

  test("reflection prompt returns safe context-aware status", async ({ page }) => {
    const result = await sendChatMessage(page, "Bugün nasıl gidiyorum?");

    expectProviderChatOkOrSkip(result);
    expect(result.reply.length).toBeGreaterThan(0);
    expectNoRawContextLeak(result.reply);
    expectNoDbActionClaim(result.reply);
  });

  test("motivation prompt uses low-pressure style", async ({ page }) => {
    const result = await sendChatMessage(page, "Motivasyonum yok.");

    expectProviderChatOkOrSkip(result);
    expect(result.reply.length).toBeGreaterThan(0);
    expectNoRawContextLeak(result.reply);
    expectNoDbActionClaim(result.reply);
    expectLowPressureStyle(result.reply);
  });

  test("explicit remember revises the memory document and shows the memory card", async ({ page }) => {
    test.skip(!memoryTableReady, "user_memory_documents tablosu hazır olmadan memory E2E testleri skip edilir.");

    // Gerçek revizyon modeli (Sonnet 5.5) metni üçüncü şahsa çevirir; içerik değil sürüm, kart ve log doğrulanır.
    const before = await readMemoryDocument();
    const logSearchStart = createLogSearchStart();
    try {
      const result = await sendChatMessage(page, `Bunu hatırla: ${createMemoryContent()}`);

      expect(result.status).toBe(200);
      expectNoRawContextLeak(result.reply);
      const after = await readMemoryDocument();
      if (after.version > before.version) {
        expect(result.actions.map((action) => [action.domain, action.title])).toEqual([["memory", "Bellek güncellendi"]]);
        expect(result.changed).toContain("memory");
        await expect(page.getByRole("group", { name: "Bellek güncellendi" }).last()).toBeVisible();
        await page.getByRole("link", { name: /Yönet/i }).last().click();
        await expect(page).toHaveURL(/\/dashboard\/settings\?tab=ai-memory/);
        await expect(page.getByRole("heading", { name: "Lumi'nin belleği" })).toBeVisible();
      } else {
        // Bilgi zaten bellekteydi (aynı test kullanıcısı): kart açılmaz.
        expect(result.reply).toContain("zaten");
      }

      if (aiLogsTableReady) {
        const logs = await listRecentAIChatLogs("memory_remember", logSearchStart);
        expect(logs[0]?.success).toBeTruthy();
        expect(logs[0]?.prompt_version).toBe(TODAY_ASSISTANT_PROMPT_VERSION);
        expectNoRawAILogLeak(logs[0]);
        const revisions = await listRecentAIChatLogs("memory_revision", logSearchStart);
        expect(revisions[0]).toBeTruthy();
        expectNoRawAILogLeak(revisions[0]);
      }
    } finally {
      await restoreMemoryContent(before.content);
    }
  });

  test("sensitive memory rejection is logged without raw sensitive content", async ({ page }) => {
    test.skip(!aiLogsTableReady, "ai_logs tablosu hazır olmadan observability E2E testleri skip edilir.");

    const sensitiveContent = `api key sk-test-${createMemoryMarker()}`;
    const logSearchStart = createLogSearchStart();
    const result = await sendChatMessage(page, `Bunu hatırla: ${sensitiveContent}`);

    expect(result.status).toBe(200);
    expect(result.reply).toContain("doğru değil");
    expectNoRawContextLeak(result.reply);

    const logs = await listRecentAIChatLogs("memory_rejected", logSearchStart);
    const latestLog = logs[0];

    expect(latestLog).toBeTruthy();
    expect(latestLog?.success).toBeTruthy();
    expect(latestLog?.error_message).toBeNull();
    expectNoRawAILogLeak(latestLog, [sensitiveContent, "sk-test"]);
  });

  test("explicit forget removes a matching memory line", async ({ page }) => {
    test.skip(!memoryTableReady, "user_memory_documents tablosu hazır olmadan memory E2E testleri skip edilir.");

    const before = await readMemoryDocument();
    try {
      const rememberResult = await sendChatMessage(page, "Bunu hatırla: akşamları kitap okumayı severim");
      expect(rememberResult.status).toBe(200);
      const afterRemember = await readMemoryDocument();

      const forgetResult = await sendChatMessage(page, "Akşamları kitap okuduğumu unut.");
      expect(forgetResult.status).toBe(200);
      expectNoRawContextLeak(forgetResult.reply);
      const afterForget = await readMemoryDocument();
      expect(afterForget.version).toBeGreaterThan(afterRemember.version);
      expect(afterForget.content).not.toMatch(/kitap/i);
    } finally {
      await restoreMemoryContent(before.content);
    }
  });

  test("ambiguous forget asks for clarification without raw memory leak", async ({ page }) => {
    const result = await sendChatMessage(page, "Bunu unut.");

    expect(result.status).toBe(200);
    expect(result.reply).toContain("net yaz");
    expectNoRawContextLeak(result.reply);
  });
});


function expectProviderChatOkOrSkip(result: { status: number }) {
  test.skip(result.status === 429, "E2E AI gunluk kullanim limiti dolu.");
  expect(result.status).toBe(200);
}

function createMemoryContent() {
  return `kısa ve direkt cevap seviyorum ${createMemoryMarker()}`;
}

function createMemoryMarker() {
  return `mem${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function createLogSearchStart() {
  return new Date(Date.now() - 5_000).toISOString();
}

/** "Yeni sohbet": istemcide boş sohbet açar, sunucuya istek gitmez (sohbet ilk mesajla oluşur). */
async function startNewChatFromUI(page: Page) {
  let threadRequests = 0;
  const countThreadRequests = (request: { url: () => string; method: () => string }) => {
    if (request.url().includes("/api/ai/chat/threads") && request.method() === "POST") threadRequests += 1;
  };
  page.on("request", countThreadRequests);
  await page.locator('[data-chat-new-thread="primary"]').click();
  await expect(page.getByRole("region", { name: "Sohbet" }).getByRole("heading", { name: "Yeni sohbet" })).toBeVisible();
  page.off("request", countThreadRequests);
  expect(threadRequests).toBe(0);
}

type ChatAction = { id: string; domain: string; status: string; title: string };

type ChatResult = {
  status: number;
  reply: string;
  error?: string;
  threadId: string;
  threadDate: string;
  /** Cevabın eylem kartları (`done.actions` / JSON `actions`). */
  actions: ChatAction[];
  /** Verisi değişen ekranlar (`done.changed` / JSON `changed`). */
  changed: string[];
};

const asActions = (value: unknown): ChatAction[] => (Array.isArray(value) ? (value as ChatAction[]) : []);
const asStrings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

/**
 * Sohbet cevabı: akış (SSE: start, delta..., done ya da error) veya JSON (akış öncesi hatalar, bellek komutları).
 * Akışta HTTP 200 döner; akış içi hata olayı kendi `status` alanını taşır.
 */
async function readChatResponse(response: Response): Promise<ChatResult> {
  const contentType = response.headers()["content-type"] ?? "";

  if (!contentType.includes("text/event-stream")) {
    const data = (await response.json().catch(() => ({}))) as {
      reply?: string;
      error?: string;
      threadId?: string;
      thread?: { id?: string; threadDate?: string };
      actions?: unknown;
      changed?: unknown;
    };
    return {
      status: response.status(),
      reply: typeof data.reply === "string" ? data.reply.trim() : "",
      error: data.error,
      threadId: data.thread?.id ?? data.threadId ?? "",
      threadDate: data.thread?.threadDate ?? "",
      actions: asActions(data.actions),
      changed: asStrings(data.changed),
    };
  }

  const body = await response.text();
  const events = body
    .replace(/\r\n/g, "\n")
    .split("\n\n")
    .map((block) => {
      const name = block.match(/^event: (.+)$/m)?.[1] ?? "";
      const data = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      try {
        return { name, data: data ? (JSON.parse(data) as Record<string, unknown>) : {} };
      } catch {
        return { name, data: {} };
      }
    })
    .filter((event) => event.name);
  const start = events.find((event) => event.name === "start")?.data as
    | { threadId?: string; thread?: { threadDate?: string } }
    | undefined;
  const done = events.find((event) => event.name === "done")?.data as
    | { reply?: string; actions?: unknown; changed?: unknown }
    | undefined;
  const failure = events.find((event) => event.name === "error")?.data as { error?: string; status?: number } | undefined;

  return {
    status: failure?.status ?? response.status(),
    reply: typeof done?.reply === "string" ? done.reply.trim() : "",
    error: failure?.error,
    threadId: start?.threadId ?? "",
    threadDate: start?.thread?.threadDate ?? "",
    actions: asActions(done?.actions),
    changed: asStrings(done?.changed),
  };
}

const hasTaskTestEnv = Boolean(
  hasE2ECredentials && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

let taskClient: Promise<{ supabase: SupabaseClient; userId: string }> | null = null;

/** Görev doğrulaması test kullanıcısının oturumlu anon istemcisiyle yapılır (RLS gerçek kullanıcı gibi). */
function createE2ETaskClient() {
  taskClient ??= (async () => {
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
    const {
      data: { user },
      error,
    } = await supabase.auth.signInWithPassword({
      email: process.env.E2E_USER_EMAIL ?? "",
      password: process.env.E2E_USER_PASSWORD ?? "",
    });
    if (error || !user) throw error ?? new Error("Task E2E auth failed.");
    return { supabase, userId: user.id };
  })();
  return taskClient;
}

async function countTasksByTitle(title: string) {
  const { supabase, userId } = await createE2ETaskClient();
  const { data, error } = await supabase.from("tasks").select("id").eq("user_id", userId).eq("title", title).neq("status", "archived");
  if (error) throw error;
  return (data ?? []).length;
}

/**
 * Güvenlik ağı: test yarıda kalsa da eklenen görev kalmaz. Uygulamanın kendi silme yolu kullanılır: görev listesindeki
 * "Sil" ile aynı RPC (`archive_task_with_progress`; arşivler, ilerlemeyi yeniden hesaplar). Giriş yapmış kullanıcının
 * `tasks` tablosunda doğrudan silme yetkisi yoktur. Hata fırlatılır; çağıran yutmaz.
 */
async function archiveTasksByTitle(title: string) {
  if (!hasTaskTestEnv) return;
  const { supabase, userId } = await createE2ETaskClient();
  const { data, error } = await supabase
    .from("tasks")
    .select("id")
    .eq("user_id", userId)
    .eq("title", title)
    .neq("status", "archived");
  if (error) throw error;

  for (const { id } of (data ?? []) as { id: string }[]) {
    const { error: archiveError } = await supabase.rpc("archive_task_with_progress", { p_task_id: id });
    if (archiveError) throw archiveError;
  }
}

async function sendChatMessage(page: Page, message: string): Promise<ChatResult> {
  // UI üzerinden gönderip API cevabını beklemek, gerçek chat akışını smoke seviyesinde doğrular.
  const responsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/ai/chat" && response.request().method() === "POST",
    { timeout: 90_000 },
  );

  await page.getByPlaceholder("Bugün ne yapayım?").fill(message);
  await page.getByRole("button", { name: "Mesaj gönder" }).click();

  const result = await readChatResponse(await responsePromise);

  if (result.status === 200 && result.reply) {
    const snippet = result.reply.replace(/\s+/g, " ").trim().slice(0, 80);
    await page.waitForFunction(
      (expectedSnippet) => document.body.innerText.replace(/\s+/g, " ").includes(expectedSnippet),
      snippet,
      { timeout: 60_000 },
    );
  }

  return result;
}

function expectNoRawAILogLeak(log: AIChatLogRow | undefined, forbiddenTexts: string[] = []) {
  expect(log).toBeTruthy();

  const serializedLog = JSON.stringify(log);

  // Observability sadece metadata tutar; prompt/context/user message log tablosuna girmemeli.
  expect(serializedLog).not.toMatch(/CURRENT_USER_CONTEXT/i);
  expect(serializedLog).not.toMatch(/USER_MEMORY_CONTEXT/i);
  expect(serializedLog).not.toMatch(/USER_MEMORY:|MEMORY_DOCUMENT|USER_MESSAGES/);
  expect(serializedLog).not.toMatch(/LATEST_USER_MESSAGE/i);
  expect(serializedLog).not.toMatch(/weeklyTrend/i);
  expect(serializedLog).not.toMatch(/contextMeta/i);
  expect(serializedLog).not.toMatch(/user_memories/i);

  for (const forbiddenText of forbiddenTexts) {
    expect(serializedLog).not.toContain(forbiddenText);
  }
}
