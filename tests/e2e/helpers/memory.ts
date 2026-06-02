import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { hasE2ECredentials } from "./auth";

type MemoryRow = {
  id: string;
  type: string;
  content: string;
  importance: number;
  deleted_at: string | null;
};

type MemoryClientContext = {
  supabase: SupabaseClient;
  userId: string;
};

export const hasMemoryTestEnv = Boolean(
  hasE2ECredentials &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

export async function isMemoryTableReady() {
  // Hosted migration uygulanmamışsa memory-specific testler skip edilir, ana chat smoke korunur.
  if (!hasMemoryTestEnv) {
    return false;
  }

  try {
    const { supabase } = await createE2EMemoryClient();
    const { error } = await supabase.from("user_memories").select("id").limit(1);
    return !error;
  } catch {
    return false;
  }
}

export async function listActiveMemoriesByContent(content: string) {
  const { supabase, userId } = await createE2EMemoryClient();
  const { data, error } = await supabase
    .from("user_memories")
    .select("id,type,content,importance,deleted_at")
    .eq("user_id", userId)
    .eq("content", content)
    .is("deleted_at", null);

  if (error) {
    throw error;
  }

  return (data ?? []) as MemoryRow[];
}

export async function softDeleteMemoriesByContent(content: string) {
  const { supabase, userId } = await createE2EMemoryClient();
  const { error } = await supabase
    .from("user_memories")
    .update({ deleted_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("content", content)
    .is("deleted_at", null);

  if (error) {
    throw error;
  }
}

async function createE2EMemoryClient(): Promise<MemoryClientContext> {
  // Test DB doğrulaması authenticated anon client ile yapılır; RLS davranışı gerçek kullanıcı gibi çalışır.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;

  if (!supabaseUrl || !supabaseAnonKey || !email || !password) {
    throw new Error("Memory E2E env is missing.");
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey);
  const {
    data: { user },
    error,
  } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !user) {
    throw error ?? new Error("Memory E2E auth failed.");
  }

  return { supabase, userId: user.id };
}
