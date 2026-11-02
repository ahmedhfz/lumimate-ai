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

/**
 * Analiz kartı: dönen Lumi küresi, adım adım ilerleyen metin ve belirsiz ilerleme çubuğu. Adımlar son adımda durur
 * (döngüye girmez). Ekran okuyucuya yalnız ilk adım duyurulur; değişen metin her 1,8 sn'de bir okunmasın diye gizlidir.
 */
export function AnalyzingCard({ steps, detail, onCancel }: { steps: string[]; detail: string | null; onCancel: () => void }) {
  const [index, setIndex] = useState(0);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Deklanşör kalkar: klavye odağı belgeye düşmesin.
    cancelRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (steps.length < 2) return;
    const timer = window.setInterval(() => setIndex((current) => Math.min(current + 1, steps.length - 1)), STEP_MS);
    return () => window.clearInterval(timer);
  }, [steps.length]);

  return (
    <div
      className={cn(
        styles.camGlass,
        "lm-rise absolute inset-x-3 bottom-[calc(16px+env(safe-area-inset-bottom,0px))] mx-auto max-w-[440px] rounded-[26px] px-4 pb-4 pt-[14px]",
      )}
    >
      <div className="flex items-center gap-[14px]">
        <span aria-hidden="true" className={styles.analyzeOrb}>
          <span />
        </span>
        <div className="min-w-0 flex-1">
          <p role="status" className="sr-only">
            {steps[0]}
          </p>
          <p key={index} aria-hidden="true" className={cn(styles.analyzeStep, "line-clamp-2 text-lm-headline font-semibold")}>
            {steps[index]}
          </p>
          {detail ? <p className="mt-[2px] truncate text-lm-footnote text-white/70">{detail}</p> : null}
        </div>
        <button
          ref={cancelRef}
          type="button"
          aria-label="Vazgeç"
          onClick={onCancel}
          className="grid h-11 w-11 flex-none place-items-center rounded-full bg-white/10 text-white/85"
        >
          <SolarIcon name="close" size={20} />
        </button>
      </div>
      <div aria-hidden="true" className={styles.analyzeBar}>
        <span />
      </div>
    </div>
  );
}
