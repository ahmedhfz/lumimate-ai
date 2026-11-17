import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { hasE2ECredentials } from "./auth";

// Lumi'nin bellek belgesi (public.user_memory_documents, migration 20261118100000). Doğrulama test kullanıcısının
// oturumlu anon istemcisiyle yapılır (RLS gerçek kullanıcı gibi). Belgeye doğrudan yazma yetkisi yoktur; test sonunda
// eski içerik uygulamanın kendi yoluyla (save_memory_document, kaynak "settings") geri yazılır.

type MemoryClientContext = {
  supabase: SupabaseClient;
  userId: string;
};

export type MemoryDocumentRow = {
  content: string;
  version: number;
  enabled: boolean;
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
    const { error } = await supabase.from("user_memory_documents").select("version").limit(1);
    return !error;
  } catch {
    return false;
  }
}

/** Belgenin güncel hâli; belge yoksa boş sürüm 0. */
export async function readMemoryDocument(): Promise<MemoryDocumentRow> {
  const { supabase, userId } = await createE2EMemoryClient();
  const { data, error } = await supabase
    .from("user_memory_documents")
    .select("content,version,enabled")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return (data as MemoryDocumentRow | null) ?? { content: "", version: 0, enabled: true };
}

/** Testin değiştirdiği belgeyi önceki içeriğine döndürür (yeni bir sürüm olarak; geçmiş korunur). */
export async function restoreMemoryContent(content: string) {
  const { supabase } = await createE2EMemoryClient();
  const current = await readMemoryDocument();
  if (current.content === content) return;
  const { error } = await supabase.rpc("save_memory_document", {
    p_expected_version: current.version,
    p_content: content,
    p_ops: [],
    p_source: "settings",
  });

  if (error) {
    throw error;
  }
}

async function createE2EMemoryClient(): Promise<MemoryClientContext> {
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
