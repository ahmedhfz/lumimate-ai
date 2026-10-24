"use client";

import Link from "next/link";
import type { NutritionDaySummary } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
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
        fill: "linear-gradient(90deg, #6D4AFF, #8670FF)",
      },
      {
        name: "Karb.",
        value: day.totals.carbs_g,
        target: profile.carbs_g_target,
        fill: "linear-gradient(90deg, #4E8DF7, #6DA3FF)",
      },
      { name: "Yağ", value: day.totals.fat_g, target: profile.fat_g_target, fill: "linear-gradient(90deg, #F6A23A, #FAB552)" },
    ],
  };
}

const iconBox = "grid flex-none place-items-center bg-lm-ok-soft text-lm-ok-text";

/** Mobil (P2): Bugün'ün altındaki "Beslenme · N kcal kaldı" satırı (→ Beslenme). */
export function NutritionRow(props: TodayNutritionProps) {
  const view = nutritionView(props);
  const ready = view.kind === "ready";

  return (
    <Link
      href={nutritionHref}
      className="glass-card lm-rise lm-press mt-d-18 flex w-full items-center gap-d-14 rounded-[24px] p-d-16 text-left text-lm-ink md:hidden"
      style={{ animationDelay: "300ms", animationFillMode: "backwards" }}
    >
      <span aria-hidden="true" className={cn(iconBox, "h-[44px] w-[44px] rounded-[14px]")}>
        <SolarIcon name="chef-hat-minimalistic" size={20} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[6px]">
        <span className="break-words text-[15px] font-[650] leading-5">
          Beslenme ·{" "}
          <span className={cn("font-medium", ready && view.remaining.over ? "text-lm-rose-text" : "lm-mut")}>
            {ready
              ? `${formatCount(view.remaining.amount)} kcal ${view.remaining.over ? "fazla" : "kaldı"}`
              : view.kind === "setup"
                ? "Hedeflerini kuralım"
                : view.kind === "error"
                  ? "Yüklenemedi"
                  : "Yükleniyor…"}
          </span>
        </span>
        {/* Hedef yokken ya da özet okunamadığında boş çubuk "0 kcal" gibi okunmasın diye çubuk gösterilmez. */}
        {view.kind === "setup" || view.kind === "error" ? null : (
          <span aria-hidden="true" className="block h-[6px] overflow-hidden rounded-full bg-lm-track">
            <span
              className="block h-[6px] rounded-full"
              style={{
                width: `${ready && props.ready ? Math.round(view.percent) : 0}%`,
                background: "linear-gradient(90deg, #37C978, #4E8DF7)",
                transition: "width 1200ms var(--ease-premium)",
              }}
            />
          </span>
        )}
      </span>
      <SolarIcon name="alt-arrow-right" size={17} className="opacity-70" />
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
          ? `Beslenme: ${formatCount(view.remaining.amount)} kcal ${view.remaining.over ? "fazla" : "kaldı"}. Beslenme'yi aç`
          : "Beslenme'yi aç"
      }
      className={cn("glass-card lm-rise lm-hv flex-col gap-[12px] rounded-[30px] p-[18px] text-left text-lm-ink", className)}
      style={{ animationDelay: "240ms", animationFillMode: "backwards" }}
    >
      <span className="flex w-full items-center gap-[12px]">
        <span aria-hidden="true" className={cn(iconBox, "h-[40px] w-[40px] rounded-[13px]")}>
          <SolarIcon name="chef-hat-minimalistic" size={19} />
        </span>
        <span className="min-w-0 flex-1 text-[15px] font-[650]">Beslenme</span>
        {view.kind === "ready" ? (
          <span className="lm-mut inline-flex items-center gap-[5px] text-[13px] font-semibold">
            <SolarIcon name="waterdrop" size={14} color="#4E8DF7" />
            <span className="sr-only">Su: </span>
            {formatLiters(view.water)}
          </span>
        ) : null}
        <SolarIcon name="alt-arrow-right" size={17} className="opacity-70" />
      </span>

      {view.kind === "ready" ? (
        <>
          <span className="flex flex-wrap items-baseline gap-x-[6px]">
            <span
              className={cn(
                "text-[26px] font-[650] leading-[30px] tracking-[-0.03em]",
                view.remaining.over && "text-lm-rose-text",
              )}
            >
              {formatCount(view.remaining.amount)}
            </span>
            <span className="lm-mut text-[13px] font-semibold">
              kcal {view.remaining.over ? "fazla" : "kaldı"} · {formatCount(view.consumed)} / {formatCount(view.target)}
            </span>
          </span>
          <span aria-hidden="true" className="block h-[8px] w-full overflow-hidden rounded-full bg-lm-track">
            <span
              className="block h-[8px] rounded-full"
              style={{
                width: `${props.ready ? Math.round(view.percent) : 0}%`,
                background: "linear-gradient(90deg, #37C978, #4E8DF7)",
                transition: "width 1200ms var(--ease-premium)",
              }}
            />
          </span>
          <span className="grid w-full grid-cols-3 gap-[8px]">
            {view.macros.map((macro) => (
              <span key={macro.name} className="flex min-w-0 flex-col gap-[3px]">
                <span className="lm-mut text-[12px] font-semibold">{macro.name}</span>
                <span className="truncate text-[13px] font-[650]">
                  {formatCount(macro.value)} <span className="lm-mut font-medium">/ {formatCount(macro.target)} g</span>
                </span>
                <span aria-hidden="true" className="mt-[2px] block h-[5px] overflow-hidden rounded-full bg-lm-track">
                  <span
                    className="block h-[5px] rounded-full"
                    style={{
                      width: `${props.ready ? Math.round(getProgressPercent(macro.value, macro.target)) : 0}%`,
                      background: macro.fill,
                      transition: "width 1200ms var(--ease-premium)",
                    }}
                  />
                </span>
              </span>
            ))}
          </span>
        </>
      ) : view.kind === "setup" ? (
        <span className="flex flex-col gap-[4px]">
          <span className="text-[17px] font-[650] leading-[22px]">Hedeflerini kuralım</span>
          <span className="lm-mut text-[13px] font-medium leading-[18px]">
            Kalori ve makro hedeflerin Beslenme&apos;de birkaç soruyla hesaplanır.
          </span>
        </span>
      ) : view.kind === "error" ? (
        <span className="lm-mut text-[13px] font-medium">Beslenme özeti yüklenemedi.</span>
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
