import type { SupabaseClient } from "@supabase/supabase-js";

export type UserMemoryType =
  | "preference"
  | "behavior_pattern"
  | "long_term_goal"
  | "communication_style"
  | "constraint";

export type UserMemoryContext = {
  memories: {
    type: UserMemoryType;
    content: string;
    importance: number;
  }[];
  unavailable: boolean;
};

type BuildUserMemoryContextParams = {
  supabase: SupabaseClient;
  userId: string;
  latestMessage?: string;
};

type UserMemoryRow = {
  type: string | null;
  content: string | null;
  importance: number | null;
};

const MEMORY_LIMIT = 8;
const MEMORY_CONTENT_LIMIT = 300;
const MEMORY_TYPES = new Set<UserMemoryType>([
  "preference",
  "behavior_pattern",
  "long_term_goal",
  "communication_style",
  "constraint",
]);

export async function buildUserMemoryContext(
  params: BuildUserMemoryContextParams,
): Promise<UserMemoryContext> {
  void params.latestMessage;

  try {
    // Modele sadece compact memory sinyali gider; DB id/user_id/timestamp dışarı taşınmaz.
    const { data, error } = await params.supabase
      .from("user_memories")
      .select("type,content,importance")
      .eq("user_id", params.userId)
      .is("deleted_at", null)
      .order("importance", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(MEMORY_LIMIT);

    if (error) {
      return createUnavailableMemoryContext();
    }

    // Her satır prompt budget için normalize edilir; geçersiz satırlar sessizce düşer.
    return {
      unavailable: false,
      memories: ((data ?? []) as UserMemoryRow[])
        .map((memory) => {
          const type = normalizeMemoryType(memory.type);
          const content = safeText(memory.content, MEMORY_CONTENT_LIMIT);
          const importance = normalizeImportance(memory.importance);

          if (!type || !content) return null;

          return { type, content, importance };
        })
        .filter((memory): memory is UserMemoryContext["memories"][number] => Boolean(memory)),
    };
  } catch {
    return createUnavailableMemoryContext();
  }
}

function createUnavailableMemoryContext(): UserMemoryContext {
  return {
    memories: [],
    unavailable: true,
  };
}

function normalizeMemoryType(type: string | null): UserMemoryType | null {
  if (!type) return null;
  return MEMORY_TYPES.has(type as UserMemoryType) ? (type as UserMemoryType) : null;
}

function normalizeImportance(importance: number | null) {
  if (typeof importance !== "number" || !Number.isFinite(importance)) return 3;
  return Math.min(5, Math.max(1, Math.round(importance)));
}

function safeText(value: unknown, maxLength: number) {
  if (value === null || value === undefined) return "";

  return String(value)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, Math.max(0, maxLength));
}
