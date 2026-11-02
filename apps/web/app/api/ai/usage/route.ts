import { NextResponse } from "next/server";
import { readAIUsage, toAIUsageSummary } from "@/lib/ai/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Günlük AI hakkı (sohbet ve beslenme ayrıştırması aynı kotayı kullanır): kullanılan, kalan ve sıfırlanma zamanı.
// Kotayı tüketmez. Rol ve override bilgisi istemciye gönderilmez. Kota okunamazsa tahmin üretilmez; istemci göstergeyi
// gizler (sohbet cevabındaki `usage` ile yine güncellenir).

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET() {
  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);

  if (userError || !user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const { data, error } = await readAIUsage(supabase);

  if (error || !data) {
    console.error("[api/ai/usage] get_ai_usage", error);
    return errorResponse("Günlük AI hakkı okunamadı.", 500);
  }

  return NextResponse.json({ usage: toAIUsageSummary(data) }, { headers: { "Cache-Control": "no-store" } });
}
