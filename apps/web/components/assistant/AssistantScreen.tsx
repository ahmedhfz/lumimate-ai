"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useIstanbulNowMinutes } from "@/components/dashboard/today/today-hooks";
import { SolarIcon } from "@/components/icons/solar";
import { firstNameOf, useDayGreeting } from "@/components/layout/LumiIsland";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { useOnboarding } from "@/components/onboarding/OnboardingContext";
import { relativeDayLabel, shortDateLabel } from "@/components/tasks/task-visuals";
import {
  Button,
  Chip,
  IconButton,
  LiquidTube,
  Sheet,
  TextField,
  buttonClassName,
  useLmReducedMotion,
} from "@/components/ui/glass";
import { selectTasksForDate } from "@/lib/features/tasks/selectors";
import { defaultUserPreferences } from "@/lib/onboarding/preferences";
import { useDashboardProfile, useDashboardTasks } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { AssistantOrb } from "./AssistantOrb";
import { AssistantWelcome } from "./AssistantWelcome";
import { ChatComposer, MobileComposerDock } from "./ChatComposer";
import { ChatMessageList, memorySettingsHref } from "./ChatMessages";
import { greetingTasksFor } from "./greeting-tasks";
import { ThreadList } from "./ThreadList";
import styles from "./assistant.module.css";
import {
  buildGreeting,
  buildQuickPrompts,
  composerSendBlock,
  filterThreadsByQuery,
  groupThreadsByDate,
  threadLabel,
  usageDescription,
  usageLabel,
  usageLevel,
  type GreetingTasks,
} from "./chat-format";
import type { ChatThread, ChatUsageSummary } from "./types";
import { useAssistantActions } from "./use-assistant-actions";
import { useAssistantChat } from "./use-assistant-chat";
import { useAssistantContext } from "./use-assistant-context";
import { useIsDesktop } from "./use-is-desktop";

// Asistan ("Gün Arkadaşım"): Lumi ile sohbet. Mobil (<1024) P2: üstte yapışık başlık (sohbet adı, yeni sohbet, geçmiş),
// mesajlar sayfada akar, yazma alanı alt nav'ın üstünde sabit, geçmiş alttan panel. Web (≥1024) P3: "Sohbetler" kartı +
// cam sohbet kartı. Cevap akışla gelir; yazma alanının yanında günlük AI hakkı (küçük cam tüp).
// Boş sohbette imza görsel: cam kürenin içindeki Lumi küresi, karşılama ve hızlı komutlar (AssistantWelcome).

const desktopQuery = "(min-width: 1024px)";
// Mobil yazma alanının tek satırdaki yüksekliği; çok satıra büyüyünce aradaki fark sayfanın alt payına eklenir.
const COMPOSER_BASE_HEIGHT = 56;

type ScrollMode = "jump" | "smooth" | "follow";

/**
 * Günlük AI hakkı: küçük yatay cam tüp (sıvı = kalan hak) ve sakin "Bugün 3/5 kaldı"; az kalınca sıvı ve metin uyarı
 * tonuna döner, bitince tüp yerine sıfırlanma saatiyle uyarı hapı. Tüp süstür; değeri metin söyler.
 */
function UsageNote({ usage, id, className }: { usage: ChatUsageSummary | null; id: string; className?: string }) {
  if (!usage) return null;
  const level = usageLevel(usage);
  const percent = usage.limit > 0 ? (usage.remaining / usage.limit) * 100 : 0;

  return (
    <p
      id={id}
      className={cn(
        "m-0 inline-flex items-center gap-[8px] text-lm-footnote font-medium tabular-nums",
        level === "calm" && "text-[var(--ink2)]",
        level === "low" && "text-[var(--warn-text)]",
        level === "out" && "rounded-full bg-[var(--warn-soft)] px-[12px] py-[6px] text-[var(--warn-text)]",
        className,
      )}
    >
      {level === "out" ? (
        <SolarIcon name="clock-circle" size={15} />
      ) : (
        <LiquidTube
          orientation="horizontal"
          value={percent}
          tone={level === "low" ? "warn" : "pri"}
          className={styles.usageTube}
        />
      )}
      <span aria-hidden="true">{usageLabel(usage)}</span>
      <span className="sr-only">{usageDescription(usage)}</span>
    </p>
  );
}

export function AssistantScreen() {
  const reduceMotion = useLmReducedMotion();
  const isDesktop = useIsDesktop();
  const profile = useDashboardProfile();
  const { todayRangeTasks, todayRangeStatus } = useDashboardTasks();
  const dayGreeting = useDayGreeting();
  const { active: onboardingActive } = useOnboarding();
  const [announcement, setAnnouncement] = useState("");
  const { tone, memories, refreshMemories } = useAssistantContext();
  const chat = useAssistantChat({ onMemoryChanged: refreshMemories, announce: setAnnouncement });
  // Kararlı fonksiyonlar ayrı alınır: memo'lu liste ve mesaj akışı her tuş vuruşunda yeniden çizilmesin.
  const {
    todayKey,
    selectThread,
    startNewChat,
    sendMessage,
    retryHistory,
    retryMessage,
    regenerateReply,
    stopReply,
    renameThread,
    deleteThread,
    setDraft,
    updateAction,
  } = chat;
  // Eylem kartlarının kararları (onayla / vazgeç / geri al); sonuç sohbetteki karta yazılır.
  const {
    ops: actionOps,
    notes: actionNotes,
    run: runAction,
    offline: actionsOffline,
  } = useAssistantActions({
    onAction: updateAction,
    announce: setAnnouncement,
  });
  const actionState = useMemo(
    () => ({ ops: actionOps, notes: actionNotes, run: runAction, offline: actionsOffline }),
    [actionNotes, actionOps, actionsOffline, runAction],
  );
  // Çevrimdışıyken (ya da oturum yenilenmeliyken; useCanWriteOnline) kart düğmeleri, gönderme, "Tekrar dene" ve "Yeniden
  // yanıtla" kapalıdır; uygulamanın diğer yazma düğmeleri gibi yanında "İnternet gerekli" yazar. Yazma alanı açık kalır.
  const canWrite = !actionsOffline;
  const offlineNoteId = useId();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState("");
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});
  const [composerHeight, setComposerHeight] = useState(COMPOSER_BASE_HEIGHT);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const usageId = useId();
  const busy = chat.sending || chat.historyLoading;
  const replying = chat.pending !== null;
  const listStatus = chat.historyLoaded ? "ready" : chat.historyFailed ? "error" : "loading";

  const dayLabel = useCallback(
    (dateKey: string) => relativeDayLabel(dateKey, todayKey) ?? shortDateLabel(dateKey, todayKey),
    [todayKey],
  );
  const groups = useMemo(() => groupThreadsByDate(chat.threads, dayLabel), [chat.threads, dayLabel]);
  const searchedGroups = useMemo(
    () => groupThreadsByDate(filterThreadsByQuery(chat.threads, historyQuery), dayLabel),
    [chat.threads, dayLabel, historyQuery],
  );
  // Geçmiş okunmadan sohbet adı bilinmez: "Yeni sohbet" yazıp sonra değişmesin diye ekran adı gösterilir.
  const chatTitle = chat.historyLoaded ? threadLabel(chat.activeThread) : null;

  // Karşılamadaki görev özeti: yalnız bugünün listesi hazırken (aksi halde özetsiz karşılama). "Sırada" Bugün'deki
  // "Sıradaki" kartıyla aynı görevdir; saati geçmiş görev sırada söylenmez (greeting-tasks.ts).
  const nowMinutes = useIstanbulNowMinutes();
  const greetingTasks = useMemo<GreetingTasks | null>(() => {
    if (todayRangeStatus !== "ready") return null;
    return greetingTasksFor(selectTasksForDate(todayRangeTasks, todayKey), nowMinutes);
  }, [nowMinutes, todayKey, todayRangeStatus, todayRangeTasks]);

  // Ton okunana kadar karşılama yazılmaz (yanlış tonla açılıp değişmesin); okunamazsa varsayılan ton.
  const greetingText =
    chat.greeting && tone.status !== "loading"
      ? buildGreeting({
          kind: chat.greeting,
          tone: tone.status === "ready" ? tone.tone : defaultUserPreferences.aiTone,
          name: firstNameOf(profile?.displayName),
          hello: dayGreeting ?? "Merhaba",
          tasks: greetingTasks,
        })
      : null;

  const quickPrompts = useMemo(
    () => buildQuickPrompts({ openTasks: greetingTasks ? greetingTasks.total - greetingTasks.done : null }),
    [greetingTasks],
  );
  // Karşılama (cam küre + hızlı komutlar) yalnız boş sohbette: konuşma başlayınca yerini mesaj akışına bırakır.
  const showWelcome = chat.historyLoaded && chat.messages.length === 0 && !replying;

  // Mesaj alanının sonuna kaydırma: webde sohbet kartının içi, mobilde sayfa. "follow" (akış) yalnız kullanıcı zaten
  // sondaysa kaydırır; yukarı okurken akış onu aşağı çekmez.
  const scrollToBottom = useCallback(
    (mode: ScrollMode) => {
      window.requestAnimationFrame(() => {
        const behavior: ScrollBehavior = mode === "smooth" && !reduceMotion ? "smooth" : "instant";
        const container = scrollRef.current;
        if (window.matchMedia(desktopQuery).matches && container) {
          const distance = container.scrollHeight - container.scrollTop - container.clientHeight;
          if (mode === "follow" && distance > 120) return;
          container.scrollTo({ top: container.scrollHeight, behavior });
          return;
        }
        const root = document.documentElement;
        const distance = root.scrollHeight - window.scrollY - window.innerHeight;
        if (mode === "follow" && distance > 160) return;
        window.scrollTo({ top: root.scrollHeight, behavior });
      });
    },
    [reduceMotion],
  );

  // İlk okuma bitmeden (ya da başarısızken boş akışta) kaydırılmaz; mesaj varsa okuma başarısız olsa da sona inilir.
  const hasConversation = chat.historyLoaded || chat.messages.length > 0;
  const lastThreadRef = useRef<string | null | undefined>(undefined);
  const pendingPhase = chat.pending?.phase ?? null;
  useEffect(() => {
    if (!hasConversation) return;
    const threadChanged = lastThreadRef.current !== chat.activeThreadId;
    lastThreadRef.current = chat.activeThreadId;
    // Boş sohbette izlenecek mesaj yok: sona inilmez, mobilde sayfa başa döner (kısa telefonda karşılama küresi yapışık
    // başlığın altında kalmasın).
    if (showWelcome && !chat.error) {
      if (!window.matchMedia(desktopQuery).matches) window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    scrollToBottom(threadChanged ? "jump" : "smooth");
  }, [chat.activeThreadId, hasConversation, chat.messages.length, pendingPhase, chat.error, scrollToBottom, showWelcome]);

  const followStream = useCallback(() => scrollToBottom("follow"), [scrollToBottom]);
  const revealEnd = useCallback(() => scrollToBottom("smooth"), [scrollToBottom]);

  // Mobil: yazılım klavyesi açılıp kapanınca pencere kısalıp uzar (interactive-widget=resizes-content). Kullanıcı
  // sohbetin sonundaysa son mesaj yazma alanının üstünde kalsın: pencere boyu değişince, yeni düzen oturduktan sonraki
  // karede sona yeniden hizalanır. Yukarıda okurken ve boş sohbette (karşılama başta kalır) dokunulmaz. Sondalık boy
  // değişmeden önceki son kaydırmada ölçülür (kısalan pencere kaydırma olayı vermez).
  const welcomeRef = useRef(showWelcome);
  useEffect(() => {
    welcomeRef.current = showWelcome;
  }, [showWelcome]);
  useEffect(() => {
    if (isDesktop) return;
    const root = document.documentElement;
    const nearEnd = () => root.scrollHeight - window.scrollY - window.innerHeight <= 160;
    let atEnd = nearEnd();
    let height = window.innerHeight;
    let frame = 0;
    const handleScroll = () => {
      if (window.innerHeight === height) atEnd = nearEnd();
    };
    const handleResize = () => {
      if (window.innerHeight === height) return;
      height = window.innerHeight;
      const follow = atEnd && !welcomeRef.current;
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (follow) window.scrollTo({ top: root.scrollHeight - window.innerHeight, behavior: "instant" });
        atEnd = nearEnd();
      });
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleResize);
    };
  }, [isDesktop]);

  // Akışta eylem kartı eklenince ya da araç durumu görününce sohbet (kullanıcı sondaysa) aşağı izlenir.
  const actionCount = useMemo(
    () => chat.messages.reduce((count, message) => count + (message.actions?.length ?? 0), 0),
    [chat.messages],
  );
  const toolLabel = chat.pending?.toolLabel ?? null;
  useEffect(() => {
    if (actionCount || toolLabel) followStream();
  }, [actionCount, followStream, toolLabel]);

  // Sohbet satırı geçmiş okunurken kapanır (disabled) ve odak body'ye düşer. Okuma bitince odak tetikleyen kontrole
  // döner; kullanıcı bu arada başka bir yere geçtiyse dokunulmaz. Panel kapanışında odağı Sheet yönetir.
  const focusReturnRef = useRef<HTMLElement | null>(null);
  const rememberFocus = useCallback(() => {
    focusReturnRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, []);
  useEffect(() => {
    if (busy) return;
    const target = focusReturnRef.current;
    focusReturnRef.current = null;
    if (!target?.isConnected || target.matches(":disabled")) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== target) return;
    target.focus({ preventScroll: true });
  }, [busy]);

  const focusComposer = useCallback(() => {
    window.requestAnimationFrame(() => {
      const field = inputRef.current;
      if (!field) return;
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    });
  }, []);

  // "Yeni sohbet" boş kayıt açmaz: yalnız istemcide boş sohbet, sunucu sohbeti ilk mesajla oluşturur.
  const handleNewChat = useCallback(() => {
    if (!startNewChat()) return;
    // Webde yazmaya hazır; mobilde klavye kendiliğinden açılmasın.
    if (window.matchMedia(desktopQuery).matches) focusComposer();
  }, [focusComposer, startNewChat]);

  // Arama başlarken listenin o anki yüksekliği en az yükseklik olur: eşleşme azalınca ya da hiç kalmayınca panel tam
  // boydan küçük bir panele zıplamaz. Arama temizlenince serbest kalır.
  const historyListRef = useRef<HTMLDivElement>(null);
  const [historyListMinHeight, setHistoryListMinHeight] = useState<number | null>(null);
  const changeHistoryQuery = useCallback(
    (value: string) => {
      if (!value) setHistoryListMinHeight(null);
      else if (!historyQuery && historyListRef.current) {
        setHistoryListMinHeight(Math.round(historyListRef.current.getBoundingClientRect().height));
      }
      setHistoryQuery(value);
    },
    [historyQuery],
  );

  const openHistory = useCallback(() => {
    setHistoryQuery("");
    setHistoryListMinHeight(null);
    setHistoryOpen(true);
  }, []);

  const closeHistory = useCallback(() => {
    setHistoryOpen(false);
    setHistoryQuery("");
    setHistoryListMinHeight(null);
  }, []);

  const handleNewChatFromSheet = useCallback(() => {
    if (!startNewChat()) return;
    closeHistory();
  }, [closeHistory, startNewChat]);

  const handlePickFromAside = useCallback(
    (thread: ChatThread) => {
      rememberFocus();
      selectThread(thread);
    },
    [rememberFocus, selectThread],
  );

  const handlePickFromSheet = useCallback(
    (thread: ChatThread) => {
      selectThread(thread);
      closeHistory();
    },
    [closeHistory, selectThread],
  );

  const toggleGroup = useCallback((date: string) => {
    setExpandedDates((dates) => ({ ...dates, [date]: !(dates[date] ?? true) }));
  }, []);

  // Hızlı komut metni yazma alanına dolar; gönderilmez (hak harcanmaz, kullanıcı düzenleyebilir).
  const fillPrompt = useCallback(
    (text: string) => {
      setDraft(text);
      focusComposer();
    },
    [focusComposer, setDraft],
  );

  // Silinen satırın düğmeleri DOM'dan kalkar: odak body'ye düşmesin. Panelde arama alanına (yoksa panelin kendisine),
  // kenar listede yazma alanına gider.
  const historySearchRef = useRef<HTMLInputElement | null>(null);
  const handleDeleteThread = useCallback(
    async (thread: ChatThread) => {
      const result = await deleteThread(thread);
      if (result.ok) {
        window.requestAnimationFrame(() => {
          if (historyOpen) {
            const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
            const target = historySearchRef.current?.isConnected ? historySearchRef.current : dialog;
            target?.focus({ preventScroll: true });
          } else {
            inputRef.current?.focus({ preventScroll: true });
          }
        });
      }
      return result;
    },
    [deleteThread, historyOpen],
  );

  const handleRetryMessage = useCallback((messageId: string) => void retryMessage(messageId), [retryMessage]);
  const handleRegenerate = useCallback(() => void regenerateReply(), [regenerateReply]);
  const sendBlock = composerSendBlock({
    canWrite,
    limitReached: chat.limitReached,
    draftAllowed: chat.canSendText(chat.draft),
  });
  const sendBlocked = sendBlock.blocked;
  const blockedReasonId =
    [sendBlock.offline ? offlineNoteId : null, sendBlock.limit ? usageId : null].filter(Boolean).join(" ") || undefined;

  // Mobil yazma alanı çok satıra büyüyünce (en çok 5 satır) sayfanın alt payı da büyür: son mesaj alanın altında kalmaz.
  const composerObserverRef = useRef<ResizeObserver | null>(null);
  const measureComposer = useCallback((node: HTMLDivElement | null) => {
    composerObserverRef.current?.disconnect();
    composerObserverRef.current = null;
    if (!node) return;
    const observer = new ResizeObserver(() => setComposerHeight(Math.round(node.getBoundingClientRect().height)));
    observer.observe(node);
    composerObserverRef.current = observer;
  }, []);
  const composerExtra = isDesktop ? 0 : Math.max(0, composerHeight - COMPOSER_BASE_HEIGHT);

  const composer = (
    <ChatComposer
      value={chat.draft}
      onChange={setDraft}
      onSubmit={() => void sendMessage()}
      replying={replying}
      onStop={stopReply}
      busy={chat.historyLoading}
      sendBlocked={sendBlocked}
      blockedReasonId={blockedReasonId}
      surface={isDesktop ? "tint" : "glass"}
      inputRef={inputRef}
    />
  );

  // Mobil chip 36 px; ortak .lm-chip::after vuruş alanını kenarlığın içinden (34 px) uzattığı için 42 px kalıyor. Burada
  // 44 px'e tamamlanır (≥1024'te chip zaten 44 px).
  const promptChips = (surface: "glass" | "tint") =>
    quickPrompts.map((prompt) => (
      <Chip
        key={prompt.label}
        surface={surface}
        disabled={chat.historyLoading || chat.limitReached}
        onClick={() => fillPrompt(prompt.text)}
        className="max-lg:after:-inset-y-[5px]"
      >
        {prompt.label}
      </Chip>
    ));

  const memoryCount = memories.status === "ready" ? memories.items.length : 0;
  const memoryItems = memories.status === "ready" ? memories.items.slice(0, 3) : [];
  const regenerate = chat.limitReached || !chat.activeThreadId ? null : handleRegenerate;

  const threadListProps = {
    activeThreadId: chat.activeThreadId,
    expanded: expandedDates,
    onToggleGroup: toggleGroup,
    disabled: busy,
    status: listStatus,
    onRename: renameThread,
    onDelete: handleDeleteThread,
    manageDisabled: chat.sending,
  } as const;

  // Web: sayfa pencereye sığar (kaydırma kartların içinde). main yüksekliği = pencere − kabuk payı (en az 560 px:
  // başlık + boşluk + ~480 px kart); başlık ve yoğunluğa bağlı boşluk düşüldükten kalan alanı kartlar doldurur (en fazla 700).
  return (
    <main
      aria-label="Asistan"
      data-mood="assistant"
      // ≥1024 pencereye sığar: kabuk sayfa sonuna toast payı eklemez (shell.module.css .page).
      data-fit-window=""
      className="lm-ambient flex flex-col lg:h-[max(560px,calc(100dvh_-_var(--lm-page-chrome-y)))] lg:gap-d-20 lg:!pb-0"
      // Alt pay: kabuk payının (yuva üstü) üstüne yazma alanının nav'dan fazladan 4 px'i ve 44 px; çok satırda büyür.
      style={{ paddingBottom: 48 + composerExtra }}
    >
      <p className="sr-only" role="status">
        {announcement}
      </p>

      {/* Mobil başlık (P2): sohbet adı, yeni sohbet ve geçmiş. Kaydırınca üstte yapışık kalır; arkasındaki cam bant
          mesajları kabuğun avatarının altında örter. */}
      <div className={styles.stickyHeader}>
        <span aria-hidden="true" className={styles.stickyBand} />
        {/* Tablette (640-1023) başlık, sohbet sütunu ve yazma alanı alt nav'ın ekseninde en çok 600 px: 720 px'e gerilmez. */}
        <header className="lm-rise relative mx-auto flex min-h-[44px] w-full max-w-[600px] items-center gap-d-14">
          {/* Küre başlıkta yalnız konuşma varken durur: boş sohbette hemen altındaki büyük cam küre zaten Lumi'dir (iki
              küre üst üste durmaz), mesajlar gelince küre başlığa "taşınır". <360 px'te gizlenir: sohbet adına yer kalır
              (320'de 114 → 172 px). */}
          {chat.messages.length > 0 ? <AssistantOrb className="max-[359px]:hidden" /> : null}
          <div className="min-w-0 flex-1">
            {/* Sohbet adları ilk mesajdan 48 karaktere kadar üretilir; tek satırda telefonda okunmaz: en fazla iki satır
                (P2'deki tek satır kısa örnek başlık içindi). */}
            <h1 className="m-0 line-clamp-2 text-lm-headline font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">
              {chatTitle ? (
                <>
                  <span className="sr-only">Gün Arkadaşım: </span>
                  {chatTitle}
                </>
              ) : (
                "Gün Arkadaşım"
              )}
            </h1>
          </div>
          <IconButton label="Yeni sohbet" data-chat-new-thread="icon" disabled={chat.sending} onClick={handleNewChat}>
            <SolarIcon name="pen-new-square" size={19} />
          </IconButton>
          <IconButton
            label="Sohbet geçmişini aç"
            aria-haspopup="dialog"
            aria-expanded={historyOpen}
            onClick={openHistory}
          >
            <SolarIcon name="history" size={19} />
          </IconButton>
        </header>
      </div>

      {/* Web başlık (P3). Bellek bağlantısı ve kayıt sayısı burada tekrar edilmez; kenar kartındaki "Senden öğrenilenler"dedir. */}
      <header className="lm-rise hidden flex-wrap items-center justify-between gap-x-[20px] gap-y-[16px] lg:flex">
        <div className="flex min-w-0 items-center gap-[16px]">
          <AssistantOrb />
          <h1 className="lm-h1 min-w-0">Gün Arkadaşım</h1>
        </div>
        <Button
          size="md"
          data-chat-new-thread="primary"
          disabled={chat.sending}
          onClick={handleNewChat}
          className="gap-[6px] pl-[14px] pr-[18px]"
        >
          <SolarIcon name="pen-new-square" size={18} />
          Yeni sohbet
        </Button>
      </header>

      <div className="flex flex-col lg:grid lg:min-h-0 lg:max-h-[700px] lg:flex-[1_1_0px] lg:grid-cols-[244px_minmax(0,1fr)] lg:gap-d-20 min-[1101px]:grid-cols-[280px_minmax(0,1fr)]">
        {/* Web: sohbet listesi ve "Senden öğrenilenler" (P3 .lm-ahist). */}
        <aside
          aria-label="Sohbetler"
          className="lm-rise glass-card hidden min-h-0 min-w-0 flex-col rounded-[30px] px-d-12 pb-d-12 pt-d-18 lg:flex"
          style={{ animationDelay: "60ms" }}
        >
          {/* Başlık satırı listenin negatif üst payının üstünde kalır (geçmiş butonunun 44 px vuruş alanı örtülmesin). */}
          <div className="relative z-[1] flex items-center justify-between gap-[8px] px-[8px]">
            <h2 className="lm-h2">Sohbetler</h2>
            <IconButton
              variant="tint"
              label="Tüm sohbet geçmişi"
              aria-haspopup="dialog"
              onClick={openHistory}
              style={{ color: "var(--pri-text)" }}
            >
              <SolarIcon name="history" size={18} />
            </IconButton>
          </div>
          {/* Liste uzunsa kart içinde kayar; alt kenarda yumuşak solma (son satır kayınca solmanın üstüne çıkar). Yan ve üst
              pay, satırların dışa çizilen odak halkası kaydırma kutusunda kırpılmasın diye (negatif margin ile yer değişmez). */}
          <div className="-mx-[6px] -mt-[4px] min-h-0 flex-1 overflow-y-auto overscroll-contain px-[6px] pb-[12px] pt-[6px] [mask-image:linear-gradient(to_bottom,#000_calc(100%-14px),transparent)] [scrollbar-width:thin]">
            <ThreadList variant="aside" groups={groups} onSelect={handlePickFromAside} {...threadListProps} />
          </div>
          <div className="glass-tint mt-[12px] flex flex-none flex-col gap-[10px] rounded-[22px] p-[14px]">
            {/* Kayıt sayısı yalnız gerçek sayıdır: belgedeki not sayısı; bellek kapalıysa hiç not gösterilmez. */}
            <div className="flex items-baseline justify-between gap-[8px]">
              <p className="lm-cap">Senden öğrenilenler</p>
              {memoryCount ? (
                <span className="lm-cap">
                  {memoryCount}
                  <span className="sr-only"> kayıtlı bilgi</span>
                </span>
              ) : null}
            </div>
            {memoryItems.length ? (
              <ul className="m-0 flex list-none flex-wrap gap-[6px] p-0">
                {memoryItems.map((memory) => (
                  <li
                    key={memory.id}
                    title={memory.content}
                    className="max-w-full truncate rounded-full border border-[var(--glass-border)] bg-[var(--track)] px-[10px] py-[6px] text-lm-footnote font-medium text-[var(--ink)]"
                  >
                    {memory.content}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="lm-mut m-0 text-lm-footnote">
                {memories.status === "loading"
                  ? "Yükleniyor…"
                  : memories.status === "error"
                    ? "Okunamadı."
                    : !memories.enabled
                      ? "Bellek kapalı."
                      : "Sohbet ettikçe Lumi buraya not alır."}
              </p>
            )}
            <Link
              href={memorySettingsHref}
              className="lm-hv inline-flex h-[44px] items-center self-start rounded-[14px] bg-[var(--pri-soft)] px-[14px] text-lm-footnote font-medium text-[var(--pri-text)]"
            >
              Belleği yönet
            </Link>
          </div>
        </aside>

        {/* Sohbet: webde cam kart (zemin katmanı yalnız ≥1024), mobilde sayfa akışı. */}
        <section
          aria-label="Sohbet"
          className="relative mx-auto mt-[12px] flex w-full min-w-0 max-w-[600px] flex-col lg:mx-0 lg:mt-0 lg:min-h-0 lg:max-w-none lg:overflow-hidden lg:rounded-[30px]"
        >
          <div aria-hidden="true" className="glass-card pointer-events-none absolute inset-0 hidden rounded-[30px] lg:block" />
          {/* Sohbetin günü kenar listesinde (etkin satırın tarih grubu) görünür; başlıkta tekrar edilmez. */}
          <div className="relative hidden min-h-[58px] items-center border-b border-[var(--track)] px-[20px] py-[10px] lg:flex">
            <h2 className="lm-h2 min-w-0 flex-1 truncate">{chatTitle ?? "Sohbet"}</h2>
          </div>

          {showWelcome ? (
            <AssistantWelcome greeting={greetingText} prompts={promptChips(isDesktop ? "tint" : "glass")} />
          ) : null}

          {/* Karşılama görünürken akış yalnız kendi içeriği kadar yer tutar (ör. sohbet düzeyi hata notu). */}
          <div
            ref={scrollRef}
            role="log"
            aria-live="off"
            aria-label="Mesajlar"
            aria-busy={chat.historyLoading || undefined}
            className={cn(
              "relative flex flex-col lg:overflow-y-auto lg:overscroll-contain lg:px-[22px] lg:[scrollbar-width:thin]",
              showWelcome ? "lg:max-h-[40%] lg:flex-none" : "lg:min-h-0 lg:flex-1 lg:py-[20px]",
            )}
          >
            <div className="lg:mt-auto">
              <ChatMessageList
                messages={chat.messages}
                greeting={showWelcome ? null : greetingText}
                initialLoading={chat.historyLoading && !chat.historyLoaded}
                pending={chat.pending}
                error={chat.error}
                onRetry={chat.historyFailed ? retryHistory : undefined}
                retrying={chat.historyFailed && chat.historyLoading}
                onRetryMessage={handleRetryMessage}
                onRegenerate={regenerate}
                remaining={chat.usage?.remaining ?? null}
                actionsDisabled={busy || replying || !canWrite}
                onTick={followStream}
                onRevealEnd={revealEnd}
                actionState={actionState}
              />
            </div>
          </div>

          {/* Mobil: günlük hak mesajların altında (boş sohbette karşılamanın altında, ortada). */}
          <div className="relative mt-[18px] flex flex-col lg:hidden">
            {isDesktop ? null : (
              <UsageNote usage={chat.usage} id={usageId} className={showWelcome ? "self-center" : "self-end"} />
            )}
            {!isDesktop && !canWrite ? (
              <OnlineRequiredNote id={offlineNoteId} className={cn("mt-[8px]", showWelcome ? "self-center" : "self-end")} />
            ) : null}
          </div>

          {/* Web: günlük hak ve yazma alanı kartın alt şeridinde (P3). Yazma alanı toast'ın kaçındığı alandır: sağ alttaki
              toast gönder düğmesine denk gelirse alanın üstüne kalkar (Toast.tsx `data-toast-avoid`). Onboarding katmanı
              açıkken alan örtülüdür; toast katmanın düzenindeki yerinde (alttan 24 px) kalır. */}
          <div className="relative hidden flex-none flex-col gap-[12px] border-t border-[var(--track)] px-[18px] pb-[18px] pt-[14px] lg:flex">
            {isDesktop ? <UsageNote usage={chat.usage} id={usageId} className="self-end" /> : null}
            {isDesktop && !canWrite ? <OnlineRequiredNote id={offlineNoteId} className="self-end" /> : null}
            {isDesktop ? <div data-toast-avoid={onboardingActive ? undefined : ""}>{composer}</div> : null}
          </div>
        </section>
      </div>

      {/* Mobil yazma alanı: alt nav'ın üstünde sabit (onboarding katmanı açıkken kabuk nav'ı gizler; alan da gizlenir).
          Arkasındaki bant yazma alanı + nav bölgesini tek, opak bir alt bölge yapar: mesajlar yazma alanının üstünde
          solarak biter; yarı saydam yazma alanının, yazma alanı ile nav arasındaki yarığın ve nav'ın arkasından yazı
          geçmez. */}
      {!isDesktop && !onboardingActive ? (
        <MobileComposerDock>
          <span aria-hidden="true" className={styles.dockBand} />
          <div ref={measureComposer} className={styles.dockComposer}>
            {composer}
          </div>
        </MobileComposerDock>
      ) : null}

      <Sheet
        open={historyOpen}
        onClose={closeHistory}
        title="Sohbet geçmişi"
        className={styles.historySheet}
        headerExtra={
          <button
            type="button"
            data-chat-new-thread="sheet"
            // disabled yerine aria-disabled: Lumi yanıtlarken odak butonda kalır (modal içinde body'ye düşmez).
            aria-disabled={chat.sending || undefined}
            onClick={handleNewChatFromSheet}
            // Panel tutamacının 44 px vuruş alanı başlık satırının üstüne biner; buton onun üstünde kalsın.
            // Başlık satırında panelin X'i de var: <400 px'te başlık iki satıra kırılmasın diye yalnız ikon (ad ekran
            // okuyucuda kalır; yanındaki X gibi daire). Başlık 144 px + düğme 135 px + X 44 px + iki aralık 20 px; panel içi
            // genişlik = ekran − 52.
            className={cn(
              buttonClassName({ variant: "tint" }),
              styles.sheetNewChat,
              "relative z-[2] flex-none gap-[6px] pl-[12px] pr-[14px] aria-disabled:cursor-default aria-disabled:opacity-50 max-[399px]:w-[44px] max-[399px]:rounded-full max-[399px]:px-0 lg:hidden",
            )}
          >
            <SolarIcon name="pen-new-square" size={17} color="var(--pri-text)" />
            <span className="max-[399px]:sr-only">Yeni sohbet</span>
          </button>
        }
      >
        {/* Arama alanı panelin üstünde sabit kalır, yalnız liste kayar (assistant.module.css .historySheet). Tarayıcının
            mavi "×"i gizli; temizleme uygulamanın düğmesi. */}
        {chat.threads.length > 0 ? (
          <TextField
            ref={historySearchRef}
            label="Sohbetlerde ara"
            type="search"
            icon="magnifier"
            placeholder="Sohbetlerde ara"
            value={historyQuery}
            onChange={(event) => changeHistoryQuery(event.target.value)}
            autoComplete="off"
            enterKeyHint="search"
            className={cn(styles.historySearch, "mb-[8px] flex-none")}
            trailing={
              historyQuery ? (
                <IconButton
                  label="Aramayı temizle"
                  variant="plain"
                  className="lm-hv text-[var(--ink2)]"
                  onClick={() => {
                    changeHistoryQuery("");
                    historySearchRef.current?.focus();
                  }}
                >
                  <SolarIcon name="close" size={16} />
                </IconButton>
              ) : null
            }
          />
        ) : null}
        <div
          ref={historyListRef}
          className={styles.historyList}
          style={historyListMinHeight ? { minHeight: historyListMinHeight } : undefined}
        >
          <ThreadList
            variant="sheet"
            groups={historyQuery ? searchedGroups : groups}
            onSelect={handlePickFromSheet}
            {...threadListProps}
            // Arama sürerken bütün eşleşmeler görünür (kapalı tarih grupları açılır).
            expanded={historyQuery ? {} : expandedDates}
            emptyText={historyQuery ? "Eşleşen sohbet yok." : undefined}
          />
        </div>
      </Sheet>
    </main>
  );
}
