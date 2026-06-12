import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type CardProps = HTMLAttributes<HTMLDivElement> & {
  variant?: "default" | "panel" | "flat";
  padding?: "none" | "sm" | "md" | "lg";
};

// Kart iç boşlukları: sayfa yoğunluğuna göre tekrar kullanılan paddingler.
const paddingMap = {
  none: "",
  sm: "p-3.5",
  md: "p-4 xl:p-5",
  lg: "p-5 xl:p-6",
};

// Ortak Card component'i: panel/kart yüzeylerini tek stil sisteminde toplar.
export function Card({
  className,
  variant = "default",
  padding = "md",
  ...props
}: CardProps) {
  return (
    <div
      className={cn(
        "lift-hover",
        variant === "default" && "soft-card",
        variant === "panel" && "soft-panel",
        variant === "flat" && "rounded-card bg-[var(--surface-flat)]",
        paddingMap[padding],
        className,
      )}
      {...props}
    />
  );
}
