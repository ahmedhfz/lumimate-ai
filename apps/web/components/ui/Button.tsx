import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// React 19: ref normal prop olarak geçer (ComponentProps ref içerir).
type ButtonProps = ComponentProps<"button"> & {
  variant?: "primary" | "secondary" | "ghost" | "soft";
  size?: "sm" | "md" | "lg";
};

// Buton görsel varyantları: aynı component ile farklı vurgu seviyeleri.
const variantMap = {
  primary:
    "bg-primary-soft text-white shadow-button hover:shadow-[0_16px_28px_rgba(109,74,255,0.28)]",
  secondary:
    "border border-border bg-[var(--surface-card)] text-ink hover:border-primary/30 hover:text-primary hover:shadow-soft",
  ghost: "text-primary hover:bg-lilac",
  soft: "bg-lilac text-primary hover:bg-[var(--primary-hover-soft)]",
};

// Buton boyutları: sık kullanılan yükseklik ve padding setleri.
const sizeMap = {
  sm: "h-9 px-3.5 text-sm",
  md: "h-11 px-4 text-sm",
  lg: "h-12 px-5 text-[15px]",
};

// Ortak Button component'i: native button propslarını koruyarak stil uygular.
export function Button({
  className,
  variant = "primary",
  size = "md",
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex min-w-0 items-center justify-center gap-2 rounded-button text-center font-medium transition duration-200",
        sizeMap[size],
        variantMap[variant],
        className,
      )}
      {...props}
    />
  );
}
