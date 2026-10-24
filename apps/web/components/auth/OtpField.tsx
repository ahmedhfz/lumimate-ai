"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { OTP_LENGTH, normalizeCode } from "./auth-validation";
import styles from "./auth.module.css";
import { usePrehydrationInput } from "./use-prehydration-input";

// 6 kutulu doğrulama kodu (P2 .lm-otp / P3 .lm-code). Tek görünmez input kutuların üstündedir:
// yapıştırma, tarayıcının tek seferlik kod önerisi (autocomplete="one-time-code") ve klavye doğal çalışır.
// Vurgulu kutu ve yanıp sönen imleç input'un gerçek imlecini izler: ok tuşları, Home/End ya da dokunmayla imleç
// ortaya gelince rakam da oraya yazılır, görünüm bunu gösterir. Seçili rakamların kutuları vurgulanır.

type OtpFieldProps = {
  value: string;
  onChange: (code: string) => void;
  label: string;
  error?: string | null;
  disabled?: boolean;
  autoFocus?: boolean;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  ref?: Ref<HTMLInputElement>;
};

type Selection = { start: number; end: number };

function assignRef<T>(ref: Ref<T> | undefined, node: T | null) {
  if (typeof ref === "function") ref(node);
  else if (ref) (ref as { current: T | null }).current = node;
}

export function OtpField({ value, onChange, label, error, disabled, autoFocus, onKeyDown, ref }: OtpFieldProps) {
  const id = useId();
  const inputId = `lm-otp-${id}`;
  const errorId = `${inputId}-error`;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  // JS yüklenmeden yazılan kod hidrasyonda değere alınır (kutular da onu gösterir).
  usePrehydrationInput(inputRef, value, (typed) => onChange(normalizeCode(typed)));

  const readSelection = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    setSelection((prev) => (prev && prev.start === start && prev.end === end ? prev : { start, end }));
  }, []);

  // Değer dışarıdan değişince (yapıştırma, rakam dışı karakter ayıklanınca, yeni kodda temizleme) tarayıcı imleci
  // taşır ama select olayı her zaman gelmez; boyamadan önce yeniden okunur.
  useLayoutEffect(readSelection, [value, readSelection]);

  // İmleç hareketi (ok tuşları, Home/End, tıklama, dokunma, tümünü seç). React'in onSelect'i kullanılmaz: autoFocus
  // odağı hidrasyon sırasında verdiği için React o odağı görmez ve sayfa yeniden odaklanana kadar onSelect gelmez.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const onSelectionChange = () => {
      if (document.activeElement === input) readSelection();
    };
    const inputEvents = ["keyup", "mouseup", "focus", "select"] as const;
    for (const name of inputEvents) input.addEventListener(name, readSelection);
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      for (const name of inputEvents) input.removeEventListener(name, readSelection);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, [readSelection]);

  const start = Math.min(selection?.start ?? value.length, value.length);
  const end = Math.min(selection?.end ?? value.length, value.length);
  const collapsed = start === end;
  const current = Math.min(start, OTP_LENGTH - 1);

  return (
    <div>
      <div className={styles.otp} data-invalid={error ? "" : undefined}>
        <label htmlFor={inputId} className="sr-only">
          {label}
        </label>
        <input
          ref={(node) => {
            inputRef.current = node;
            assignRef(ref, node);
          }}
          id={inputId}
          className={styles.otpInput}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="one-time-code"
          maxLength={OTP_LENGTH}
          placeholder="6 haneli kod"
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => onChange(normalizeCode(event.target.value))}
          onPaste={(event) => {
            event.preventDefault();
            onChange(normalizeCode(event.clipboardData.getData("text")));
          }}
          onKeyDown={onKeyDown}
        />
        <span className={styles.otpBoxes} aria-hidden="true">
          {Array.from({ length: OTP_LENGTH }, (_, index) => {
            const digit = value.charAt(index);
            return (
              <span
                key={index}
                className={styles.otpBox}
                data-filled={digit ? "" : undefined}
                data-current={collapsed && index === current ? "" : undefined}
                data-selected={!collapsed && index >= start && index < end ? "" : undefined}
              >
                {digit ? (
                  <span key={digit} className="animate-[lmDigit_380ms_var(--ease-spring)_both]">
                    {digit}
                  </span>
                ) : null}
                {collapsed && index === start ? (
                  <span
                    className={`${styles.caret} ${digit ? styles.caretBefore : ""} animate-[lmBlink_1.1s_step-end_infinite]`}
                  />
                ) : null}
              </span>
            );
          })}
        </span>
      </div>
      {error ? (
        <p id={errorId} className="lm-err" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
