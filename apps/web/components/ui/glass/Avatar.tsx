import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

type AvatarProps = {
  /** Baş harfler (useDashboardProfile().initials). */
  initials: string;
  /** Çap (px). Üst bar 44, profil kartı 56, profil paneli 72. */
  size?: number;
  /** primary = dolu mor (profil), glass = kontrol camı (üst bar), tint = cam kart içinde. */
  tone?: "primary" | "glass" | "tint";
  className?: string;
  style?: CSSProperties;
};

/** Avatar metni: en fazla 2 baş harf, Türkçe büyük harf ("i" → "İ"). Avatar'ı sarmalayamayan yerler de bunu kullanır. */
export function formatInitials(initials: string): string {
  return initials.slice(0, 2).toLocaleUpperCase("tr-TR");
}

// Baş harfli avatar. Dekoratiftir (aria-hidden); kullanıcı adı yanında metin olarak ya da
// sarmalayan butonun aria-label'ında verilir.
export function Avatar({ initials, size = 44, tone = "primary", className, style }: AvatarProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid flex-none select-none place-items-center rounded-full leading-none",
        tone === "primary" && "bg-[var(--pri)] text-[var(--on-pri)] shadow-[0_12px_24px_-10px_rgba(109,74,255,0.8)]",
        tone === "glass" && "glass-control text-[var(--ink)]",
        tone === "tint" && "glass-tint text-[var(--ink)]",
        className,
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.325),
        fontWeight: tone === "primary" ? 700 : 650,
        ...style,
      }}
    >
      {formatInitials(initials)}
    </span>
  );
}
