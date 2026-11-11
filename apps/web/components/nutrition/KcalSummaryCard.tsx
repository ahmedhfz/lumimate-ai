"use client";

import { useEffect, useState } from "react";
import type { NutritionDaySummary } from "@lumimate/shared";
import { getProgressPercent, getRemainingKcal } from "@/lib/features/nutrition/calculations";
import { formatInteger } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import { CountUpInteger } from "./CountUpInteger";
import { MACRO_TONES } from "./meal-visuals";
import { useCountUp } from "./use-count-up";
import styles from "./nutrition.module.css";
import { useAfterFirstFrame } from "./use-first-frame";
import { KcalRing, MacroVial } from "./vessels";

type NutritionProfile = NonNullable<NutritionDaySummary["profile"]>;

type KcalSummaryCardProps = {
  totals: NutritionDaySummary["totals"];
  profile: NutritionProfile;
  onEditGoals: () => void;
  className?: string;
};

// Açılış dolumu (halka 1300 ms, şişeler 1200 ms) bitince sonraki değişiklikler kısa geçer.
const SETTLE_MS = 1400;

// Kalori özeti: ekranın imza görseli. Uygulamanın "cam kap + sıvı" dili (Bugün'deki küre, su bardağı) burada da
// konuşur: kalan kalori halkası içinde sıvı akan cam bir tüptür (ucunda damla), üç makro ise dolan üç cam şişedir.
// Kart değildir; doğrudan zeminde durur. Halkaya dokununca hedefler paneli açılır; görünür düzenle kalemi sayfa
// başlığındaki hedef satırındadır. Halka ve şişeler açılışta 0'dan dolar, sayılar sayarak gelir; sonra veri değişince
// (kalem düzenleme, gün değişimi) kısa ve sakin geçer.
export function KcalSummaryCard({ totals, profile, onEditGoals, className }: KcalSummaryCardProps) {
  const remaining = getRemainingKcal(profile.kcal_target, totals.kcal);
  const percent = getProgressPercent(totals.kcal, profile.kcal_target);
  const shownRemaining = useCountUp(remaining.amount, { durationMs: 1300 });
  // Açılışta halka ve şişeler boş başlar, bir kare sonra hedef değere geçer (CSS geçişi).
  const ready = useAfterFirstFrame();
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setSettled(true), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [ready]);

  const ringLabel = remaining.over
    ? `Hedefleri düzenle: günlük ${formatInteger(profile.kcal_target)} kcal, ${formatInteger(remaining.amount)} kcal fazla`
    : `Hedefleri düzenle: günlük ${formatInteger(profile.kcal_target)} kcal, ${formatInteger(remaining.amount)} kcal kaldı`;
  const macros = [
    { key: "protein", tone: MACRO_TONES.protein, value: totals.protein_g, target: profile.protein_g_target },
    { key: "carbs", tone: MACRO_TONES.carbs, value: totals.carbs_g, target: profile.carbs_g_target },
    { key: "fat", tone: MACRO_TONES.fat, value: totals.fat_g, target: profile.fat_g_target },
  ] as const;
  const shownPercent = ready ? percent : 0;

  return (
    <section
      aria-label="Kalori özeti"
      className={cn("lm-rise", styles.kcalHero, settled && styles.settled, className)}
      style={{ animationDelay: "60ms" }}
    >
      <KcalRing percent={shownPercent} over={remaining.over} onClick={onEditGoals} ariaLabel={ringLabel}>
          {/* Dört basamaklı sayı diske sığsın diye bir punto adımı küçülür (dar telefonda her zaman). */}
          <span
            className={cn(
              "lm-num max-[359px]:text-lm-title1",
              remaining.amount >= 1000 ? "text-lm-title1" : "text-lm-display",
              remaining.over && "text-lm-rose-text",
            )}
          >
            {formatInteger(shownRemaining)}
          </span>
          <span className="lm-mut text-lm-footnote font-medium">{remaining.over ? "kcal fazla" : "kcal kaldı"}</span>
      </KcalRing>

      <div className={styles.vials}>
        {macros.map((macro) => (
          <div key={macro.key} className={styles.vialCol}>
            <MacroVial tone={macro.key} percent={ready ? getProgressPercent(macro.value, macro.target) : 0} />
            <span className="lm-mut mt-[8px] max-w-full truncate text-lm-caption font-medium">{macro.tone.short}</span>
            <span className="whitespace-nowrap text-lm-body font-semibold">
              <CountUpInteger value={macro.value} />
            </span>
            <span className="lm-mut whitespace-nowrap text-lm-caption font-medium">{`/ ${formatInteger(macro.target)} g`}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
