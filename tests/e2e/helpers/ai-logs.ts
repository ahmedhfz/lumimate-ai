import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { hasE2ECredentials } from "./auth";

export type AIChatLogRouteType =
  | "normal_chat"
  | "memory_remember"
  | "memory_forget"
  | "memory_ambiguous"
  | "memory_rejected"
  | "provider_error"
  | "validation_error"
  | "auth_error"
  | "nutrition_parse"
  | "nutrition_label"
  | "memory_revision"
  | "memory_migration";

export type AIChatLogRow = {
  id: string;
  user_id: string;
  thread_id: string | null;
  message_id: string | null;
  route: string;
  route_type: AIChatLogRouteType;
  model: string | null;
  prompt_version: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
  latency_ms: number | null;
  success: boolean;
  error_type: string | null;
  error_message: string | null;
  memory_count: number;
  context_unavailable_count: number;
  has_enough_signal: boolean | null;
  created_at: string;
};

type AILogsClientContext = {
  supabase: SupabaseClient;
  userId: string;
};

export const hasAILogsTestEnv = Boolean(
  hasE2ECredentials &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

export async function isAILogsTableReady() {
  // Hosted migration yoksa observability-specific assertion'lar skip edilir.
  if (!hasAILogsTestEnv) {
    return false;
  }

  try {
    const { supabase } = await createE2EAILogsClient();
    const { error } = await supabase.from("ai_logs").select("id").limit(1);
    return !error;
  } catch {
    return false;
  }
}

export async function listRecentAIChatLogs(routeType: AIChatLogRouteType, createdAfterIso: string) {
  const { supabase, userId } = await createE2EAILogsClient();
  const { data, error } = await supabase
    .from("ai_logs")
    .select(
      "id,user_id,thread_id,message_id,route,route_type,model,prompt_version,input_tokens,output_tokens,total_tokens,latency_ms,success,error_type,error_message,memory_count,context_unavailable_count,has_enough_signal,created_at",
    )
    .eq("user_id", userId)
    .eq("route_type", routeType)
    .gte("created_at", createdAfterIso)
    .order("created_at", { ascending: false })
    .limit(5);

  if (error) {
    throw error;
  }

  return (data ?? []) as AIChatLogRow[];
}

async function createE2EAILogsClient(): Promise<AILogsClientContext> {
  // Service role kullanmadan authenticated anon client ile RLS siniri dogrulanir.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;

  if (!supabaseUrl || !supabaseAnonKey || !email || !password) {
    throw new Error("AI logs E2E env is missing.");
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey);
  const {
    data: { user },
    error,
  } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !user) {
    throw error ?? new Error("AI logs E2E auth failed.");
  }

  return { supabase, userId: user.id };
}
