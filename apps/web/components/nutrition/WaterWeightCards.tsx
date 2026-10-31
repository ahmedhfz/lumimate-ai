"use client";

import { SolarIcon } from "@/components/icons/solar";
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
import { WEIGHT_TONE_CLASS } from "./meal-visuals";
import styles from "./nutrition.module.css";
import { useAfterFirstFrame } from "./use-first-frame";

export const WATER_STEP_ML = 250;

type WaterCardProps = {
  waterMl: number;
  targetMl: number;
  canUndo: boolean;
  busy: boolean;
  onAdd: () => void;
  onUndo: () => void;
};

// Su (P2/P3): başlık, dalgalı bardak, "1,5 L / 2,5 L", son eklemeyi geri al (−) ve "+ 250 ml". Yüzde yalnız bardağın
// doluluğu ve ekran okuyucu metnidir; litreyle aynı bilgiyi ikinci kez yazmaz. Düğmeler istek sürerken `disabled`
// olmaz (odaktaki düğme disabled olunca odak body'ye düşer, art arda Enter boşa gider): "+" yükleniyor gösterir ve
// tıklamayı yutar, "−" aria-disabled olur; çift isteği sayfadaki busy koruması engeller. Yeni toplam canlı bölgeden
// duyurulur.
export function WaterGlassCard({ waterMl, targetMl, canUndo, busy, onAdd, onUndo }: WaterCardProps) {
  const percent = Math.round(getProgressPercent(waterMl, targetMl));
  const ready = useAfterFirstFrame();

  return (
    <section
      aria-labelledby="nutrition-water-title"
      className="glass-card lm-rise flex flex-col items-center gap-[10px] rounded-[24px] p-d-16 md:gap-3 md:rounded-[30px] md:p-d-18"
      style={{ animationDelay: "240ms" }}
    >
      <h2 id="nutrition-water-title" className="lm-h2 self-stretch">
        Su
      </h2>
      <span aria-hidden="true" className={styles.glass}>
        <span className={styles.glassFill} style={{ height: `${ready ? percent : 0}%` }}>
          <svg className={styles.glassWave} viewBox="0 0 128 12" width="128" height="12">
            <path d="M0 6 Q 16 0 32 6 T 64 6 T 96 6 T 128 6 V 12 H 0 Z" fill="#4E8DF7" fillOpacity="0.85" />
          </svg>
          <span className={styles.glassBody} />
        </span>
        <span className={styles.glassShine} />
      </span>
      <p aria-live="polite" aria-atomic="true" className="text-lm-headline font-semibold">
        <span className="sr-only">İçilen su: </span>
        {formatLitres(waterMl)} <span className="lm-mut text-lm-footnote font-medium">/ {formatLitres(targetMl)}</span>
        {/* Ekran okuyucu: "İçilen su: 1,5 L / 2,5 L, hedefin yüzde 60". */}
        <span className="sr-only">{`, hedefin yüzde ${percent}`}</span>
      </p>
      <div className="flex gap-[6px] self-stretch md:gap-2">
        <IconButton
          variant="tint"
          label="Son eklenen suyu geri al"
          onClick={onUndo}
          aria-disabled={!canUndo || busy || undefined}
          className="aria-disabled:cursor-default aria-disabled:opacity-50"
        >
          <SolarIcon name="minus-circle" size={20} className="md:hidden" />
          <SolarIcon name="minus" size={20} className="hidden md:block" />
        </IconButton>
        <Button
          variant="tint"
          onClick={onAdd}
          loading={busy}
          aria-label={`+ ${WATER_STEP_ML} ml su ekle`}
          className="min-w-0 flex-1 px-2"
        >
          + {WATER_STEP_ML} ml
        </Button>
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
};

// Kilo (P2/P3): son kilo, haftalık fark (hedefe göre renk) ve son 7 günün eğilim çizgisi; "Kilo ekle" panel açar.
export function WeightTrendCard({ latestWeight, todayKey, trend, goal, onOpen }: WeightCardProps) {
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
    <Button variant="tint" onClick={onOpen} className={className}>
      <SolarIcon name="add-circle" size={18} />
      Kilo ekle
    </Button>
  );

  return (
    <section
      aria-labelledby="nutrition-weight-title"
      className="glass-card lm-rise flex flex-col gap-[6px] rounded-[24px] p-d-16 md:rounded-[30px] md:p-d-18"
      style={{ animationDelay: "300ms" }}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="nutrition-weight-title" className="lm-h2">
          Kilo
        </h2>
        {addButton("hidden h-11 gap-[6px] pl-[10px] pr-[12px] text-lm-pri-text md:inline-flex")}
      </div>
      {/* Kayıt yokken sayı yerine tire yazılmaz; alttaki not boş durumu söyler. */}
      {latestWeight ? (
        <p className="text-lm-title2 font-semibold md:mt-1 md:text-lm-title1">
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
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          {last ? (
            <path
              d={`M${last.x} ${last.y} l0 0`}
              stroke="var(--pri)"
              strokeWidth="7"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              className={points.length > 1 ? "md:hidden" : undefined}
            />
          ) : null}
        </svg>
      ) : (
        <span className="mt-auto" />
      )}
      {addButton("mt-[6px] w-full gap-[6px] px-2 md:hidden")}
    </section>
  );
}
