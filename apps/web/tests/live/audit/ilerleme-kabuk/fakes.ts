// Gerçek veride bulunmayan durumlar için OKUMA cevaplarının yerine konan sahte cevaplar (route.fulfill) ve haftalık
// değerlendirmenin model ucunun sahte (asla gerçek uca iletilmeyen) cevabı. Kalkandan SONRA eklenen route'lar önce
// çalışır; burada hiçbir handler `route.continue()` kullanmaz. `route.fetch()` yalnız okuma isteklerinde (okuma RPC'si,
// GET) gerçek cevabı alıp değiştirmek için kullanılır.

import type { BrowserContext, Route } from "@playwright/test";
import {
  buildWeeklyReviewInput,
  buildWeeklyStats,
  parseWeeklyReviewPayload,
  weeklyReviewInputHash,
} from "../../../../lib/features/weekly-review/stats.ts";

export function istanbulToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
}

export function addDays(key: string, days: number) {
  const date = new Date(`${key}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Dolu analitik: 14 gün (önceki + bu hafta), son 10 gün, seri 6 / rekor 14. */
export function busyAnalytics(today = istanbulToday()) {
  const pattern = [3, 2, 0, 4, 5, 1, 3, 2, 4, 6, 3, 5, 2, 4];
  const week_days = pattern.map((completed, index) => ({
    date: addDays(today, index - 13),
    total_count: completed + (index % 3),
    completed_count: completed,
    xp: completed * 20,
  }));
  const recent = [1, 0, 3, 2, 4, 6, 3, 5, 2, 4];
  const recent_days = recent.map((completed, index) => ({ date: addDays(today, index - 9), completed_count: completed }));
  return [{ total_xp: 12480, current_streak: 8, best_streak: 14, week_days, recent_days }];
}

/** Okuma isteğinin gerçek cevabı; ağ hatasında (ECONNRESET vb.) iki kez daha dener, olmazsa null. */
async function fetchRead(route: Route) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await route.fetch({ timeout: 30_000 });
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
  }
  return null;
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });

export async function fakeBusyProgress(context: BrowserContext) {
  await context.route("**/rest/v1/rpc/get_task_dashboard_analytics*", (route) => json(route, busyAnalytics()));
  await context.route("**/rest/v1/profiles*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await fetchRead(route);
    if (!response) return route.fallback();
    const body = (await response.json().catch(() => null)) as unknown;
    const rows = Array.isArray(body) ? body : body && typeof body === "object" ? [body] : [];
    for (const row of rows as Array<Record<string, unknown>>) row.total_xp = 12480;
    return route.fulfill({ response, body: JSON.stringify(Array.isArray(body) ? rows : rows[0] ?? body) });
  });
  await context.route("**/api/ai/memory", (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const sections = [
      { section: "Hakkımda", lines: ["Sabahları 07:00'de kalkıyor", "Ofise bisikletle gidiyor"] },
      { section: "Tercihler", lines: ["Kısa ve net cevapları seviyor", "Akşam 21:00'den sonra bildirim istemiyor"] },
      { section: "Hedefler", lines: ["Haftada üç gün spor salonu", "Günde 2 litre su"] },
      { section: "Rutinler", lines: ["Pazar akşamı haftalık plan yapıyor", "Öğle arasında 15 dk yürüyüş"] },
      { section: "Beslenme", lines: ["Laktoz hassasiyeti var"] },
    ];
    const content = sections.map((s) => `## ${s.section}\n${s.lines.join("\n")}`).join("\n\n");
    return json(route, {
      memory: {
        content,
        sections,
        lineCount: 9,
        length: content.length,
        softLimit: 4000,
        hardLimit: 6000,
        version: 7,
        enabled: true,
        needsMigration: false,
        updatedAt: new Date().toISOString(),
      },
    });
  });
}

/** Okumalar hata verir (seri/rapor, profil, bellek). */
export async function fakeProgressErrors(context: BrowserContext) {
  await context.route("**/rest/v1/rpc/get_task_dashboard_analytics*", (route) =>
    json(route, { code: "PGRST000", message: "denetim: okuma hatası" }, 500),
  );
  await context.route("**/rest/v1/profiles*", (route) =>
    route.request().method() === "GET" ? json(route, { code: "PGRST000", message: "denetim" }, 500) : route.fallback(),
  );
  await context.route("**/api/ai/memory", (route) =>
    route.request().method() === "GET" ? json(route, { error: "denetim" }, 500) : route.fallback(),
  );
}

/** Okumalar geç gelir (iskelet görünümü). Gerçek cevap gecikmeyle döner. */
export async function delayProgressReads(context: BrowserContext, ms: number) {
  const delay = async (route: Route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    return route.fallback();
  };
  await context.route("**/rest/v1/rpc/get_task_dashboard_analytics*", delay);
  await context.route("**/rest/v1/profiles*", delay);
  await context.route("**/api/ai/memory", delay);
}

/** Haftanın sayılarını dolu ve gerçekçi yapar (gerçek cevabın üstüne; saklı metin yok). */
function fillWeeklyPayload(real: Record<string, unknown>): Record<string, unknown> {
  const days = (real.days as Array<Record<string, unknown>>) ?? [];
  const today = String(real.today);
  const kcal = [2380, 2710, 2190, 2950, 2460, 2620, 2840, 2230, 2560, 2810, 2410, 3020, 2490, 2650];
  const protein = [142, 168, 121, 190, 155, 176, 149, 133, 171, 182, 160, 145, 188, 162];
  const water = [1500, 2250, 1250, 2000, 1750, 2500, 1000, 1750, 2250, 1500, 2000, 2750, 1250, 2000];
  const weight = [86.4, null, 86.1, null, null, 85.9, null, 85.7, null, 85.6, null, null, 85.2, null];
  const total = [4, 5, 3, 6, 4, 5, 2, 5, 6, 4, 5, 3, 4, 6];
  const done = [3, 4, 1, 5, 4, 3, 2, 4, 6, 2, 5, 3, 3, 4];
  const filled = days.map((day, index) => {
    const future = String(day.day) > today;
    return {
      ...day,
      tasks_total: future ? 0 : total[index],
      tasks_done: future ? 0 : done[index],
      meal_entries: future ? 0 : 3 + (index % 2),
      kcal: future ? 0 : kcal[index],
      protein_g: future ? 0 : protein[index],
      water_ml: future ? 0 : water[index],
      weight_kg: future ? null : weight[index],
    };
  });
  return { ...real, days: filled, review: null, streak_days: 8 };
}

export type WeeklyFakeOptions = {
  /** Sayıları doldur (yoksa gerçek sayılar). */
  fill?: boolean;
  /** Model ucunun sahte cevabı: "ai" gerçekçi metin, "fail" 503, "slow" metin 15 sn sonra. */
  ai?: "ai" | "fail" | "slow";
  /** get_weekly_review hata verir. */
  error?: boolean;
  /** get_weekly_review gecikir (ms). */
  delayMs?: number;
};

const OBSERVATIONS = [
  {
    topic: "tasks",
    text: "Bu hafta planladığın 33 görevin 27'sini tamamladın; en verimli günün 6 görevle Salı oldu. Hafta ortasındaki iki günde tempo düştü ama Cuma'dan itibaren yeniden toparlandın.",
  },
  {
    topic: "nutrition",
    text: "Kalori ortalaman günlük 2.622 kcal ile hedefinin hemen üstünde kaldı; 7 günün 5'inde hedef aralığındaydın. Protein ortalaman 164 g, hedefinin (207 g) yaklaşık %80'i.",
  },
  {
    topic: "water",
    text: "Su tüketimin günlere göre çok dalgalandı: iki gün 2,5 litreyi geçtin, iki gün 1,25 litrede kaldın. Ortalaman 1.857 ml ile hedefe yakın.",
  },
];
const SUGGESTION =
  "Gelecek hafta her öğüne bir avuç protein kaynağı (yoğurt, yumurta ya da baklagil) ekleyip suyu sabah ve öğleden sonra iki sabit saate bağlamayı dene; görevlerde de Çarşamba için daha hafif bir plan yap.";

/**
 * Haftalık değerlendirme. Sayılar okuma RPC'sinden gelir (`route.fetch()` ile gerçek cevap; istenirse doldurulur).
 * Model ucu (`/api/ai/weekly-review`) HİÇBİR ZAMAN gerçek uca gitmez: sahte cevap ya da 503.
 */
export async function fakeWeeklyReview(context: BrowserContext, options: WeeklyFakeOptions) {
  const payloads = new Map<string, Record<string, unknown>>();
  const aiRequests: string[] = [];

  await context.route("**/rest/v1/rpc/get_weekly_review*", async (route) => {
    if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    if (options.error) return json(route, { code: "PGRST000", message: "denetim: okuma hatası" }, 500);
    const response = await fetchRead(route);
    if (!response) return route.fallback();
    const real = (await response.json()) as Record<string, unknown>;
    const body = options.fill ? fillWeeklyPayload(real) : real;
    payloads.set(String(body.week_start), body);
    return route.fulfill({ response, body: JSON.stringify(body) });
  });

  if (options.ai) {
    await context.route("**/api/ai/weekly-review", async (route) => {
      const request = route.request().postDataJSON() as { week?: string } | null;
      aiRequests.push(JSON.stringify(request));
      if (options.ai === "fail") {
        return json(route, { error: "Denetim modu", code: "live_audit_blocked" }, 503);
      }
      if (options.ai === "slow") await new Promise((resolve) => setTimeout(resolve, 15_000));
      const payload = request?.week ? payloads.get(request.week) : undefined;
      const parsed = payload ? parseWeeklyReviewPayload(payload) : null;
      if (!parsed) return json(route, { error: "Denetim modu", code: "live_audit_blocked" }, 503);
      const inputHash = weeklyReviewInputHash(buildWeeklyReviewInput(buildWeeklyStats(parsed)));
      return json(route, {
        review: {
          observations: OBSERVATIONS,
          suggestion: SUGGESTION,
          inputHash,
          generationCount: 1,
          generatedAt: new Date().toISOString(),
        },
      });
    });
  }

  return { payloads, aiRequests };
}

/** getUser cevabında tanıtım durumunu değiştirir (yalnız okuma cevabı; hesaba yazılmaz). */
export async function fakeIntroState(context: BrowserContext, introState: Record<string, boolean>) {
  await context.route("**/auth/v1/user*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await fetchRead(route);
    if (!response) return route.fallback();
    const body = (await response.json()) as Record<string, unknown>;
    const meta = (body.user_metadata as Record<string, unknown>) ?? {};
    body.user_metadata = { ...meta, intro_state: introState };
    return route.fulfill({ response, body: JSON.stringify(body) });
  });
}
