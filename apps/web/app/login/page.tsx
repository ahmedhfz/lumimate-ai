import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";
import { LoginClient } from "./LoginClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Giriş" };

// Geçerli Supabase session varsa login ekranı server tarafında atlanır.
export default async function LoginPage() {
  const supabase = await createClient();
  const { user } = await getSessionUser(supabase);

  if (user) {
    redirect("/dashboard/today");
  }

  return <LoginClient />;
}
