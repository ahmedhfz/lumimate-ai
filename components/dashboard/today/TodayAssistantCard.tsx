import { type RefObject, useEffect, useState } from "react";
import Link from "next/link";
import { BookMarked, Bot, Check, ChevronRight, Leaf, ListTodo, MessageCircle, Send } from "lucide-react";
import { Card } from "@/components/ui/Card";
import type { TodayChatMessage, TodayMemoryAction } from "@/components/dashboard/today/types";

const quickPrompts = [
  { label: "Günü sadeleştir", icon: ListTodo, text: "Bugünümü sadeleştir." },
  { label: "1 görev seç", icon: Check, text: "Bugün sadece 1 görev seç." },
  { label: "Nefes molası", icon: Leaf, text: "Kısa bir nefes molası başlat." },
];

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
  draft: string;
  loading: boolean;
  error: string;
  chatScrollRef: RefObject<HTMLDivElement | null>;
  onDraftChange: (value: string) => void;
  onSendMessage: (text?: string) => void | Promise<void>;
  onFinishMessageAnimation: (messageId: string) => void;
  onScrollChatToBottom: () => void;
};

export function TodayAssistantCard({
  messages,
  draft,
  loading,
  error,
  chatScrollRef,
  onDraftChange,
  onSendMessage,
  onFinishMessageAnimation,
  onScrollChatToBottom,
}: TodayAssistantCardProps) {
  return (
    <Card className="flex min-h-[620px] flex-col p-5 lg:h-full lg:min-h-0" padding="none">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="flex items-center gap-2.5 text-lg font-semibold text-ink">
            <Bot size={22} className="text-primary" /> Gün Arkadaşım
          </h2>
          <p className="mt-1 text-sm font-normal text-[#4F4A68]">
            Bugünkü görevlerini, XP/rank/streak durumunu ve son sohbet geçmişini kullanarak karar vermeni hızlandırır.
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-2.5 xl:grid-cols-3">
        {quickPrompts.map((item) => {
          const Icon = item.icon;

          return (
            <button
              key={item.label}
              type="button"
              onClick={() => onSendMessage(item.text)}
              disabled={loading}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-[14px] border border-border bg-white text-sm font-semibold text-ink transition hover:border-primary/30 hover:text-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Icon size={18} className="text-primary" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div
        ref={chatScrollRef}
        className="mt-4 min-h-[360px] max-h-[60vh] flex-1 overflow-y-auto overscroll-contain rounded-[20px] border border-primary/10 bg-hero-lilac p-4 pr-2 lg:max-h-none lg:min-h-0"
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
                  className={`max-w-full rounded-[18px] px-4 py-3 text-sm font-medium leading-6 ${message.role === "user"
                      ? "bg-primary-soft text-white shadow-button"
                      : "bg-white text-[#4F4A68] shadow-soft"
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
                {message.role === "assistant" && message.memoryAction ? (
                  <MemoryActionBlock action={message.memoryAction} />
                ) : null}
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

      <div className="mt-3 flex h-12 items-center gap-2 rounded-[16px] border border-border bg-white px-3 shadow-soft">
        <MessageCircle size={18} className="shrink-0 text-[#7780A0]" />
        <input
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") onSendMessage();
          }}
          placeholder="Bugün ne yapayım?"
          disabled={loading}
          className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none placeholder:text-[#98A0B9]"
        />
        <button
          type="button"
          onClick={() => onSendMessage()}
          aria-label="Mesaj gönder"
          disabled={loading || !draft.trim()}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary-soft text-white shadow-button transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send size={16} fill="currentColor" />
        </button>
      </div>
    </Card>
  );
}
