import { createClient } from "@supabase/supabase-js";
import { hasE2ECredentials } from "./auth";

export const hasAIUsageTestEnv = Boolean(
  hasE2ECredentials &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

export async function refundE2EAIUsage() {
  if (!hasAIUsageTestEnv) {
    return;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;

  if (!supabaseUrl || !supabaseAnonKey || !email || !password) {
    return;
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey);
  const { error: authError } = await supabase.auth.signInWithPassword({ email, password });

  if (authError) {
    throw authError;
  }

  const { error } = await supabase.rpc("refund_ai_daily_usage");

  if (error) {
    throw error;
  }
}
