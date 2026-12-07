"use client";

import { formatMacroGrams } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import { MACRO_TONES } from "./meal-visuals";
import styles from "./nutrition.module.css";
import { useAfterFirstFrame } from "./use-first-frame";

type MacroSplitTubeProps = {
  protein: number;
  carbs: number;
  fat: number;
  /** false: yalnız tüp (gramlar başka yerde yazıyorsa). Varsayılan true: altında renk noktalı gram satırı. */
  legend?: boolean;
  className?: string;
};

const SEGMENTS = [
  { key: "protein", tone: "pri", kcalPerGram: 4 },
  { key: "carbs", tone: "help", kcalPerGram: 4 },
  { key: "fat", tone: "warn", kcalPerGram: 9 },
] as const;

// Makro dağılımı ("cam kap + sıvı" dili): tek yatay cam tüpte üç sıvı dilimi; dilimin genişliği o makronun kalori
// payıdır (protein ve karbonhidrat 4, yağ 9 kcal/g). Tüp süstür (aria-hidden); gramları altındaki satır söyler
// ("Protein 26 g · Karb. 36 g · Yağ 29 g"). Değer değişince (gram düzenleme) dilimler kısa bir geçişle yeniden bölünür.
export function MacroSplitTube({ protein, carbs, fat, legend = true, className }: MacroSplitTubeProps) {
  const ready = useAfterFirstFrame();
  const grams = { protein, carbs, fat };
  const parts = SEGMENTS.map((segment) => {
    const value = Number.isFinite(grams[segment.key]) ? Math.max(0, grams[segment.key]) : 0;
    return { ...segment, grams: value, kcal: value * segment.kcalPerGram };
  });

  return (
    <div className={cn("min-w-0", className)}>
      <span aria-hidden="true" className={cn("lm-vessel lm-tube lm-tube-h", styles.macroTube)}>
        <span className={cn(styles.macroFlow, ready && styles.macroFlowReady)}>
          {parts.map((part) =>
            part.kcal > 0 ? (
              <span key={part.key} className={cn("lm-liquid", styles.macroSeg)} data-tone={part.tone} style={{ flexGrow: part.kcal }} />
            ) : null,
          )}
        </span>
        <span className="lm-tube-shine" />
      </span>
      {legend ? (
        // 390 px altında (panel içi ~306–323 px) aralıklar daralır: üç makro iki basamaklı değerlerle tek satırda kalır
        // ("Yağ 28,8 g" tek başına ikinci satıra düşüyordu).
        <p className="m-0 mt-2 flex flex-wrap gap-x-[14px] gap-y-1 text-lm-footnote font-medium max-[389px]:gap-x-[10px]">
          {parts.map((part) => (
            <span key={part.key} className="inline-flex items-center gap-[6px] whitespace-nowrap max-[389px]:gap-[4px]">
              <span aria-hidden="true" className={styles.macroDot} style={{ background: MACRO_TONES[part.key].fill }} />
              <span className="lm-mut">{MACRO_TONES[part.key].short}</span>
              <span>{formatMacroGrams(part.grams)}</span>
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}
