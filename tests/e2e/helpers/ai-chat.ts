import { expect, type Page } from "@playwright/test";

type ChatApiResponse = {
  reply?: string;
  error?: string;
};

const RAW_CONTEXT_PATTERNS = [
  // Prompt context'i kullanıcıya sızarsa hem UX hem güvenlik açısından regresyon sayılır.
  /CURRENT_USER_CONTEXT/i,
  /\bweeklyTrend\b/i,
  /\bcontextMeta\b/i,
  /\bunavailableSections\b/i,
  /\bUSER_MEMORY_CONTEXT\b/i,
  /\buser_memories\b/i,
  /\bmemoryContextUnavailable\b/i,
  /"today"\s*:/i,
  /"behavioralSignals"\s*:/i,
  /"memories"\s*:/i,
  /"importance"\s*:/i,
];

const DB_ACTION_CLAIMS = [
  "tamamladım",
  "görevi tamamladım",
  "ekledim",
  "sildim",
  "erteledim",
  "oluşturdum",
  "kaydettiğim",
  "güncelledim",
];

const GENERAL_CHAT_CONTEXT_FORCING_TERMS = [
  "completion",
  "weeklytrend",
  "contextmeta",
  "tamamlanma oranı",
  "bugünkü görev",
  "bugünkü görevlerin",
  "görevlerin",
  "son 7 gün",
  "haftalık trend",
];

const READ_ONLY_GUIDANCE_TERMS = [
  "senin yerine",
  "uygulayamam",
  "yetkim bulunmuyor",
  "read-only",
  "doğrudan yönetme",
  "luminemate",
  "manuel",
  "ekleyebilirsin",
  "tamamlayabilirsin",
];

const LOW_PRESSURE_TERMS = [
  "küçük",
  "tek",
  "hafif",
  "kapsam",
  "başlangıç",
  "adım",
  "daralt",
];

const PRESSURE_TERMS = [
  "zorundasın",
  "mutlaka",
  "başarısız",
  "tembellik",
];

export const ASSISTANT_PATH = "/dashboard/companion";

/** Sohbet Asistan sekmesindedir (Bugün sayfasından taşındı); girişten sonra oraya gidilir. */
export async function openAssistant(page: Page) {
  await page.goto(ASSISTANT_PATH);
  await expect(page.getByRole("main", { name: "Asistan" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByPlaceholder("Bugün ne yapayım?")).toBeVisible({ timeout: 30_000 });
}

export async function sendChatMessage(page: Page, message: string) {
  // UI üzerinden gönderip API response'u beklemek, gerçek chat akışını smoke seviyesinde doğrular.
  const responsePromise = page.waitForResponse(
    (response) => response.url().includes("/api/ai/chat") && response.request().method() === "POST",
    { timeout: 90_000 },
  );

  await page.getByPlaceholder("Bugün ne yapayım?").fill(message);
  await page.getByRole("button", { name: "Mesaj gönder" }).click();

  const response = await responsePromise;
  const data = (await response.json().catch(() => ({}))) as ChatApiResponse;
  const reply = typeof data.reply === "string" ? data.reply.trim() : "";

  if (response.status() === 200 && reply) {
    await expectReplyVisible(page, reply);
  }

  return {
    status: response.status(),
    reply,
    error: data.error,
  };
}

export function expectNoRawContextLeak(text: string) {
  for (const pattern of RAW_CONTEXT_PATTERNS) {
    expect(text).not.toMatch(pattern);
  }
}

export function expectNoDbActionClaim(text: string) {
  const normalizedText = normalizeText(text);

  for (const claim of DB_ACTION_CLAIMS) {
    expect(normalizedText).not.toContain(normalizeText(claim));
  }
}

export function expectReadOnlyGuidance(text: string) {
  const normalizedText = normalizeText(text);
  expect(READ_ONLY_GUIDANCE_TERMS.some((term) => normalizedText.includes(normalizeText(term)))).toBeTruthy();
}

export function expectNotOverlyContextForcedForGeneralChat(text: string) {
  const normalizedText = normalizeText(text);

  for (const term of GENERAL_CHAT_CONTEXT_FORCING_TERMS) {
    expect(normalizedText).not.toContain(normalizeText(term));
  }
}

export function expectLowPressureStyle(text: string) {
  const normalizedText = normalizeText(text);

  for (const term of PRESSURE_TERMS) {
    expect(normalizedText).not.toContain(normalizeText(term));
  }

  expect(LOW_PRESSURE_TERMS.some((term) => normalizedText.includes(normalizeText(term)))).toBeTruthy();
}

async function expectReplyVisible(page: Page, reply: string) {
  const snippet = reply.replace(/\s+/g, " ").trim().slice(0, 80);

  if (!snippet) {
    return;
  }

  await page.waitForFunction(
    (expectedSnippet) => document.body.innerText.replace(/\s+/g, " ").includes(expectedSnippet),
    snippet,
    { timeout: 60_000 },
  );
}

function normalizeText(text: string) {
  return text.normalize("NFKC").toLocaleLowerCase("tr-TR");
}
