import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type ChipProps = ComponentProps<"button"> & {
  /** Seçilebilir chip: verilirse aria-pressed yazılır ve seçiliyken dolu birincil olur. */
  selected?: boolean;
  /** tint = cam kart içinde (varsayılan), glass = sayfa üstünde tek başına. */
  surface?: "tint" | "glass";
};

// Hap chip (prototip .lm-chip): mobilde 36px (dokunma alanı 44px'e uzatılmış), ≥1024 44px.
export function Chip({ selected, surface = "tint", type = "button", className, ...props }: ChipProps) {
  // Seçiliyken cam sınıfı verilmez: "Şeffaflığı azalt" cam zeminini zorla düzleştirir, seçim rengi kaybolmasın.
  const surfaceClass = selected ? "" : surface === "glass" ? "glass-control" : "glass-tint";

  return (
    <button
      type={type}
      aria-pressed={selected === undefined ? undefined : selected}
      className={cn("lm-chip lm-hv", surfaceClass, className)}
      {...props}
    />
  );
}
