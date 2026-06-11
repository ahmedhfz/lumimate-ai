import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { LoginClient } from "./LoginClient";

export const dynamic = "force-dynamic";

// Geçerli Supabase session varsa login ekranı server tarafında atlanır.
export default async function LoginPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    redirect("/dashboard/today");
  }

  return <LoginClient />;
}
