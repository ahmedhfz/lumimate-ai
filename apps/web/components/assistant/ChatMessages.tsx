"use client";

import { memo, useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import { ErrorNotice, useLmReducedMotion } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { ActionCards } from "./ActionCard";
import styles from "./assistant.module.css";
import { canRegenerateReply, parseInline, parseMessageBlocks } from "./chat-format";
import type { ChatMemoryAction, ChatMessage, ChatPending, ChatPendingPhase } from "./types";
import type { AssistantActionsState } from "./use-assistant-actions";
import { WebSourceList } from "./WebSourceList";

/** Eski sohbetlerdeki "Bellek güncellendi · Yönet" notu ve yan paneldeki "Belleği yönet": Ayarlar › AI, bellek paneli açık. */
export const memorySettingsHref = "/dashboard/settings?tab=ai-memory&open=memory";

/** Bu kadar beklemeden sonra "Lumi düşünüyor" yerine uzun bekleme metni gösterilir. */
const SLOW_REPLY_MS = 6_000;
const COPY_FEEDBACK_MS = 2_000;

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

/** Satır içi biçim (chat-format parseInline): **kalın** ve `kod`; geri kalan metin olduğu gibi. */
function renderInline(text: string) {
  return parseInline(text).map((segment, index) =>
    segment.kind === "bold" ? (
      <strong key={index} className="font-semibold">
        {segment.text}
      </strong>
    ) : segment.kind === "code" ? (
      <code
        key={index}
        className="rounded-[6px] bg-[var(--track)] px-[5px] py-px font-mono text-[0.88em] [-webkit-box-decoration-break:clone] [box-decoration-break:clone]"
      >
        {segment.text}
      </code>
    ) : (
      segment.text
    ),
  );
}

/**
 * Cevap metni (chat-format parseMessageBlocks): madde ve numaralı satırlar asılı girintiyle (devam satırı işaretin
 * altından değil metnin hizasından başlar), başlık kalın, tablo satırları "·" ile, kod çiti işaretsiz soluk blok.
 */
function MessageText({ content }: { content: string }) {
  const blocks = parseMessageBlocks(content);
  return (
    <>
      {blocks.map((block, index) => {
        const spacing = index > 0 && "mt-[6px]";
        switch (block.kind) {
          case "gap":
            return <span key={index} aria-hidden="true" className={cn("block", spacing)} />;
          case "heading":
            return (
              <span key={index} className={cn("block font-semibold", spacing)}>
                {renderInline(block.text)}
              </span>
            );
          case "item":
            return (
              <span key={index} className={cn("flex gap-[6px]", spacing)}>
                <span
                  aria-hidden={block.ordered ? undefined : "true"}
                  className={cn("flex-none tabular-nums", block.ordered ? "min-w-[1.2em]" : "w-[0.8em] text-center")}
                >
                  {block.marker}
                </span>
                <span className="min-w-0 flex-1">{renderInline(block.text)}</span>
              </span>
            );
          case "row":
            return (
              <span key={index} className={cn("block", block.header && "font-semibold", spacing)}>
                {block.cells.map((cell, cellIndex) => (
                  <span key={cellIndex}>
                    {cellIndex > 0 ? <span aria-hidden="true" className="text-[var(--ink2)]"> · </span> : null}
                    {renderInline(cell)}
                  </span>
                ))}
              </span>
            );
          case "code":
            return (
              <code
                key={index}
                className={cn("block rounded-[12px] bg-[var(--track)] px-[10px] py-[8px] font-mono text-[13px] leading-[19px]", spacing)}
              >
                {block.lines.join("\n")}
              </code>
            );
          default:
            return (
              <span key={index} className={cn("block", spacing)}>
                {renderInline(block.text)}
              </span>
            );
        }
      })}
    </>
  );
}

/** Akan cevap: metin parça parça büyür; her büyümede (kullanıcı sondaysa) sohbet aşağı izlenir. */
function StreamingText({ content, onTick }: { content: string; onTick: () => void }) {
  const tickRef = useRef(onTick);

  useEffect(() => {
    tickRef.current = onTick;
  }, [onTick]);

  useEffect(() => {
    tickRef.current();
  }, [content]);

  return (
    <>
      <MessageText content={content} />
      <span aria-hidden="true" className={cn(styles.caret, "ml-[2px] inline-block h-[16px] w-[3px] translate-y-[3px] rounded-full bg-[var(--pri)]")} />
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
  // scroll-padding'inde). Son mesajın notuysa sohbetin sonuna inilir ki altındaki içerik yarım kalmasın.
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
      <div className="inline-flex h-[32px] max-w-full items-center rounded-full border border-[rgba(55,201,120,0.5)] bg-[rgba(55,201,120,0.14)] text-lm-footnote font-medium text-[var(--ink)] lg:h-[44px]">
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
          className="m-0 max-w-full scroll-mb-[12px] break-words rounded-[14px] border border-[rgba(55,201,120,0.5)] bg-[rgba(55,201,120,0.14)] px-[12px] py-[8px] text-lm-footnote font-medium text-[var(--ink)]"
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
        "relative m-0 rounded-[20px_20px_20px_6px] px-[calc(15px*var(--dS))] py-d-12 text-[var(--ink)] lg:px-[16px] lg:py-[12px]",
        className,
      )}
    >
      <LumiSurface />
      <div className="relative whitespace-pre-wrap break-words text-lm-body [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

/**
 * Cevap beklenirken: üç nokta ve ne olduğunu söyleyen etiket; uzun beklemede metin değişir. Lumi bir araç
 * çalıştırırken etiket aracın durumudur ("Görevlere bakıyor…").
 */
function TypingIndicator({
  phase,
  startedAt,
  toolLabel,
}: {
  phase: ChatPendingPhase;
  startedAt: number;
  toolLabel?: string;
}) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (phase === "remote") return;
    const timer = window.setTimeout(() => setSlow(true), Math.max(0, SLOW_REPLY_MS - (Date.now() - startedAt)));
    return () => window.clearTimeout(timer);
  }, [phase, startedAt]);

  const label =
    toolLabel ??
    (phase === "remote" ? "Lumi hâlâ yanıtlıyor…" : slow ? "Biraz uzun sürdü, hâlâ çalışıyorum…" : "Lumi düşünüyor…");

  return (
    <div className="lm-rise relative flex items-center gap-[10px] self-start rounded-[20px_20px_20px_6px] px-d-16 py-d-12 lg:px-[16px] lg:py-[12px]">
      <LumiSurface />
      <span aria-hidden="true" className="relative flex gap-[5px]">
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="relative size-[7px] rounded-full bg-[var(--pri)]"
            style={{ animation: `lmDot 1.1s ${delay}ms ease-in-out infinite` }}
          />
        ))}
      </span>
      {/* Duyuru ekranın canlı bölgesinden yapılır; görünür etiket ayrıca okunmaz. */}
      <span aria-hidden="true" className="relative text-lm-footnote font-medium text-[var(--ink2)]">
        {label}
      </span>
    </div>
  );
}

/** Kullanıcı balonunun altındaki not: "Gönderilemedi · Tekrar dene" / "Yanıt alınamadı · Tekrar dene" / "Durduruldu". */
function FailureNote({
  message,
  onRetry,
  disabled,
}: {
  message: ChatMessage;
  onRetry?: () => void;
  disabled: boolean;
}) {
  const failure = message.failure;
  if (!failure) return null;
  const canRetry = Boolean(onRetry) && failure.retryable;
  const label =
    failure.kind === "stopped"
      ? "Durduruldu"
      : !failure.retryable
        ? failure.message
        : failure.kind === "send"
          ? "Gönderilemedi"
          : "Yanıt alınamadı";

  return (
    <div className="flex max-w-[82%] flex-wrap items-center justify-end gap-x-[4px] self-end text-lm-footnote font-medium lg:max-w-[72%]">
      <span className={cn(styles.failureText, "inline-flex items-center gap-[6px] py-[4px] text-right")}>
        <SolarIcon name="danger-triangle" size={15} />
        {label}
      </span>
      {canRetry ? (
        <>
          <span aria-hidden="true" className="text-[var(--ink2)]">
            ·
          </span>
          <button
            type="button"
            onClick={onRetry}
            disabled={disabled}
            aria-label={`Tekrar dene: ${message.content.slice(0, 60)}`}
            className="lm-link min-h-[44px] px-[6px] text-lm-footnote"
          >
            Tekrar dene
          </button>
        </>
      ) : null}
    </div>
  );
}

/** Lumi balonunun altındaki eylemler: Kopyala (her zaman) ve Yeniden yanıtla (son cevapta; bir AI hakkı kullanır). */
function ReplyActions({
  message,
  regenerate,
  compact = false,
}: {
  message: ChatMessage;
  regenerate?: { onConfirm: () => void; disabled: boolean; remaining: number | null };
  /** Eski cevabın üzerine gelince beliren eylemi: yalnız ikon (balonun yanında; yer kaplamaz). */
  compact?: boolean;
}) {
  const [copyState, setCopyState] = useState<"idle" | "done" | "failed">("idle");
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (copyState === "idle") return;
    const timer = window.setTimeout(() => setCopyState("idle"), COPY_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopyState("done");
    } catch {
      setCopyState("failed");
    }
  };

  if (confirming && regenerate) {
    return (
      <div role="group" aria-label="Yeniden yanıtla" className="flex flex-wrap items-center gap-x-[4px] text-lm-footnote font-medium">
        <span className="py-[4px] pl-[6px] pr-[2px] text-[var(--ink2)]">
          1 AI hakkı kullanır{regenerate.remaining !== null ? ` · kalan ${regenerate.remaining}` : ""}
        </span>
        <button type="button" className="lm-link min-h-[44px] px-[6px] text-lm-footnote text-[var(--ink2)]" onClick={() => setConfirming(false)}>
          Vazgeç
        </button>
        <button
          ref={confirmRef}
          type="button"
          aria-label="Yeniden yanıtla, 1 AI hakkı kullanır"
          className="lm-link min-h-[44px] px-[6px] text-lm-footnote"
          disabled={regenerate.disabled}
          onClick={() => {
            setConfirming(false);
            regenerate.onConfirm();
          }}
        >
          Yanıtla
        </button>
      </div>
    );
  }

  const copyStatus = copyState === "done" ? "Cevap kopyalandı" : copyState === "failed" ? "Cevap kopyalanamadı" : "";

  if (compact) {
    const copyLabel = copyState === "done" ? "Kopyalandı" : copyState === "failed" ? "Kopyalanamadı" : "Kopyala";
    return (
      <>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={copyLabel}
          title={copyLabel}
          className="lm-ib lm-hv border-0 bg-transparent text-[var(--ink2)]"
        >
          <SolarIcon name={copyState === "done" ? "check" : "document-text"} size={17} />
        </button>
        <span className="sr-only" role="status">
          {copyStatus}
        </span>
      </>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-[2px] text-lm-footnote font-medium">
      <button type="button" onClick={() => void copy()} className="lm-link min-h-[44px] gap-[6px] px-[6px] text-lm-footnote text-[var(--ink2)]">
        <SolarIcon name={copyState === "done" ? "check" : "document-text"} size={16} />
        {copyState === "done" ? "Kopyalandı" : copyState === "failed" ? "Kopyalanamadı" : "Kopyala"}
      </button>
      {regenerate ? (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          disabled={regenerate.disabled}
          className="lm-link min-h-[44px] gap-[6px] px-[6px] text-lm-footnote text-[var(--ink2)]"
        >
          <SolarIcon name="restart" size={16} />
          Yeniden yanıtla
        </button>
      ) : null}
      <span className="sr-only" role="status">
        {copyStatus}
      </span>
    </div>
  );
}

type ChatMessageListProps = {
  messages: ChatMessage[];
  /** Kaydedilmeyen ilk Lumi mesajı (karşılama); null ise gösterilmez. */
  greeting: string | null;
  /** Geçmiş ilk kez yüklenirken. */
  initialLoading: boolean;
  /**
   * Cevap bekleniyor (düşünüyor / araç çalışıyor / başka yerde üretiliyor); akış başlayınca gösterge balona dönüşür,
   * metin akarken araç çalışırsa akan cevabın altında yeniden görünür.
   */
  pending: ChatPending | null;
  error: string;
  /** Geçmiş okunamadıysa: ortak hata notu (ErrorNotice) ve "Tekrar dene". Yoksa hata (gönderim) sohbet içi nottur. */
  onRetry?: () => void;
  /** Geçmiş yeniden okunuyor (onRetry ile): not ve odaktaki düğme yerinde kalır, iskelet gösterilmez. */
  retrying?: boolean;
  /** Başarısız son kullanıcı mesajını aynı metinle yeniden gönderir. */
  onRetryMessage: (messageId: string) => void;
  /** Son Lumi cevabını yeniden üretir; null: şu an yapılamaz (bekleniyor, hak yok, bellek cevabı). */
  onRegenerate: (() => void) | null;
  /** Kalan günlük hak (bilinmiyorsa null): "Yeniden yanıtla" onayında gösterilir. */
  remaining: number | null;
  /** Cevap beklenirken ya da hak bitmişken mesaj eylemleri kapalı. */
  actionsDisabled: boolean;
  onTick: () => void;
  /** Son mesajın bellek notu açılınca sohbetin sonuna kaydırır. */
  onRevealEnd: () => void;
  /** Eylem kartlarının süren istekleri, notları ve kararları (onayla / vazgeç / geri al). */
  actionState: AssistantActionsState;
};

// Mesaj akışı. Ekran okuyucu duyuruları (yeni cevap, düşünüyor, hata) ekrandaki ayrı canlı bölgeden yapılır; akan
// metin her parçada okunmasın diye bu liste canlı bölge değildir. memo: yazma alanındaki her tuş vuruşu ekranı
// yeniden çizer; uzun sohbette bütün balonlar yeniden render olmasın (callback'ler kararlı verilir).
export const ChatMessageList = memo(function ChatMessageList({
  messages,
  greeting,
  initialLoading,
  pending,
  error,
  onRetry,
  retrying = false,
  onRetryMessage,
  onRegenerate,
  remaining,
  actionsDisabled,
  onTick,
  onRevealEnd,
  actionState,
}: ChatMessageListProps) {
  const last = messages[messages.length - 1];
  const historyFailed = Boolean(onRetry) && (Boolean(error) || retrying);
  // Metni akan cevap: gösterge balona dönüşür. Kart metinden önce gelirse cevap boş metinle açılır; gösterge kalır.
  const streaming = messages.some((message) => message.streaming && message.content.length > 0);

  return (
    <div className="flex flex-col gap-[12px]">
      {initialLoading && !messages.length && !retrying ? <ChatSkeleton /> : null}

      {greeting ? (
        <div className="lm-rise flex max-w-[88%] flex-col self-start lg:max-w-[78%]">
          <LumiBubble>{greeting}</LumiBubble>
        </div>
      ) : null}

      {messages.map((message) => {
        const isLast = message.id === last?.id;

        if (message.role === "user") {
          return (
            <div key={message.id} className="flex flex-col items-end gap-[2px]">
              <p
                className={cn(
                  "lm-rise m-0 max-w-[82%] self-end whitespace-pre-wrap break-words rounded-[20px_20px_6px_20px] bg-[var(--pri)] px-[15px] py-[12px] text-lm-body text-[var(--on-pri)] shadow-[var(--pri-shadow)] [overflow-wrap:anywhere] lg:max-w-[72%] lg:px-[16px]",
                  message.failure && "opacity-80",
                )}
              >
                {message.content}
              </p>
              <FailureNote
                message={message}
                onRetry={isLast ? () => onRetryMessage(message.id) : undefined}
                disabled={actionsDisabled}
              />
            </div>
          );
        }

        const hasText = message.content.trim().length > 0;
        const showActions = !message.streaming && hasText;
        const cards = message.actions?.length ? message.actions : null;
        const sources = !message.streaming && message.sources?.length ? message.sources : null;
        // Eylem kartlı cevap yeniden yanıtlanmaz (yapılan iş ikinci kez yapılmasın); Kopyala kalır.
        const regenerate =
          isLast && onRegenerate && canRegenerateReply(message)
            ? { onConfirm: onRegenerate, disabled: actionsDisabled, remaining }
            : undefined;

        return (
          <div
            key={message.id}
            className={cn(
              styles.reply,
              "lm-rise relative flex flex-col items-start gap-d-8 self-start lg:max-w-[78%] lg:gap-[8px]",
              // Kartlı ya da kaynaklı cevapta sütun genişler: kartlar ve kaynak kartı telefonda tam genişlik (kaynak
              // başlıkları erken kesilmesin), balon yine %88.
              cards || sources ? "w-full" : "max-w-[88%]",
            )}
          >
            {hasText ? (
              <LumiBubble className={cards || sources ? "max-w-[88%] lg:max-w-none" : undefined}>
                {message.streaming ? <StreamingText content={message.content} onTick={onTick} /> : <MessageText content={message.content} />}
              </LumiBubble>
            ) : null}
            {message.stopped ? (
              <span className="inline-flex items-center gap-[6px] text-lm-footnote font-medium text-[var(--ink2)]">
                <SolarIcon name="info-circle" size={15} />
                Durduruldu
              </span>
            ) : null}
            {sources ? <WebSourceList sources={sources} /> : null}
            {message.memoryAction ? (
              <MemoryNote
                action={message.memoryAction}
                onRevealEnd={isLast && !pending ? onRevealEnd : undefined}
              />
            ) : null}
            {cards ? (
              <ActionCards actions={cards} state={actionState} animateInitial={Boolean(message.streaming) && hasText} />
            ) : null}
            {showActions ? (
              isLast ? (
                // Son cevabın eylemleri hep görünür, balonun altında.
                <div className="-ml-[6px] -mt-[6px]">
                  <ReplyActions message={message} regenerate={regenerate} />
                </div>
              ) : (
                // Eski cevapta yalnız Kopyala: fareli cihazda üzerine gelince/odakta, ≥1024'te sütunun yanında belirir
                // (yer kaplamaz; mesaj aralıkları eşit kalır). Dokunmatikte yok (metin uzun basarak seçilir).
                <div className={styles.hoverActions}>
                  <ReplyActions message={message} compact />
                </div>
              )
            ) : null}
          </div>
        );
      })}

      {pending && (!streaming || pending.toolLabel) ? (
        <TypingIndicator
          key={`${pending.phase}-${pending.startedAt}`}
          phase={pending.phase}
          startedAt={pending.startedAt}
          toolLabel={pending.toolLabel}
        />
      ) : null}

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
 * Gül renkli işlem hatası notu (sohbet düzeyi hata: yeniden yanıtlama, sohbet yönetimi). Okuma hatası ("Tekrar dene"li)
 * bu not değil, ortak ErrorNotice'tir; mesaj gönderim hatası kullanıcı balonunun altındaki FailureNote'tur.
 */
export function ErrorNote({ message, role, className }: { message: string; role?: "alert"; className?: string }) {
  return (
    <div
      role={role}
      className={cn(
        styles.errorNote,
        "flex flex-wrap items-center gap-x-[4px] rounded-[14px] py-[4px] pl-[12px] pr-[4px] text-lm-footnote font-medium",
        className,
      )}
    >
      <p className="m-0 py-[5px] pr-[8px]">{message}</p>
    </div>
  );
}
