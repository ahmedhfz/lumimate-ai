import type { AiTone } from "@lumimate/shared";
import type {
  ChatMemoryAction,
  ChatMessage,
  ChatThread,
  ChatUsageSummary,
  GreetingKind,
  ThreadDateGroup,
} from "./types";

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

function isDefaultTitle(title: string | null | undefined) {
  const clean = title?.trim().toLocaleLowerCase("tr-TR");
  return !clean || clean === DEFAULT_THREAD_LABEL.toLocaleLowerCase("tr-TR");
}

/**
 * Yeni açılan ya da güncellenen (mesaj sonrası başlığı değişen) sohbeti listeye yazar; liste sunucunun sırasında
 * kalır. Eski tarihli bir sohbete yazmak onu başa taşımaz, tarih grupları kronolojik kalır. Sunucu sohbetin DB'deki
 * varsayılan adını ("Yeni sohbet") dönerse listedeki türetilmiş ad (ilk mesajdan) korunur. `keepTitle`: listedeki ad
 * gelen addan yenidir (istek başladıktan sonra yeniden adlandırıldı), ad değişmez.
 */
export function upsertThreadInOrder(
  threads: ChatThread[],
  thread: ChatThread,
  { keepTitle = false }: { keepTitle?: boolean } = {},
): ChatThread[] {
  const next = threads.some((item) => item.id === thread.id)
    ? threads.map((item) =>
        item.id === thread.id
          ? {
              ...thread,
              title: keepTitle || (isDefaultTitle(thread.title) && !isDefaultTitle(item.title)) ? item.title : thread.title,
            }
          : item,
      )
    : [thread, ...threads];
  return next.sort(compareThreads);
}

function searchKey(text: string) {
  return text.normalize("NFKC").toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
}

/** Geçmiş aramasında sohbet adına göre süzer (Türkçe büyük/küçük harf duyarsız; boş sorgu hepsini döner). */
export function filterThreadsByQuery(threads: ChatThread[], query: string): ChatThread[] {
  const key = searchKey(query);
  if (!key) return threads;
  return threads.filter((thread) => searchKey(threadLabel(thread)).includes(key));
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

// ---------------------------------------------------------------------------------------------------------------
// Lumi cevabının sade biçimi. Model düz metin yazar ama zaman zaman Markdown işaretleri kullanır; tam bir Markdown
// işleyicisi yerine sohbet balonunda okunur birkaç kalıp: madde ve numaralı satır (asılı girintiyle), başlık (kalın),
// tablo (satırlar "·" ile; ayraç satırı düşer), kod çiti (işaretsiz blok), satır içi `kod` ve **kalın**. Bağlantı
// üretilmez (adres düz metin kalır). Kopyala ham metni kopyalar.

export type MessageBlock =
  | { kind: "text"; text: string }
  | { kind: "gap" }
  | { kind: "heading"; text: string }
  | { kind: "item"; marker: string; ordered: boolean; text: string }
  | { kind: "row"; cells: string[]; header: boolean }
  | { kind: "code"; lines: string[] };

export type InlineSegment = { kind: "text" | "bold" | "code"; text: string };

const FENCE_LINE = /^\s*```/;
const BULLET_LINE = /^\s*[-*•]\s+(.*)$/;
const ORDERED_LINE = /^\s*(\d{1,3})[.)]\s+(.*)$/;
const HEADING_LINE = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const RULE_LINE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const TABLE_ROW_LINE = /^\s*\|(.*)\|\s*$/;
const TABLE_DIVIDER_LINE = /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*(?::?-{2,}:?\s*)?\|?\s*$/;

/** Cevabı satır bloklarına ayırır. Kapanmamış kod çiti (akış sürerken) o ana kadarki satırlarla blok olur. */
export function parseMessageBlocks(content: string): MessageBlock[] {
  const blocks: MessageBlock[] = [];
  let code: string[] | null = null;

  for (const line of content.split("\n")) {
    if (FENCE_LINE.test(line)) {
      if (code) {
        blocks.push({ kind: "code", lines: code });
        code = null;
      } else {
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    if (!line.trim() || RULE_LINE.test(line)) {
      blocks.push({ kind: "gap" });
      continue;
    }
    if (line.includes("|") && TABLE_DIVIDER_LINE.test(line)) {
      const previous = blocks.at(-1);
      if (previous?.kind === "row") previous.header = true;
      continue;
    }
    const row = TABLE_ROW_LINE.exec(line);
    if (row) {
      blocks.push({ kind: "row", cells: row[1].split("|").map((cell) => cell.trim()), header: false });
      continue;
    }
    const heading = HEADING_LINE.exec(line);
    if (heading) {
      blocks.push({ kind: "heading", text: heading[1] });
      continue;
    }
    const ordered = ORDERED_LINE.exec(line);
    if (ordered) {
      blocks.push({ kind: "item", marker: `${ordered[1]}.`, ordered: true, text: ordered[2] });
      continue;
    }
    const bullet = BULLET_LINE.exec(line);
    if (bullet) {
      blocks.push({ kind: "item", marker: "•", ordered: false, text: bullet[1] });
      continue;
    }
    blocks.push({ kind: "text", text: line });
  }
  if (code) blocks.push({ kind: "code", lines: code });

  // Baştaki/sondaki boş satırlar düşer, art arda boş satırlar tek boşluğa iner.
  const result: MessageBlock[] = [];
  for (const block of blocks) {
    if (block.kind === "gap" && (!result.length || result.at(-1)?.kind === "gap")) continue;
    result.push(block);
  }
  if (result.at(-1)?.kind === "gap") result.pop();
  return result;
}

/**
 * Satır içi biçim: **kalın** ve `kod`. Kapanmamış ** satır sonuna kadar kalındır (akarken yanıp sönmesin); kapanmamış
 * ` düz metin kalır.
 */
export function parseInline(text: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const bold = text.indexOf("**", cursor);
    const tick = text.indexOf("`", cursor);
    const starts = [bold, tick].filter((index) => index !== -1);
    if (!starts.length) {
      segments.push({ kind: "text", text: text.slice(cursor) });
      break;
    }
    const start = Math.min(...starts);
    if (start > cursor) segments.push({ kind: "text", text: text.slice(cursor, start) });

    if (start === tick) {
      const end = text.indexOf("`", start + 1);
      if (end === -1) {
        segments.push({ kind: "text", text: text.slice(start) });
        break;
      }
      if (end > start + 1) segments.push({ kind: "code", text: text.slice(start + 1, end) });
      cursor = end + 1;
      continue;
    }

    const end = text.indexOf("**", start + 2);
    const inner = end === -1 ? text.slice(start + 2) : text.slice(start + 2, end);
    if (inner) segments.push({ kind: "bold", text: inner });
    cursor = end === -1 ? text.length : end + 2;
  }

  return segments;
}

// ---------------------------------------------------------------------------------------------------------------
// Günlük AI hakkı göstergesi (sohbet ve beslenme ayrıştırması aynı kotayı kullanır).

export type UsageLevel = "calm" | "low" | "out";

/** Az kaldı eşiği: limitin beşte biri (5'te 1, 20'de 4), en az 1. */
export function usageLevel(usage: Pick<ChatUsageSummary, "limit" | "remaining">): UsageLevel {
  if (usage.remaining <= 0) return "out";
  return usage.remaining <= Math.max(1, Math.floor(usage.limit / 5)) ? "low" : "calm";
}

/** Göstergenin metni: "Bugün 3/5 kaldı"; bitince sıfırlanma saatiyle ("00:00'da yenilenir"). */
export function usageLabel(usage: ChatUsageSummary) {
  if (usage.remaining <= 0) {
    const time = formatThreadTime(usage.resetsAt);
    return time ? `Bugünkü AI hakkın doldu · ${time}'da yenilenir` : "Bugünkü AI hakkın doldu · Yarın yenilenir";
  }
  return `Bugün ${usage.remaining}/${usage.limit} kaldı`;
}

/** Ekran okuyucu için açık metin. */
export function usageDescription(usage: ChatUsageSummary) {
  if (usage.remaining <= 0) return usageLabel(usage);
  return `Bugün ${usage.limit} AI hakkından ${usage.remaining} tanesi kaldı`;
}

// ---------------------------------------------------------------------------------------------------------------
// Hızlı komutlar: yalnız boş sohbette görünür, dokununca metni yazma alanına doldurur (göndermez; hak harcanmaz).
// Lumi'nin yapabildiklerini gösterir: günü planlamak ya da sadeleştirmek, görev eklemek, su yazmak. Örnek metin
// kullanıcı göndermeden önce düzenlenebilir; veriyi değiştiren istekler kartla yapılır (geri alınabilir ya da onaylı).

export type QuickPrompt = { label: string; text: string };

export function buildQuickPrompts({ openTasks }: { openTasks: number | null }): QuickPrompt[] {
  const plan: QuickPrompt =
    openTasks === 0
      ? { label: "Günü planla", text: "Bugün için kısa bir plan yapalım." }
      : { label: "Günü sadeleştir", text: "Bugünümü sadeleştir." };

  return [
    plan,
    { label: "Görev ekle", text: "Yarın 10'a diş randevusu ekle." },
    { label: "Su yaz", text: "2 bardak su yaz." },
  ];
}

type MemoryActionResponse = {
  routeType?: string;
  status?: string;
  content?: string | null;
};

/**
 * Gönder düğmesi neden kapalı: internet yok ya da oturum yenilenmeli (`useCanWriteOnline`; uygulamanın diğer yazma
 * düğmeleri gibi "İnternet gerekli") ve/veya günlük AI hakkı bitti (bellek komutu hariç; `draftAllowed`). İkisi birden
 * olabilir; düğme ikisinin notuyla da açıklanır. Yazma alanı her durumda açık kalır (taslak kaybolmaz).
 */
export function composerSendBlock({
  canWrite,
  limitReached,
  draftAllowed,
}: {
  canWrite: boolean;
  limitReached: boolean;
  draftAllowed: boolean;
}): { blocked: boolean; offline: boolean; limit: boolean } {
  const offline = !canWrite;
  const limit = limitReached && !draftAllowed;
  return { blocked: offline || limit, offline, limit };
}

/**
 * "Yeniden yanıtla" bu cevapta sunulabilir mi. Bellek komutunun cevabı ve eylem kartı taşıyan cevap yeniden üretilmez:
 * yeni cevap aynı işi (görev ekleme, su yazma…) ikinci kez yapabilirdi. Akan cevap da bitmeden yeniden üretilmez.
 */
export function canRegenerateReply(message: Pick<ChatMessage, "role" | "memoryReply" | "streaming" | "actions">) {
  return message.role === "assistant" && !message.memoryReply && !message.streaming && !message.actions?.length;
}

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

/**
 * Karşılamanın görev özeti (greeting-tasks.ts `greetingTasksFor`, Bugün ekranıyla aynı tanım). `next` Bugün'deki
 * "Sıradaki" görevidir (şu an süren ya da saati gelmemiş; `live`: şu an sürüyor); saati geçmiş açık görevler `next`
 * olmaz, `missed`te sayılır.
 */
export type GreetingTasks = {
  total: number;
  done: number;
  /** Saati geçmiş açık görev sayısı (Bugün'deki "Kaçırılanlar"). */
  missed?: number;
  next: { title: string; time: string | null; live?: boolean } | null;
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

/**
 * Sıradaki görev yokken saati geçmiş görevler (Bugün'deki "Kaçırılanlar"): suçlamayan, sakin bir cümle ve tona göre
 * küçük bir öneri. Sıradaki görev varken kaçırılanlar anılmaz (Bugün'deki hap onları zaten gösterir).
 */
function missedSentence(missed: number, tone: AiTone) {
  switch (tone) {
    case "friend":
      return `Saati geçen ${missed} görev Kaçırılanlar'da; istersen birlikte yeniden planlayalım.`;
    case "life_coach":
      return `Saati geçen ${missed} görev Kaçırılanlar'da; hangisini yeniden planlayalım?`;
    case "direct_assistant":
      return `Sırada görev yok; Kaçırılanlar: ${missed}.`;
    case "calm_supporter":
    default:
      return `Saati geçen ${missed} görev Kaçırılanlar'da; acele yok, birlikte bakabiliriz.`;
  }
}

/** Sıradaki görev cümlesi: saati gelmemişse "Sırada / Sıradaki", şu an sürüyorsa "Şu an / Şimdi". */
function nextSentence(next: NonNullable<GreetingTasks["next"]>, tone: AiTone) {
  const title = cleanTitle(next.title);
  const time = next.time;
  const at = time ? `, ${time}` : "";
  switch (tone) {
    case "friend":
      return next.live ? `Şu an ${title} zamanı.` : `Sırada ${title} var${time ? `, saat ${time}` : ""}.`;
    case "life_coach":
      return `Günün ana hedefi: ${title}${at}.`;
    case "direct_assistant":
    case "calm_supporter":
    default:
      return next.live ? `Şimdi: ${title}.` : `Sıradaki: ${title}${at}.`;
  }
}

/** Açık görevli gün (P2 toneText.greet): sayı ve sıradaki görev tona göre farklı kurulur. */
function openTaskFacts(tasks: GreetingTasks, tone: AiTone) {
  // Sayıya Türkçe ek üretmemek için "tanesi/tanesini" kalıbı (her sayıda doğru).
  const done = tasks.done > 0 ? tasks.done : null;
  const missed = tasks.missed ?? 0;
  const follow = tasks.next ? nextSentence(tasks.next, tone) : missed > 0 ? missedSentence(missed, tone) : null;

  switch (tone) {
    case "friend":
      return joinSentences(`Bugün ${tasks.total} görevin var${done ? `, ${done} tanesini çoktan bitirdin` : ""}.`, follow);
    case "life_coach":
      return joinSentences(`Bugün ${tasks.total} görevin var${done ? `, ${done} tanesi tamam` : ""}.`, follow);
    case "direct_assistant":
      return joinSentences(`Bugün ${tasks.total} görev var${done ? `, ${done} tanesi bitti` : ""}.`, follow);
    case "calm_supporter":
    default:
      return joinSentences(`Bugün ${tasks.total} görevin var${done ? `, ${done} tanesini bitirdin` : ""}.`, follow);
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
