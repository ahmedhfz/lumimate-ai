"use client";

import Link from "next/link";
import type { NutritionDaySummary } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { LiquidTube } from "@/components/ui/glass";
import { getProgressPercent, getRemainingKcal } from "@/lib/features/nutrition/calculations";
import { cn } from "@/lib/utils";
import { formatCount, formatLiters } from "./today-model";
import { nutritionHref } from "./TodayStats";

type TodayNutritionProps = {
  day: NutritionDaySummary | null;
  loading: boolean;
  error: string;
  /** Giriş animasyonu: false iken çubuklar boş başlar. */
  ready: boolean;
};

function nutritionView({ day, loading, error }: TodayNutritionProps) {
  const profile = day?.profile ?? null;
  if (!day) return { kind: loading ? ("loading" as const) : error ? ("error" as const) : ("loading" as const) };
  if (!profile) return { kind: "setup" as const };
  const remaining = getRemainingKcal(profile.kcal_target, day.totals.kcal);
  return {
    kind: "ready" as const,
    remaining,
    consumed: day.totals.kcal,
    target: profile.kcal_target,
    percent: getProgressPercent(day.totals.kcal, profile.kcal_target),
    water: day.water_ml,
    macros: [
      {
        name: "Protein",
        value: day.totals.protein_g,
        target: profile.protein_g_target,
        tone: "pri" as const,
      },
      {
        name: "Karb.",
        value: day.totals.carbs_g,
        target: profile.carbs_g_target,
        tone: "help" as const,
      },
      { name: "Yağ", value: day.totals.fat_g, target: profile.fat_g_target, tone: "warn" as const },
    ],
  };
}

/**
 * Mobil (P2): Bugün'ün altındaki beslenme satırı (→ Beslenme): başlık, kalan kcal ve günün kcal çubuğu (yüklenirken boş
 * çubuk, hedef yoksa ya da okunamadıysa not).
 */
export function NutritionRow(props: TodayNutritionProps) {
  const view = nutritionView(props);
  const ready = view.kind === "ready";
  const note = view.kind === "setup" ? "Hedeflerini kuralım" : view.kind === "error" ? "Yüklenemedi" : null;

  return (
    <Link
      href={nutritionHref}
      className="glass-card lm-rise lm-press flex w-full flex-col gap-[10px] rounded-[20px] px-d-16 py-d-14 text-left text-lm-ink md:hidden"
      style={{ animationDelay: "300ms", animationFillMode: "backwards" }}
    >
      <span className="flex items-center gap-[8px]">
        <span className="lm-h2 min-w-0 flex-1">
          Beslenme
          {view.kind === "loading" ? <span className="sr-only"> yükleniyor…</span> : null}
        </span>
        {ready ? (
          <span className={cn("text-lm-footnote font-medium", view.remaining.over ? "text-lm-rose-text" : "lm-mut")}>
            <span className={cn("text-lm-body font-semibold", !view.remaining.over && "text-lm-ink")}>
              {formatCount(view.remaining.amount)}
            </span>
            {` kcal ${view.remaining.over ? "fazla" : "kaldı"}`}
          </span>
        ) : note ? (
          // Hedef yokken ya da özet okunamadığında boş çubuk "0 kcal" gibi okunmasın diye çubuk yerine kısa not.
          <span className="lm-mut text-lm-footnote font-medium">{note}</span>
        ) : null}
        <SolarIcon name="alt-arrow-right" size={15} className="flex-none opacity-40" />
      </span>
      {/* Günün kalorisi yatay cam tüpte sıvı olarak dolar (uygulamanın cam kap + sıvı dili); aşımda gül rengi. */}
      {note ? null : (
        <LiquidTube
          orientation="horizontal"
          tone={ready && view.remaining.over ? "rose" : "ok"}
          value={ready && props.ready ? view.percent : 0}
          shine
          className="h-[12px] w-full"
        />
      )}
    </Link>
  );
}

/** Web (P3): sağ kolondaki beslenme kartı (kcal, çubuk, makrolar, su; → Beslenme). */
export function NutritionCard({ className, ...props }: TodayNutritionProps & { className?: string }) {
  const view = nutritionView(props);

  return (
    <Link
      href={nutritionHref}
      aria-label={
        view.kind === "ready"
          ? `Beslenme: ${formatCount(view.remaining.amount)} kcal ${view.remaining.over ? "fazla" : "kaldı"}, ${formatCount(view.consumed)} / ${formatCount(view.target)} kcal. Beslenme'yi aç`
          : "Beslenme'yi aç"
      }
      className={cn("glass-card lm-rise lm-hv flex-col gap-[12px] rounded-[24px] p-d-20 text-left text-lm-ink", className)}
      style={{ animationDelay: "240ms", animationFillMode: "backwards" }}
    >
      <span className="flex w-full items-center gap-[12px]">
        <span className="lm-h2 min-w-0 flex-1">Beslenme</span>
        {view.kind === "ready" ? (
          <span className="lm-mut inline-flex items-center gap-[5px] text-lm-footnote font-medium">
            <SolarIcon name="waterdrop" size={14} color="var(--help)" />
            <span className="sr-only">Su: </span>
            {formatLiters(view.water)}
          </span>
        ) : null}
        <SolarIcon name="alt-arrow-right" size={15} className="opacity-40" />
      </span>

      {view.kind === "ready" ? (
        <>
          {/* Kalan kcal tek biçimde: tüketilen / hedef ayrıca yazılmaz (çubuk oranı gösterir). */}
          <span className="flex flex-wrap items-baseline gap-x-[6px]">
            <span className={view.remaining.over ? "text-lm-title2 font-semibold text-lm-rose-text" : "text-lm-title2 font-semibold"}>
              {formatCount(view.remaining.amount)}
            </span>
            <span className="lm-mut text-lm-footnote font-medium">kcal {view.remaining.over ? "fazla" : "kaldı"}</span>
          </span>
          <LiquidTube
            orientation="horizontal"
            tone={view.remaining.over ? "rose" : "ok"}
            value={props.ready ? view.percent : 0}
            shine
            className="h-[12px] w-full"
          />
          <span className="grid w-full grid-cols-3 gap-[8px]">
            {view.macros.map((macro) => (
              <span key={macro.name} className="flex min-w-0 flex-col gap-[3px]">
                <span className="lm-mut text-lm-footnote font-medium">{macro.name}</span>
                <span className="truncate text-lm-footnote font-semibold">
                  {formatCount(macro.value)} <span className="lm-mut font-medium">/ {formatCount(macro.target)} g</span>
                </span>
                <LiquidTube
                  orientation="horizontal"
                  tone={macro.tone}
                  value={props.ready ? getProgressPercent(macro.value, macro.target) : 0}
                  className="mt-[2px] h-[8px] w-full"
                />
              </span>
            ))}
          </span>
        </>
      ) : view.kind === "setup" ? (
        <span className="text-lm-body font-medium">Hedeflerini kuralım</span>
      ) : view.kind === "error" ? (
        <span className="lm-mut text-lm-footnote font-medium">Beslenme özeti yüklenemedi.</span>
      ) : (
        <span role="status" className="flex flex-col gap-[10px]">
          <span className="sr-only">Beslenme yükleniyor…</span>
          <span aria-hidden="true" className="h-[30px] w-[60%] rounded-full bg-lm-track motion-safe:animate-pulse" />
          <span aria-hidden="true" className="h-[8px] w-full rounded-full bg-lm-track motion-safe:animate-pulse" />
        </span>
      )}
    </Link>
  );
}
