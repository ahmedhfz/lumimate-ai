"use client";

import { useId, useRef, type FormEvent, type ReactNode } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { ShellBottomDock } from "@/components/layout/shell-actions";
import { cn } from "@/lib/utils";
import { CHAT_MESSAGE_MAX_LENGTH } from "./chat-format";

// Sayaç sınıra bu kadar kala görünür (yapıştırılan uzun metin sessizce kesilmesin; kullanıcı sınırı görsün).
const COUNTER_FROM = CHAT_MESSAGE_MAX_LENGTH - 200;

type ChatComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  /** Gönder kapalı (cevap bekleniyor ya da geçmiş yükleniyor). Yazı alanı açık kalır, odak kaybolmaz. */
  busy: boolean;
  /** glass = sayfa üstünde (mobil, P2 .lgC), tint = cam sohbet kartının içinde (web, P3 .lgT). */
  surface: "glass" | "tint";
};

// Mesaj yazma alanı: "Bugün ne yapayım?" + "Mesaj gönder". Enter gönderir (form submit).
export function ChatComposer({ value, onChange, onSubmit, busy, surface }: ChatComposerProps) {
  const inputId = useId();
  const counterId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const empty = value.trim().length === 0;
  const canSend = !busy && !empty;
  const showCounter = value.length >= COUNTER_FROM;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSend) {
      // Gönder butonu prototipteki gibi hep dolu görünür; alan boşken basılırsa yazma alanına götürür.
      if (empty) inputRef.current?.focus();
      return;
    }
    // Klavyeyle gönder butonuna gelinip basıldıysa sonraki mesaj için odak yazma alanına döner.
    const fromButton = document.activeElement === sendRef.current;
    onSubmit();
    if (fromButton) inputRef.current?.focus();
  };

  return (
    <form
      onSubmit={handleSubmit}
      // Adlı form = yer işareti: mobilde alan kabuğun alt katman yuvasında, main'in dışındadır; ekran okuyucu
      // kullanıcısı yer işaretleriyle doğrudan buraya atlayabilir.
      aria-label="Lumi'ye mesaj"
      className={cn(
        "relative flex h-[56px] items-center gap-[8px] rounded-full pl-[18px] pr-[6px] transition-[border-color,box-shadow] duration-200",
        surface === "glass" ? "glass-control lm-glass-chrome" : "glass-tint shadow-[inset_0_1px_0_var(--glass-hi)]",
        // Odak halkası kapsayıcıda (alanın kendi halkası hapın içinde sıkışık durur).
        "focus-within:border-[var(--pri)] focus-within:shadow-[0_0_0_3px_rgba(109,74,255,0.18)]",
      )}
    >
      <label htmlFor={inputId} className="sr-only">
        Mesaj
      </label>
      <input
        ref={inputRef}
        id={inputId}
        className="lm-in focus-visible:outline-none"
        type="text"
        placeholder="Bugün ne yapayım?"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={CHAT_MESSAGE_MAX_LENGTH}
        aria-describedby={showCounter ? counterId : undefined}
        autoComplete="off"
        enterKeyHint="send"
      />
      {showCounter ? (
        <span id={counterId} className="lm-mut flex-none text-lm-caption font-medium tabular-nums">
          <span aria-hidden="true">
            {value.length}/{CHAT_MESSAGE_MAX_LENGTH}
          </span>
          <span className="sr-only">
            {CHAT_MESSAGE_MAX_LENGTH} karakterden {value.length} karakter kullanıldı
          </span>
        </span>
      ) : null}
      <button
        ref={sendRef}
        type="submit"
        aria-label="Mesaj gönder"
        // Pasifken de odaklanabilir ve prototipteki dolu görünümde kalır (P2/P3); gönderimi handleSubmit engeller.
        aria-disabled={!canSend || undefined}
        // Fare/dokunuşla gönderirken odak yazma alanında kalır (mobilde klavye kapanıp yeniden açılmaz).
        onMouseDown={(event) => event.preventDefault()}
        className={cn(
          "lm-ib border-0 bg-[var(--pri)] text-[var(--on-pri)] shadow-[0_10px_20px_-10px_rgba(109,74,255,0.8)]",
          busy && "cursor-progress",
        )}
      >
        <SolarIcon name="plane" variant="bold" size={18} />
      </button>
    </form>
  );
}

/**
 * Mobil (<1024) yazma alanı: P2'deki gibi alt nav'ın hemen üstünde sabit. Kabuğun alt katman yuvasına portal edilir:
 * DOM'da sohbetten sonra, alt nav'dan önce (Tab sırası içerik → yazma alanı → nav). Konum, yan boşluk (güvenli alan
 * dahil), solma bandının üstündeki katman ve yazma alanının üstüne çıkan scroll-padding kabuktan gelir.
 */
export function MobileComposerDock({ children }: { children: ReactNode }) {
  return <ShellBottomDock>{children}</ShellBottomDock>;
}
