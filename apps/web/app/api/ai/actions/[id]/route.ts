import { NextResponse } from "next/server";
import { TASK_TIME_ZONE } from "@lumimate/shared";
import { createAIChatLog } from "@/lib/ai/ai-logger";
import type { ActionView, ToolDomain } from "@/lib/ai/tools/action-view";
import { TOOL_ERROR } from "@/lib/ai/tools/constants";
import { approveAction, rejectAction, undoAction, type ActionContext } from "@/lib/ai/tools/executor";
import { changedDomains } from "@/lib/ai/tools/loop";
import { toolRegistry } from "@/lib/ai/tools/registry";
import type { ActionDecisionOutcome, ToolError } from "@/lib/ai/tools/types";
import { isSameOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Asistanın eylem kartı düğmeleri: POST /api/ai/actions/[id], gövde { op: "approve" | "reject" | "undo" }.
// Oturum (401) → aynı köken (403) → gövde (400) → omurganın approveAction / rejectAction / undoAction'ı. Model
// çağrılmaz, günlük AI hakkı harcanmaz; onaylanan şey DB'de saklanan args'tır.
//
// Yanıt (Cache-Control: no-store): { ok, action?, changed?, error?: { code, message } }
//   200 ok:true  — işlem yapıldı ya da zaten yapılmıştı (çift tıklama: güncel kart, hata değil)
//   400 invalid_request, 401 unauthorized, 403 forbidden_origin
//   404 not_found (eylem yok; kart dönmez), 410 expired | undo_expired, 409 not_undoable, 500 action_store_failed,
//   422 diğer araç hataları (kart `failed` + errorCode ile döner; görev bu arada silindiyse not_found da 422). Araç şu
//   an kullanılamıyorsa (ör. `calendar_reauth`: takvim bağlantısı yenilenmeli) de 422; kart değişmeden döner (bekleyen
//   kart beklemede, uygulanmış kart "Geri al"la kalır), kullanıcı nedeni giderip yeniden dener.
// `changed`: verisi değişen ekran (istemci yeniler). Ham argüman/sonuç loglanmaz; ai_logs'a yalnız kısa kod.

// Onayda aracın kendisi çalışır: onaya düşen öğün kaydında (add_meal) hesaplayıcı aracın zaman aşımıyla 60 sn'ye kadar
// sürebilir; takvim yazması 15 sn, toplu taşıma 25 sn. Sahiplenme, bitirme (iki deneme) ve log için pay bırakılır: süre
// dolup işlev öldürülürse satır `running` kalır ve 5 dk sonra "yarıda kaldı" görünür. Test, en uzun araç zaman aşımına
// yetip yetmediğini denetler.
export const maxDuration = 120;

const ACTION_ROUTE = "/api/ai/actions";
const NO_STORE = { "Cache-Control": "no-store" };
const ACTION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTION_OPS = ["approve", "reject", "undo"] as const;

type ActionOp = (typeof ACTION_OPS)[number];

type ActionResponseBody = {
  ok: boolean;
  action?: ActionView;
  changed?: ToolDomain[];
  error?: ToolError;
};

/** Omurga hata kodu → HTTP durumu; listede olmayan araç hataları 422. */
const STATUS_BY_ERROR: Record<string, number> = {
  [TOOL_ERROR.expired]: 410,
  [TOOL_ERROR.undoExpired]: 410,
  [TOOL_ERROR.notUndoable]: 409,
  [TOOL_ERROR.storeFailed]: 500,
};

/**
 * 404 yalnız eylemin kendisi yoksa (kart dönmez). Kart varken gelen `not_found` aracın hatasıdır (görev bu arada
 * silinmiş): kart `failed` + `errorCode` ile döner, 422.
 */
function statusFor(error: ToolError, action: ActionView | null) {
  if (error.code === TOOL_ERROR.notFound && !action) return 404;
  return STATUS_BY_ERROR[error.code] ?? 422;
}

function respond(body: ActionResponseBody, status: number) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function failure(code: string, message: string, status: number, action?: ActionView | null) {
  return respond({ ok: false, ...(action ? { action } : {}), error: { code, message } }, status);
}

function readOp(body: unknown): ActionOp | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { op } = body as { op?: unknown };
  return typeof op === "string" && (ACTION_OPS as readonly string[]).includes(op) ? (op as ActionOp) : null;
}

function runOp(op: ActionOp, id: string, ctx: ActionContext): Promise<ActionDecisionOutcome> {
  if (op === "approve") return approveAction(id, ctx, { registry: toolRegistry });
  if (op === "reject") return rejectAction(id, ctx);
  return undoAction(id, ctx, { registry: toolRegistry });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);

  if (userError || !user) {
    return failure("unauthorized", "Oturum bulunamadı.", 401);
  }

  // Çerezli oturumla durum değiştiren uç nokta: CSRF'e karşı istek uygulamanın kendi kökeninden gelmeli.
  if (!isSameOriginRequest(request)) {
    return failure("forbidden_origin", "İstek kaynağı doğrulanamadı.", 403);
  }

  const op = readOp(await request.json().catch(() => null));
  if (!op) {
    return failure("invalid_request", "Geçersiz istek.", 400);
  }

  const { id } = await params;
  // Biçimsiz kimlik hiçbir kayda ulaşamaz; veritabanına gitmeden bulunamadı.
  if (typeof id !== "string" || !ACTION_ID_PATTERN.test(id)) {
    return failure(TOOL_ERROR.notFound, "İşlem bulunamadı.", 404);
  }

  const ctx: ActionContext = { db: supabase, userId: user.id, now: new Date(), timeZone: TASK_TIME_ZONE };
  let outcome: ActionDecisionOutcome;

  try {
    outcome = await runOp(op, id, ctx);
  } catch (error) {
    // Omurga kendi hatalarını yakalar; buraya düşmek beklenmez. Ham hata yazılmaz.
    console.error("[api/ai/actions] unexpected", error instanceof Error ? error.name : typeof error);
    outcome = { ok: false, error: { code: TOOL_ERROR.storeFailed, message: "İşlem tamamlanamadı. Tekrar dene." }, action: null };
  }

  const changed = changedDomains(outcome.action ? [outcome.action] : []);
  const applied =
    outcome.ok && ((op === "approve" && outcome.action.status === "applied") || (op === "undo" && outcome.action.status === "undone"));

  await createAIChatLog({
    supabase,
    userId: user.id,
    route: ACTION_ROUTE,
    routeType: "ai_action",
    latencyMs: Math.max(0, Date.now() - startedAt),
    success: outcome.ok,
    errorType: outcome.ok ? null : outcome.error.code,
    errorMessage: outcome.ok ? null : `Action ${op} failed.`,
    toolCalls: 1,
    toolWrites: applied ? 1 : 0,
    toolFailures: outcome.ok ? 0 : 1,
  });

  if (outcome.ok) {
    return respond({ ok: true, action: outcome.action, ...(changed.length > 0 ? { changed } : {}) }, 200);
  }

  const status = statusFor(outcome.error, outcome.action);
  return respond(
    {
      ok: false,
      ...(outcome.action ? { action: outcome.action } : {}),
      ...(changed.length > 0 ? { changed } : {}),
      error: outcome.error,
    },
    status,
  );
}
