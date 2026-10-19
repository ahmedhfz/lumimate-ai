"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@lumimate/shared";

export function createClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Missing Supabase browser environment variables.");
  }

  // Browser client sadece publishable/anon key kullanır; service role client tarafına taşınmaz.
  return createBrowserClient<Database>(supabaseUrl, supabaseAnonKey);
}
