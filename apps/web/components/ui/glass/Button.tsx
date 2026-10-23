"use client";

import type { ComponentProps, MouseEvent } from "react";
import { cn } from "@/lib/utils";
import { buttonClassName, type ButtonStyleOptions } from "./button-styles";

type ButtonProps = ComponentProps<"button"> &
  ButtonStyleOptions & {
    /** Yükleniyor: spinner gösterir, aria-busy verir, tıklamayı yutar (buton görünümü sönmez). */
    loading?: boolean;
  };

// Birincil (lm-btn), ikincil cam hap (lm-btn2 + glass-control/tint), metin (lm-link) ve yıkıcı buton.
export function Button({
  variant = "primary",
  size,
  fullWidth,
  loading = false,
  type = "button",
  className,
  children,
  onClick,
  ...props
}: ButtonProps) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };

  return (
    <button
      type={type}
      aria-busy={loading || undefined}
      className={cn(buttonClassName({ variant, size, fullWidth }), className)}
      onClick={handleClick}
      {...props}
    >
      {loading ? <span aria-hidden="true" className="lm-spin" /> : null}
      {children}
    </button>
  );
}
