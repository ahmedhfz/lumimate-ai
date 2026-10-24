import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type IconButtonVariant = "glass" | "tint" | "plain" | "primary";

type IconButtonProps = Omit<ComponentProps<"button">, "aria-label" | "children"> & {
  /** Zorunlu erişilebilir ad (ikon tek başına anlam taşımaz). */
  label: string;
  /** glass = kontrol camı (sayfa üstünde), tint = cam kart içinde, plain = zeminsiz, primary = dolu mor. */
  variant?: IconButtonVariant;
  /** Dokunma hedefi: 44 (varsayılan) ya da 52 px. */
  size?: 44 | 52;
  children: ReactNode;
};

const variantClass: Record<IconButtonVariant, string> = {
  glass: "glass-control lm-hv",
  tint: "glass-tint lm-hv",
  plain: "border-0 bg-transparent",
  primary: "border-0 bg-[var(--pri)] text-[var(--on-pri)] shadow-[0_10px_20px_-10px_rgba(109,74,255,0.8)] lm-hv",
};

// 44px yuvarlak ikon buton (prototip .lm-ib). İkon: <SolarIcon name=... size={20} />.
export function IconButton({
  label,
  variant = "glass",
  size = 44,
  type = "button",
  className,
  children,
  style,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      className={cn("lm-ib", variantClass[variant], className)}
      style={size === 52 ? { width: 52, height: 52, ...style } : style}
      {...props}
    >
      {children}
    </button>
  );
}
