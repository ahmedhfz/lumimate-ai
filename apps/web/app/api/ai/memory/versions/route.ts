import { NextResponse } from "next/server";
import { parseMemoryChanges, parseStoredMemory, groupMemoryLines, MEMORY_KEPT_VERSIONS } from "@/lib/ai/memory/document";
import { restoreMemoryVersion } from "@/lib/ai/memory/service";
import { listMemoryRevisions, readMemoryRevision } from "@/lib/ai/memory/store";
import { toMemoryView } from "@/lib/ai/memory/view";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Bellek sürüm geçmişi (son 30 sürüm; Ayarlar › AI › Lumi'nin belleği › Geçmiş).
//
// GET                 → 200 { versions: [{ version, source, createdAt, changes }] } (en yeniden eskiye; içerik yok)
// GET ?version=N      → 200 { version: { version, source, createdAt, sections } } (o sürümün içeriği); yoksa 404
// POST { version, expectedVersion } → o sürümün içeriği yeni bir sürüm olarak yazılır (geri yükleme). 409 code
//                       "conflict": belge bu arada değişti. Sıra oturum (401) → aynı köken (403) → gövde (400).

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function errorResponse(message: string, status: number, extra: Record<string, unknown> = {}) {
  return json({ error: message, ...extra }, status);
}

function readVersion(value: unknown, min: number) {
  const number = typeof value === "string" && /^\d{1,9}$/.test(value) ? Number(value) : value;
  return typeof number === "number" && Number.isInteger(number) && number >= min ? number : null;
}

async function authenticate() {
  const supabase = await createClient();
  const { user } = await getSessionUser(supabase);
  return { supabase, user };
}

export async function GET(request: Request) {
  const { supabase, user } = await authenticate();
  if (!user) return errorResponse("Oturum bulunamadı.", 401);

  const requested = new URL(request.url).searchParams.get("version");
  if (requested !== null) {
    const version = readVersion(requested, 1);
    if (version === null) return errorResponse("Sürüm geçersiz.", 400);
    const revision = await readMemoryRevision(supabase, user.id, version);
    if (!revision.ok) return errorResponse("Sürüm okunamadı.", 500);
    if (!revision.value) return errorResponse("Bu sürüm geçmişte yok.", 404);
    return json({
      version: {
        version,
        source: revision.value.source,
        createdAt: revision.value.createdAt,
        sections: groupMemoryLines(parseStoredMemory(revision.value.content)),
      },
    });
  }

  const list = await listMemoryRevisions(supabase, user.id, MEMORY_KEPT_VERSIONS);
  if (!list.ok) return errorResponse("Geçmiş okunamadı.", 500);
  return json({
    versions: list.value.map((row) => ({
      version: row.version,
      source: row.source,
      createdAt: row.createdAt,
      changes: parseMemoryChanges(row.ops).slice(0, 12),
    })),
  });
}

export async function POST(request: Request) {
  const { supabase, user } = await authenticate();
  if (!user) return errorResponse("Oturum bulunamadı.", 401);

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const version = readVersion(body?.version, 1);
  const expectedVersion = readVersion(body?.expectedVersion, 0);
  if (version === null || expectedVersion === null) return errorResponse("İstek geçersiz.", 400);

  const result = await restoreMemoryVersion(supabase, user.id, { version, expectedVersion, now: new Date() });
  if (!result.ok) return errorResponse(result.error, result.status, result.code ? { code: result.code } : {});
  return json({ memory: toMemoryView(result.state) });
}
