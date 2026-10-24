"use client";

import { useId, useRef, useState, type ComponentProps, type PointerEvent, type ReactNode, type Ref } from "react";
import { SolarIcon, type SolarIconName } from "@/components/icons/solar";
import { cn } from "@/lib/utils";

function assignRef<T>(ref: Ref<T> | undefined, node: T | null) {
  if (typeof ref === "function") ref(node);
  else if (ref) (ref as { current: T | null }).current = node;
}

type TextFieldProps = Omit<ComponentProps<"input">, "size" | "children"> & {
  /** Zorunlu etiket. Varsayılan görsel olarak gizli (prototip: yer tutucu görünür, etiket ekran okuyucuda). */
  label: string;
  /** Etiketi alanın üstünde görünür yazar. */
  showLabel?: boolean;
  /** Sol ikon (Solar, linear). */
  icon?: SolarIconName;
  /** Hata metni: kırmızı kenar + role="alert" mesaj + aria-invalid. */
  error?: string | null;
  /** Yardımcı metin (hata yokken). */
  hint?: ReactNode;
  /** Sağ uçta ek içerik (ör. birim, buton). */
  trailing?: ReactNode;
  /** Dış sarmalayıcı sınıfı. */
  className?: string;
  /** Cam alan (lm-field) sınıfı; yükseklik/köşe gibi ayarlar için. */
  fieldClassName?: string;
};

// İkonlu cam metin alanı (prototip .lgT.lm-field): 56px, 18px köşe, odakta mor halka, hata durumu,
// type="password" ise göster/gizle butonu.
export function TextField({
  label,
  showLabel = false,
  icon,
  error,
  hint,
  trailing,
  className,
  fieldClassName,
  id,
  type = "text",
  ref,
  ...inputProps
}: TextFieldProps) {
  const autoId = useId();
  const inputId = id ?? `lm-field-${autoId}`;
  const messageId = `${inputId}-message`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === "password";
  const hasError = Boolean(error);
  const describedBy = [inputProps["aria-describedby"], hasError || hint ? messageId : null].filter(Boolean).join(" ");

  // Alanın boş bir yerine (ikon, kenar boşluğu) dokununca input odaklanır.
  const focusInput = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, button, a, select, textarea")) return;
    event.preventDefault();
    inputRef.current?.focus();
  };

  return (
    <div className={className}>
      <label
        htmlFor={inputId}
        className={
          showLabel ? "mb-[6px] block px-[4px] text-[13px] font-[650] leading-[18px] text-[var(--ink2)]" : "sr-only"
        }
      >
        {label}
      </label>
      <div className={cn("lm-field glass-tint", hasError && "lm-bad", fieldClassName)} onPointerDown={focusInput}>
        {icon ? <SolarIcon name={icon} size={20} /> : null}
        <input
          {...inputProps}
          ref={(node) => {
            inputRef.current = node;
            assignRef(ref, node);
          }}
          id={inputId}
          type={isPassword && revealed ? "text" : type}
          className="lm-in"
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy || undefined}
        />
        {isPassword ? (
          <button
            type="button"
            className="lm-ib border-0 bg-transparent text-[var(--ink2)]"
            aria-label={revealed ? "Şifreyi gizle" : "Şifreyi göster"}
            aria-pressed={revealed}
            onClick={() => setRevealed((value) => !value)}
          >
            <SolarIcon name={revealed ? "eye-closed" : "eye"} size={20} />
          </button>
        ) : null}
        {trailing}
      </div>
      {hasError ? (
        <p id={messageId} className="lm-err" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="lm-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
