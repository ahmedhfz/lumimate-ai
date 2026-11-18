// Bellek belgesinin veritabanı katmanı (yalnız sunucu; kullanıcının oturumuyla, RLS geçerli). Okumalar tablolardan
// (authenticated yalnız kendi satırını select eder), yazmalar migration 20261118100000'deki RPC'lerden:
//   save_memory_document  : sürüm denetimli yazma + sürüm satırı (40001 çakışma, 55000 taşıma/kapalı, 22023 geçersiz)
//   set_memory_enabled    : bellek aç/kapa
//   claim_memory_revision : günlük revizyon hakkı (günde 30)
// DB hata metni yalnız sunucu konsoluna (kod) yazılır; çağırana kısa kod döner.

import type { Json } from "@lumimate/shared";
import type { ToolDb } from "../tools/types.ts";
import type { MemoryChange } from "./document.ts";

export type MemorySource = "chat" | "explicit_command" | "settings" | "migration" | "undo" | "restore";

export type MemoryDocumentRow = {
  content: string;
  version: number;
  enabled: boolean;
  legacyMigrated: boolean;
  updatedAt: string | null;
};

export type LegacyMemory = { type: string; content: string; importance: number };

export type MemoryRevisionRow = {
  version: number;
  source: MemorySource;
  ops: Json;
  createdAt: string;
};

export type StoreResult<T> = { ok: true; value: T } | { ok: false; code: StoreErrorCode };

/**
 * `conflict`: sürüm tutmadı (başka bir yazma araya girdi). `migration_required`: eski kayıtlar taşınmadan yazılamaz ya da
 * zaten taşındı. `disabled`: bellek kapalı. `invalid`: DB girdiyi reddetti (uzunluk, kaynak, mesaj bağı). `failed`: diğer.
 */
export type StoreErrorCode = "conflict" | "migration_required" | "disabled" | "invalid" | "failed";

const SOURCES = new Set<MemorySource>(["chat", "explicit_command", "settings", "migration", "undo", "restore"]);

function logStoreError(operation: string, error: { code?: string; message?: string } | null) {
  console.error(`[ai-memory] store.${operation}_failed`, error?.code ?? "");
}

export async function readMemoryDocumentRow(db: ToolDb, userId: string): Promise<StoreResult<MemoryDocumentRow | null>> {
  const { data, error } = await db
    .from("user_memory_documents")
    .select("content,version,enabled,legacy_migrated_at,updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logStoreError("read_document", error);
    return { ok: false, code: "failed" };
  }
  if (!data) return { ok: true, value: null };
  const row = data as Record<string, unknown>;
  return {
    ok: true,
    value: {
      content: typeof row.content === "string" ? row.content : "",
      version: typeof row.version === "number" && Number.isInteger(row.version) && row.version >= 0 ? row.version : 0,
      enabled: row.enabled !== false,
      legacyMigrated: typeof row.legacy_migrated_at === "string",
      updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
    },
  };
}

/** Eski satır satır bellek (salt okunur): aktif kayıtlar, önem ve güncellik sırasıyla (en çok 60; DB sınırı 50). */
export async function readLegacyMemories(db: ToolDb, userId: string): Promise<StoreResult<LegacyMemory[]>> {
  const { data, error } = await db
    .from("user_memories")
    .select("type,content,importance")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("importance", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(60);
  if (error) {
    logStoreError("read_legacy", error);
    return { ok: false, code: "failed" };
  }
  const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
  return {
    ok: true,
    value: rows.flatMap((row) =>
      typeof row.content === "string" && row.content.trim()
        ? [
            {
              type: typeof row.type === "string" ? row.type : "preference",
              content: row.content,
              importance: typeof row.importance === "number" ? row.importance : 3,
            },
          ]
        : [],
    ),
  };
}

export type SaveMemoryInput = {
  expectedVersion: number;
  content: string;
  changes: readonly MemoryChange[];
  source: MemorySource;
  userMessageId?: string | null;
};

export async function saveMemoryDocument(db: ToolDb, input: SaveMemoryInput): Promise<StoreResult<{ version: number }>> {
  const { data, error } = await db.rpc("save_memory_document", {
    p_expected_version: input.expectedVersion,
    p_content: input.content,
    p_ops: input.changes as unknown as Json,
    p_source: input.source,
    p_user_message_id: input.userMessageId ?? null,
  });
  if (error) {
    if (error.code === "40001") return { ok: false, code: "conflict" };
    if (error.code === "55000") {
      // Aynı kod iki ön koşulu taşır; mesaj sınıflandırma için okunur, çağırana gitmez.
      return { ok: false, code: /disabled/i.test(error.message ?? "") ? "disabled" : "migration_required" };
    }
    logStoreError("save", error);
    return { ok: false, code: error.code === "22023" ? "invalid" : "failed" };
  }
  const version = typeof data === "object" && data !== null ? (data as Record<string, unknown>).version : null;
  if (typeof version !== "number") {
    logStoreError("save", { code: "empty_response" });
    return { ok: false, code: "failed" };
  }
  return { ok: true, value: { version } };
}

export async function setMemoryEnabled(db: ToolDb, enabled: boolean): Promise<StoreResult<boolean>> {
  const { data, error } = await db.rpc("set_memory_enabled", { p_enabled: enabled });
  if (error || typeof data !== "boolean") {
    logStoreError("set_enabled", error);
    return { ok: false, code: "failed" };
  }
  return { ok: true, value: data };
}

export type RevisionClaim = { allowed: boolean; count: number | null; limit: number | null };

/** Günlük revizyon hakkı; okunamazsa `failed` (çağıran modeli çağırmaz: fail-closed). */
export async function claimMemoryRevision(db: ToolDb): Promise<StoreResult<RevisionClaim>> {
  const { data, error } = await db.rpc("claim_memory_revision");
  if (error || typeof data !== "object" || data === null) {
    logStoreError("claim", error);
    return { ok: false, code: "failed" };
  }
  const claim = data as Record<string, unknown>;
  return {
    ok: true,
    value: {
      allowed: claim.allowed === true,
      count: typeof claim.count === "number" ? claim.count : null,
      limit: typeof claim.limit === "number" ? claim.limit : null,
    },
  };
}

/** Sürüm geçmişi (en yeniden eskiye; içerik olmadan). */
export async function listMemoryRevisions(db: ToolDb, userId: string, limit = 30): Promise<StoreResult<MemoryRevisionRow[]>> {
  const { data, error } = await db
    .from("user_memory_revisions")
    .select("version,source,ops,created_at")
    .eq("user_id", userId)
    .order("version", { ascending: false })
    .limit(limit);
  if (error) {
    logStoreError("list_revisions", error);
    return { ok: false, code: "failed" };
  }
  const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
  return {
    ok: true,
    value: rows.flatMap((row) =>
      typeof row.version === "number" && SOURCES.has(row.source as MemorySource) && typeof row.created_at === "string"
        ? [{ version: row.version, source: row.source as MemorySource, ops: (row.ops ?? []) as Json, createdAt: row.created_at }]
        : [],
    ),
  };
}

/** Tek sürümün içeriği; yoksa (silinmiş ya da hiç olmamış) null. */
export async function readMemoryRevision(
  db: ToolDb,
  userId: string,
  version: number,
): Promise<StoreResult<{ content: string; source: MemorySource; createdAt: string } | null>> {
  const { data, error } = await db
    .from("user_memory_revisions")
    .select("content,source,created_at")
    .eq("user_id", userId)
    .eq("version", version)
    .maybeSingle();
  if (error) {
    logStoreError("read_revision", error);
    return { ok: false, code: "failed" };
  }
  if (!data) return { ok: true, value: null };
  const row = data as Record<string, unknown>;
  if (typeof row.content !== "string") return { ok: true, value: null };
  return {
    ok: true,
    value: {
      content: row.content,
      source: SOURCES.has(row.source as MemorySource) ? (row.source as MemorySource) : "settings",
      createdAt: typeof row.created_at === "string" ? row.created_at : "",
    },
  };
}
