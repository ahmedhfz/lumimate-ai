"use client";

import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import styles from "./nutrition.module.css";

// Beslenme'nin cam kapları: kalori halkası (içinde sıvı akan cam tüp), makro şişesi ve küçük su bardağı.
// Beslenme ekranındaki kalori özeti ile beslenme tanıtımının sonuç adımı aynı kapları kullanır; böylece tanıtımda
// gösterilen hedefler, ekranda her gün dolan kapların kendisidir. Stil sınıfları nutrition.module.css içinde.

// Halka viewBox'ı 152 birim (telefonda 156 px, ≥768'de 196 px çizilir). Tüp 16 birim kalın, ekseni 64 birim yarıçapta.
const RING_BOX = 152;
const RING_CENTER = RING_BOX / 2;
const RING_RADIUS = 64;

type KcalRingProps = {
  /** Sıvının halkadaki payı (0–100). */
  percent: number;
  /** Hedef aşıldı: sıvı gül tonuna döner. */
  over?: boolean;
  /** Verilirse halka düğmedir (Beslenme'de hedefler panelini açar); verilmezse yalnız gösterimdir. */
  onClick?: () => void;
  ariaLabel?: string;
  /** Ortadaki buzlu cam diskin içeriği (sayı ve etiketi). */
  children: ReactNode;
  className?: string;
};

export function KcalRing({ percent, over = false, onClick, ariaLabel, children, className }: KcalRingProps) {
  const gradientId = useId().replace(/:/g, "");
  const shown = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  // Tek renk ailesi: Beslenme'nin yeşili (aşımda gül). Mavi karbonhidratın, mor proteinin rengidir; halkada kullanılmaz.
  const stops = over ? ["#F9A8C9", "#F06AA6", "#D94C8C"] : ["#8BE7B3", "#37C978", "#2FBF7A"];

  const content = (
    <>
      <svg aria-hidden="true" viewBox={`0 0 ${RING_BOX} ${RING_BOX}`} className="absolute inset-0 h-full w-full -rotate-90">
        <defs>
          <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={RING_BOX} y2={RING_BOX}>
            <stop offset="0" stopColor={stops[0]} />
            <stop offset="0.5" stopColor={stops[1]} />
            <stop offset="1" stopColor={stops[2]} />
          </linearGradient>
        </defs>
        {/* Cam tüp: gövde ve iki ince kenar. */}
        <circle cx={RING_CENTER} cy={RING_CENTER} r={RING_RADIUS} className={styles.ringTube} />
        <circle cx={RING_CENTER} cy={RING_CENTER} r={RING_RADIUS + 8} className={styles.ringEdge} />
        <circle cx={RING_CENTER} cy={RING_CENTER} r={RING_RADIUS - 8} className={styles.ringEdge} />
        {/* Sıvı ve üstündeki ince parlama. Sıfırken yuvarlak uç tek nokta çizmesin. */}
        <g style={{ opacity: shown > 0 ? 1 : 0, transition: "opacity 300ms ease" }}>
          <circle
            cx={RING_CENTER}
            cy={RING_CENTER}
            r={RING_RADIUS}
            pathLength={100}
            className={styles.ringArc}
            style={{ stroke: `url(#${gradientId})`, strokeDasharray: `${shown} 100` }}
          />
          <circle
            cx={RING_CENTER}
            cy={RING_CENTER}
            r={RING_RADIUS + 3.5}
            pathLength={100}
            className={styles.ringShine}
            style={{ strokeDasharray: `${shown} 100` }}
          />
          {/* Sıvının ucundaki beyaz inci: yay ile aynı sürede döner. */}
          <g className={styles.ringBead} style={{ transform: `rotate(${(shown / 100) * 360}deg)` }}>
            <circle cx={RING_CENTER + RING_RADIUS} cy={RING_CENTER} r="8" fill="#ffffff" />
          </g>
        </g>
      </svg>
      <span className={styles.ringDisc}>{children}</span>
    </>
  );

  return onClick ? (
    <button type="button" className={cn(styles.ring, className)} onClick={onClick} aria-label={ariaLabel}>
      {content}
    </button>
  ) : (
    <span className={cn(styles.ring, styles.ringStatic, className)}>{content}</span>
  );
}

/** Makro şişesi: dar cam şişe; sıvı yüksekliği verilen yüzde, üstü dalgalı. Yalnız süstür (değer yanındaki metinde). */
export function MacroVial({ tone, percent }: { tone: "protein" | "carbs" | "fat"; percent: number }) {
  const shown = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  return (
    <span aria-hidden="true" className={styles.vial} data-tone={tone}>
      <span className={styles.vialFill} style={{ height: `${shown}%` }}>
        <svg className={styles.vialWave} viewBox="0 0 64 8" width="64" height="8">
          <path d="M0 4 Q 8 0 16 4 T 32 4 T 48 4 T 64 4 V 8 H 0 Z" />
        </svg>
      </span>
      <span className={styles.vialShine} />
    </span>
  );
}

/** Küçük su bardağı (dalgasız): hedef özetlerinde su hedefinin yanında durur. */
export function MiniWaterGlass({ percent, className }: { percent: number; className?: string }) {
  const shown = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  return (
    <span aria-hidden="true" className={cn(styles.glass, styles.glassMini, className)}>
      <span className={styles.glassFill} style={{ height: `${shown}%` }}>
        <span className={styles.glassBody} />
      </span>
      <span className={styles.glassShine} />
    </span>
  );
}
