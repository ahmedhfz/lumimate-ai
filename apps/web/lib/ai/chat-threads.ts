import type { createClient } from "@/lib/supabase/server";
import { getTodayDateKey } from "@/lib/features/date/today-key";

const THREAD_LIST_LIMIT = 60;
const DEFAULT_THREAD_TITLE = "Yeni sohbet";
const THREAD_TITLE_MAX_LENGTH = 48;
const THREAD_TITLE_MAX_WORDS = 8;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type AiSupabaseClient = Awaited<ReturnType<typeof createClient>>;

export type AiThreadRow = {
  id: string;
  title: string | null;
  thread_date: string | null;
  created_at: string;
  updated_at: string;
};

export type ChatThreadSummary = {
  id: string;
  title: string | null;
  threadDate: string;
  createdAt: string;
  updatedAt: string;
};

type FirstThreadMessageRow = {
  thread_id: string;
  content: string;
  created_at: string;
};

export function getThreadDateKey(value: unknown) {
  if (typeof value !== "string" || !DATE_KEY_PATTERN.test(value)) {
    return getTodayDateKey();
  }

  const parsedDate = new Date(`${value}T00:00:00.000Z`);

  return !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === value
    ? value
    : getTodayDateKey();
}

export function cleanThreadId(value: unknown) {
  return typeof value === "string" && UUID_PATTERN.test(value) ? value : null;
}

export function createThreadTitleFromMessage(message: string) {
  let cleanedTitle = message
    .normalize("NFKC")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "");

  const prefixPatterns = [
    /^(?:bunu|şunu|sunu)\s+hatırla\s*[:：-]\s*/i,
    /^hatırla\s*[:：-]\s*/i,
    /^(?:lütfen|bana|benim için)\s+/i,
    /^(?:bugün|şimdi)\s+/i,
  ];

  for (const pattern of prefixPatterns) {
    cleanedTitle = cleanedTitle.replace(pattern, "").trim();
  }

  const words = cleanedTitle.split(" ").filter(Boolean);
  const selectedWords: string[] = [];
  let length = 0;

  for (const word of words) {
    const nextLength = length + word.length + (selectedWords.length ? 1 : 0);

    if (selectedWords.length >= THREAD_TITLE_MAX_WORDS || nextLength > THREAD_TITLE_MAX_LENGTH) {
      break;
    }

    selectedWords.push(word);
    length = nextLength;
  }

  const title = selectedWords.join(" ").replace(/[.,;:!?]+$/g, "").trim();

  return title || DEFAULT_THREAD_TITLE;
}

export function isDefaultThreadTitle(title: string | null | undefined) {
  const normalizedTitle = title?.trim().toLocaleLowerCase("tr-TR");

  return !normalizedTitle || normalizedTitle === DEFAULT_THREAD_TITLE.toLocaleLowerCase("tr-TR");
}

function getDisplayThreadTitle(row: AiThreadRow, firstMessageByThreadId: Map<string, string>) {
  return isDefaultThreadTitle(row.title) && firstMessageByThreadId.has(row.id)
    ? createThreadTitleFromMessage(firstMessageByThreadId.get(row.id) ?? "")
    : row.title;
}

export function mapChatThread(row: AiThreadRow, firstMessageByThreadId = new Map<string, string>()): ChatThreadSummary {
  return {
    id: row.id,
    title: getDisplayThreadTitle(row, firstMessageByThreadId),
    threadDate: row.thread_date ?? getTodayDateKey(),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function readFirstUserMessagesByThreadId(supabase: AiSupabaseClient, userId: string, threadIds: string[]) {
  if (!threadIds.length) {
    return new Map<string, string>();
  }

  const { data, error } = await supabase
    .from("ai_messages")
    .select("thread_id,content,created_at")
    .eq("user_id", userId)
    .eq("role", "user")
    .in("thread_id", threadIds)
    .order("created_at", { ascending: true });

  if (error) {
    return new Map<string, string>();
  }

  const firstMessageByThreadId = new Map<string, string>();

  for (const message of (data ?? []) as FirstThreadMessageRow[]) {
    if (!firstMessageByThreadId.has(message.thread_id)) {
      firstMessageByThreadId.set(message.thread_id, message.content);
    }
  }

  return firstMessageByThreadId;
}

export async function listRecentChatThreads(supabase: AiSupabaseClient, userId: string) {
  const { data, error } = await supabase
    .from("ai_threads")
    .select("id,title,thread_date,created_at,updated_at")
    .eq("user_id", userId)
    .order("thread_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(THREAD_LIST_LIMIT);

  const threadRows = (data ?? []) as AiThreadRow[];
  const firstMessageByThreadId = await readFirstUserMessagesByThreadId(
    supabase,
    userId,
    threadRows.filter((thread) => isDefaultThreadTitle(thread.title)).map((thread) => thread.id),
  );

  return {
    threads: threadRows.map((thread) => mapChatThread(thread, firstMessageByThreadId)),
    error,
  };
}

export async function readChatThread(supabase: AiSupabaseClient, userId: string, threadId: string) {
  const { data, error } = await supabase
    .from("ai_threads")
    .select("id,title,thread_date,created_at,updated_at")
    .eq("user_id", userId)
    .eq("id", threadId)
    .maybeSingle();

  return {
    thread: data ? mapChatThread(data as AiThreadRow) : null,
    error,
  };
}

export async function readLatestChatThreadForDate(supabase: AiSupabaseClient, userId: string, dateKey: string) {
  const { data, error } = await supabase
    .from("ai_threads")
    .select("id,title,thread_date,created_at,updated_at")
    .eq("user_id", userId)
    .eq("thread_date", dateKey)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    thread: data ? mapChatThread(data as AiThreadRow) : null,
    error,
  };
}

export async function createChatThread(supabase: AiSupabaseClient, userId: string, dateKey: string) {
  const { data, error } = await supabase
    .from("ai_threads")
    .insert({
      user_id: userId,
      title: DEFAULT_THREAD_TITLE,
      thread_date: dateKey,
    })
    .select("id,title,thread_date,created_at,updated_at")
    .single();

  return {
    thread: data ? mapChatThread(data as AiThreadRow) : null,
    error,
  };
}

/** Kullanıcının verdiği sohbet adının üst sınırı (liste satırında ve başlıkta tek/iki satır). */
export const THREAD_TITLE_INPUT_MAX_LENGTH = 80;

/** Yeniden adlandırma girdisi: boşluklar sadeleşir, kontrol karakterleri atılır; boşsa null. */
export function cleanThreadTitleInput(value: unknown) {
  if (typeof value !== "string") return null;
  const title = value
    .normalize("NFKC")
    .replace(/\p{Cc}/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, THREAD_TITLE_INPUT_MAX_LENGTH)
    .trim();

  return title || null;
}

// Yeniden adlandırma ve silme: satır sahipliği hem sorgudaki user_id filtresiyle hem RLS (ai_threads_*_own) ile korunur.
// authenticated'a ai_threads üzerinde yalnız title kolonu için update ve delete yetkisi verilir (migration 20261102120000).
export async function renameChatThread(supabase: AiSupabaseClient, userId: string, threadId: string, title: string) {
  const { data, error } = await supabase
    .from("ai_threads")
    .update({ title })
    .eq("user_id", userId)
    .eq("id", threadId)
    .select("id,title,thread_date,created_at,updated_at")
    .maybeSingle();

  return {
    thread: data ? mapChatThread(data as AiThreadRow) : null,
    error,
  };
}

/** Sohbeti siler; mesajları FK (on delete cascade) ile, ai_logs bağlantısı on delete set null ile gider. */
export async function deleteChatThread(supabase: AiSupabaseClient, userId: string, threadId: string) {
  const { data, error } = await supabase
    .from("ai_threads")
    .delete()
    .eq("user_id", userId)
    .eq("id", threadId)
    .select("id");

  return {
    deleted: Array.isArray(data) && data.length > 0,
    error,
  };
}
