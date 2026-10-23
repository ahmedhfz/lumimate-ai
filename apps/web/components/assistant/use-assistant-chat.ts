"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getTodayDateKey } from "@/lib/task-data";
import { CHAT_MESSAGE_MAX_LENGTH, threadLabel, toMemoryAction, upsertThreadInOrder } from "./chat-format";
import type { ChatMessage, ChatThread, GreetingKind } from "./types";

// Lumi sohbetinin durumu ve API çağrıları (eski Bugün sayfasındaki sohbet mantığı buraya taşındı; davranış aynı):
// GET /api/ai/chat?date&threadId (geçmiş + thread listesi), POST /api/ai/chat (mesaj), POST /api/ai/chat/threads (yeni).

type ChatMemoryActionResponse = {
  routeType?: string;
  status?: string;
  content?: string | null;
};

type ChatHistoryResponse = {
  threadId?: string | null;
  selectedDate?: string;
  threads?: ChatThread[];
  messages?: {
    id: string;
    role: "user" | "assistant";
    content: string;
    createdAt: string;
    memoryAction?: ChatMemoryActionResponse;
  }[];
  error?: string;
};

type ChatPostResponse = {
  reply?: string;
  threadId?: string;
  thread?: ChatThread;
  error?: string;
  memoryAction?: ChatMemoryActionResponse;
};

type ChatThreadCreateResponse = {
  thread?: ChatThread;
  error?: string;
};

const SESSION_EXPIRED_MESSAGE = "Oturumun sona ermiş. Sayfayı yenileyip yeniden giriş yap.";
const HISTORY_FAILED_MESSAGE = "Sohbet geçmişi yüklenemedi.";

/** Sunucunun döndürdüğü hata cevabı (metni kullanıcıya gösterilir: günlük limit, boş mesaj vb.). */
class ChatRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function responseError(status: number, serverMessage: string | undefined, fallback: string) {
  return new ChatRequestError(status === 401 ? SESSION_EXPIRED_MESSAGE : serverMessage || fallback, status);
}

/**
 * Kullanıcıya gösterilecek metin: sunucu cevabıysa onun metni (eski davranış; 429'da limit notu), ağ hatası gibi
 * tarayıcı istisnalarında ("Failed to fetch") Türkçe yedek metin.
 */
function errorText(error: unknown, fallback: string) {
  return error instanceof ChatRequestError && error.message ? error.message : fallback;
}

type UseAssistantChatOptions = {
  /** Sohbetten bellek kaydı eklenince/silinince (ör. "Senden öğrenilenler" listesini tazelemek için). */
  onMemoryChanged?: () => void;
  /** Ekran okuyucu duyurusu (cevap geldi, Lumi yazıyor, hata). */
  announce?: (text: string) => void;
};

type HistoryRequest = {
  date: string;
  threadId?: string | null;
  /** Okuma başarısızsa gösterilecek not (ör. açılamayan sohbetin adı); yoksa genel not. */
  failMessage?: string;
};

export type CreateThreadResult = { created: true } | { created: false; error?: string };

export function useAssistantChat({ onMemoryChanged, announce }: UseAssistantChatOptions = {}) {
  const [todayKey] = useState(getTodayDateKey);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  // Boş sohbetin kaydedilmeyen ilk Lumi mesajı. Kullanıcı yazınca da (yeniden yüklenene kadar) başta kalır.
  const [greeting, setGreeting] = useState<GreetingKind | null>(null);
  // Geçmiş okuması (GET) sürüyor.
  const [historyLoading, setHistoryLoading] = useState(true);
  // Aktif sohbet biliniyor: geçmiş okundu ya da (ilk okuma başarısız olsa bile) yeni sohbet açıldı / mesaj gönderildi.
  const [historyLoaded, setHistoryLoaded] = useState(false);
  // Son geçmiş okuması başarısızsa true ("Tekrar dene" ve listede "yüklenemedi" metni için).
  const [historyFailed, setHistoryFailed] = useState(false);
  // "Yeni sohbet" isteği sürüyor (geçmiş okumasından ayrı tutulur: ilk yükleme göstergesi bununla açılmaz).
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const historyAbortRef = useRef<AbortController | null>(null);
  const threadsAbortRef = useRef<AbortController | null>(null);
  // "Tekrar dene" son DENENEN okumayı tekrarlar (başarısız sohbet geçişinde hedef sohbet, ilk yüklemede bugün).
  const lastRequestRef = useRef<HistoryRequest>({ date: todayKey });
  // Sohbet listesi sunucudan en az bir kez tam okundu mu (okunmadıysa yeni sohbet/mesaj sonrası tamamlanır).
  const threadsCompleteRef = useRef(false);
  const callbacksRef = useRef({ onMemoryChanged, announce });

  useEffect(() => {
    callbacksRef.current = { onMemoryChanged, announce };
  }, [onMemoryChanged, announce]);

  const loadChatHistory = useCallback(async (request: HistoryRequest) => {
    const { date, threadId, failMessage } = request;
    // Üst üste seçimlerde yalnız son istek sonucu yazar; sessiz liste tamamlaması da bunun gerisinde kalır.
    historyAbortRef.current?.abort();
    threadsAbortRef.current?.abort();
    const controller = new AbortController();
    historyAbortRef.current = controller;
    lastRequestRef.current = request;

    setHistoryLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({ date });
      if (threadId) params.set("threadId", threadId);

      const response = await fetch(`/api/ai/chat?${params.toString()}`, { signal: controller.signal });
      const data = (await response.json().catch(() => ({}))) as ChatHistoryResponse;

      if (!response.ok) {
        throw responseError(response.status, data.error, HISTORY_FAILED_MESSAGE);
      }

      const history = (data.messages ?? []).filter((message) => message.role === "user" || message.role === "assistant");

      setThreads(data.threads ?? []);
      threadsCompleteRef.current = true;
      setSelectedDate(data.selectedDate ?? date);
      setActiveThreadId(data.threadId ?? null);
      setMessages(
        history.map((message) => ({
          id: message.id,
          role: message.role,
          content: message.content,
          memoryAction: toMemoryAction(message.memoryAction),
        })),
      );
      setGreeting(history.length ? null : "greet");
      setHistoryLoaded(true);
      setHistoryFailed(false);
    } catch (historyError) {
      if (historyError instanceof DOMException && historyError.name === "AbortError") return;

      console.error("[assistant/chat] history load failed", historyError);
      // Geçmiş hatasında sunucunun teknik metni yerine sabit not ("Tekrar dene" ile); oturum düştüyse o söylenir.
      const message =
        historyError instanceof ChatRequestError && historyError.status === 401
          ? SESSION_EXPIRED_MESSAGE
          : (failMessage ?? HISTORY_FAILED_MESSAGE);
      setHistoryFailed(true);
      setError(message);
      callbacksRef.current.announce?.(message);
    } finally {
      if (historyAbortRef.current === controller) {
        historyAbortRef.current = null;
        setHistoryLoading(false);
      }
    }
  }, []);

  /**
   * İlk okuma başarısız olduysa sohbet listesi eksiktir (yalnız yeni açılan sohbet). Yeni sohbet ya da mesaj
   * başarılı olunca liste arka planda sessizce tamamlanır; mesajlara, seçime ve hata notuna dokunulmaz.
   */
  const completeThreadList = useCallback(async ({ date, threadId }: { date: string; threadId: string }) => {
    if (threadsCompleteRef.current) return;
    threadsAbortRef.current?.abort();
    const controller = new AbortController();
    threadsAbortRef.current = controller;

    try {
      const params = new URLSearchParams({ date, threadId });
      const response = await fetch(`/api/ai/chat?${params.toString()}`, { signal: controller.signal });
      const data = (await response.json().catch(() => ({}))) as ChatHistoryResponse;
      if (!response.ok || !data.threads || controller.signal.aborted) return;
      setThreads(data.threads);
      threadsCompleteRef.current = true;
    } catch {
      // Sessiz: liste en azından aktif sohbeti içerir; sonraki yeni sohbet/mesajda yeniden denenir.
    } finally {
      if (threadsAbortRef.current === controller) threadsAbortRef.current = null;
    }
  }, []);

  useEffect(() => {
    void loadChatHistory({ date: todayKey });
    return () => {
      historyAbortRef.current?.abort();
      threadsAbortRef.current?.abort();
    };
  }, [loadChatHistory, todayKey]);

  const retryHistory = useCallback(() => {
    void loadChatHistory(lastRequestRef.current);
  }, [loadChatHistory]);

  const upsertThread = useCallback((thread: ChatThread) => {
    setThreads((items) => upsertThreadInOrder(items, thread));
  }, []);

  const selectThread = useCallback(
    (thread: ChatThread) => {
      if (loading) return;
      void loadChatHistory({
        date: thread.threadDate,
        threadId: thread.id,
        failMessage: `“${threadLabel(thread)}” açılamadı.`,
      });
    },
    [loadChatHistory, loading],
  );

  /** Aktif sohbet artık biliniyor (ilk okuma başarısız olmuş olsa bile): başlık, kaydırma ve liste durumu düzelir. */
  const markThreadKnown = useCallback(
    (thread: { threadDate: string; id: string }) => {
      lastRequestRef.current = { date: thread.threadDate, threadId: thread.id };
      setHistoryLoaded(true);
      setHistoryFailed(false);
      void completeThreadList({ date: thread.threadDate, threadId: thread.id });
    },
    [completeThreadList],
  );

  const createThread = useCallback(
    async ({ announceError = true }: { announceError?: boolean } = {}): Promise<CreateThreadResult> => {
      if (loading || historyLoading || creating) return { created: false };

      // Yarım kalmış liste tamamlaması yeni sohbet satırını ezmesin (gerekirse markThreadKnown yeniden başlatır).
      threadsAbortRef.current?.abort();
      setError("");
      setCreating(true);

      try {
        const response = await fetch("/api/ai/chat/threads", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ date: todayKey }),
        });
        const data = (await response.json().catch(() => ({}))) as ChatThreadCreateResponse;

        if (!response.ok || !data.thread) {
          throw responseError(response.status, data.error, "Yeni sohbet açılamadı.");
        }

        upsertThread(data.thread);
        setActiveThreadId(data.thread.id);
        setSelectedDate(data.thread.threadDate);
        setMessages([]);
        setGreeting("fresh");
        setDraft("");
        markThreadKnown(data.thread);
        return { created: true };
      } catch (createError) {
        const message = errorText(createError, "Yeni sohbet açılamadı. Bağlantını kontrol edip tekrar dene.");
        setError(message);
        if (announceError) callbacksRef.current.announce?.(message);
        return { created: false, error: message };
      } finally {
        setCreating(false);
      }
    },
    [creating, historyLoading, loading, markThreadKnown, todayKey, upsertThread],
  );

  const sendMessage = useCallback(
    async (text?: string) => {
      // Sunucu fazlasını sessizce keser; balonda da kaydedilecek metin görünsün.
      const cleanText = (text ?? draft).trim().slice(0, CHAT_MESSAGE_MAX_LENGTH);
      if (!cleanText || loading || historyLoading || creating) return;

      threadsAbortRef.current?.abort();
      setError("");
      if (text === undefined) setDraft("");
      setLoading(true);
      callbacksRef.current.announce?.("Lumi yazıyor");
      setMessages((items) => [...items, { id: `user-${Date.now()}`, role: "user", content: cleanText }]);

      try {
        const response = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: cleanText, threadId: activeThreadId, date: selectedDate }),
        });
        const data = (await response.json().catch(() => ({}))) as ChatPostResponse;

        if (!response.ok || !data.reply) {
          throw responseError(response.status, data.error, "AI cevabı alınamadı.");
        }

        if (data.thread) {
          upsertThread(data.thread);
          setActiveThreadId(data.thread.id);
          setSelectedDate(data.thread.threadDate);
        } else if (data.threadId) {
          setActiveThreadId(data.threadId);
        }
        // İlk okuma başarısızken gönderilen mesaj sunucuda yeni bir sohbet açar; o sohbet artık aktif ve bilinir.
        const threadId = data.thread?.id ?? data.threadId ?? activeThreadId;
        if (threadId) markThreadKnown({ threadDate: data.thread?.threadDate ?? selectedDate, id: threadId });

        const memoryAction = toMemoryAction(data.memoryAction);
        setMessages((items) => [
          ...items,
          { id: `assistant-${Date.now()}`, role: "assistant", content: data.reply ?? "", animate: true, memoryAction },
        ]);
        callbacksRef.current.announce?.(`Lumi: ${data.reply}`);
        if (memoryAction) callbacksRef.current.onMemoryChanged?.();
      } catch (sendError) {
        const message = errorText(sendError, "Mesaj gönderilemedi. Bağlantını kontrol edip tekrar dene.");
        setError(message);
        callbacksRef.current.announce?.(message);
      } finally {
        setLoading(false);
      }
    },
    [activeThreadId, creating, draft, historyLoading, loading, markThreadKnown, selectedDate, upsertThread],
  );

  const finishMessageAnimation = useCallback((messageId: string) => {
    setMessages((items) => items.map((message) => (message.id === messageId ? { ...message, animate: false } : message)));
  }, []);

  const activeThread = threads.find((thread) => thread.id === activeThreadId) ?? null;

  return {
    todayKey,
    messages,
    threads,
    activeThread,
    activeThreadId,
    selectedDate,
    greeting,
    historyLoading,
    historyLoaded,
    historyFailed,
    creating,
    loading,
    error,
    draft,
    setDraft,
    selectThread,
    retryHistory,
    createThread,
    sendMessage,
    finishMessageAnimation,
  };
}
