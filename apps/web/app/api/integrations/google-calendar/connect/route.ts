import { NextResponse, type NextRequest } from "next/server";
import { getGoogleCalendarConfig } from "@/lib/integrations/google-calendar/config";
import { createAuthorizationRequest } from "@/lib/integrations/google-calendar/oauth";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// POST /api/integrations/google-calendar/connect → { url }
// Google yetki akışını başlatır. CSP `form-action 'self'` yüzünden tarayıcı Google'a form gönderemez: istemci bu
// uç noktayı fetch ile çağırır ve dönen `url`'ye `location.assign(url)` ile gider. Aynı köken + oturum zorunlu.
// Yanıt, dönüş yoluna kısıtlı, HttpOnly, şifreli bir durum çerezi yazar ({ state, verifier, uid, iat }; 10 dk).

const NO_STORE = { "Cache-Control": "no-store" };

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  const config = getGoogleCalendarConfig();
  if (!config) {
    return errorResponse("Bulunamadı.", 404);
  }

  const crossOrigin = rejectCrossOriginRequest(request, [config.appOrigin]);
  if (crossOrigin) return crossOrigin;

  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);
  if (userError || !user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const authorization = createAuthorizationRequest(config, user.id);
  const response = NextResponse.json({ url: authorization.url }, { headers: NO_STORE });
  response.cookies.set(authorization.cookieName, authorization.cookieValue, authorization.cookieOptions);
  return response;
}
