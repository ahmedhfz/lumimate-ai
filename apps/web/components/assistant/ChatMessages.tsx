"use client";

import { memo, useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import { ErrorNotice, useLmReducedMotion } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import styles from "./assistant.module.css";
import type { ChatMemoryAction, ChatMessage } from "./types";

export const memorySettingsHref = "/dashboard/settings?tab=ai-memory";

/**
 * Lumi balonunun zemini. Mobilde (P2) balon doğrudan sayfa üstünde: buzlu cam kart. ≥1024'te (P3) cam sohbet
 * kartının içinde: cam içinde cam olmaz, iç yüzey (tint). Katmanlar CSS ile seçilir (SSR'da da doğru) ve
 * kanonik cam sınıflarını taşır; "Şeffaflığı azalt" kuralları bu sınıflara bağlıdır.
 */
function LumiSurface() {
  return (
    <>
      <span aria-hidden="true" className="glass-card pointer-events-none absolute inset-0 rounded-[inherit] lg:hidden" />
      <span
        aria-hidden="true"
        className="glass-tint pointer-events-none absolute inset-0 hidden rounded-[inherit] shadow-[inset_0_1px_0_var(--glass-hi)] lg:block"
      />
    </>
  );
}

function renderInline(text: string) {
  // Yalnız **kalın** biçimi desteklenir; geri kalan metin olduğu gibi yazılır.
  const parts: ReactNode[] = [];
  let cursor = 0;
  let index = 0;

  while (cursor < text.length) {
    const start = text.indexOf("**", cursor);
    if (start === -1) {
      parts.push(text.slice(cursor));
      break;
    }
    if (start > cursor) parts.push(text.slice(cursor, start));
    const end = text.indexOf("**", start + 2);
    const bold = end === -1 ? text.slice(start + 2) : text.slice(start + 2, end);
    if (bold) {
      parts.push(
        <strong key={`b-${index}`} className="font-[650]">
          {bold}
        </strong>,
      );
      index += 1;
    }
    cursor = end === -1 ? text.length : end + 2;
  }

  return parts;
}

function MessageText({ content }: { content: string }) {
  return (
    <>
      {content.split("\n").map((line, index) => (
        <span key={index} className={cn("block", index > 0 && "mt-[6px]")}>
          {renderInline(line)}
        </span>
      ))}
    </>
  );
}

/** Yeni cevabı harf harf yazar (en fazla ~6 sn); hareketi azalt açıkken metin anında görünür. */
function TypewriterText({ content, onDone, onTick }: { content: string; onDone: () => void; onTick: () => void }) {
  const reduceMotion = useLmReducedMotion();
  const [count, setCount] = useState(0);
  const callbacks = useRef({ onDone, onTick });

  useEffect(() => {
    callbacks.current = { onDone, onTick };
  }, [onDone, onTick]);

  useEffect(() => {
    if (reduceMotion) {
      callbacks.current.onDone();
      return;
    }
    const step = Math.max(1, Math.ceil(content.length / 400));
    let shown = 0;
    const timer = window.setInterval(() => {
      shown = Math.min(content.length, shown + step);
      setCount(shown);
      callbacks.current.onTick();
      if (shown >= content.length) {
        window.clearInterval(timer);
        callbacks.current.onDone();
      }
    }, 16);
    return () => window.clearInterval(timer);
  }, [content, reduceMotion]);

  const visible = reduceMotion ? content : content.slice(0, count);
  return (
    <>
      <MessageText content={visible} />
      {visible.length < content.length ? (
        <span aria-hidden="true" className="ml-[2px] inline-block h-[16px] w-[3px] translate-y-[3px] animate-pulse rounded-full bg-[var(--pri)]" />
      ) : null}
    </>
  );
}

function MemoryNote({ action, onRevealEnd }: { action: ChatMemoryAction; onRevealEnd?: () => void }) {
  const reduceMotion = useLmReducedMotion();
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const detailRef = useRef<HTMLParagraphElement>(null);
  const revealEndRef = useRef(onRevealEnd);
  const prefix = action.kind === "forget" ? "Kaldırıldı" : "Kaydedildi";

  useEffect(() => {
    revealEndRef.current = onRevealEnd;
  }, [onRevealEnd]);

  // Açılan not görünür alana getirilir (webde kart içi kaydırma, mobilde sayfa; sabit yazma alanı payı html
  // scroll-padding'inde). Son mesajın notuysa sohbetin sonuna inilir ki altındaki hızlı komutlar yarım kalmasın.
  useEffect(() => {
    if (!open) return;
    if (revealEndRef.current) {
      revealEndRef.current();
      return;
    }
    detailRef.current?.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "instant" : "smooth" });
  }, [open, reduceMotion]);

  return (
    <div className="flex max-w-full flex-col items-start gap-[6px]">
      {/* P2/P3 "Bellek güncellendi · Yönet": sol parça notu açar (ne kaydedildi), "Yönet" bellek ayarlarına gider. */}
      <div className="inline-flex h-[32px] max-w-full items-center rounded-full border border-[rgba(55,201,120,0.5)] bg-[rgba(55,201,120,0.14)] text-[12px] font-semibold text-[var(--ink)] lg:h-[44px] lg:text-[13px]">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailId}
          onClick={() => setOpen((value) => !value)}
          className="relative inline-flex h-full items-center gap-[6px] rounded-l-full pl-[11px] focus-visible:outline-offset-[-3px] pr-[4px] after:absolute after:inset-x-0 after:inset-y-[-8px] after:content-[''] lg:pl-[14px] lg:after:inset-y-[-2px]"
        >
          <SolarIcon name="check" size={16} color="var(--ok-text)" />
          {action.label}
        </button>
        <span aria-hidden="true">·</span>
        <Link
          href={memorySettingsHref}
          className="relative inline-flex h-full items-center rounded-r-full pl-[4px] focus-visible:outline-offset-[-3px] pr-[11px] after:absolute after:inset-x-0 after:inset-y-[-8px] after:content-[''] lg:pr-[14px] lg:after:inset-y-[-2px]"
        >
          Yönet
        </Link>
      </div>
      {open ? (
        <p
          ref={detailRef}
          id={detailId}
          className="m-0 max-w-full scroll-mb-[12px] break-words rounded-[14px] border border-[rgba(55,201,120,0.5)] bg-[rgba(55,201,120,0.14)] px-[12px] py-[8px] text-[13px] font-medium leading-[18px] text-[var(--ink)]"
        >
          {prefix}: {action.content}
        </p>
      ) : null}
    </div>
  );
}

function LumiBubble({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "relative m-0 rounded-[20px_20px_20px_6px] px-[calc(15px*var(--dS))] py-d-12 text-[15px] leading-[22px] text-[var(--ink)] lg:px-[16px] lg:py-[12px]",
        className,
      )}
    >
      <LumiSurface />
      <div className="relative whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

function TypingIndicator() {
  return (
    <div className="lm-rise relative flex gap-[5px] self-start rounded-[20px_20px_20px_6px] px-d-16 py-d-14 lg:px-[16px] lg:py-[14px]">
      <LumiSurface />
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          aria-hidden="true"
          className="relative size-[7px] rounded-full bg-[var(--pri)]"
          style={{ animation: `lmDot 1.1s ${delay}ms ease-in-out infinite` }}
        />
      ))}
    </div>
  );
}

type ChatMessageListProps = {
  messages: ChatMessage[];
  /** Kaydedilmeyen ilk Lumi mesajı (karşılama); null ise gösterilmez. */
  greeting: string | null;
  /** Geçmiş ilk kez yüklenirken. */
  initialLoading: boolean;
  /** Cevap bekleniyor ("Lumi yazıyor"). */
  typing: boolean;
  error: string;
  /** Geçmiş okunamadıysa: ortak hata notu (ErrorNotice) ve "Tekrar dene". Yoksa hata (gönderim) sohbet içi nottur. */
  onRetry?: () => void;
  /** Geçmiş yeniden okunuyor (onRetry ile): not ve odaktaki düğme yerinde kalır, iskelet gösterilmez. */
  retrying?: boolean;
  onFinishAnimation: (messageId: string) => void;
  onTick: () => void;
  /** Son mesajın bellek notu açılınca sohbetin sonuna kaydırır. */
  onRevealEnd: () => void;
};

// Mesaj akışı. Ekran okuyucu duyuruları (yeni cevap, yazıyor, hata) ekrandaki ayrı canlı bölgeden yapılır;
// daktilo efekti her harfte okunmasın diye bu liste canlı bölge değildir. memo: yazma alanındaki her tuş vuruşu
// ekranı yeniden çizer; uzun sohbette bütün balonlar yeniden render olmasın (callback'ler kararlı verilir).
export const ChatMessageList = memo(function ChatMessageList({
  messages,
  greeting,
  initialLoading,
  typing,
  error,
  onRetry,
  retrying = false,
  onFinishAnimation,
  onTick,
  onRevealEnd,
}: ChatMessageListProps) {
  const lastId = messages[messages.length - 1]?.id;
  const historyFailed = Boolean(onRetry) && (Boolean(error) || retrying);

  return (
    <div className="flex flex-col gap-[12px]">
      {initialLoading && !messages.length && !retrying ? <ChatSkeleton /> : null}

      {greeting ? (
        <div className="lm-rise flex max-w-[88%] flex-col self-start lg:max-w-[78%]">
          <LumiBubble>{greeting}</LumiBubble>
        </div>
      ) : null}

      {messages.map((message) =>
        message.role === "user" ? (
          <p
            key={message.id}
            className="lm-rise m-0 max-w-[82%] self-end whitespace-pre-wrap break-words rounded-[20px_20px_6px_20px] bg-[var(--pri)] px-[15px] py-[12px] text-[15px] font-medium leading-[22px] text-[var(--on-pri)] shadow-[0_14px_28px_-14px_rgba(109,74,255,0.8)] [overflow-wrap:anywhere] lg:max-w-[72%] lg:px-[16px]"
          >
            {message.content}
          </p>
        ) : (
          <div key={message.id} className="lm-rise flex max-w-[88%] flex-col items-start gap-d-8 self-start lg:max-w-[78%] lg:gap-[8px]">
            <LumiBubble>
              {message.animate ? (
                <TypewriterText
                  content={message.content}
                  onDone={() => onFinishAnimation(message.id)}
                  onTick={onTick}
                />
              ) : (
                <MessageText content={message.content} />
              )}
            </LumiBubble>
            {message.memoryAction ? (
              <MemoryNote
                action={message.memoryAction}
                onRevealEnd={message.id === lastId && !typing ? onRevealEnd : undefined}
              />
            ) : null}
          </div>
        ),
      )}

      {typing ? <TypingIndicator /> : null}

      {historyFailed && onRetry ? (
        // Okuma hatası: diğer ekranlarla aynı not. Zemin balonlarla aynı katman (mobilde cam kart, ≥1024 kart içi tint);
        // duyuru ekranın canlı bölgesinden yapıldığı için not ayrıca alert değildir.
        <div className="relative rounded-[24px]">
          <LumiSurface />
          <ErrorNotice
            surface="none"
            announce={false}
            title={error || "Sohbet geçmişi yüklenemedi."}
            description={null}
            onRetry={onRetry}
            retrying={retrying}
            className="relative p-d-16"
          />
        </div>
      ) : error ? (
        <ErrorNote message={error} className="max-w-[88%] self-start lg:max-w-[78%]" />
      ) : null}
    </div>
  );
});

/** Geçmiş ilk kez yüklenirken: diğer ekranlardaki iskelet kalıbı (balon biçiminde soluk çubuklar). */
function ChatSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-[12px]">
      <span className="sr-only">Sohbet yükleniyor…</span>
      <div aria-hidden="true" className="relative flex w-[72%] max-w-[420px] flex-col gap-[8px] self-start rounded-[20px_20px_20px_6px] px-[15px] py-[15px]">
        <LumiSurface />
        <span className="relative block h-[10px] w-full rounded-full bg-lm-track motion-safe:animate-pulse" />
        <span className="relative block h-[10px] w-3/5 rounded-full bg-lm-track motion-safe:animate-pulse" />
      </div>
      <span
        aria-hidden="true"
        className="block h-[44px] w-[46%] max-w-[280px] self-end rounded-[20px_20px_6px_20px] bg-[var(--pri-soft)] motion-safe:animate-pulse"
      />
      <div aria-hidden="true" className="relative flex w-[60%] max-w-[360px] flex-col gap-[8px] self-start rounded-[20px_20px_20px_6px] px-[15px] py-[15px]">
        <LumiSurface />
        <span className="relative block h-[10px] w-4/5 rounded-full bg-lm-track motion-safe:animate-pulse" />
      </div>
    </div>
  );
}

/**
 * Gül renkli işlem hatası notu (gönderim hatası sohbet akışında, sohbet açma hatası geçmiş panelinde). Okuma hatası
 * ("Tekrar dene"li) bu not değil, ortak ErrorNotice'tir.
 */
export function ErrorNote({ message, role, className }: { message: string; role?: "alert"; className?: string }) {
  return (
    <div
      role={role}
      className={cn(
        styles.errorNote,
        "flex flex-wrap items-center gap-x-[4px] rounded-[14px] py-[4px] pl-[12px] pr-[4px] text-[13px] font-semibold leading-[18px]",
        className,
      )}
    >
      <p className="m-0 py-[5px] pr-[8px]">{message}</p>
    </div>
  );
}
