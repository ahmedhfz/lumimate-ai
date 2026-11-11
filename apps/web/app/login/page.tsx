import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSafeNextPath } from "@/lib/auth-redirect";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";
import { LoginClient } from "./LoginClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Giriş" };

// Geçerli Supabase session varsa login ekranı server tarafında atlanır. `?next=` girişten sonra dönülecek uygulama içi
// adrestir (dashboard layout ekler); güvenli değilse Bugün'e düşer.
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const params = await searchParams;
  const next = getSafeNextPath(typeof params.next === "string" ? params.next : null);
  const supabase = await createClient();
  const { user } = await getSessionUser(supabase);

  if (user) {
    redirect(next);
  }

  return <LoginClient next={next} />;
}
