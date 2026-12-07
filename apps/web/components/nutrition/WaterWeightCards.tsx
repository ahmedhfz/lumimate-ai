"use client";

import { SolarIcon } from "@/components/icons/solar";
import { PendingNote } from "@/components/offline/PendingMark";
import { Button, IconButton } from "@/components/ui/glass";
import { getProgressPercent } from "@/lib/features/nutrition/calculations";
import { formatDateKey } from "@/lib/features/nutrition/labels";
import {
  formatKg,
  formatLitres,
  formatSignedKg,
  weightChartPoints,
  weightDiffTone,
  type WeightTrend,
} from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import { WEIGHT_TONE_CLASS } from "./meal-visuals";
import styles from "./nutrition.module.css";
import { useAfterFirstFrame } from "./use-first-frame";

export const WATER_STEP_ML = 250;

type WaterCardProps = {
  waterMl: number;
  targetMl: number;
  canUndo: boolean;
  /** Çevrimdışı kuyrukta bekleyen eklemeler (ml); 0 değilse "… bekliyor" notu. */
  pendingMl?: number;
  onAdd: () => void;
  onUndo: () => void;
};

// Su (P2/P3): başlık, dalgalı su bardağı ve yanında "1,5 L" ile hedef ("/ 2,5 L"), altında son eklemeyi geri al (−) ve
// "+ 250 ml". Bardak ekranın imza göstergesidir (sıvı seviyesi = hedefin yüzdesi); yüzde ayrıca yalnız ekran okuyucu
// metnidir, litreyle aynı bilgiyi ikinci kez yazmaz. Dokunuşlar iyimserdir (use-water-log): bardak ve litre hemen
// değişir, art arda dokunuşların hepsi sırayla yazılır; düğmeler istek sürerken beklemez. "−" geri alınacak kayıt
// yokken aria-disabled olur (disabled değil: odak body'ye düşmesin). Yeni toplam canlı bölgeden duyurulur. Çevrimdışıyken
// eklenen su toplama hemen girer; gönderilene kadar hedefin altında "250 ml bekliyor" yazar.
export function WaterGlassCard({ waterMl, targetMl, canUndo, pendingMl = 0, onAdd, onUndo }: WaterCardProps) {
  const percent = Math.round(getProgressPercent(waterMl, targetMl));
  const ready = useAfterFirstFrame();

  return (
    <section
      aria-labelledby="nutrition-water-title"
      className={cn("glass-card lm-rise flex flex-col gap-d-12 rounded-[20px] p-d-16 md:p-d-18", styles.waterCard)}
      style={{ animationDelay: "240ms" }}
    >
      <h2 id="nutrition-water-title" className="lm-h2">
        Su
      </h2>
      {/* Dar kartta bardak üstte, düğmeler altta; geniş kartta düğmeler sağda (nutrition.module.css .waterBody). */}
      <div className={styles.waterBody}>
        {/* 360–389 px'te kart ~160 px: bardakla litre arası daralır, "1,75 L" bölünmez. */}
        <div className="flex flex-1 items-center gap-d-14 max-[389px]:gap-[10px]">
          <span aria-hidden="true" className={styles.glass}>
            <span className={styles.glassFill} style={{ height: `${ready ? percent : 0}%` }}>
              <svg className={styles.glassWave} viewBox="0 0 128 12" width="128" height="12">
                <path d="M0 6 Q 16 0 32 6 T 64 6 T 96 6 T 128 6 V 12 H 0 Z" />
              </svg>
              <span className={styles.glassBody} />
            </span>
            <span className={styles.glassShine} />
          </span>
          <p aria-live="polite" aria-atomic="true" className="flex min-w-0 flex-col">
            <span className="sr-only">İçilen su: </span>
            <span className="whitespace-nowrap text-lm-headline font-semibold">{formatLitres(waterMl)}</span>
            <span className="lm-mut whitespace-nowrap text-lm-footnote font-medium">/ {formatLitres(targetMl)}</span>
            {/* Ekran okuyucu: "İçilen su: 1,5 L / 2,5 L, hedefin yüzde 60". */}
            <span className="sr-only">{`, hedefin yüzde ${percent}`}</span>
            {pendingMl > 0 ? <PendingNote>{`${pendingMl} ml bekliyor`}</PendingNote> : null}
          </p>
        </div>
        <div className={cn("flex gap-[6px] md:gap-2", styles.waterActions)}>
          <IconButton
            variant="tint"
            label="Son eklenen suyu geri al"
            onClick={() => {
              if (canUndo) onUndo();
            }}
            aria-disabled={!canUndo || undefined}
            className="aria-disabled:cursor-default aria-disabled:opacity-50"
          >
            <SolarIcon name="minus" size={20} />
          </IconButton>
          {/* Su eylemi su renginde (yumuşak mavi zemin): kartın tek asıl düğmesi, mor birincil eylemle yarışmaz. */}
          <button
            type="button"
            onClick={onAdd}
            aria-label={`+ ${WATER_STEP_ML} ml su ekle`}
            className={cn("lm-btn2 lm-hv min-w-0 flex-1 border-0 bg-lm-help-soft px-2 text-lm-help-text", styles.waterAdd)}
          >
            + {WATER_STEP_ML} ml
          </button>
        </div>
      </div>
    </section>
  );
}

type WeightCardProps = {
  latestWeight: { logged_on: string; weight_kg: number } | null;
  todayKey: string;
  /** Son 7 gün okunamadıysa null: haftalık fark ve grafik gösterilmez. */
  trend: WeightTrend | null;
  goal: string | null;
  onOpen: () => void;
  /** Kartın kendisine dokununca: kilo geçmişi paneli. */
  onOpenHistory: () => void;
};

// Kilo (P2/P3): son kilo, haftalık fark (hedefe göre renk) ve son 7 günün ince eğilim çizgisi. Kartın tamamı kilo
// geçmişini açar (gerilmiş düğme; başlıktaki ok bunu gösterir); "Kilo ekle" üstünde durur ve kilo panelini açar.
export function WeightTrendCard({ latestWeight, todayKey, trend, goal, onOpen, onOpenHistory }: WeightCardProps) {
  const points = trend ? weightChartPoints(trend.points) : [];
  const last = points.at(-1);
  const diff = trend ? trend.diffKg : null;
  const tone = diff === null ? "neutral" : weightDiffTone(diff, goal);
  const direction = diff === null || diff === 0 ? "sabit" : diff < 0 ? "düşüşte" : "artışta";
  const staleNote =
    latestWeight && latestWeight.logged_on !== todayKey ? `Son kayıt ${formatDateKey(latestWeight.logged_on)}` : null;
  // Fark yoksa: hafta okunamadıysa yalnız kaydın günü, okunduysa haftanın ilk kaydı.
  const noDiffNote = latestWeight ? (staleNote ?? (trend ? "Bu hafta ilk kayıt" : "Bugün kaydedildi")) : "Henüz kilo kaydı yok";

  const addButton = (className: string) => (
    <Button variant="tint" onClick={onOpen} className={cn("relative z-[2]", className)}>
      <SolarIcon name="add" size={16} />
      Kilo ekle
    </Button>
  );

  return (
    <section
      aria-labelledby="nutrition-weight-title"
      className="glass-card lm-rise relative flex flex-col gap-[4px] rounded-[20px] p-d-16 md:p-d-18"
      style={{ animationDelay: "300ms" }}
    >
      <button type="button" onClick={onOpenHistory} aria-label="Kilo geçmişini aç" className={styles.cardLink} />
      <div className="flex items-center justify-between gap-2">
        <h2 id="nutrition-weight-title" className="lm-h2 flex items-center gap-[2px]">
          Kilo
          <SolarIcon name="alt-arrow-right" size={18} className="text-lm-ink3" />
        </h2>
        {addButton("-my-[11px] hidden gap-[6px] pl-[10px] pr-[12px] text-lm-pri-text md:inline-flex")}
      </div>
      {/* Kayıt yokken sayı yerine tire yazılmaz; alttaki not boş durumu söyler. */}
      {latestWeight ? (
        <p className="lm-num mt-[6px] text-lm-title2 md:text-lm-title1">
          {formatKg(latestWeight.weight_kg)} <span className="lm-mut text-lm-footnote font-medium">kg</span>
        </p>
      ) : null}
      <p className={`text-lm-footnote font-medium ${diff === null ? "text-lm-ink2" : WEIGHT_TONE_CLASS[tone]}`}>
        {diff === null
          ? noDiffNote
          : diff === 0
            ? "Bu hafta değişmedi"
            : `${formatSignedKg(diff)} kg bu hafta`}
      </p>
      {points.length > 0 ? (
        <svg
          role="img"
          aria-label={`Son 7 gün kilo eğilimi, ${direction}`}
          viewBox="0 0 130 48"
          preserveAspectRatio="none"
          className="mt-auto h-10 w-full overflow-visible pt-1 md:h-14 md:pt-2"
        >
          {points.length > 1 ? (
            <polyline
              points={points.map((point) => `${point.x},${point.y}`).join(" ")}
              fill="none"
              stroke="var(--pri)"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          {last ? (
            <path
              d={`M${last.x} ${last.y} l0 0`}
              stroke="var(--pri)"
              strokeWidth="6"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
        </svg>
      ) : (
        <span className="mt-auto" />
      )}
      {addButton("mt-[8px] w-full gap-[6px] px-2 md:hidden")}
    </section>
  );
}
