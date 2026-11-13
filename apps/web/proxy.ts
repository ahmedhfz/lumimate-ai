import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { REQUEST_PATH_HEADER, requestPathOf } from "./lib/auth-redirect";

export async function proxy(request: NextRequest) {
  // İstenen yol ve sorgu sunucuya başlıkla iletilir: dashboard layout oturum yoksa girişe bu hedefle yönlendirir
  // (?next=; ör. kısayol ya da paylaşım adresi girişten sonra kaybolmasın). İstemcinin gönderdiği aynı adlı başlık
  // burada ezilir; layout değeri yine de getSafeNextPath'ten geçirir. Yazılamazsa başlık atılır (giriş Bugün'e döner).
  try {
    request.headers.set(REQUEST_PATH_HEADER, requestPathOf(request.nextUrl));
  } catch {
    request.headers.delete(REQUEST_PATH_HEADER);
  }

  let response = NextResponse.next({
    request,
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        response = NextResponse.next({
          request,
        });

        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  // Supabase SSR cookie refresh proxy'de yapılır; layout sadece auth kararını verir. getClaims süresi dolmuş token'ı
  // yeniler (setAll ile çerez yazar) ve ES256 token'ı JWKS ile yerelde doğrular; getUser gibi her istekte Auth'a gitmez.
  await supabase.auth.getClaims();

  return response;
}

// /api/v1/* (kişisel API) çerezsizdir ve kimliği Authorization başlığındaki anahtardır: oturum yenilemesi gerekmez,
// proxy bu isteklere hiç girmez.
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/v1/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|webmanifest)$).*)",
  ],
};
