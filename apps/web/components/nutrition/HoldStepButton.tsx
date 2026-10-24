"use client";

import type { ReactNode } from "react";
import { IconButton, type IconButtonVariant } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { useHoldRepeat } from "./use-hold-repeat";

type HoldStepButtonProps = {
  label: string;
  onStep: () => void;
  disabled: boolean;
  variant: IconButtonVariant;
  size?: 44 | 52;
  className?: string;
  children: ReactNode;
};

/** Basılı tutunca tekrarlayan ± ikon butonu (hedef, kilo ve etiket miktarı adımları). */
export function HoldStepButton({ label, onStep, disabled, variant, size, className, children }: HoldStepButtonProps) {
  const hold = useHoldRepeat(onStep, disabled);
  return (
    <IconButton
      variant={variant}
      size={size}
      label={label}
      disabled={disabled}
      className={cn("touch-manipulation select-none", className)}
      {...hold}
    >
      {children}
    </IconButton>
  );
}
