import { type RefObject, useEffect, useLayoutEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookMarked,
  Bot,
  CalendarDays,
  Check,
  ChevronRight,
  Leaf,
  ListTodo,
  Menu,
  MessageCircle,
  Plus,
  Send,
  X,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import type { TodayChatMessage, TodayChatThread, TodayMemoryAction } from "@/components/dashboard/today/types";

const quickPrompts = [
  { label: "Günü sadeleştir", icon: ListTodo, text: "Bugünümü sadeleştir." },
  { label: "1 görev seç", icon: Check, text: "Bugün sadece 1 görev seç." },
  { label: "Nefes molası", icon: Leaf, text: "Kısa bir nefes molası başlat." },
];

type ThreadDateGroup = {
  date: string;
  label: string;
  threads: TodayChatThread[];
};

function formatThreadDate(value: string) {
  const [year, month, day] = value.split("-");

  return year && month && day ? `${day}/${month}/${year}` : value;
}

function formatThreadDateShort(value: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "short",
  }).format(new Date(`${value}T12:00:00`));
}

function formatThreadTime(value: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function getThreadLabel(thread: TodayChatThread) {
  return thread.title?.trim() || "Yeni sohbet";
}

function groupThreadsByDate(threads: TodayChatThread[]) {
  const groups = new Map<string, ThreadDateGroup>();

  for (const thread of threads) {
    if (!groups.has(thread.threadDate)) {
      groups.set(thread.threadDate, {
        date: thread.threadDate,
        label: formatThreadDate(thread.threadDate),
        threads: [],
      });
    }

    groups.get(thread.threadDate)?.threads.push(thread);
  }

  return [...groups.values()];
}

function renderInlineFormatting(text: string) {
  const parts = [];
  let cursor = 0;
  let index = 0;

  while (cursor < text.length) {
    const boldStart = text.indexOf("**", cursor);

    if (boldStart === -1) {
      parts.push(text.slice(cursor));
      break;
    }

    if (boldStart > cursor) {
      parts.push(text.slice(cursor, boldStart));
    }

    const boldEnd = text.indexOf("**", boldStart + 2);
    const boldText = boldEnd === -1 ? text.slice(boldStart + 2) : text.slice(boldStart + 2, boldEnd);

    if (boldText) {
      parts.push(
        <strong key={`bold-${index}`} className="font-semibold text-ink">
          {boldText}
        </strong>,
      );
      index += 1;
    }

    cursor = boldEnd === -1 ? text.length : boldEnd + 2;
  }

  return parts;
}

function MessageText({ content, cursor = false }: { content: string; cursor?: boolean }) {
  const lines = content.split("\n");

  return (
    <span className="block whitespace-pre-wrap break-words">
      {lines.map((line, index) => (
        <span key={`${line}-${index}`} className={index > 0 ? "mt-1.5 block" : "block"}>
          {renderInlineFormatting(line)}
        </span>
      ))}
      {cursor ? <span className="ml-0.5 inline-block h-4 w-1 translate-y-0.5 animate-pulse rounded-full bg-primary" /> : null}
    </span>
  );
}

function TypewriterMessage({
  content,
  onDone,
  onTick,
}: {
  content: string;
  onDone: () => void;
  onTick: () => void;
}) {
  const [visibleText, setVisibleText] = useState("");

  useEffect(() => {
    setVisibleText("");
    let index = 0;

    const intervalId = window.setInterval(() => {
      index += 1;
      setVisibleText(content.slice(0, index));
      onTick();

      if (index >= content.length) {
        window.clearInterval(intervalId);
        onDone();
      }
    }, 16);

    return () => window.clearInterval(intervalId);
  }, [content, onDone, onTick]);

  return <MessageText content={visibleText} cursor={visibleText.length < content.length} />;
}

function MemoryActionBlock({ action }: { action: TodayMemoryAction }) {
  const [expanded, setExpanded] = useState(false);
  const actionPrefix = action.kind === "forget" ? "Kaldırıldı" : "Kaydedildi";

  return (
    <div className="mt-1 w-[min(300px,100%)]">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="inline-flex h-8 items-center gap-2 rounded-full px-1.5 text-sm font-semibold text-ink transition hover:bg-white/70"
      >
        <BookMarked size={16} className="text-primary" />
        {action.label}
        <ChevronRight size={15} className={`text-[#7780A0] transition ${expanded ? "rotate-90" : ""}`} />
      </button>

      {expanded ? (
        <div className="mt-1 rounded-[18px] bg-[#34313C] p-2.5 text-white shadow-[0_18px_42px_rgba(30,23,52,0.22)]">
          <div className="rounded-[10px] border border-white/15 bg-white/10 px-3 py-2 text-sm font-medium leading-5">
            {actionPrefix}: {action.content}
          </div>
          <Link
            href="/dashboard/settings?tab=ai-memory"
            className="mt-1.5 flex h-10 items-center justify-between rounded-[10px] px-3 text-sm font-semibold text-white/90 transition hover:bg-white/10"
          >
            <span>Yönet</span>
            <ChevronRight size={17} className="text-white/55" />
          </Link>
        </div>
      ) : null}
    </div>
  );
}

type TodayAssistantCardProps = {
  messages: TodayChatMessage[];
  threads: TodayChatThread[];
  activeThreadId: string | null;
  selectedDate: string;
  todayKey: string;
  draft: string;
  loading: boolean;
  historyLoading: boolean;
  error: string;
  chatScrollRef: RefObject<HTMLDivElement | null>;
  onThreadSelect: (thread: TodayChatThread) => void;
  onCreateThread: () => void | Promise<void>;
  onDraftChange: (value: string) => void;
  onSendMessage: (text?: string) => void | Promise<void>;
  onFinishMessageAnimation: (messageId: string) => void;
  onScrollChatToBottom: () => void;
};

export function TodayAssistantCard({
  messages,
  threads,
  activeThreadId,
  selectedDate,
  todayKey,
  draft,
  loading,
  historyLoading,
  error,
  chatScrollRef,
  onThreadSelect,
  onCreateThread,
  onDraftChange,
  onSendMessage,
  onFinishMessageAnimation,
  onScrollChatToBottom,
}: TodayAssistantCardProps) {
  // null: SSR ve hidrasyon öncesi. Varsayılan CSS ile ifade edilir (xl'de açık, altında kapalı) ki ilk boyamada panel kaymasın;
  // mount sonrası gerçek değer yazılır ve kullanıcı toggle'ı onu yönetir. İlk açılış animasyonsuzdur.
  const [historyOpen, setHistoryOpen] = useState<boolean | null>(null);
  const [historyAnimated, setHistoryAnimated] = useState(false);
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});
  const threadGroups = useMemo(() => groupThreadsByDate(threads), [threads]);
  const controlsDisabled = loading || historyLoading;
  const historyByCss = historyOpen === null;

  useLayoutEffect(() => {
    setHistoryOpen(window.matchMedia("(min-width: 1280px)").matches);
  }, []);

  const toggleHistory = () => {
    setHistoryAnimated(true);
    setHistoryOpen((value) => !value);
  };

  useEffect(() => {
    setExpandedDates((dates) => ({
      ...dates,
      [todayKey]: true,
      [selectedDate]: true,
    }));
  }, [selectedDate, todayKey]);

  const toggleDateGroup = (date: string) => {
    setExpandedDates((dates) => ({
      ...dates,
      [date]: !dates[date],
    }));
  };

  return (
    <Card className="flex flex-col overflow-hidden p-0 xl:h-full xl:min-h-0 xl:flex-row" padding="none">
      <aside
        className={`border-b border-border bg-white xl:border-b-0 xl:border-r ${
          historyAnimated ? "transition-[width] duration-200" : ""
        } ${historyOpen === false ? "xl:w-14" : "xl:w-64"}`}
      >
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex h-14 items-center justify-between gap-2 border-b border-border px-3">
            <button
              type="button"
              onClick={toggleHistory}
              aria-expanded={historyOpen ?? undefined}
              aria-label={historyOpen ? "Sohbet geçmişini kapat" : "Sohbet geçmişini aç"}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-[12px] text-[#4F4A68] transition hover:bg-hero-lilac hover:text-primary max-xl:size-10"
            >
              {historyByCss ? (
                <>
                  <X size={18} className="hidden xl:block" />
                  <Menu size={18} className="xl:hidden" />
                </>
              ) : historyOpen ? (
                <X size={18} />
              ) : (
                <Menu size={18} />
              )}
            </button>

            {historyOpen !== false ? (
              <div className={`min-w-0 flex-1 ${historyByCss ? "hidden xl:block" : ""}`}>
                <p className="truncate text-sm font-semibold text-ink">Sohbet geçmişi</p>
                <p className="truncate text-[11px] font-semibold text-[#7780A0]">{formatThreadDateShort(selectedDate)}</p>
              </div>
            ) : null}

            <button
              type="button"
              onClick={onCreateThread}
              disabled={controlsDisabled}
              aria-label="Yeni sohbet"
              data-chat-new-thread="icon"
              className={`grid h-9 w-9 shrink-0 place-items-center rounded-[12px] text-primary transition hover:bg-hero-lilac disabled:cursor-not-allowed disabled:opacity-60 max-xl:size-10 ${
                historyOpen === false ? "xl:hidden" : ""
              }`}
            >
              <Plus size={18} />
            </button>
          </div>

          {/* Kapalı xl rail'de başlık satırı iki ikona dar; '+' toggle'ın altına iner. */}
          {historyOpen === false ? (
            <div className="hidden justify-center pt-2 xl:flex">
              <button
                type="button"
                onClick={onCreateThread}
                disabled={controlsDisabled}
                aria-label="Yeni sohbet"
                data-chat-new-thread="rail"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-[12px] text-primary transition hover:bg-hero-lilac disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Plus size={18} />
              </button>
            </div>
          ) : null}

          {historyOpen !== false ? (
            <div className={`max-h-64 flex-1 overflow-y-auto px-3 py-3 xl:max-h-none ${historyByCss ? "hidden xl:block" : ""}`}>
              <button
                type="button"
                onClick={onCreateThread}
                disabled={controlsDisabled}
                data-chat-new-thread="primary"
                className="mb-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-[14px] border border-primary/20 bg-hero-lilac px-3 text-sm font-semibold text-primary transition hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Plus size={17} />
                Yeni sohbet
              </button>

              <div className="space-y-2">
                {threadGroups.length ? (
                  threadGroups.map((group) => {
                    const expanded = expandedDates[group.date] ?? false;

                    return (
                      <div key={group.date} data-chat-date-group={group.date}>
                        <button
                          type="button"
                          onClick={() => toggleDateGroup(group.date)}
                          aria-expanded={expanded}
                          className="flex h-9 w-full items-center gap-2 rounded-[12px] px-2 text-left text-xs font-bold text-[#4F4A68] transition hover:bg-hero-lilac hover:text-ink max-xl:h-10"
                        >
                          <ChevronRight size={15} className={`shrink-0 transition ${expanded ? "rotate-90" : ""}`} />
                          <CalendarDays size={15} className="shrink-0 text-primary" />
                          <span className="truncate">{group.label}</span>
                        </button>

                        {expanded ? (
                          <div className="mt-1 space-y-1 pl-7">
                            {group.threads.map((thread) => {
                              const label = getThreadLabel(thread);
                              const active = thread.id === activeThreadId;

                              return (
                                <button
                                  key={thread.id}
                                  type="button"
                                  onClick={() => onThreadSelect(thread)}
                                  disabled={controlsDisabled}
                                  data-chat-thread-id={thread.id}
                                  data-chat-thread-title={label}
                                  title={`${label} · ${formatThreadTime(thread.createdAt)}`}
                                  className={`flex h-9 w-full min-w-0 items-center rounded-[12px] px-3 text-left text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 max-xl:h-10 ${
                                    active
                                      ? "bg-primary-soft text-white shadow-button"
                                      : "text-[#4F4A68] hover:bg-hero-lilac hover:text-primary"
                                  }`}
                                >
                                  <span className="truncate">{label}</span>
                                </button>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                ) : (
                  <div className="rounded-[14px] border border-dashed border-border px-3 py-4 text-sm font-semibold text-[#7780A0]">
                    Henüz sohbet yok
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col p-5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <h2 className="flex items-center gap-2.5 text-lg font-semibold text-ink">
              <Bot size={22} className="text-primary" /> Gün Arkadaşım
            </h2>
            <p className="mt-1 hidden text-sm font-normal text-[#4F4A68] sm:block">
              Bugünkü görevlerini, XP/rank/streak durumunu ve son sohbet geçmişini kullanarak karar vermeni hızlandırır.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2.5">
          {quickPrompts.map((item) => {
            const Icon = item.icon;

            return (
              <button
                key={item.label}
                type="button"
                onClick={() => onSendMessage(item.text)}
                disabled={controlsDisabled}
                className="inline-flex h-10 grow basis-[8.5rem] items-center justify-center gap-2 whitespace-nowrap rounded-[14px] border border-border bg-white px-3 text-sm font-semibold text-ink transition hover:border-primary/30 hover:text-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Icon size={18} className="text-primary" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div
          ref={chatScrollRef}
          className="mt-4 min-h-[200px] max-h-[50svh] flex-1 overflow-y-auto rounded-[20px] border border-primary/10 bg-hero-lilac p-4 pr-2 xl:max-h-none xl:min-h-0 xl:overscroll-contain"
        >
          <div className="flex flex-col gap-3">
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex items-start gap-3 ${message.role === "user" ? "justify-end" : ""}`}
              >
                {message.role === "assistant" ? (
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-primary shadow-soft">
                    <Bot size={17} />
                  </span>
                ) : null}
                <div className={`flex max-w-[88%] flex-col ${message.role === "user" ? "items-end" : "items-start"}`}>
                  <div
                    className={`max-w-full rounded-[18px] px-4 py-3 text-sm font-medium leading-6 ${
                      message.role === "user" ? "bg-primary-soft text-white shadow-button" : "bg-white text-[#4F4A68] shadow-soft"
                    }`}
                  >
                    {message.role === "assistant" && message.animate ? (
                      <TypewriterMessage
                        content={message.content}
                        onDone={() => onFinishMessageAnimation(message.id)}
                        onTick={onScrollChatToBottom}
                      />
                    ) : (
                      <MessageText content={message.content} />
                    )}
                  </div>
                  {message.role === "assistant" && message.memoryAction ? <MemoryActionBlock action={message.memoryAction} /> : null}
                </div>
              </div>
            ))}
            {loading ? (
              <div className="flex items-start gap-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-primary shadow-soft">
                  <Bot size={17} />
                </span>
                <div className="rounded-[18px] bg-white px-4 py-3 text-sm font-semibold text-[#4F4A68] shadow-soft">
                  Düşünüyorum...
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {error ? (
          <p className="mt-2 rounded-[14px] bg-pink-50 px-3 py-2 text-xs font-semibold text-rose">
            {error}
          </p>
        ) : null}

        <div className="mt-3 flex h-12 items-center gap-2 rounded-[16px] border border-border bg-white px-3 shadow-soft max-xl:min-h-12">
          <MessageCircle size={18} className="shrink-0 text-[#7780A0]" />
          <input
            value={draft}
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onSendMessage();
            }}
            placeholder="Bugün ne yapayım?"
            disabled={controlsDisabled}
            className="min-w-0 flex-1 self-stretch bg-transparent text-sm font-medium outline-none placeholder:text-[#98A0B9]"
          />
          <button
            type="button"
            onClick={() => onSendMessage()}
            aria-label="Mesaj gönder"
            disabled={controlsDisabled || !draft.trim()}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary-soft text-white shadow-button transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50 max-xl:size-10"
          >
            <Send size={16} fill="currentColor" />
          </button>
        </div>
      </section>
    </Card>
  );
}
