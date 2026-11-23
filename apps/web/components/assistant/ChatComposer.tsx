"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { SolarIcon } from "@/components/icons/solar";
import { ShellBottomDock } from "@/components/layout/shell-actions";
import { useSpeechCapture, useVoiceInputAvailable } from "@/components/nutrition/use-voice-input";
import { fitTextareaFallback } from "@/lib/field-sizing";
import { cn } from "@/lib/utils";
import { CHAT_MESSAGE_MAX_LENGTH } from "./chat-format";
import styles from "./assistant.module.css";

// Sayaç sınıra bu kadar kala görünür (yapıştırılan uzun metin sessizce kesilmesin; kullanıcı sınırı görsün).
const COUNTER_FROM = CHAT_MESSAGE_MAX_LENGTH - 200;
// Yazma alanı satır yüksekliği ve en fazla satır: alan 1 satırdan 5 satıra kadar büyür, sonra içinde kayar.
const LINE_HEIGHT = 22;
const MAX_LINES = 5;
// Tek satırda hap 56 px: (56 - 22) / 2 = 17 px dikey pay, 8'i alanın dışında (margin), 9'u içinde (padding). Kayan
// alanın kenarı böylece hapın kenarından içeride kalır ve iç dolgu solar (CSS maskesi): 5 satırı aşan metinde üstteki
// satır hapın kenarına yapışık yarım kesik durmaz.
const FIELD_MARGIN_Y = 8;
const FIELD_PADDING_Y = 9;
// Alanın en az (1 satır) ve en çok (5 satır) yüksekliği alanın style'ına gider; yedek ölçüm de bu sınırlara uyar.
const FIELD_MIN_HEIGHT = LINE_HEIGHT + FIELD_PADDING_Y * 2;
const FIELD_MAX_HEIGHT = LINE_HEIGHT * MAX_LINES + FIELD_PADDING_Y * 2;
const VOICE_ERROR_MS = 6_000;

type ChatComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  /** Lumi yanıtlıyor: gönder düğmesi "Durdur" olur ve isteği iptal eder. */
  replying: boolean;
  onStop: () => void;
  /** Gönderim geçici olarak kapalı (geçmiş yükleniyor). Görünüm değişmez; yazı alanı açık kalır, odak kaybolmaz. */
  busy: boolean;
  /** Gönderim kapalı (günlük AI hakkı bitti): gönder düğmesi soluklaşır. Yazı alanı açık kalır. */
  sendBlocked: boolean;
  /** Gönderim neden kapalı (ör. hak göstergesi): gönder düğmesi bu öğeyle açıklanır. */
  blockedReasonId?: string;
  /** glass = sayfa üstünde (mobil, P2 .lgC), tint = cam sohbet kartının içinde (web, P3 .lgT). */
  surface: "glass" | "tint";
  /** Ekranın yazma alanına odak vermesi için (ör. hızlı komut metni doldurunca). */
  inputRef?: RefObject<HTMLTextAreaElement | null>;
};

function joinTranscript(base: string, transcript: string) {
  const head = base.replace(/\s+$/, "");
  const tail = transcript.trim();
  return (head && tail ? `${head} ${tail}` : head || tail).slice(0, CHAT_MESSAGE_MAX_LENGTH);
}

// Mesaj yazma alanı: cam bir kap (üst kenarda ışık, dipte iç gölge) içinde kendiliğinden büyüyen metin alanı (en çok 5
// satır); sağında dolu mor gönder düğmesi. Enter gönderir, Shift+Enter yeni satır.
// Mikrofon dinlemeyi kullanıcı bitirir; metin alana yazılır, kendiliğinden gönderilmez.
export function ChatComposer({
  value,
  onChange,
  onSubmit,
  replying,
  onStop,
  busy,
  sendBlocked,
  blockedReasonId,
  surface,
  inputRef: externalInputRef,
}: ChatComposerProps) {
  const inputId = useId();
  const counterId = useId();
  const voiceErrorId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const voiceAvailable = useVoiceInputAvailable();
  const speech = useSpeechCapture();
  const voiceBaseRef = useRef("");
  const [voiceError, setVoiceError] = useState("");
  const listening = speech.status === "listening" || speech.status === "finishing";
  const empty = value.trim().length === 0;
  const canSend = !busy && !sendBlocked && !empty && !listening;
  const showCounter = value.length >= COUNTER_FROM;

  // Kendiliğinden büyüme: içerik yüksekliği 5 satıra kadar alanı uzatır, sonrası alanın içinde kayar. Destekleyen
  // tarayıcıda bunu CSS yapar (field-sizing: content, sınırlar alanın style'ında): her tuşta zorunlu yerleşim ölçümü
  // olmaz, genişlik değişince de kendiliğinden uyar. Desteklemeyen tarayıcıda (Safari < 26.2, Firefox < 152) ortak
  // yedek ölçüm çalışır; destek varken satır içi height/overflow yazılmaz (yazılsa field-sizing'i ezerdi).
  useLayoutEffect(() => {
    if (inputRef.current) fitTextareaFallback(inputRef.current);
  }, [value]);

  // Dinlerken söylenenler canlı olarak alana yazılır (dinleme başladığındaki metnin sonuna eklenir).
  useEffect(() => {
    if (speech.status === "idle") return;
    if (speech.status === "error") {
      onChange(joinTranscript(voiceBaseRef.current, speech.transcript));
      setVoiceError(speech.error);
      return;
    }
    onChange(joinTranscript(voiceBaseRef.current, speech.transcript));
    if (speech.status === "done") inputRef.current?.focus({ preventScroll: true });
  }, [onChange, speech.error, speech.status, speech.transcript]);

  useEffect(() => {
    if (!voiceError) return;
    const timer = window.setTimeout(() => setVoiceError(""), VOICE_ERROR_MS);
    return () => window.clearTimeout(timer);
  }, [voiceError]);

  const toggleVoice = useCallback(() => {
    if (listening) {
      speech.finish();
      return;
    }
    setVoiceError("");
    voiceBaseRef.current = value;
    speech.start();
  }, [listening, speech, value]);

  const submit = () => {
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

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (replying) return;
    submit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // IME bileşimi (ör. aksan seçimi) sürerken Enter metni onaylar, göndermez.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (replying) return;
    submit();
  };

  const describedBy = [showCounter ? counterId : null, voiceError ? voiceErrorId : null].filter(Boolean).join(" ") || undefined;

  return (
    <form
      onSubmit={handleSubmit}
      // Adlı form = yer işareti: mobilde alan kabuğun alt katman yuvasında, main'in dışındadır; ekran okuyucu
      // kullanıcısı yer işaretleriyle doğrudan buraya atlayabilir.
      aria-label="Lumi'ye mesaj"
      className={cn(
        styles.composer,
        "relative flex min-h-[56px] items-end gap-[6px] rounded-[28px] pl-[18px] pr-[6px] transition-[border-color,box-shadow] duration-200",
        surface === "glass" ? "glass-control lm-glass-chrome" : "glass-tint",
        // Odak halkası kapsayıcıda (alanın kendi halkası hapın içinde sıkışık durur).
        "focus-within:border-[var(--pri)] focus-within:shadow-[0_0_0_3px_rgba(109,74,255,0.18)]",
      )}
    >
      {showCounter ? (
        // Sayaç hapın üst kenarının üstünde, solda küçük bir hap: metin sütununu daraltmaz (360'ta satırı ~15 karaktere
        // indiriyordu). Sağ üstte ≥1024'te günlük hak satırı durur.
        <span
          id={counterId}
          className="lm-mut absolute bottom-[calc(100%+6px)] left-[12px] rounded-full border border-[var(--glass-border)] bg-[var(--bg1)] px-[8px] py-[2px] text-lm-caption font-medium tabular-nums"
        >
          <span aria-hidden="true">
            {value.length}/{CHAT_MESSAGE_MAX_LENGTH}
          </span>
          <span className="sr-only">
            {CHAT_MESSAGE_MAX_LENGTH} karakterden {value.length} karakter kullanıldı
          </span>
        </span>
      ) : null}
      {voiceError ? (
        <p
          id={voiceErrorId}
          role="alert"
          className={cn(
            styles.errorNote,
            "absolute bottom-[calc(100%+8px)] left-[8px] right-[8px] z-[1] m-0 rounded-[14px] px-[12px] py-[8px] text-lm-footnote font-medium shadow-glass",
          )}
        >
          {voiceError}
        </p>
      ) : null}
      <label htmlFor={inputId} className="sr-only">
        Mesaj
      </label>
      <textarea
        ref={(node) => {
          inputRef.current = node;
          if (externalInputRef) externalInputRef.current = node;
        }}
        id={inputId}
        rows={1}
        // h-auto: sabit yükseklik field-sizing'i ezer. Genişlik flex-1'den gelir (içerikle oynamaz); form items-end
        // olduğu için alan dikeyde gerilmez, yüksekliği içeriği belirler. 5 satırı aşınca alanın içinde kayar.
        className={cn(
          styles.composerField,
          "lm-in h-auto min-w-0 flex-1 resize-none overflow-y-auto bg-transparent leading-[22px] [field-sizing:content] [overflow-wrap:anywhere] [scrollbar-width:thin] focus-visible:outline-none",
          listening && "caret-transparent",
        )}
        style={{
          minBlockSize: FIELD_MIN_HEIGHT,
          maxBlockSize: FIELD_MAX_HEIGHT,
          marginBlock: FIELD_MARGIN_Y,
          paddingBlock: FIELD_PADDING_Y,
        }}
        placeholder={listening ? "Dinliyorum…" : "Bugün ne yapayım?"}
        value={value}
        readOnly={listening}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        maxLength={CHAT_MESSAGE_MAX_LENGTH}
        aria-describedby={describedBy}
        autoComplete="off"
        enterKeyHint="send"
      />
      {voiceAvailable ? (
        <button
          type="button"
          aria-label={listening ? "Dinlemeyi bitir" : "Sesle yaz"}
          aria-pressed={listening}
          onClick={toggleVoice}
          disabled={speech.status === "finishing"}
          // Dokunuşla açarken odak yazma alanında kalır (mobilde klavye kapanıp açılmaz).
          onMouseDown={(event) => event.preventDefault()}
          className={cn(
            "lm-ib lm-hv mb-[6px] border-0",
            listening ? cn(styles.micActive, "bg-[var(--pri-soft)] text-[var(--pri-text)]") : "bg-transparent text-[var(--ink2)]",
          )}
        >
          <SolarIcon name="microphone" variant={listening ? "bold" : "linear"} size={20} />
        </button>
      ) : null}
      {replying ? (
        <button
          ref={sendRef}
          type="button"
          aria-label="Yanıtı durdur"
          onClick={onStop}
          onMouseDown={(event) => event.preventDefault()}
          className="lm-ib mb-[6px] border-0 bg-[var(--pri)] text-[var(--on-pri)] shadow-[var(--pri-shadow)]"
        >
          {/* Durdur işareti: dolu kare (Solar setinde durdur ikonu yok). */}
          <span aria-hidden="true" className="block size-[13px] rounded-[3px] bg-current" />
        </button>
      ) : (
        <button
          ref={sendRef}
          type="submit"
          aria-label="Mesaj gönder"
          // Pasifken de odaklanabilir ve prototipteki dolu görünümde kalır (P2/P3); gönderimi submit engeller.
          aria-disabled={!canSend || undefined}
          aria-describedby={sendBlocked ? blockedReasonId : undefined}
          // Fare/dokunuşla gönderirken odak yazma alanında kalır (mobilde klavye kapanıp yeniden açılmaz).
          onMouseDown={(event) => event.preventDefault()}
          className={cn(
            "lm-ib mb-[6px] border-0 bg-[var(--pri)] text-[var(--on-pri)] shadow-[var(--pri-shadow)]",
            sendBlocked && "opacity-50 shadow-none",
          )}
        >
          <SolarIcon name="plane" variant="bold" size={18} />
        </button>
      )}
    </form>
  );
}

/**
 * Mobil (<1024) yazma alanı: P2'deki gibi alt nav'ın hemen üstünde sabit. Kabuğun alt katman yuvasına portal edilir:
 * DOM'da sohbetten sonra, alt nav'dan önce (Tab sırası içerik → yazma alanı → nav). Konum, yan boşluk (güvenli alan
 * dahil), solma bandının üstündeki katman ve yazma alanının üstüne çıkan scroll-padding kabuktan gelir. Alan çok
 * satıra büyüyünce yukarı doğru uzar (yuva altta sabit).
 */
export function MobileComposerDock({ children }: { children: ReactNode }) {
  return <ShellBottomDock>{children}</ShellBottomDock>;
}
