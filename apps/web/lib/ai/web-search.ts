// Lumi web araması (yalnız sunucu): Anthropic'in sunucu tarafı `web_search_20250305` aracı. Ortam bayrağı, kademeli
// sınırlar, günlük sayaç, araç tanımı ve geçici kapatma burada; döngü tarafı (kirlilik, pause_turn, sayım, kaynaklar)
// lib/ai/tools/loop.ts ve server-tools.ts'tedir.
//
// KURALLAR
//   - Varsayılan KAPALI: yalnız `AI_WEB_SEARCH_ENABLED=1` açar. Kapalıyken istek (tools, system, mesajlar) bugünküyle
//     aynıdır ve sayaç RPC'si bile çağrılmaz.
//   - Kademe ve bugünkü sayaç veritabanından (`get_ai_web_search_usage`, migration 20261113180000) okunur. Okunamazsa
//     (migration yok, RLS, ağ, beklenmeyen yük) o turda arama KAPALI (fail-closed): araç modele hiç verilmez.
//   - `max_uses = min(mesaj sınırı, günlük kalan)`; kalan 0 ise araç o turda hiç verilmez. `tools` tur içinde değişmez
//     (bekleyen `server_tool_use` varken araç çıkarılırsa API 400 verir); tur içi sınırı API `max_uses` ile uygular.
//     `max_uses`, `pause_turn` devamları ve yalnız `tool_result` içeren devam istekleri dahil bütün tura sayılır.
//   - Faturalanan aramalar tur bitince (başarısız tur dahil: ücret cevap kaydedilemese de ödenir) atomik olarak
//     sayaca eklenir (`record_ai_web_searches`). Eşzamanlı iki turda gün sınırı en fazla bir mesaj sınırı kadar aşılabilir.
//   - Ham sorgu, URL ve sonuç metni loglanmaz; yalnız sayı (`ai_logs.web_search_requests`).

import type Anthropic from "@anthropic-ai/sdk";

/** Sunucu ortam bayrağı; yalnız "1" açar. */
export const WEB_SEARCH_ENV_FLAG = "AI_WEB_SEARCH_ENABLED";

/**
 * Kademeli sınırlar (TEK YER; değiştirmek için yalnız burası). `privileged`: rol tester/admin ya da günlük AI hakkını
 * rol limitinin üstüne çıkaran kişisel override (app_private.ai_usage_overrides, "allowlist"). Diğer herkes `standard`.
 */
export const WEB_SEARCH_LIMITS = {
  privileged: { perMessage: 5, perDay: 40 },
  standard: { perMessage: 2, perDay: 3 },
} as const;

export type WebSearchTier = keyof typeof WEB_SEARCH_LIMITS;

export const WEB_SEARCH_TOOL_TYPE = "web_search_20250305";

/**
 * Sonuçların yerelleştirilmesi: yalnız ülke ve saat dilimi (şehir/bölge gönderilmez). `country` desteklenmeyen bir
 * kodsa API 400 döner; o durumda ilk istek web aramasız yeniden denenir (loop.ts) ve aşağıdaki geçici kapatma devreye
 * girer. Canlıda reddedildiği görülürse `country` satırı kaldırılır, yalnız `timezone` kalır.
 */
export const WEB_SEARCH_USER_LOCATION = { type: "approximate", country: "TR", timezone: "Europe/Istanbul" } as const;

/** İlk istek web aramasıyla 400 aldıysa (ör. Console'da kapalı) bu süre boyunca araç verilmez (sunucu örneği başına). */
export const WEB_SEARCH_SUSPEND_MS = 10 * 60 * 1000;

type RpcClient = {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

export type WebSearchQuota = { tier: WebSearchTier; used: number };

/** Yalnız tam "1" açar (boş, "0", "true" kapalı; validate-env geçersiz değeri ayrıca reddeder). */
export function isWebSearchEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env[WEB_SEARCH_ENV_FLAG]?.trim() === "1";
}

/** RPC yükünü katı doğrular; beklenmeyen biçim null (fail-closed). */
export function parseWebSearchQuota(value: unknown): WebSearchQuota | null {
  if (typeof value !== "object" || value === null) return null;
  const { tier, used } = value as { tier?: unknown; used?: unknown };
  if (tier !== "privileged" && tier !== "standard") return null;
  if (typeof used !== "number" || !Number.isInteger(used) || used < 0) return null;
  return { tier, used };
}

export async function readWebSearchQuota(supabase: RpcClient): Promise<{ data: WebSearchQuota | null; error: string | null }> {
  try {
    const { data, error } = await supabase.rpc("get_ai_web_search_usage");
    if (error) return { data: null, error: errorCode(error) };
    const quota = parseWebSearchQuota(data);
    return quota ? { data: quota, error: null } : { data: null, error: "unexpected_payload" };
  } catch {
    return { data: null, error: "unexpected" };
  }
}

export type WebSearchAllowance = { tier: WebSearchTier; used: number; limit: number; remaining: number; maxUses: number };

export function webSearchAllowance(quota: WebSearchQuota): WebSearchAllowance {
  const limits = WEB_SEARCH_LIMITS[quota.tier];
  const remaining = Math.max(0, limits.perDay - quota.used);
  return { tier: quota.tier, used: quota.used, limit: limits.perDay, remaining, maxUses: Math.min(limits.perMessage, remaining) };
}

export function buildWebSearchTool(maxUses: number): Anthropic.Beta.BetaWebSearchTool20250305 {
  return {
    type: WEB_SEARCH_TOOL_TYPE,
    name: "web_search",
    max_uses: maxUses,
    user_location: { ...WEB_SEARCH_USER_LOCATION },
  };
}

let suspendedUntil = 0;

export function suspendWebSearch(now = Date.now()) {
  suspendedUntil = now + WEB_SEARCH_SUSPEND_MS;
}

export function isWebSearchSuspended(now = Date.now()) {
  return now < suspendedUntil;
}

/** Test: geçici kapatmayı sıfırlar. */
export function resetWebSearchSuspension() {
  suspendedUntil = 0;
}

/**
 * Turun web araması planı. `off`: bayrak kapalı, istek bugünküyle aynı. `available`: araç bu turda verilir.
 * `unavailable`: bayrak açık ama araç bu turda verilmez (günlük hak bitti ya da sayaç okunamadı/geçici kapalı);
 * model internete bakamadığını söyler.
 */
export type WebSearchTurnPlan =
  | { status: "off" }
  | { status: "available"; tool: Anthropic.Beta.BetaWebSearchTool20250305; allowance: WebSearchAllowance }
  | { status: "unavailable"; reason: "daily_limit" | "unavailable" };

export async function planWebSearchTurn(
  supabase: RpcClient,
  { env = process.env, now = Date.now() }: { env?: Record<string, string | undefined>; now?: number } = {},
): Promise<WebSearchTurnPlan> {
  if (!isWebSearchEnabled(env)) return { status: "off" };
  if (isWebSearchSuspended(now)) return { status: "unavailable", reason: "unavailable" };

  const quota = await readWebSearchQuota(supabase);
  if (!quota.data) {
    console.error("[ai-web-search] quota_read_failed", quota.error ?? "");
    return { status: "unavailable", reason: "unavailable" };
  }

  const allowance = webSearchAllowance(quota.data);
  if (allowance.maxUses <= 0) return { status: "unavailable", reason: "daily_limit" };
  return { status: "available", tool: buildWebSearchTool(allowance.maxUses), allowance };
}

/** Faturalanan aramaları bugünkü sayaca ekler. Hata fırlatmaz; yazılamazsa false (log'daki sayı yine kalır). */
export async function recordWebSearchUsage(supabase: RpcClient, count: number): Promise<boolean> {
  if (!Number.isInteger(count) || count <= 0) return true;
  try {
    const { error } = await supabase.rpc("record_ai_web_searches", { p_count: count });
    if (error) {
      console.error("[ai-web-search] record_failed", errorCode(error));
      return false;
    }
    return true;
  } catch {
    console.error("[ai-web-search] record_failed", "unexpected");
    return false;
  }
}

function errorCode(error: unknown) {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : null;
  return typeof code === "string" && code ? code.slice(0, 40) : "error";
}
