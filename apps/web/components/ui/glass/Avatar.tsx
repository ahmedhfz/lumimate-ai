import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

type AvatarProps = {
  /** Baş harfler (useDashboardProfile().initials). */
  initials: string;
  /** Çap (px). Üst bar 44, profil kartı 56, profil paneli 72. */
  size?: number;
  /** primary = yumuşak lila zemin, mor harf (profil), glass = kontrol camı (üst bar), tint = cam kart içinde. */
  tone?: "primary" | "glass" | "tint";
  className?: string;
  style?: CSSProperties;
};

/** Avatar metni: en fazla 2 baş harf, Türkçe büyük harf ("i" → "İ"). Avatar'ı sarmalayamayan yerler de bunu kullanır. */
export function formatInitials(initials: string): string {
  return initials.slice(0, 2).toLocaleUpperCase("tr-TR");
}

/** Baş harf puntosu punto skalasından (tailwind lm-body / lm-headline / lm-title2): çapın ~üçte biri. */
function initialsFontSize(size: number) {
  if (size >= 64) return 24;
  if (size >= 52) return 17;
  return 15;
}

// Baş harfli avatar. Dekoratiftir (aria-hidden); kullanıcı adı yanında metin olarak ya da
// sarmalayan butonun aria-label'ında verilir.
export function Avatar({ initials, size = 44, tone = "primary", className, style }: AvatarProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid flex-none select-none place-items-center rounded-full leading-none",
        tone === "primary" && "bg-[var(--pri-soft)] text-[var(--pri-text)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--pri)_18%,transparent)]",
        tone === "glass" && "glass-control text-[var(--ink)]",
        tone === "tint" && "glass-tint text-[var(--ink)]",
        className,
      )}
      style={{
        width: size,
        height: size,
        fontSize: initialsFontSize(size),
        fontWeight: 600,
        ...style,
      }}
    >
      {formatInitials(initials)}
    </span>
  );
}
