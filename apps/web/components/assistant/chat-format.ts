import type { AiTone } from "@lumimate/shared";
import type { ChatMemoryAction, ChatThread, GreetingKind, ThreadDateGroup } from "./types";

// Asistan ekranının saf yardımcıları (React yok): thread gruplama, etiketler, bellek eylemi ve tona göre karşılama.

export const DEFAULT_THREAD_LABEL = "Yeni sohbet";

/** Sunucunun kabul ettiği en uzun mesaj (lib/ai/today-assistant.ts MAX_USER_MESSAGE_LENGTH; fazlası sessizce kesilir). */
export const CHAT_MESSAGE_MAX_LENGTH = 1200;

export function threadLabel(thread: Pick<ChatThread, "title"> | null | undefined) {
  return thread?.title?.trim() || DEFAULT_THREAD_LABEL;
}

/** Sunucunun liste sırası (lib/ai/chat-threads.ts listRecentChatThreads): thread_date azalan, created_at azalan. */
function compareThreads(a: ChatThread, b: ChatThread) {
  if (a.threadDate !== b.threadDate) return a.threadDate < b.threadDate ? 1 : -1;
  return (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
}

/**
 * Yeni açılan ya da güncellenen (mesaj sonrası başlığı değişen) sohbeti listeye yazar; liste sunucunun sırasında
 * kalır. Eski tarihli bir sohbete yazmak onu başa taşımaz, tarih grupları kronolojik kalır.
 */
export function upsertThreadInOrder(threads: ChatThread[], thread: ChatThread): ChatThread[] {
  const next = threads.some((item) => item.id === thread.id)
    ? threads.map((item) => (item.id === thread.id ? thread : item))
    : [thread, ...threads];
  return next.sort(compareThreads);
}

/** Thread'ler sunucu sırasında (yeniden eskiye) tutulur; sıra korunarak tarihe göre gruplanır. */
export function groupThreadsByDate(threads: ChatThread[], labelOf: (dateKey: string) => string): ThreadDateGroup[] {
  const groups = new Map<string, ThreadDateGroup>();

  for (const thread of threads) {
    let group = groups.get(thread.threadDate);
    if (!group) {
      group = { date: thread.threadDate, label: labelOf(thread.threadDate), threads: [] };
      groups.set(thread.threadDate, group);
    }
    group.threads.push(thread);
  }

  return [...groups.values()];
}

const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Istanbul",
});

/** "14:05" (Europe/Istanbul); geçersiz değerde boş. */
export function formatThreadTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : timeFormatter.format(date);
}

type MemoryActionResponse = {
  routeType?: string;
  status?: string;
  content?: string | null;
};

/** Sunucunun bellek eylemi (yalnız tamamlanmış hatırla/unut) → "Bellek güncellendi" notu. */
export function toMemoryAction(memoryAction: MemoryActionResponse | undefined): ChatMemoryAction | undefined {
  const content = memoryAction?.content?.trim();

  if (memoryAction?.status !== "completed" || !content) return undefined;
  if (memoryAction.routeType === "memory_remember") return { label: "Bellek güncellendi", content, kind: "remember" };
  if (memoryAction.routeType === "memory_forget") return { label: "Bellek güncellendi", content, kind: "forget" };
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// Karşılama: kaydedilmeyen ilk Lumi mesajı. Tona göre (P2/P3 toneText) ve gerçek bugünkü görevlerle yazılır.

export type GreetingTasks = {
  total: number;
  done: number;
  next: { title: string; time: string | null } | null;
};

type GreetingInput = {
  kind: GreetingKind;
  tone: AiTone;
  /** Kullanıcının adı (yoksa boş). */
  name: string;
  /** Saate göre selam ("Günaydın"); bilinmiyorsa "Merhaba". */
  hello: string;
  /** Bugünün görevleri hazır değilse null (görev özeti yazılmaz). */
  tasks: GreetingTasks | null;
};

function lowerFirst(text: string) {
  return text.charAt(0).toLocaleLowerCase("tr-TR") + text.slice(1);
}

function joinSentences(...parts: (string | null | undefined)[]) {
  return parts.filter((part): part is string => Boolean(part && part.trim())).join(" ");
}

function cleanTitle(title: string) {
  return title.trim().replace(/[.!?…]+$/u, "");
}

type TaskState = "none" | "done" | "open";

function taskState(tasks: GreetingTasks): TaskState {
  if (tasks.total === 0) return "none";
  return tasks.done >= tasks.total ? "done" : "open";
}

/** Açık görevli gün (P2 toneText.greet): sayı ve sıradaki görev tona göre farklı kurulur. */
function openTaskFacts(tasks: GreetingTasks, tone: AiTone) {
  // Sayıya Türkçe ek üretmemek için "tanesi/tanesini" kalıbı (her sayıda doğru).
  const done = tasks.done > 0 ? tasks.done : null;
  const title = tasks.next ? cleanTitle(tasks.next.title) : null;
  const time = tasks.next?.time ?? null;
  const at = time ? `, ${time}` : "";

  switch (tone) {
    case "friend":
      return joinSentences(
        `Bugün ${tasks.total} görevin var${done ? `, ${done} tanesini çoktan bitirdin` : ""}.`,
        title ? `Sırada ${title} var${time ? `, saat ${time}` : ""}.` : null,
      );
    case "life_coach":
      return joinSentences(
        `Bugün ${tasks.total} görevin var${done ? `, ${done} tanesi tamam` : ""}.`,
        title ? `Günün ana hedefi: ${title}${at}.` : null,
      );
    case "direct_assistant":
      return joinSentences(
        `Bugün ${tasks.total} görev var${done ? `, ${done} tanesi bitti` : ""}.`,
        title ? `Sıradaki: ${title}${at}.` : null,
      );
    case "calm_supporter":
    default:
      return joinSentences(
        `Bugün ${tasks.total} görevin var${done ? `, ${done} tanesini bitirdin` : ""}.`,
        title ? `Sıradaki: ${title}${at}.` : null,
      );
  }
}

/** Görev özeti cümlesi: boş ve bitmiş gün tondan bağımsız, açık gün tona göre. */
function taskFacts(tasks: GreetingTasks, tone: AiTone): { state: TaskState; text: string } {
  const state = taskState(tasks);
  if (state === "none") return { state, text: "Bugün için planlı görevin yok." };
  if (state === "done") {
    return {
      state,
      text: tasks.total === 1 ? "Bugünkü görevini bitirdin." : `Bugünkü ${tasks.total} görevin hepsi tamam.`,
    };
  }
  return { state, text: openTaskFacts(tasks, tone) };
}

const closings: Record<TaskState | "unknown", Record<AiTone, string>> = {
  none: {
    friend: "Aklında ne var?",
    life_coach: "Günün hedefini birlikte belirleyelim mi?",
    calm_supporter: "Acele etmeden aklındakini anlat.",
    direct_assistant: "Ne yapalım?",
  },
  done: {
    friend: "Harika gidiyorsun.",
    life_coach: "Yarın için neyi netleştirelim?",
    calm_supporter: "Biraz dinlenmeyi hak ettin.",
    direct_assistant: "",
  },
  open: { friend: "", life_coach: "", calm_supporter: "", direct_assistant: "" },
  // Görevler henüz yüklenmediyse (P3 "welcome" metinleri).
  unknown: {
    friend: "Bugün neyi birlikte hafifletelim?",
    life_coach: "Bugün hangi hedefine bir adım yaklaşmak istersin?",
    calm_supporter: "Acele yok; aklındakini anlat, birlikte sakince bakalım.",
    direct_assistant: "Görev, plan ya da öğün: ne lazım?",
  },
};

/** P2 "fresh": "Yeni sohbet" ile açılan boş sohbetin karşılaması. */
function freshGreeting(tone: AiTone, name: string) {
  switch (tone) {
    case "friend":
      return `Selam${name ? ` ${name}` : ""}! Yeni bir sayfa açtık. Aklında ne var?`;
    case "life_coach":
      return `Yeni sohbet hazır${name ? `, ${name}` : ""}. Bugün neyi netleştirmek istiyorsun?`;
    case "direct_assistant":
      return "Yeni sohbet. Ne yapalım?";
    case "calm_supporter":
    default:
      return `Buradayım${name ? ` ${name}` : ""}. Acele etmeden anlat; birlikte bakalım.`;
  }
}

export function buildGreeting({ kind, tone, name, hello, tasks }: GreetingInput): string {
  if (kind === "fresh") return freshGreeting(tone, name);

  const facts = tasks ? taskFacts(tasks, tone) : null;
  const closing = closings[facts?.state ?? "unknown"][tone];

  if (tone === "direct_assistant") {
    // Direkt ton selamsız: "Emre, bugün 6 görevin var…"
    const body = joinSentences(facts?.text, closing);
    return name ? `${name}, ${lowerFirst(body)}` : body;
  }

  const opening = `${hello}${name ? ` ${name}` : ""}${tone === "life_coach" ? "." : "!"}`;
  return joinSentences(opening, facts?.text, closing);
}
