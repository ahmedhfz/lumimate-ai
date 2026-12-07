// Test hesabı adına Supabase'e konuşan Node istemcisi (örnek veri, sıfırlama, duman testinin temizliği).
//
// Yalnız anon anahtar + test oturumunun access token'ı: RLS ve RPC sahiplik sınırları aynen geçerlidir, service-role
// yoktur. Açılmadan önce oturum yenilenir (yenilemeden önce yerel kimlik denetimi) ve `assertTestAccount` tam olarak
// geçer. İstemcinin her isteği ayrıca bir bekçiden geçer: hedef yalnız test oturumunun Supabase kökeni, Bearer token'ın
// `sub`'ı doğrulanan test hesabı ve auth uçlarına hiç gidilmez. Biri tutmazsa istek gönderilmeden hata fırlar.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@lumimate/shared";
import { decodeJwtPayload, ensureFreshSession, LiveSessionError, readEnvValue, type SessionRecord } from "../session-store.ts";
import { assertTestAccount, isVerifiedTestAccount, type VerifiedTestAccount } from "./identity.ts";

export type TestAccountClient = SupabaseClient<Database>;

/** Saf: isteğin hedefi ve kimliği doğruysa `null`, değilse neden (birim testi bunu sınar). */
export function guardedRequestProblem(url: URL, authorization: string | null, account: VerifiedTestAccount): string | null {
  if (url.origin !== new URL(account.supabaseUrl).origin) return "hedef test oturumunun Supabase projesi değil";
  if (url.pathname.includes("/auth/v1/")) return "örnek veri araçları auth uçlarına gitmez";
  const match = authorization?.match(/^Bearer\s+(\S+)$/i);
  if (!match) return "Authorization Bearer yok";
  if (decodeJwtPayload(match[1]).sub !== account.userId) return "Bearer token doğrulanan test hesabına ait değil";
  return null;
}

function guardedFetch(account: VerifiedTestAccount): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : input instanceof URL ? input.href : String(input));
    const headers = new Headers(init?.headers ?? request?.headers);
    const problem = guardedRequestProblem(url, headers.get("authorization"), account);
    if (problem) throw new LiveSessionError(`Test hesabı istemcisi isteği göndermedi: ${problem}.`, "identity");
    return fetch(input, init);
  };
}

export type OpenedTestAccount = { client: TestAccountClient; account: VerifiedTestAccount; record: SessionRecord };

/** Doğrulanmış test hesabı istemcisi. `minRemainingMs`: işin süresine yetecek token ömrü (varsayılan 15 dk). */
export async function openTestAccountClient({ minRemainingMs = 15 * 60_000 } = {}): Promise<OpenedTestAccount> {
  const { record } = await ensureFreshSession({ account: "test", minRemainingMs });
  const account = await assertTestAccount(record);
  if (!isVerifiedTestAccount(account)) throw new LiveSessionError("Test hesabı doğrulanamadı.", "identity");

  const anonKey = readEnvValue("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!anonKey) throw new LiveSessionError("NEXT_PUBLIC_SUPABASE_ANON_KEY bulunamadı (kök ya da apps/web .env.local).", "config");

  const client = createClient<Database>(record.supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      headers: { Authorization: `Bearer ${record.session.access_token}`, "X-Client-Info": "lumimate-agent-test-account" },
      fetch: guardedFetch(account),
    },
  });

  return { client, account, record };
}
