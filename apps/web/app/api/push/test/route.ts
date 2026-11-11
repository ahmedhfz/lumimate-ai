import { NextResponse } from "next/server";
import { isAllowedPushEndpoint } from "@/lib/push/delivery";
import { dispatchPendingPushes, PushDispatchError, readPushDispatchConfig } from "@/lib/push/dispatch";
import { isJsonRequest, isSameOriginRequest } from "@/lib/push/request-guard";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Ayarlar > Bildirimler > "Deneme bildirimi gönder": bu cihazın aboneliği için kuyruğa deneme ekler (kullanıcının
// oturumuyla, enqueue_test_push) ve dakikalık tick'i beklemeden göndericiyi hemen çalıştırır.
export const maxDuration = 30;

function errorResponse(message: string, status: number, code?: string) {
  return NextResponse.json({ error: message, ...(code ? { code } : {}) }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !isJsonRequest(request)) {
    return errorResponse("İstek reddedildi.", 403);
  }

  const body = await request.json().catch(() => null);
  const endpoint = isRecord(body) ? body.endpoint : null;
  if (!isRecord(body) || Object.keys(body).some((key) => key !== "endpoint") || !isAllowedPushEndpoint(endpoint)) {
    return errorResponse("Bildirim aboneliği geçersiz.", 400);
  }

  const config = readPushDispatchConfig();
  if (!config) {
    return errorResponse("Bildirim gönderimi henüz kurulmadı.", 503, "not_configured");
  }

  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);
  if (userError || !user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const { error } = await supabase.rpc("enqueue_test_push", { p_endpoint: endpoint });
  if (error) {
    if (error.code === "P0002") return errorResponse("Bu cihaz kayıtlı değil. Bildirimleri kapatıp yeniden aç.", 404, "not_found");
    if (error.code === "54000") return errorResponse("Çok sık denedin. Birkaç dakika sonra tekrar dene.", 429, "rate_limited");
    console.error("[api/push/test] enqueue_failed", error.code ?? "");
    return errorResponse("Deneme bildirimi gönderilemedi.", 500);
  }

  try {
    const summary = await dispatchPendingPushes(config);
    return NextResponse.json({ ok: true, sent: summary.sent > 0 });
  } catch (dispatchError) {
    const code = dispatchError instanceof PushDispatchError ? dispatchError.code : "dispatch_failed";
    console.error("[api/push/test] dispatch_failed", code);
    // Vault'taki sır yoksa ya da env ile tutmuyorsa gönderim kurulmamış sayılır; deneme kuyrukta 10 dk bekler.
    if (code === "unauthorized") return errorResponse("Bildirim gönderimi henüz kurulmadı.", 503, "not_configured");
    return errorResponse("Deneme bildirimi gönderilemedi.", 502);
  }
}
