"use client";

import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type SegmentedOption<T extends string> = {
  value: T;
  label: ReactNode;
  /** label metin değilse erişilebilir ad. */
  ariaLabel?: string;
};

type SegmentedControlProps<T extends string> = {
  /** Grubun erişilebilir adı (ör. "Görünüm"). */
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** glass = sayfa üstünde tek başına (kontrol camı, thumb gölgeli), tint = cam kart içinde. */
  surface?: "glass" | "tint";
  className?: string;
  style?: CSSProperties;
};

// Kayan thumb'lı segmented kontrol (prototip Ayarlar Görünüm/Yoğunluk, Plan Hafta/Ay). Seçim aria-pressed ile.
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  surface = "tint",
  className,
  style,
}: SegmentedControlProps<T>) {
  const index = options.findIndex((option) => option.value === value);
  const vars = { "--seg-n": options.length, "--seg-i": Math.max(0, index) } as CSSProperties;

  return (
    <div
      role="group"
      aria-label={label}
      className={cn("lm-seg", surface === "glass" ? "glass-control" : "glass-tint", className)}
      style={{ ...vars, ...style }}
    >
      {index >= 0 ? <span aria-hidden="true" className="lm-seg-thumb" /> : null}
      <div className="lm-seg-items">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            aria-label={option.ariaLabel}
            onClick={() => {
              if (option.value !== value) onChange(option.value);
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
