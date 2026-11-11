"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@lumimate/shared";
import { trackedFetch } from "@/lib/offline/connectivity";

export function createClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Missing Supabase browser environment variables.");
  }

  // Browser client sadece publishable/anon key kullanır; service role client tarafına taşınmaz.
  // Her istek (veri ve auth) bağlantı durumunu bildirir: ağ hatası uygulamayı çevrimdışı duruma geçirir
  // (lib/offline/connectivity.ts). Tarayıcıda istemci tektir (singleton); seçenekler ilk çağrıdan gelir.
  return createBrowserClient<Database>(supabaseUrl, supabaseAnonKey, { global: { fetch: trackedFetch } });
}
