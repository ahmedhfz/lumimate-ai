"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { onboardingLabels } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { firstNameOf, useDayGreeting } from "@/components/layout/LumiIsland";
import { useOnboarding } from "@/components/onboarding/OnboardingContext";
import { relativeDayLabel, shortDateLabel } from "@/components/tasks/task-visuals";
import { Button, Chip, IconButton, Sheet, buttonClassName, useLmReducedMotion } from "@/components/ui/glass";
import { selectTasksForDate } from "@/lib/features/tasks/selectors";
import { defaultUserPreferences } from "@/lib/onboarding/preferences";
import { useDashboardProfile, useDashboardTasks } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { AssistantOrb } from "./AssistantOrb";
import { ChatComposer, MobileComposerDock } from "./ChatComposer";
import { ChatMessageList, ErrorNote, memorySettingsHref } from "./ChatMessages";
import { ThreadList } from "./ThreadList";
import styles from "./assistant.module.css";
import { buildGreeting, groupThreadsByDate, threadLabel, type GreetingTasks } from "./chat-format";
import type { ChatThread } from "./types";
import { useAssistantChat } from "./use-assistant-chat";
import { useAssistantContext } from "./use-assistant-context";
import { useIsDesktop } from "./use-is-desktop";

// Asistan ("Gün Arkadaşım"): Lumi ile sohbet. Mobil (<1024) P2: başlıkta sohbet adı + ton, mesajlar sayfada akar,
// yazma alanı alt nav'ın üstünde sabit, geçmiş alttan panel. Web (≥1024) P3: "Sohbetler" kartı + cam sohbet kartı.

const quickPrompts = [
  { label: "Günü sadeleştir", text: "Bugünümü sadeleştir." },
  { label: "1 görev seç", text: "Bugün sadece 1 görev seç." },
  { label: "Nefes molası", text: "Kısa bir nefes molası başlat." },
];

const desktopQuery = "(min-width: 1024px)";

type ScrollMode = "jump" | "smooth" | "follow";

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
  const { todayKey, selectThread, createThread, sendMessage, retryHistory, finishMessageAnimation } = chat;
  const [historyOpen, setHistoryOpen] = useState(false);
  // Geçmiş panelinden açılan "Yeni sohbet" başarısızsa hata panelin içinde gösterilir (arkadaki sohbet perdenin altında).
  const [sheetError, setSheetError] = useState("");
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const busy = chat.loading || chat.historyLoading || chat.creating;
  const listStatus = chat.historyLoaded ? "ready" : chat.historyFailed ? "error" : "loading";

  const dayLabel = useCallback(
    (dateKey: string) => relativeDayLabel(dateKey, todayKey) ?? shortDateLabel(dateKey, todayKey),
    [todayKey],
  );
  const groups = useMemo(() => groupThreadsByDate(chat.threads, dayLabel), [chat.threads, dayLabel]);
  // Geçmiş okunmadan sohbet adı bilinmez: "Yeni sohbet" yazıp sonra değişmesin diye ekran adı gösterilir.
  const chatTitle = chat.historyLoaded ? threadLabel(chat.activeThread) : null;
  const chatDay = dayLabel(chat.activeThread?.threadDate ?? chat.selectedDate);
  const toneLabel = tone.status === "ready" ? onboardingLabels.aiTone[tone.tone] : null;

  // Karşılamadaki görev özeti: yalnız bugünün listesi hazırken (aksi halde özetsiz karşılama).
  const greetingTasks = useMemo<GreetingTasks | null>(() => {
    if (todayRangeStatus !== "ready") return null;
    const today = selectTasksForDate(todayRangeTasks, todayKey);
    const next = today.find((task) => task.status !== "done");
    return {
      total: today.length,
      done: today.filter((task) => task.status === "done").length,
      next: next ? { title: next.title, time: next.startTime ? next.startTime.slice(0, 5) : null } : null,
    };
  }, [todayKey, todayRangeStatus, todayRangeTasks]);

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

  // Mesaj alanının sonuna kaydırma: webde sohbet kartının içi, mobilde sayfa. "follow" (daktilo) yalnız
  // kullanıcı zaten sondaysa kaydırır; yukarı okurken akış onu aşağı çekmez.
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
  useEffect(() => {
    if (!hasConversation) return;
    const threadChanged = lastThreadRef.current !== chat.activeThreadId;
    lastThreadRef.current = chat.activeThreadId;
    scrollToBottom(threadChanged ? "jump" : "smooth");
  }, [chat.activeThreadId, hasConversation, chat.messages.length, chat.loading, chat.error, scrollToBottom]);

  const followTyping = useCallback(() => scrollToBottom("follow"), [scrollToBottom]);
  const revealEnd = useCallback(() => scrollToBottom("smooth"), [scrollToBottom]);

  // Chip, "Yeni sohbet" ve sohbet satırı eylem sürerken kapanır (disabled) ve odak body'ye düşer. Eylem bitince odak
  // tetikleyen kontrole döner; kullanıcı bu arada başka bir yere geçtiyse dokunulmaz. Panel kapanışında odağı Sheet yönetir.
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

  const handleNewChatFromPage = useCallback(() => {
    rememberFocus();
    void createThread();
  }, [createThread, rememberFocus]);

  // Panel butonu istek sürerken aria-disabled (odak butonda kalır). Başarıda panel kapanır (odak açan butona döner);
  // başarısızlıkta hata panelin içinde role="alert" ile çıkar (modal dışındaki canlı bölge bazı okuyucularda susar).
  const handleNewChatFromSheet = useCallback(async () => {
    if (busy) return;
    setSheetError("");
    const result = await createThread({ announceError: false });
    if (result.created) setHistoryOpen(false);
    else if (result.error) setSheetError(result.error);
  }, [busy, createThread]);

  const openHistory = useCallback(() => {
    setSheetError("");
    setHistoryOpen(true);
  }, []);

  const closeHistory = useCallback(() => {
    setHistoryOpen(false);
    setSheetError("");
  }, []);

  const handlePickFromAside = useCallback(
    (thread: ChatThread) => {
      rememberFocus();
      selectThread(thread);
    },
    [rememberFocus, selectThread],
  );

  const sendPrompt = useCallback(
    (text: string) => {
      rememberFocus();
      void sendMessage(text);
    },
    [rememberFocus, sendMessage],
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

  const composer = (
    <ChatComposer
      value={chat.draft}
      onChange={chat.setDraft}
      onSubmit={() => void sendMessage()}
      busy={busy}
      surface={isDesktop ? "tint" : "glass"}
    />
  );

  // Mobil chip 36 px; ortak .lm-chip::after vuruş alanını kenarlığın içinden (34 px) uzattığı için 42 px kalıyor. Burada
  // 44 px'e tamamlanır (≥1024'te chip zaten 44 px).
  const promptChips = (surface: "glass" | "tint") =>
    quickPrompts.map((prompt) => (
      <Chip
        key={prompt.label}
        surface={surface}
        disabled={busy}
        onClick={() => sendPrompt(prompt.text)}
        className="max-lg:after:-inset-y-[5px]"
      >
        {prompt.label}
      </Chip>
    ));

  const memoryCount = memories.status === "ready" ? memories.items.length : 0;
  const memoryItems = memories.status === "ready" ? memories.items.slice(0, 3) : [];

  // Web: sayfa pencereye sığar (kaydırma kartların içinde). main yüksekliği = pencere − kabuk payı (en az 560 px:
  // başlık + boşluk + ~480 px kart); başlık ve yoğunluğa bağlı boşluk düşüldükten kalan alanı kartlar doldurur (en fazla 700).
  return (
    <main
      aria-label="Asistan"
      className="flex flex-col pb-[44px] lg:h-[max(560px,calc(100dvh_-_var(--lm-page-chrome-y)))] lg:gap-d-20 lg:pb-0"
    >
      <p className="sr-only" role="status">
        {announcement}
      </p>

      {/* Mobil başlık (P2): sohbet adı ve ton, yeni sohbet ve geçmiş. */}
      <header className="lm-rise flex min-h-[44px] items-center gap-d-14 lg:hidden">
        {/* <360 px'te dekoratif küre gizlenir: sohbet adına yer kalır (320'de 114 → 172 px). */}
        <AssistantOrb className="max-[359px]:hidden" />
        <div className="min-w-0 flex-1">
          {/* Sohbet adları ilk mesajdan 48 karaktere kadar üretilir; tek satırda telefonda okunmaz: en fazla iki satır
              (P2'deki tek satır kısa örnek başlık içindi). <360 px'te 17 px. */}
          <h1 className="m-0 line-clamp-2 text-[19px] font-[650] leading-[24px] tracking-[-0.02em] text-[var(--ink)] [overflow-wrap:anywhere] max-[359px]:text-[17px] max-[359px]:leading-[21px]">
            {chatTitle ? (
              <>
                <span className="sr-only">Gün Arkadaşım: </span>
                {chatTitle}
              </>
            ) : (
              "Gün Arkadaşım"
            )}
          </h1>
          <p className="lm-mut m-0 mt-[2px] truncate text-[13px] font-medium leading-[18px]">
            {toneLabel ? `Ton: ${toneLabel}` : " "}
          </p>
        </div>
        <IconButton label="Yeni sohbet" data-chat-new-thread="icon" disabled={busy} onClick={handleNewChatFromPage}>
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

      {/* Web başlık (P3). */}
      <header className="lm-rise hidden flex-wrap items-end justify-between gap-x-[20px] gap-y-[16px] lg:flex">
        <div className="flex min-w-0 items-center gap-[16px]">
          <AssistantOrb />
          <div className="min-w-0">
            <h1 className="lm-h1">Gün Arkadaşım</h1>
            <p className="lm-sub">Görevlerini, serini ve belleğini bilir.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-[10px]">
          {/* Durum iddiası yok: "belleği kullan" anahtarı olmadığı için (SPEC §8) yalnız gerçek kayıt sayısı yazılır. */}
          <Link href={memorySettingsHref} className={buttonClassName({ variant: "secondary" })}>
            {memoryCount ? `${memoryCount} kayıtlı bilgi · Yönet` : "Bellek · Yönet"}
          </Link>
          <Button
            size="md"
            data-chat-new-thread="primary"
            disabled={busy}
            onClick={handleNewChatFromPage}
            className="gap-[6px] rounded-full pl-[14px] pr-[18px]"
          >
            <SolarIcon name="pen-new-square" size={18} />
            Yeni sohbet
          </Button>
        </div>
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
            <ThreadList
              variant="aside"
              groups={groups}
              activeThreadId={chat.activeThreadId}
              expanded={expandedDates}
              onToggleGroup={toggleGroup}
              onSelect={handlePickFromAside}
              disabled={busy}
              status={listStatus}
            />
          </div>
          <div className="glass-tint mt-[12px] flex flex-none flex-col gap-[10px] rounded-[22px] p-[14px]">
            <p className="lm-cap">Senden öğrenilenler</p>
            {memoryItems.length ? (
              <ul className="m-0 flex list-none flex-wrap gap-[6px] p-0">
                {memoryItems.map((memory) => (
                  <li
                    key={memory.id}
                    title={memory.content}
                    className="max-w-full truncate rounded-full border border-[var(--glass-border)] bg-[var(--track)] px-[10px] py-[6px] text-[12px] font-semibold leading-[16px] text-[var(--ink)]"
                  >
                    {memory.content}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="lm-mut m-0 text-[12px] font-semibold leading-[17px]">
                {memories.status === "loading"
                  ? "Kayıtlı bilgiler yükleniyor…"
                  : memories.status === "error"
                    ? "Kayıtlı bilgiler okunamadı."
                    : "Henüz kayıtlı bilgi yok. “Bunu hatırla: …” yazarak ekleyebilirsin."}
              </p>
            )}
            <Link
              href={memorySettingsHref}
              className="lm-hv inline-flex h-[44px] items-center self-start rounded-[14px] bg-[var(--pri-soft)] px-[14px] text-[13px] font-[650] text-[var(--pri-text)]"
            >
              Belleği yönet
            </Link>
          </div>
        </aside>

        {/* Sohbet: webde cam kart (zemin katmanı yalnız ≥1024), mobilde sayfa akışı. */}
        <section aria-label="Sohbet" className="relative mt-[26px] flex min-w-0 flex-col lg:mt-0 lg:min-h-0 lg:overflow-hidden lg:rounded-[30px]">
          <div aria-hidden="true" className="glass-card pointer-events-none absolute inset-0 hidden rounded-[30px] lg:block" />
          <div className="relative hidden min-h-[58px] items-center gap-[10px] border-b border-[var(--track)] px-[20px] py-[10px] lg:flex">
            <h2 className="m-0 min-w-0 flex-1 truncate text-[15px] font-[650] text-[var(--ink)]">{chatTitle ?? "Sohbet"}</h2>
            {chatTitle ? <span className="lm-mut flex-none text-[12px] font-semibold">{chatDay}</span> : null}
          </div>

          <div
            ref={scrollRef}
            role="log"
            aria-live="off"
            aria-label="Mesajlar"
            aria-busy={chat.historyLoading || chat.creating || undefined}
            className="relative flex flex-col lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:px-[22px] lg:py-[20px] lg:[scrollbar-width:thin]"
          >
            <div className="lg:mt-auto">
              <ChatMessageList
                messages={chat.messages}
                greeting={greetingText}
                initialLoading={chat.historyLoading && !chat.historyLoaded}
                typing={chat.loading}
                error={chat.error}
                onRetry={chat.historyFailed ? retryHistory : undefined}
                retrying={chat.historyFailed && chat.historyLoading}
                onFinishAnimation={finishMessageAnimation}
                onTick={followTyping}
                onRevealEnd={revealEnd}
              />
            </div>
          </div>

          {/* Mobil: hızlı komutlar mesajların altında (P2). */}
          <div className="relative mt-[18px] flex flex-wrap gap-[8px] lg:hidden">{promptChips("glass")}</div>

          {/* Web: hızlı komutlar ve yazma alanı kartın alt şeridinde (P3). */}
          <div className="relative hidden flex-none flex-col gap-[12px] border-t border-[var(--track)] px-[18px] pb-[18px] pt-[14px] lg:flex">
            <div className="flex flex-wrap gap-[8px]">{promptChips("tint")}</div>
            {isDesktop ? composer : null}
          </div>
        </section>
      </div>

      {/* Mobil yazma alanı: alt nav'ın üstünde sabit (onboarding katmanı açıkken kabuk nav'ı gizler; alan da gizlenir). */}
      {!isDesktop && !onboardingActive ? <MobileComposerDock>{composer}</MobileComposerDock> : null}

      <Sheet
        open={historyOpen}
        onClose={closeHistory}
        title="Sohbet geçmişi"
        headerExtra={
          <button
            type="button"
            data-chat-new-thread="sheet"
            // disabled yerine aria-disabled: istek sürerken odak butonda kalır (modal içinde body'ye düşmez).
            aria-disabled={busy || undefined}
            onClick={() => void handleNewChatFromSheet()}
            // Panel tutamacının 44 px vuruş alanı başlık satırının üstüne biner; buton onun üstünde kalsın.
            // <360 px'te başlık iki satıra kırılmasın diye yalnız ikon (ad ekran okuyucuda kalır).
            className={cn(
              buttonClassName({ variant: "tint" }),
              styles.sheetNewChat,
              "relative z-[2] flex-none gap-[6px] pl-[12px] pr-[14px] font-[650] aria-disabled:cursor-default aria-disabled:opacity-50 max-[359px]:w-[44px] max-[359px]:px-0 lg:hidden",
            )}
          >
            <SolarIcon name="pen-new-square" size={17} color="var(--pri-text)" />
            <span className="max-[359px]:sr-only">Yeni sohbet</span>
          </button>
        }
      >
        {sheetError ? <ErrorNote role="alert" message={sheetError} className="mb-[12px]" /> : null}
        <ThreadList
          variant="sheet"
          groups={groups}
          activeThreadId={chat.activeThreadId}
          expanded={expandedDates}
          onToggleGroup={toggleGroup}
          onSelect={handlePickFromSheet}
          disabled={busy}
          status={listStatus}
        />
      </Sheet>
    </main>
  );
}
