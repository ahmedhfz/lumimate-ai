"use client";

import { useEffect, useRef, useState } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { cn } from "@/lib/utils";
import styles from "./nutrition.module.css";

const STEP_MS = 1800;

/** Analiz sürerken kadrajın içinden geçen tarama ışığı ve pırıltılar (dekoratif). */
export function AnalyzingFrame({ className }: { className: string }) {
  return (
    <div aria-hidden="true" className={cn(styles.camFrame, styles.analyzeFrame, className)}>
      <span />
      <span />
      <span />
      <span />
      <div className={styles.analyzeSweep}>
        <i />
      </div>
      <b className={styles.analyzeSpark} style={{ left: "18%", top: "26%" }} />
      <b className={styles.analyzeSpark} style={{ left: "72%", top: "18%", animationDelay: "0.5s" }} />
      <b className={styles.analyzeSpark} style={{ left: "60%", top: "68%", animationDelay: "1s" }} />
      <b className={styles.analyzeSpark} style={{ left: "28%", top: "78%", animationDelay: "1.4s" }} />
    </div>
  );
}

/** "dark": kameranın koyu camı, ekranın altına sabit. "light": öğün ekle panelinin içinde akışta, renkler tema
 *  token'larından (açık ve koyu temada okunur; panel camının içinde iç yüzey, cam içinde cam yok). */
export type AnalyzingTone = "dark" | "light";

const TONE = {
  dark: {
    card: cn(
      styles.camGlass,
      "absolute inset-x-3 bottom-[calc(16px+env(safe-area-inset-bottom,0px))] mx-auto max-w-[440px] rounded-[26px] px-4 pb-4 pt-[14px]",
    ),
    row: "gap-[14px]",
    step: "text-lm-headline",
    detail: "truncate text-white/70",
    bar: styles.analyzeBar,
  },
  // Adım 15/21: iki satır (42 px) küre ve Vazgeç'in 44 px satırına sığar; adım değişince kart büyüyüp altındakileri
  // kaydırmaz. 320 px'te uzun adım iki satıra iner; tek sözcük sığmazsa (ör. "Rahat" yoğunluk) kesilmez, bölünür.
  light: {
    card: "glass-tint rounded-[20px] px-[14px] pb-[14px] pt-3",
    row: "gap-3",
    step: "text-lm-body [overflow-wrap:anywhere]",
    detail: "lm-mut line-clamp-2 [overflow-wrap:anywhere]",
    bar: cn(styles.analyzeBar, styles.analyzeBarLight),
  },
} satisfies Record<AnalyzingTone, { card: string; row: string; step: string; detail: string; bar: string }>;

type AnalyzingCardProps = {
  steps: string[];
  detail: string | null;
  onCancel: () => void;
  tone?: AnalyzingTone;
};

/**
 * Analiz kartı: dönen Lumi küresi, adım adım ilerleyen metin ve belirsiz ilerleme çubuğu. Adımlar son adımda durur
 * (döngüye girmez). Açılınca odak "Vazgeç"e gelir (tetikleyen düğme ya da kutu kalkar/salt okunur olur). Ekran okuyucuya
 * yalnız ilk adım bir kez duyurulur: durum bölgesi boş çizilir, metin bir kare sonra yazılır (bölgeyle aynı anda eklenen
 * metni bazı ekran okuyucular okumaz); değişen adımlar her 1,8 sn'de bir okunmasın diye gizlidir.
 */
export function AnalyzingCard({ steps, detail, onCancel, tone = "dark" }: AnalyzingCardProps) {
  const [index, setIndex] = useState(0);
  const [announced, setAnnounced] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const look = TONE[tone];

  useEffect(() => {
    cancelRef.current?.focus({ preventScroll: true });
    const frame = window.requestAnimationFrame(() => setAnnounced(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (steps.length < 2) return;
    const timer = window.setInterval(() => setIndex((current) => Math.min(current + 1, steps.length - 1)), STEP_MS);
    return () => window.clearInterval(timer);
  }, [steps.length]);

  return (
    <div className={cn(look.card, "lm-rise")}>
      <div className={cn("flex items-center", look.row)}>
        <span aria-hidden="true" className={styles.analyzeOrb}>
          <span />
        </span>
        <div className="min-w-0 flex-1">
          <p role="status" className="sr-only">
            {announced ? steps[0] : ""}
          </p>
          <p key={index} aria-hidden="true" className={cn(styles.analyzeStep, "line-clamp-2 font-semibold", look.step)}>
            {steps[index]}
          </p>
          {detail ? <p className={cn("mt-[2px] text-lm-footnote", look.detail)}>{detail}</p> : null}
        </div>
        {tone === "dark" ? (
          <button
            ref={cancelRef}
            type="button"
            aria-label="Vazgeç"
            onClick={onCancel}
            className="grid h-11 w-11 flex-none place-items-center rounded-full bg-white/10 text-white/85"
          >
            <SolarIcon name="close" size={20} />
          </button>
        ) : (
          // Panelde yazılı: köşedeki X panelin kapat düğmesiyle karışmasın; panelin ses görünümündeki "Vazgeç" ile aynı.
          <button ref={cancelRef} type="button" onClick={onCancel} className="lm-link -mr-[6px] flex-none rounded-[12px]">
            Vazgeç
          </button>
        )}
      </div>
      <div aria-hidden="true" className={look.bar}>
        <span />
      </div>
    </div>
  );
}
