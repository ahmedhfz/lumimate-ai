"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_SSE_CONTENT_TYPE, createSseParser, type ChatThreadPayload } from "@/lib/ai/chat-sse";
import { isExplicitMemoryCommand } from "@/lib/ai/memory-service";
import { getTodayDateKey } from "@/lib/task-data";
import { CHAT_MESSAGE_MAX_LENGTH, threadLabel, toMemoryAction, upsertThreadInOrder } from "./chat-format";
import type {
  ChatFailure,
  ChatMessage,
  ChatPendingPhase,
  ChatThread,
  ChatUsageSummary,
  GreetingKind,
} from "./types";

// Lumi sohbetinin durumu ve API çağrıları:
// GET /api/ai/chat?date&threadId (geçmiş + sohbet listesi), POST /api/ai/chat (mesaj; cevap SSE akışıyla gelir),
// PATCH/DELETE /api/ai/chat/threads (yeniden adlandır, sil), GET /api/ai/usage (günlük AI hakkı).
//
// Sohbet ilk mesajda açılır: "Yeni sohbet" yalnız istemcide boş bir sohbet başlatır, sunucu sohbeti ilk mesajla oluşturur.
// Sunucu cevabı istemci ayrılsa da tamamlayıp kaydeder; sayfaya dönülünce son mesaj cevapsızsa ve yeniyse geçmiş kısa
// aralıkla yeniden okunur ("Lumi hâlâ yanıtlıyor").

type ChatMemoryActionResponse = {
  routeType?: string;
  status?: string;
  content?: string | null;
};

type HistoryMessageResponse = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt?: string;
  memoryAction?: ChatMemoryActionResponse | null;
  memoryReply?: boolean;
};

type ChatHistoryResponse = {
  threadId?: string | null;
  selectedDate?: string;
  threads?: ChatThread[];
  messages?: HistoryMessageResponse[];
  /** Cevapsız son mesajın cevabı başarısız oldu (sunucu logu): beklemeye gerek yok. */
  replyFailure?: { retryable?: boolean };
  error?: string;
};

type ChatJsonResponse = {
  /** "reply_in_progress": önceki mesajın cevabı sunucuda hâlâ üretiliyor (409); istek işlenmedi, hak harcanmadı. */
  code?: string;
  reply?: string;
  threadId?: string;
  thread?: ChatThread;
  messageId?: string | null;
  memoryReply?: boolean;
  memoryAction?: ChatMemoryActionResponse;
  usage?: ChatUsageSummary;
  error?: string;
};

type ChatMode = "send" | "retry" | "regenerate";

const SESSION_EXPIRED_MESSAGE = "Oturumun sona ermiş. Sayfayı yenileyip yeniden giriş yap.";
const HISTORY_FAILED_MESSAGE = "Sohbet geçmişi yüklenemedi.";
const SEND_FAILED_MESSAGE = "Gönderilemedi. Bağlantını kontrol edip tekrar dene.";
const REPLY_FAILED_MESSAGE = "Yanıt alınamadı.";
const STOPPED_MESSAGE = "Durduruldu.";

/**
 * Sayfaya dönüldüğünde cevapsız son mesaj bu kadar yeniyse cevap hâlâ üretiliyor olabilir. Sağlayıcı isteği 60 sn zaman
 * aşımı ve bir yeniden denemeyle sürebilir; pay bunun üstündedir.
 */
const REMOTE_PENDING_WINDOW_MS = 150_000;
/** Gönderimden hemen sonraki dokunuş "Durdur"u tetiklemesin (çift dokunuşta aynı yerdeki düğme Durdur'a dönüşür). */
const STOP_GUARD_MS = 600;
const REMOTE_POLL_MS = 2_500;
/** Akan metin en çok bu aralıkla çizilir (her parça için ayrı render olmasın). */
const STREAM_FLUSH_MS = 40;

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

/** Kullanıcıya gösterilecek metin: sunucu cevabıysa onun metni, tarayıcı istisnalarında ("Failed to fetch") yedek metin. */
function errorText(error: unknown, fallback: string) {
  return error instanceof ChatRequestError && error.message ? error.message : fallback;
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

function toChatMessages(history: HistoryMessageResponse[]): ChatMessage[] {
  return history
    .filter((message) => message.role === "user" || message.role === "assistant")
    .map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      createdAt: message.createdAt,
      memoryAction: toMemoryAction(message.memoryAction ?? undefined),
      memoryReply: message.memoryReply === true || undefined,
    }));
}

function toThread(thread: ChatThreadPayload | ChatThread): ChatThread {
  return { id: thread.id, title: thread.title, threadDate: thread.threadDate, createdAt: thread.createdAt, updatedAt: thread.updatedAt };
}

/** Son kullanıcı mesajına not yazar (ya da notu kaldırır). */
function withLastUserFailure(items: ChatMessage[], failure: ChatFailure | undefined) {
  const index = items.findLastIndex((message) => message.role === "user");
  if (index === -1) return items;
  return items.map((message, position) => (position === index ? { ...message, failure } : message));
}

type UseAssistantChatOptions = {
  /** Sohbetten bellek kaydı eklenince/silinince (ör. "Senden öğrenilenler" listesini tazelemek için). */
  onMemoryChanged?: () => void;
  /** Ekran okuyucu duyurusu (cevap geldi, Lumi düşünüyor, hata). */
  announce?: (text: string) => void;
};

type HistoryRequest = {
  date: string;
  threadId?: string | null;
  /** Okuma başarısızsa gösterilecek not (ör. açılamayan sohbetin adı); yoksa genel not. */
  failMessage?: string;
};

type RunChatInput = {
  mode: ChatMode;
  text: string;
  /** Cevabın ait olduğu kullanıcı balonu (hata notu buna yazılır). */
  userMessageId: string;
  /** "Yeniden yanıtla": yerine yenisi gelen eski cevap; hata ya da erken durdurmada geri konur. */
  replaced?: ChatMessage;
};

type RemoteWait = {
  threadId: string;
  deadline: number;
  /** "Yeniden yanıtla" kesildiyse eski cevabın id'si: geçmişte hâlâ o varsa yeni cevap henüz gelmemiştir. */
  staleAssistantId: string | null;
  timer: number;
  controller: AbortController | null;
};

export type ThreadActionResult = { ok: true } | { ok: false; error: string };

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
  // Cevap bekleniyor: düşünüyor / akıyor / başka yerde üretiliyor.
  const [pending, setPending] = useState<{ phase: ChatPendingPhase; startedAt: number } | null>(null);
  const [usage, setUsage] = useState<ChatUsageSummary | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const historyAbortRef = useRef<AbortController | null>(null);
  const threadsAbortRef = useRef<AbortController | null>(null);
  const sendAbortRef = useRef<AbortController | null>(null);
  // Kullanıcı "Durdur"a bastı (unmount ya da sayfa değişiminden ayrılır).
  const stopRequestedRef = useRef(false);
  const remoteRef = useRef<RemoteWait | null>(null);
  // "Tekrar dene" son DENENEN okumayı tekrarlar (başarısız sohbet geçişinde hedef sohbet, ilk yüklemede bugün).
  const lastRequestRef = useRef<HistoryRequest>({ date: todayKey });
  // Sohbet listesi sunucudan en az bir kez tam okundu mu (okunmadıysa yeni sohbet/mesaj sonrası tamamlanır).
  const threadsCompleteRef = useRef(false);
  const callbacksRef = useRef({ onMemoryChanged, announce });
  const streamRef = useRef<{ id: string; text: string; timer: number } | null>(null);
  const sendStartedAtRef = useRef(0);
  // Yerelde yeniden adlandırılan sohbetler (zaman): o andan önce başlamış bir isteğin cevabındaki eski ad yeni adı ezmesin.
  const renamedAtRef = useRef(new Map<string, number>());

  useEffect(() => {
    callbacksRef.current = { onMemoryChanged, announce };
  }, [onMemoryChanged, announce]);

  const announceText = useCallback((text: string) => callbacksRef.current.announce?.(text), []);

  // ---------------------------------------------------------------------------------------------------------------
  // Akan metin: parçalar tamponlanır, STREAM_FLUSH_MS aralıkla tek render'da yazılır. İlk parça balonu oluşturur.

  const flushStream = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return;
    window.clearTimeout(stream.timer);
    stream.timer = 0;
    const { id, text } = stream;
    setMessages((items) =>
      items.some((message) => message.id === id)
        ? items.map((message) => (message.id === id ? { ...message, content: text } : message))
        : [...items, { id, role: "assistant", content: text, streaming: true }],
    );
  }, []);

  const pushStreamText = useCallback(
    (id: string, text: string) => {
      const stream = streamRef.current;
      if (!stream || stream.id !== id) {
        streamRef.current = { id, text, timer: 0 };
        flushStream();
        setPending((current) => (current ? { ...current, phase: "streaming" } : current));
        return;
      }
      stream.text = text;
      if (!stream.timer) stream.timer = window.setTimeout(flushStream, STREAM_FLUSH_MS);
    },
    [flushStream],
  );

  const endStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) window.clearTimeout(stream.timer);
    streamRef.current = null;
  }, []);

  // ---------------------------------------------------------------------------------------------------------------
  // Başka yerde üretilen cevabı bekleme (sayfaya dönüş, kopan akış): geçmiş kısa aralıkla okunur.

  const stopRemoteWait = useCallback(() => {
    const remote = remoteRef.current;
    if (!remote) return;
    window.clearTimeout(remote.timer);
    remote.controller?.abort();
    remoteRef.current = null;
  }, []);

  const startRemoteWait = useCallback(
    ({ threadId, date, deadline, staleAssistantId = null }: { threadId: string; date: string; deadline: number; staleAssistantId?: string | null }) => {
      stopRemoteWait();
      const state: RemoteWait = { threadId, deadline, staleAssistantId, timer: 0, controller: null };
      remoteRef.current = state;
      setPending({ phase: "remote", startedAt: Date.now() });
      announceText("Lumi hâlâ yanıtlıyor");

      const giveUp = () => {
        remoteRef.current = null;
        setPending(null);
        setMessages((items) =>
          withLastUserFailure(items, {
            kind: "reply",
            message: REPLY_FAILED_MESSAGE,
            retryable: true,
            mode: staleAssistantId ? "regenerate" : "retry",
          }),
        );
        announceText(REPLY_FAILED_MESSAGE);
      };

      const poll = async () => {
        if (remoteRef.current !== state) return;
        const controller = new AbortController();
        state.controller = controller;

        try {
          const params = new URLSearchParams({ date, threadId });
          const response = await fetch(`/api/ai/chat?${params.toString()}`, { signal: controller.signal });
          const data = (await response.json().catch(() => ({}))) as ChatHistoryResponse;
          if (remoteRef.current !== state) return;

          if (response.ok) {
            const history = toChatMessages(data.messages ?? []);
            const last = history.at(-1);
            if (last?.role === "assistant" && last.id !== staleAssistantId) {
              remoteRef.current = null;
              setMessages(history);
              if (data.threads) {
                setThreads(data.threads);
                threadsCompleteRef.current = true;
              }
              setPending(null);
              announceText(`Lumi: ${last.content}`);
              if (last.memoryAction) callbacksRef.current.onMemoryChanged?.();
              return;
            }
          }
        } catch (pollError) {
          if (isAbortError(pollError)) return;
          // Ağ hatası: bir sonraki turda yeniden denenir.
        }

        if (remoteRef.current !== state) return;
        if (Date.now() >= state.deadline) {
          giveUp();
          return;
        }
        state.timer = window.setTimeout(poll, REMOTE_POLL_MS);
      };

      state.timer = window.setTimeout(poll, REMOTE_POLL_MS);
    },
    [announceText, stopRemoteWait],
  );

  // ---------------------------------------------------------------------------------------------------------------
  // Geçmiş

  const loadChatHistory = useCallback(
    async (request: HistoryRequest) => {
      const { date, threadId, failMessage } = request;
      // Üst üste seçimlerde yalnız son istek sonucu yazar; sessiz liste tamamlaması da bunun gerisinde kalır.
      historyAbortRef.current?.abort();
      threadsAbortRef.current?.abort();
      stopRemoteWait();
      const controller = new AbortController();
      historyAbortRef.current = controller;
      lastRequestRef.current = request;

      setHistoryLoading(true);
      setError("");
      setPending((current) => (current?.phase === "remote" ? null : current));

      try {
        const params = new URLSearchParams({ date });
        if (threadId) params.set("threadId", threadId);

        const response = await fetch(`/api/ai/chat?${params.toString()}`, { signal: controller.signal });
        const data = (await response.json().catch(() => ({}))) as ChatHistoryResponse;

        if (!response.ok) {
          throw responseError(response.status, data.error, HISTORY_FAILED_MESSAGE);
        }

        const history = toChatMessages(data.messages ?? []);
        const loadedThreadId = data.threadId ?? null;
        const loadedDate = data.selectedDate ?? date;
        const last = history.at(-1);
        const lastAge = last?.createdAt ? Date.now() - Date.parse(last.createdAt) : Number.NaN;
        // Cevapsız son mesaj: cevabı başarısız olduysa ya da eskiyse "Yanıt alınamadı · Tekrar dene"; yeniyse cevap hâlâ
        // üretiliyor olabilir (bekle).
        const replyFailed = data.replyFailure !== undefined;
        const waitForReply =
          last?.role === "user" &&
          !replyFailed &&
          loadedThreadId !== null &&
          Number.isFinite(lastAge) &&
          lastAge < REMOTE_PENDING_WINDOW_MS;

        setThreads(data.threads ?? []);
        threadsCompleteRef.current = true;
        setSelectedDate(loadedDate);
        setActiveThreadId(loadedThreadId);
        setMessages(
          last?.role === "user" && !waitForReply
            ? withLastUserFailure(history, {
                kind: "reply",
                message: REPLY_FAILED_MESSAGE,
                retryable: data.replyFailure?.retryable !== false,
                mode: "retry",
              })
            : history,
        );
        setGreeting(history.length ? null : "greet");
        setHistoryLoaded(true);
        setHistoryFailed(false);

        if (waitForReply && last?.createdAt && loadedThreadId) {
          startRemoteWait({
            threadId: loadedThreadId,
            date: loadedDate,
            deadline: Date.parse(last.createdAt) + REMOTE_PENDING_WINDOW_MS,
          });
        }
      } catch (historyError) {
        if (isAbortError(historyError)) return;

        console.error("[assistant/chat] history load failed", historyError);
        // Geçmiş hatasında sunucunun teknik metni yerine sabit not ("Tekrar dene" ile); oturum düştüyse o söylenir.
        const message =
          historyError instanceof ChatRequestError && historyError.status === 401
            ? SESSION_EXPIRED_MESSAGE
            : (failMessage ?? HISTORY_FAILED_MESSAGE);
        setHistoryFailed(true);
        setError(message);
        announceText(message);
      } finally {
        if (historyAbortRef.current === controller) {
          historyAbortRef.current = null;
          setHistoryLoading(false);
        }
      }
    },
    [announceText, startRemoteWait, stopRemoteWait],
  );

  /**
   * İlk okuma başarısız olduysa sohbet listesi eksiktir (yalnız yeni açılan sohbet). Mesaj başarılı olunca liste arka
   * planda sessizce tamamlanır; mesajlara, seçime ve hata notuna dokunulmaz.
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
      // Sessiz: liste en azından aktif sohbeti içerir; sonraki mesajda yeniden denenir.
    } finally {
      if (threadsAbortRef.current === controller) threadsAbortRef.current = null;
    }
  }, []);

  const refreshUsage = useCallback(async () => {
    try {
      const response = await fetch("/api/ai/usage", { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as { usage?: ChatUsageSummary };
      // Okunamazsa gösterge gizli kalır (tahmin yazılmaz); sohbet cevabındaki `usage` onu yine günceller.
      if (response.ok && data.usage) setUsage(data.usage);
    } catch {
      // Sessiz.
    }
  }, []);

  useEffect(() => {
    void loadChatHistory({ date: todayKey });
    void refreshUsage();
    return () => {
      historyAbortRef.current?.abort();
      threadsAbortRef.current?.abort();
      // Sayfadan çıkılınca istek bırakılır; sunucu cevabı yine tamamlayıp kaydeder, dönüşte geçmişten okunur.
      stopRequestedRef.current = false;
      sendAbortRef.current?.abort();
      stopRemoteWait();
      endStream();
    };
  }, [endStream, loadChatHistory, refreshUsage, stopRemoteWait, todayKey]);

  // Hak bittiyse sıfırlanma anında yeniden okunur (gece yarısı sayfa açık kaldıysa).
  useEffect(() => {
    if (!usage || usage.remaining > 0) return;
    const wait = Date.parse(usage.resetsAt) - Date.now() + 2_000;
    if (!Number.isFinite(wait) || wait <= 0 || wait > 86_400_000) return;
    const timer = window.setTimeout(() => void refreshUsage(), wait);
    return () => window.clearTimeout(timer);
  }, [refreshUsage, usage]);

  const retryHistory = useCallback(() => {
    void loadChatHistory(lastRequestRef.current);
  }, [loadChatHistory]);


  // Kendi isteği sürerken (düşünüyor / akıyor) sohbet değiştirilmez; başka yerde üretilen cevabı beklemek engellemez.
  const sending = pending !== null && pending.phase !== "remote";

  const selectThread = useCallback(
    (thread: ChatThread) => {
      if (sending) return;
      void loadChatHistory({
        date: thread.threadDate,
        threadId: thread.id,
        failMessage: `“${threadLabel(thread)}” açılamadı.`,
      });
    },
    [loadChatHistory, sending],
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

  /**
   * Sunucunun döndürdüğü sohbet listeye yazılır ve etkin olur. `requestedAt`: cevabın ait olduğu isteğin başladığı an; o
   * andan sonra yerelde yeniden adlandırılan sohbetin adı korunur (cevap, istek başındaki adı taşır).
   */
  const applyServerThread = useCallback(
    (thread: ChatThreadPayload | ChatThread | undefined, threadId: string | undefined, requestedAt?: number) => {
      if (thread) {
        const next = toThread(thread);
        const renamedAt = renamedAtRef.current.get(next.id);
        const keepTitle = requestedAt !== undefined && renamedAt !== undefined && renamedAt >= requestedAt;
        setThreads((items) => upsertThreadInOrder(items, next, { keepTitle }));
        setActiveThreadId(next.id);
        setSelectedDate(next.threadDate);
        markThreadKnown(next);
      } else if (threadId) {
        setActiveThreadId(threadId);
      }
    },
    [markThreadKnown],
  );

  /** "Yeni sohbet": yalnız istemcide boş sohbet; sunucu sohbeti ilk mesajla oluşturur (boş kayıt açılmaz). */
  const startNewChat = useCallback(() => {
    if (sending) return false;
    historyAbortRef.current?.abort();
    threadsAbortRef.current?.abort();
    stopRemoteWait();
    setPending(null);
    setActiveThreadId(null);
    setSelectedDate(todayKey);
    setMessages([]);
    setGreeting("fresh");
    setDraft("");
    setError("");
    setHistoryLoading(false);
    setHistoryLoaded(true);
    setHistoryFailed(false);
    return true;
  }, [sending, stopRemoteWait, todayKey]);

  // ---------------------------------------------------------------------------------------------------------------
  // Gönderim

  const runChat = useCallback(
    async ({ mode, text, userMessageId, replaced }: RunChatInput) => {
      const controller = new AbortController();
      sendAbortRef.current?.abort();
      sendAbortRef.current = controller;
      stopRequestedRef.current = false;
      threadsAbortRef.current?.abort();
      stopRemoteWait();
      setError("");
      const requestedAt = Date.now();
      sendStartedAtRef.current = requestedAt;
      setPending({ phase: "waiting", startedAt: requestedAt });
      announceText("Lumi düşünüyor");

      const assistantId = `assistant-${Date.now()}`;
      const requestThreadId = activeThreadId;
      const requestDate = selectedDate;
      // Sunucu isteği kabul etti (kullanıcı mesajı kayıtlı, hak tüketildi).
      let accepted = false;
      let streamedText = "";
      let serverThreadId = requestThreadId;

      const fail = (failure: ChatFailure) => {
        endStream();
        setMessages((items) => {
          const withoutDraft = items.filter((message) => message.id !== assistantId);
          if (replaced) {
            // "Yeniden yanıtla": eski cevap geri konur; hata sohbetin sonunda genel not olarak görünür.
            return [...withoutDraft, replaced];
          }
          // Not kullanıcı balonuna yazılır ("Tekrar dene" aynı kipte yeniden dener).
          return withoutDraft.map((message) =>
            message.id === userMessageId ? { ...message, failure: mode === "regenerate" ? { ...failure, mode } : failure } : message,
          );
        });
        if (replaced) setError(failure.message);
        announceText(failure.message);
      };

      try {
        const response = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: CHAT_SSE_CONTENT_TYPE },
          body: JSON.stringify({ message: text, threadId: requestThreadId, date: requestDate, mode }),
          signal: controller.signal,
        });
        const contentType = response.headers.get("content-type") ?? "";

        if (!contentType.includes(CHAT_SSE_CONTENT_TYPE) || !response.body) {
          // Akış açılmadan dönen cevaplar JSON'dur: hatalar (401/400/404/409/429/500/502) ve bellek komutları.
          const data = (await response.json().catch(() => ({}))) as ChatJsonResponse;
          if (data.usage) setUsage(data.usage);
          // Hata sohbet açıldıktan sonra olduysa sunucu sohbeti de döner: "Tekrar dene" aynı sohbete gider.
          if (data.thread || data.threadId) {
            serverThreadId = data.thread?.id ?? data.threadId ?? serverThreadId;
            applyServerThread(data.thread, data.threadId, requestedAt);
          }

          if (response.status === 409 && data.code === "reply_in_progress") {
            // Önceki cevap sunucuda hâlâ üretiliyor ("Durdur" ya da sayfadan çıkış sonrası): yeniden göndermek iki cevap
            // ve iki hak demek. İstek işlenmedi; cevap geçmişten beklenir. Yeni mesajın metni yazma alanına geri döner.
            endStream();
            setMessages((items) => {
              const withoutDraft = items.filter((message) => message.id !== assistantId);
              if (mode === "send") return withoutDraft.filter((message) => message.id !== userMessageId);
              return replaced ? [...withoutDraft, replaced] : withoutDraft;
            });
            if (mode === "send") setDraft((current) => (current.trim() ? current : text));
            announceText(data.error ?? "Lumi hâlâ önceki mesajı yanıtlıyor");
            if (serverThreadId) {
              startRemoteWait({
                threadId: serverThreadId,
                date: requestDate,
                deadline: Date.now() + REMOTE_PENDING_WINDOW_MS,
                // Durdurulan kısmi cevap yerel balondur (kaydı yok); kayıtlı eski cevap varsa yenisi ondan ayırt edilir.
                staleAssistantId: replaced && !replaced.stopped ? (replaced.serverId ?? replaced.id) : null,
              });
            } else {
              setPending(null);
            }
            return;
          }

          if (!response.ok || !data.reply) {
            throw responseError(response.status, data.error, REPLY_FAILED_MESSAGE);
          }

          accepted = true;
          const memoryAction = toMemoryAction(data.memoryAction);
          const reply = data.reply;
          setMessages((items) => [
            ...items,
            {
              id: assistantId,
              serverId: data.messageId ?? undefined,
              role: "assistant",
              content: reply,
              memoryAction,
              memoryReply: data.memoryReply || undefined,
            },
          ]);
          setPending(null);
          announceText(`Lumi: ${reply}`);
          if (memoryAction) callbacksRef.current.onMemoryChanged?.();
          return;
        }

        // Olay geri çağrısında atanır (`as`: tip daraltması başlangıç değerinde kalmasın).
        let finished = false as boolean;
        let streamFailure = null as { error: string; status: number } | null;
        const parser = createSseParser((event) => {
          switch (event.event) {
            case "start":
              accepted = true;
              serverThreadId = event.data.threadId;
              applyServerThread(event.data.thread, event.data.threadId, requestedAt);
              if (event.data.usage) setUsage(event.data.usage);
              break;
            case "delta":
              streamedText += event.data.text;
              pushStreamText(assistantId, streamedText);
              break;
            case "done": {
              finished = true;
              endStream();
              const reply = event.data.reply;
              // Balonun anahtarı (id) akış boyunca aynı kalır; kaydın id'si ayrıca tutulur.
              const serverId = event.data.messageId ?? undefined;
              applyServerThread(event.data.thread, event.data.threadId, requestedAt);
              if (event.data.usage) setUsage(event.data.usage);
              setMessages((items) =>
                items.some((message) => message.id === assistantId)
                  ? items.map((message) =>
                      message.id === assistantId ? { ...message, content: reply, streaming: false, serverId } : message,
                    )
                  : [...items, { id: assistantId, serverId, role: "assistant", content: reply }],
              );
              setPending(null);
              announceText(`Lumi: ${reply}`);
              break;
            }
            case "error":
              streamFailure = event.data;
              break;
          }
        });

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          parser.push(decoder.decode(value, { stream: true }));
        }
        parser.push(decoder.decode());
        parser.flush();

        if (streamFailure) {
          throw new ChatRequestError(streamFailure.error, streamFailure.status);
        }
        if (!finished) {
          // Bağlantı cevap bitmeden kapandı; sunucu cevabı yine tamamlayıp kaydeder.
          throw new TypeError("stream interrupted");
        }
      } catch (sendError) {
        if (isAbortError(sendError)) {
          // Sayfa değişti (unmount): sessizce bırakılır, dönüşte geçmişten okunur.
          if (!stopRequestedRef.current) return;
          endStream();
          setPending(null);
          if (streamedText.trim()) {
            setMessages((items) =>
              items.map((message) =>
                message.id === assistantId ? { ...message, content: streamedText, streaming: false, stopped: true } : message,
              ),
            );
          } else {
            setMessages((items) => {
              const withoutDraft = items.filter((message) => message.id !== assistantId);
              if (replaced) return [...withoutDraft, replaced];
              return withoutDraft.map((message) =>
                message.id === userMessageId
                  ? {
                      ...message,
                      // Sunucu cevabı yine de tamamlayıp kaydedebilir. "Tekrar dene" retry kipindedir: cevap kaydedildiyse
                      // sunucu onu hak harcamadan döner, mesaj kayıtlı ve cevapsızsa yeniden yazmadan cevap üretir.
                      failure: {
                        kind: "stopped",
                        message: STOPPED_MESSAGE,
                        retryable: true,
                        mode: mode === "regenerate" ? "regenerate" : "retry",
                      },
                    }
                  : message,
              );
            });
          }
          announceText("Yanıt durduruldu");
          return;
        }

        if (sendError instanceof ChatRequestError) {
          setPending(null);
          const { status } = sendError;
          const message = errorText(sendError, REPLY_FAILED_MESSAGE);
          // 400 (geçersiz), 401 (oturum), 404 (silinmiş sohbet), 409, 422 (red) ve 429 (limit) tekrar denemeyle düzelmez.
          const retryable = ![400, 401, 404, 409, 422, 429].includes(status);
          fail({ kind: accepted ? "reply" : "send", message, retryable, mode: "retry" });
          return;
        }

        if (accepted && serverThreadId) {
          // Akış koptu ama istek kabul edilmişti: cevap sunucuda tamamlanıp kaydedilir, geçmiş kısa aralıkla okunur.
          endStream();
          setMessages((items) => items.filter((message) => message.id !== assistantId));
          startRemoteWait({
            threadId: serverThreadId,
            date: requestDate,
            deadline: Date.now() + REMOTE_PENDING_WINDOW_MS,
            staleAssistantId: mode === "regenerate" && replaced ? (replaced.serverId ?? replaced.id) : null,
          });
          return;
        }

        setPending(null);
        fail({ kind: "send", message: SEND_FAILED_MESSAGE, retryable: true, mode: "retry" });
      } finally {
        if (sendAbortRef.current === controller) sendAbortRef.current = null;
      }
    },
    [activeThreadId, announceText, applyServerThread, endStream, pushStreamText, selectedDate, startRemoteWait, stopRemoteWait],
  );

  const limitReached = usage !== null && usage.remaining <= 0;

  /** Gönderilebilir mi: hak bittiyse yalnız açık bellek komutları (kota tüketmez) gider. */
  const canSendText = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return false;
      return !limitReached || isExplicitMemoryCommand(clean);
    },
    [limitReached],
  );

  const sendMessage = useCallback(
    async (text?: string) => {
      // Sunucu fazlasını sessizce keser; balonda da kaydedilecek metin görünsün.
      const cleanText = (text ?? draft).trim().slice(0, CHAT_MESSAGE_MAX_LENGTH);
      if (!cleanText || pending || historyLoading || !canSendText(cleanText)) return;

      const userMessageId = `user-${Date.now()}`;
      if (text === undefined) setDraft("");
      // Önceki başarısız mesajların "Tekrar dene"si kalkar (cevap sırası bozulmasın); not metni kalır.
      setMessages((items) => [
        ...items.map((message) =>
          message.failure?.retryable ? { ...message, failure: { ...message.failure, retryable: false } } : message,
        ),
        { id: userMessageId, role: "user", content: cleanText },
      ]);
      await runChat({ mode: "send", text: cleanText, userMessageId });
    },
    [canSendText, draft, historyLoading, pending, runChat],
  );

  /** Başarısız/cevapsız son kullanıcı mesajı: aynı metin tek dokunuşla yeniden gider. */
  const retryMessage = useCallback(
    async (messageId: string) => {
      if (pending || historyLoading) return;
      const message = messages.find((item) => item.id === messageId);
      if (!message || message.role !== "user" || !message.failure?.retryable || messages.at(-1)?.id !== messageId) return;
      if (!canSendText(message.content)) return;

      const mode = message.failure.mode;
      setMessages((items) => items.map((item) => (item.id === messageId ? { ...item, failure: undefined } : item)));
      await runChat({ mode, text: message.content, userMessageId: messageId });
    },
    [canSendText, historyLoading, messages, pending, runChat],
  );

  /** "Yeniden yanıtla": son cevabın yerine yenisi (bir AI hakkı kullanır). */
  const regenerateReply = useCallback(async () => {
    if (pending || historyLoading || limitReached || !activeThreadId) return;
    const last = messages.at(-1);
    const previousUser = messages.findLast((message) => message.role === "user");
    if (!last || last.role !== "assistant" || last.memoryReply || last.streaming || !previousUser) return;

    setMessages((items) => items.filter((message) => message.id !== last.id));
    await runChat({ mode: "regenerate", text: previousUser.content, userMessageId: previousUser.id, replaced: last });
  }, [activeThreadId, historyLoading, limitReached, messages, pending, runChat]);

  /** "Durdur": akış kesilir (gelen kısmi metin "Durduruldu" notuyla kalır); başka yerde üretilen cevabı beklemek bırakılır. */
  const stopReply = useCallback(() => {
    if (sendAbortRef.current) {
      if (Date.now() - sendStartedAtRef.current < STOP_GUARD_MS) return;
      stopRequestedRef.current = true;
      sendAbortRef.current.abort();
      return;
    }
    if (remoteRef.current) {
      const regenerating = remoteRef.current.staleAssistantId !== null;
      stopRemoteWait();
      setPending(null);
      // Mesaj kayıtlı; sunucu cevabı bu arada kaydetmiş olabilir. retry kipinde sunucu kayıtlı cevabı hak harcamadan döner.
      setMessages((items) =>
        withLastUserFailure(items, {
          kind: "stopped",
          message: STOPPED_MESSAGE,
          retryable: true,
          mode: regenerating ? "regenerate" : "retry",
        }),
      );
      announceText("Beklemeyi bıraktın");
    }
  }, [announceText, stopRemoteWait]);

  // ---------------------------------------------------------------------------------------------------------------
  // Sohbet listesi yönetimi

  const renameThread = useCallback(
    async (thread: ChatThread, title: string): Promise<ThreadActionResult> => {
      const clean = title.replace(/\s+/g, " ").trim();
      if (!clean) return { ok: false, error: "Sohbet adı boş olamaz." };
      if (clean === threadLabel(thread)) return { ok: true };

      const previous = thread;
      renamedAtRef.current.set(thread.id, Date.now());
      setThreads((items) => items.map((item) => (item.id === thread.id ? { ...item, title: clean } : item)));

      try {
        const response = await fetch("/api/ai/chat/threads", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ threadId: thread.id, title: clean }),
        });
        const data = (await response.json().catch(() => ({}))) as { thread?: ChatThread; error?: string };
        if (!response.ok || !data.thread) throw responseError(response.status, data.error, "Sohbet adı değiştirilemedi.");
        const saved = data.thread;
        setThreads((items) => items.map((item) => (item.id === saved.id ? { ...item, title: saved.title } : item)));
        announceText("Sohbet adı değişti");
        return { ok: true };
      } catch (renameError) {
        setThreads((items) => items.map((item) => (item.id === previous.id ? { ...item, title: previous.title } : item)));
        const message = errorText(renameError, "Sohbet adı değiştirilemedi. Bağlantını kontrol edip tekrar dene.");
        announceText(message);
        return { ok: false, error: message };
      }
    },
    [announceText],
  );

  const deleteThread = useCallback(
    async (thread: ChatThread): Promise<ThreadActionResult> => {
      if (sending && thread.id === activeThreadId) return { ok: false, error: "Lumi yanıtlarken bu sohbet silinemez." };

      try {
        const response = await fetch(`/api/ai/chat/threads?${new URLSearchParams({ threadId: thread.id }).toString()}`, {
          method: "DELETE",
        });
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        // 404: zaten silinmiş (başka sekme); listeden kaldırılır.
        if (!response.ok && response.status !== 404) throw responseError(response.status, data.error, "Sohbet silinemedi.");
      } catch (deleteError) {
        const message = errorText(deleteError, "Sohbet silinemedi. Bağlantını kontrol edip tekrar dene.");
        announceText(message);
        return { ok: false, error: message };
      }

      setThreads((items) => items.filter((item) => item.id !== thread.id));
      if (thread.id === activeThreadId) startNewChat();
      announceText("Sohbet silindi");
      return { ok: true };
    },
    [activeThreadId, announceText, sending, startNewChat],
  );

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
    pending,
    sending,
    usage,
    limitReached,
    canSendText,
    error,
    draft,
    setDraft,
    selectThread,
    retryHistory,
    startNewChat,
    sendMessage,
    retryMessage,
    regenerateReply,
    stopReply,
    renameThread,
    deleteThread,
  };
}
