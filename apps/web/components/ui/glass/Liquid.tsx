import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

export type LiquidTone = "pri" | "help" | "warn" | "ok" | "rose" | "soft";

type LiquidTubeProps = {
  /** Doluluk yüzdesi (0–100). */
  value: number;
  /** Sıvının rengi: pri görev/protein, help su/karbonhidrat, warn yağ/seri/aşım, ok beslenme, rose hata, soft soluk mor. */
  tone?: LiquidTone;
  /** vertical: dipten yukarı dolar (şişe, çubuk). horizontal: soldan sağa dolar (ilerleme tüpü). */
  orientation?: "vertical" | "horizontal";
  /** Sıvının üstünde dalga (yalnız dikey; geniş kaplarda). Dokunmatikte iki tur akıp durur. */
  wave?: boolean;
  /** Camın kenarındaki ince parlama. */
  shine?: boolean;
  /** Boyut ve köşe: genişlik/yükseklik sınıfları (ör. "h-[84px] w-[30px]"). */
  className?: string;
  style?: CSSProperties;
};

/**
 * Cam kap + sıvı: uygulamanın imza dili (Bugün'deki küre, Beslenme'deki halka, şişeler ve bardak). Bir değeri cam bir
 * tüpün içindeki sıvı seviyesi olarak gösterir. Yalnız süstür (aria-hidden); değeri yanındaki metin ya da kapsayıcının
 * erişilebilir adı söyler. Stil sınıfları app/globals.css içinde (.lm-vessel, .lm-tube, .lm-liquid).
 */
export function LiquidTube({
  value,
  tone = "pri",
  orientation = "vertical",
  wave = false,
  shine = false,
  className,
  style,
}: LiquidTubeProps) {
  const percent = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const horizontal = orientation === "horizontal";

  return (
    <span
      aria-hidden="true"
      className={cn("lm-vessel lm-tube", horizontal && "lm-tube-h", className)}
      style={style}
    >
      <span
        className="lm-liquid lm-tube-fill"
        data-tone={tone}
        style={horizontal ? { width: `${percent}%` } : { height: `${percent}%` }}
      >
        {wave && !horizontal ? (
          <svg className="lm-tube-wave" viewBox="0 0 128 12" width="128" height="12">
            <path d="M0 6 Q 16 0 32 6 T 64 6 T 96 6 T 128 6 V 12 H 0 Z" />
          </svg>
        ) : null}
      </span>
      {shine ? <span className="lm-tube-shine" /> : null}
    </span>
  );
}
