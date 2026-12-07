import { NextResponse } from "next/server";
import { ensureMemoryMigrated, loadMemoryState, saveMemoryText } from "@/lib/ai/memory/service";
import { setMemoryEnabled } from "@/lib/ai/memory/store";
import { toMemoryView } from "@/lib/ai/memory/view";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Lumi'nin bellek belgesi (Ayarlar › AI › Lumi'nin belleği, İlerleme "Senden öğrenilenler", Asistan yan paneli).
//
// GET                         → 200 { memory } (salt okuma; eski kayıtlar taşınmadıysa onların ham görünümü +
//                               `needsMigration: true`; taşıma burada yapılmaz).
// POST  { action: "migrate" } → eski kayıtları bir kez tek belgeye taşır (revizyon modeli; çağrılamazsa ham taşıma).
// PUT   { content, expectedVersion } → düz metin düzenleme ("Belleği temizle" = boş metin). 409 code "conflict": sürüm
//                               değişti (istemci güncel hâli yükler). 400: başlık/uzunluk/sır kuralı.
// PATCH { enabled }           → "Lumi belleği kullansın" anahtarı.
// Yazmalar çerezli oturumla yapılır: sıra oturum (401) → aynı köken (403) → gövde (400). Cevaplar `no-store`.

const NO_STORE = { "Cache-Control": "no-store" };
// Taşıma bir model çağrısıdır (SDK zaman aşımı 60 sn, 1 yeniden deneme).
export const maxDuration = 120;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function errorResponse(message: string, status: number, extra: Record<string, unknown> = {}) {
  return json({ error: message, ...extra }, status);
}

async function authenticate() {
  const supabase = await createClient();
  const { user } = await getSessionUser(supabase);
  return { supabase, user };
}

function readExpectedVersion(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

export async function GET() {
  const { supabase, user } = await authenticate();
  if (!user) return errorResponse("Oturum bulunamadı.", 401);

  const state = await loadMemoryState(supabase, user.id);
  if (!state.ok) return errorResponse("Bellek okunamadı.", 500);
  return json({ memory: toMemoryView(state.value) });
}

export async function POST(request: Request) {
  const { supabase, user } = await authenticate();
  if (!user) return errorResponse("Oturum bulunamadı.", 401);

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || body.action !== "migrate") return errorResponse("İstek geçersiz.", 400);

  const state = await ensureMemoryMigrated(supabase, user.id, { now: new Date() });
  if (!state.ok) return errorResponse("Bellek taşınamadı. Biraz sonra tekrar dene.", 500);
  return json({ memory: toMemoryView(state.value) });
}

export async function PUT(request: Request) {
  const { supabase, user } = await authenticate();
  if (!user) return errorResponse("Oturum bulunamadı.", 401);

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const expectedVersion = readExpectedVersion(body?.expectedVersion);
  if (!body || typeof body.content !== "string" || body.content.length > 20_000 || expectedVersion === null) {
    return errorResponse("İstek geçersiz.", 400);
  }

  const result = await saveMemoryText(supabase, user.id, { text: body.content, expectedVersion, now: new Date() });
  if (!result.ok) return errorResponse(result.error, result.status, result.code ? { code: result.code } : {});
  return json({ memory: toMemoryView(result.state) });
}

export async function PATCH(request: Request) {
  const { supabase, user } = await authenticate();
  if (!user) return errorResponse("Oturum bulunamadı.", 401);

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.enabled !== "boolean" || Object.keys(body).length !== 1) return errorResponse("İstek geçersiz.", 400);

  const saved = await setMemoryEnabled(supabase, body.enabled);
  if (!saved.ok) return errorResponse("Ayar kaydedilemedi.", 500);
  const state = await loadMemoryState(supabase, user.id);
  if (!state.ok) return errorResponse("Bellek okunamadı.", 500);
  return json({ memory: toMemoryView(state.value) });
}
