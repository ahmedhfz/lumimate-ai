import { NextRequest, NextResponse } from "next/server";
import { getSafeNextPath, loginHref } from "@/lib/auth-redirect";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  // OAuth dönüşünde open redirect riskini engellemek için yalnız güvenli uygulama içi yol kabul edilir.
  const next = getSafeNextPath(requestUrl.searchParams.get("next"));

  // Dönüş başarısızsa giriş ekranı hedefi korur (yeniden denemede aynı yere dönülür).
  if (!code) {
    return NextResponse.redirect(new URL(loginHref(next), requestUrl.origin));
  }

  const supabase = await createClient();
  // Session exchange server tarafında yapılır; auth code client'a taşınmaz.
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(new URL(loginHref(next), requestUrl.origin));
  }

  return NextResponse.redirect(new URL(next, requestUrl.origin));
}
