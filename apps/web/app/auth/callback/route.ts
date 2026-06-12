import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const DEFAULT_AUTH_REDIRECT = "/dashboard/today";

function getSafeNextPath(value: string | null) {
  // OAuth dönüşünde open redirect riskini engellemek için sadece güvenli relative path kabul edilir.
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return DEFAULT_AUTH_REDIRECT;
  }

  try {
    const parsed = new URL(value, "https://lumimateai.com");
    const isSameOriginRelativePath =
      parsed.origin === "https://lumimateai.com" &&
      `${parsed.pathname}${parsed.search}${parsed.hash}` === value;

    return isSameOriginRelativePath ? value : DEFAULT_AUTH_REDIRECT;
  } catch {
    return DEFAULT_AUTH_REDIRECT;
  }
}

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const next = getSafeNextPath(requestUrl.searchParams.get("next"));

  if (!code) {
    return NextResponse.redirect(new URL("/login", requestUrl.origin));
  }

  const supabase = await createClient();
  // Session exchange server tarafında yapılır; auth code client'a taşınmaz.
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(new URL("/login", requestUrl.origin));
  }

  return NextResponse.redirect(new URL(next, requestUrl.origin));
}
