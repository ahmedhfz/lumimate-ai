"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { NutritionDaySummary } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { IconButton } from "@/components/ui/glass";
import { getProgressPercent, getRemainingKcal } from "@/lib/features/nutrition/calculations";
import { formatInteger } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import { KCAL_RING_STOPS, MACRO_TONES } from "./meal-visuals";
import { useCountUp } from "./use-count-up";
import styles from "./nutrition.module.css";
import { useAfterFirstFrame } from "./use-first-frame";

type NutritionProfile = NonNullable<NutritionDaySummary["profile"]>;

type KcalSummaryCardProps = {
  totals: NutritionDaySummary["totals"];
  profile: NutritionProfile;
  onEditGoals: () => void;
  /** Geniş ekran başlığı; geçmiş günde "Dünün kalorisi" gibi. */
  title?: string;
  className?: string;
};

// Üç makro kutusu aynı düzende dizilir: "değer / hedef" üçünde de tek satıra sığıyorsa yan yana, birinde bile
// sığmıyorsa (dar telefon, üç basamaklı değer) hepsinde hedef alt satıra geçer. Kutu genişliği (kırılım, yoğunluk) ya
// da metin genişliği (değer değişimi, font yüklenmesi) değişince yeniden ölçülür. Satırdaki parçalar içerik
// genişliğinde kaldığı için ölçüm iki düzende de aynıdır.
function useUniformMacroLines() {
  const rowRef = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const lines = Array.from(row.querySelectorAll<HTMLElement>("[data-macro-line]"));
    const parts = lines.flatMap((line) => Array.from(line.children));
    const measure = () => {
      setStacked(
        lines.some((line) => {
          const widths = Array.from(line.children, (child) => child.getBoundingClientRect().width);
          const gap = Number.parseFloat(getComputedStyle(line).columnGap) || 0;
          const needed = widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1);
          return needed > line.getBoundingClientRect().width + 0.5;
        }),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    parts.forEach((part) => observer.observe(part));
    return () => observer.disconnect();
  }, []);

  return { rowRef, stacked };
}

// Kalori özeti (P2 "Kalori özeti", P3 "Bugünün kalorisi"): kalan kalori halkası (dokununca hedefler paneli) ve
// üç makro kutusu. Halka ve çubuklar açılışta 0'dan dolar; sayı sayarak gelir.
export function KcalSummaryCard({ totals, profile, onEditGoals, title = "Bugünün kalorisi", className }: KcalSummaryCardProps) {
  const gradientId = `lmKcal${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const remaining = getRemainingKcal(profile.kcal_target, totals.kcal);
  const percent = getProgressPercent(totals.kcal, profile.kcal_target);
  const shownRemaining = useCountUp(remaining.amount, 1300);
  // Açılışta halka ve çubuklar boş başlar, bir kare sonra hedef değere geçer (CSS geçişi).
  const ready = useAfterFirstFrame();
  const { rowRef: macroRowRef, stacked: macrosStacked } = useUniformMacroLines();

  const consumedLabel = `${formatInteger(totals.kcal)} / ${formatInteger(profile.kcal_target)}`;
  const ringLabel = remaining.over
    ? `Hedefleri düzenle: günlük ${formatInteger(profile.kcal_target)} kcal, ${formatInteger(remaining.amount)} kcal fazla`
    : `Hedefleri düzenle: günlük ${formatInteger(profile.kcal_target)} kcal, ${formatInteger(remaining.amount)} kcal kaldı`;
  const macros = [
    { key: "protein", tone: MACRO_TONES.protein, value: totals.protein_g, target: profile.protein_g_target },
    { key: "carbs", tone: MACRO_TONES.carbs, value: totals.carbs_g, target: profile.carbs_g_target },
    { key: "fat", tone: MACRO_TONES.fat, value: totals.fat_g, target: profile.fat_g_target },
  ] as const;

  return (
    <section
      aria-label="Kalori özeti"
      className={cn(
        "glass-card lm-rise relative flex flex-col rounded-[30px] p-d-20 md:rounded-[32px] md:p-d-22",
        className,
      )}
      style={{ animationDelay: "60ms" }}
    >
      <h2 className="lm-h2 hidden md:block">{title}</h2>
      <IconButton
        variant="tint"
        label="Hedefleri düzenle"
        onClick={onEditGoals}
        className="absolute right-3 top-3 z-[2] text-lm-pri-text md:hidden"
      >
        <SolarIcon name="pen" size={18} />
      </IconButton>

      <div className="md:grid md:flex-1 md:place-items-center md:py-[14px]">
        <button type="button" className={styles.ring} onClick={onEditGoals} aria-label={ringLabel}>
          <svg aria-hidden="true" viewBox="0 0 196 196" className="absolute inset-0 h-full w-full -rotate-90">
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor={KCAL_RING_STOPS[0]} />
                <stop offset="1" stopColor={KCAL_RING_STOPS[1]} />
              </linearGradient>
            </defs>
            <circle cx="98" cy="98" r="84" fill="none" strokeWidth="18" style={{ stroke: "var(--track)" }} />
            <circle
              cx="98"
              cy="98"
              r="84"
              fill="none"
              stroke={`url(#${gradientId})`}
              strokeWidth="18"
              strokeLinecap="round"
              pathLength={100}
              className={styles.ringArc}
              style={{ strokeDasharray: `${ready ? percent : 0} 100` }}
            />
          </svg>
          <span className={styles.ringDisc}>
            <span
              className={cn(
                "text-[38px] font-[650] leading-[48px] tracking-[-0.04em] md:text-[40px] md:leading-[49px]",
                remaining.over && "text-lm-rose-text",
              )}
            >
              {formatInteger(shownRemaining)}
            </span>
            <span className="lm-mut mt-[2px] text-[13px] font-semibold leading-[18px] md:mt-0">
              {remaining.over ? "kcal fazla" : "kcal kaldı"}
            </span>
            <span className="lm-mut mt-[2px] text-[12px] font-medium leading-4">{consumedLabel}</span>
            <span className="mt-[6px] hidden items-center gap-1 text-[12px] font-[650] text-lm-pri-text md:inline-flex">
              <SolarIcon name="pen" size={13} />
              Hedefler
            </span>
          </span>
        </button>
      </div>

      <div ref={macroRowRef} className="mt-[18px] grid grid-cols-3 gap-[10px] md:mt-0">
        {macros.map((macro) => (
          <div key={macro.key} className="glass-tint flex min-w-0 flex-col gap-[6px] rounded-[16px] px-2 py-[10px]">
            <span className="lm-mut text-[12px] font-semibold">{macro.tone.short}</span>
            {/* Sığmayan kutu varsa üç kutuda da hedef alt satırda (useUniformMacroLines); çubuklar aynı hizada kalır. */}
            <span
              data-macro-line=""
              className={cn(
                "flex gap-x-1 text-[15px] font-[650] leading-5",
                macrosStacked ? "flex-col items-start" : "flex-wrap items-baseline",
              )}
            >
              <span className="whitespace-nowrap">{formatInteger(macro.value)}</span>
              <span className="lm-mut whitespace-nowrap text-[12px] font-medium">{`/ ${formatInteger(macro.target)} g`}</span>
            </span>
            <span aria-hidden="true" className="mt-auto block h-[6px] overflow-hidden rounded-full bg-lm-track">
              <span
                className={styles.barFill}
                style={{
                  width: `${ready ? getProgressPercent(macro.value, macro.target) : 0}%`,
                  background: macro.tone.fill,
                }}
              />
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
