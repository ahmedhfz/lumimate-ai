import { addDaysToDateKey, getIstanbulDateKey } from "@lumimate/shared";
import type { createClient } from "@/lib/supabase/server";
import type { ChatUsageSummary } from "./chat-sse.ts";

export const AI_DAILY_LIMIT_REACHED_MESSAGE =
  "Bugünkü AI kullanım limitine ulaştın. Yarın tekrar deneyebilirsin.";

export const AI_USAGE_CHECK_FAILED_MESSAGE = "Günlük AI hakkın kontrol edilemedi. Biraz sonra tekrar dene.";

type AiSupabaseClient = Awaited<ReturnType<typeof createClient>>;

type ConsumeResult = {
  allowed: boolean;
  role: "user" | "tester" | "admin";
  limit: number;
  requestCount: number;
};

function normalizeConsumeResult(value: unknown): ConsumeResult {
  const result = typeof value === "object" && value !== null ? (value as Partial<ConsumeResult>) : {};
  const role = result.role === "tester" || result.role === "admin" ? result.role : "user";
  const limit = typeof result.limit === "number" && Number.isFinite(result.limit) ? result.limit : 5;
  const requestCount =
    typeof result.requestCount === "number" && Number.isFinite(result.requestCount) ? result.requestCount : 0;

  return {
    allowed: result.allowed === true,
    role,
    limit,
    requestCount,
  };
}

export async function consumeAIUsage(supabase: AiSupabaseClient) {
  const { data, error } = await supabase.rpc("consume_ai_daily_usage");

  if (error) {
    return {
      data: null,
      error,
    };
  }

  return {
    data: normalizeConsumeResult(data),
    error: null,
  };
}

/**
 * Kotayı tüketmeden okur (`get_ai_usage`, migration 20261102120000). Efektif limit consume ile aynı kuralla çözülür
 * (override → profil limiti → rol varsayılanı). RPC yoksa ya da okunamazsa hata döner; çağıran tahmin üretmez.
 */
export async function readAIUsage(supabase: AiSupabaseClient) {
  // Şema tipleri yeni RPC'yi migration uygulanıp tipler yeniden üretilene kadar tanımaz.
  const client = supabase as unknown as { rpc: (name: string) => PromiseLike<{ data: unknown; error: unknown }> };
  const { data, error } = await client.rpc("get_ai_usage");

  if (error) {
    return { data: null, error };
  }

  const result = typeof data === "object" && data !== null ? (data as Partial<ConsumeResult>) : null;

  if (!result || typeof result.limit !== "number" || !Number.isFinite(result.limit) || result.limit <= 0) {
    return { data: null, error: new Error("get_ai_usage returned an unexpected payload.") };
  }

  return { data: normalizeConsumeResult({ ...result, allowed: true }), error: null };
}

/** Sonraki kota sıfırlanması: kota günü Europe/Istanbul takvim günüdür (consume_ai_daily_usage), yani yerel gece yarısı. */
export function nextAIUsageResetAt(now = new Date()) {
  const tomorrow = addDaysToDateKey(getIstanbulDateKey(now), 1);
  // İstanbul 2016'dan beri sabit UTC+3 (yaz saati yok).
  return new Date(`${tomorrow}T00:00:00+03:00`).toISOString();
}

/** İstemciye giden kota özeti: kullanılan, kalan ve sıfırlanma zamanı (rol ve override bilgisi gönderilmez). */
export function toAIUsageSummary(result: Pick<ConsumeResult, "limit" | "requestCount">, now = new Date()): ChatUsageSummary {
  const limit = Math.max(0, Math.round(result.limit));
  const used = Math.min(limit, Math.max(0, Math.round(result.requestCount)));

  return {
    limit,
    used,
    remaining: Math.max(0, limit - used),
    resetsAt: nextAIUsageResetAt(now),
  };
}
