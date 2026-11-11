"use client";

import type { ReactNode } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { ONLINE_REQUIRED } from "@/lib/offline/messages";
import { cn } from "@/lib/utils";

// Çevrimdışı göstergelerin küçük parçaları (sakin, nötr mürekkep; renk anlam taşımaz).

/**
 * Gönderilmeyi bekleyen görev satırındaki "bekliyor" işareti. Dekoratiftir (aria-hidden): anlamı satırın erişilebilir
 * adı taşır (`pendingA11yLabel`).
 */
export function PendingMark({ pending, className }: { pending: boolean; className?: string }) {
  if (!pending) return null;
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex flex-none items-center gap-[3px] text-lm-caption font-medium text-lm-ink2", className)}
    >
      <SolarIcon name="clock-circle" size={12} />
      bekliyor
    </span>
  );
}

/** Satırın erişilebilir adına eklenen parça. */
export function pendingA11yLabel(pending: boolean): string {
  return pending ? ", gönderilmeyi bekliyor" : "";
}

/** Kart içinde bekleyen değişiklik notu (ör. "250 ml bekliyor"); metin okunur. */
export function PendingNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("mt-[2px] inline-flex items-center gap-[4px] text-lm-caption font-medium text-lm-ink2", className)}>
      <SolarIcon name="clock-circle" size={12} />
      {children}
    </span>
  );
}

/**
 * İnternet gerektiren, devre dışı eylemin yanındaki not ("İnternet gerekli"). `id`: düğme bu notla açıklanacaksa
 * (aria-describedby).
 */
export function OnlineRequiredNote({ className, text = ONLINE_REQUIRED, id }: { className?: string; text?: string; id?: string }) {
  return (
    <p id={id} className={cn("m-0 flex items-center gap-[6px] text-lm-footnote font-medium text-lm-ink2", className)}>
      <SolarIcon name="info-circle" size={15} className="flex-none" />
      {text}
    </p>
  );
}
