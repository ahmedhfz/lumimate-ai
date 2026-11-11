import { NextResponse } from "next/server";
import { readBearerToken, secretsMatch } from "@/lib/push/delivery";
import { dispatchPendingPushes, PushDispatchError, readPushDispatchConfig } from "@/lib/push/dispatch";

// Gönderici: pg_cron tick'i (pg_net) gönderilecek iş olunca buraya POST atar. Sır Authorization başlığında gelir ve
// sabit zamanlı karşılaştırılır; gövdeye güvenilmez, iş veritabanından alınır. Yanıt yalnız sayılar taşır.
// Soğuk başlangıç + gönderim için süre: pg_net 25 sn bekler; iş kiralandığı için bağlantı kopsa da sonuç yazılır.
export const maxDuration = 30;

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const config = readPushDispatchConfig();
  if (!config) {
    return json({ error: "not_configured" }, 503);
  }

  if (!secretsMatch(readBearerToken(request.headers.get("authorization")), config.dispatchSecret)) {
    return json({ error: "unauthorized" }, 401);
  }

  try {
    const summary = await dispatchPendingPushes(config);
    return json({ ok: true, ...summary });
  } catch (error) {
    if (error instanceof PushDispatchError) {
      console.error("[api/push/dispatch]", error.code);
      // Veritabanı sırrı reddettiyse (Vault ile env farklı) yapılandırma hatasıdır.
      return json({ error: error.code }, error.code === "unauthorized" ? 500 : 502);
    }
    console.error("[api/push/dispatch] unexpected", error instanceof Error ? error.name : "unknown");
    return json({ error: "dispatch_failed" }, 500);
  }
}
