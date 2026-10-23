"use client";

import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type SwitchBaseProps = Omit<ComponentProps<"button">, "role" | "onChange" | "children" | "aria-checked"> & {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
};

// Erişilebilir ad zorunlu: ya label (aria-label) ya da görünür metne aria-labelledby.
type SwitchProps = SwitchBaseProps & ({ label: string } | { label?: undefined; "aria-labelledby": string });

// 52x32 anahtar (prototip Ayarlar: Şeffaflığı azalt / Hareketi azalt). Dokunma alanı 44px'e uzatılmış.
export function Switch({ checked, onCheckedChange, label, className, type = "button", onClick, ...props }: SwitchProps) {
  return (
    <button
      type={type}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cn("lm-switch", className)}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) onCheckedChange(!checked);
      }}
      {...props}
    >
      <span aria-hidden="true" className="lm-switch-knob" />
    </button>
  );
}
