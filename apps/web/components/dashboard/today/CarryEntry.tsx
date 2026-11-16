"use client";

import type { CSSProperties } from "react";
import { SolarIcon } from "@/components/icons/solar";

type CarryEntryProps = {
  /** "sunrise": Dünden kalanlar (sabahın sakin girişi); "moon": Günü kapat (akşam). */
  icon: "sunrise" | "moon";
  title: string;
  /** Tek satır: ne kaldığı ya da günün kısa özeti. Sayaç rozeti yoktur. */
  caption: string;
  onOpen: () => void;
  style?: CSSProperties;
};

/**
 * Bugün'ün görev sütununun başındaki sakin giriş satırı ("Dünden kalanlar", "Günü kapat"). Bütün satır bir panel açar;
 * ton nötrdür: uyarı rengi ya da sayaç yok, solda görev rengindeki (mor) yumuşak ikon, başlık ve tek satır özet.
 */
export function CarryEntry({ icon, title, caption, onOpen, style }: CarryEntryProps) {
  return (
    <button
      type="button"
      className="glass-card lm-rise lm-press lm-hv flex min-h-[64px] w-full items-center gap-[12px] rounded-[20px] px-d-16 py-[10px] text-left text-lm-ink"
      style={style}
      aria-haspopup="dialog"
      aria-label={`${title}: ${caption}. Aç`}
      onClick={onOpen}
    >
      <span
        aria-hidden="true"
        className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-full bg-lm-pri-soft text-lm-pri-text"
      >
        <SolarIcon name={icon} size={19} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <span className="truncate text-lm-body font-semibold">{title}</span>
        <span className="lm-mut truncate text-lm-footnote font-medium">{caption}</span>
      </span>
      <SolarIcon name="alt-arrow-right" size={16} className="flex-none opacity-50" />
    </button>
  );
}
