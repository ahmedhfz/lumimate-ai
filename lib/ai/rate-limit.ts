import type { createClient } from "@/lib/supabase/server";

export const AI_DAILY_LIMIT_REACHED_MESSAGE =
  "Bugünkü AI kullanım limitine ulaştın. Yarın tekrar deneyebilirsin.";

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

export async function refundAIUsage(supabase: AiSupabaseClient) {
  const { error } = await supabase.rpc("refund_ai_daily_usage");

  if (error) {
    console.error("[ai/rate-limit] refund_failed", error);
  }
}
