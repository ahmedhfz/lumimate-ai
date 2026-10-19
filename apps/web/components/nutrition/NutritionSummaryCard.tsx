import type { CSSProperties } from "react";
import type { NutritionDaySummary } from "@lumimate/shared";
import { getProgressPercent, getRemainingKcal } from "@/lib/features/nutrition/calculations";
import { formatNumber } from "@/lib/features/nutrition/labels";
import { Card } from "@/components/ui/Card";
import { Progress } from "@/components/ui/Progress";

type NutritionProfile = NonNullable<NutritionDaySummary["profile"]>;

type NutritionSummaryCardProps = {
  totals: NutritionDaySummary["totals"];
  profile: NutritionProfile;
};

// Üst özet: kalan kalori halkası ve makro barları.
export function NutritionSummaryCard({ totals, profile }: NutritionSummaryCardProps) {
  const remaining = getRemainingKcal(profile.kcal_target, totals.kcal);
  const percent = getProgressPercent(totals.kcal, profile.kcal_target);
  const ringStyle = { "--summary-progress-angle": `${percent * 3.6}deg` } as CSSProperties;
  const macros = [
    { label: "Protein", value: totals.protein_g, target: profile.protein_g_target, barClassName: "bg-primary-soft" },
    { label: "Karbonhidrat", value: totals.carbs_g, target: profile.carbs_g_target, barClassName: "bg-helper" },
    { label: "Yağ", value: totals.fat_g, target: profile.fat_g_target, barClassName: "bg-warning" },
  ];

  return (
    <Card className="p-4 sm:p-5" padding="none">
      <div className="grid items-center gap-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-8">
        <div className="flex items-center gap-4 sm:flex-col sm:gap-2">
          <div
            className="summary-progress-ring grid h-32 w-32 shrink-0 place-items-center rounded-full"
            style={ringStyle}
            role="img"
            aria-label={`${formatNumber(totals.kcal)} / ${formatNumber(profile.kcal_target)} kcal alındı`}
          >
            <div className="grid h-[100px] w-[100px] place-items-center rounded-full bg-[var(--surface-flat)] text-center">
              <div>
                <p className={remaining.over ? "text-2xl font-semibold text-rose" : "text-2xl font-semibold text-ink"}>
                  {formatNumber(remaining.amount)}
                </p>
                <p className="text-xs font-medium text-muted">{remaining.over ? "kcal fazla" : "kcal kaldı"}</p>
              </div>
            </div>
          </div>
          <p className="text-sm text-muted">
            <span className="font-semibold text-ink">{formatNumber(totals.kcal)}</span> / {formatNumber(profile.kcal_target)} kcal
          </p>
        </div>

        <div className="space-y-3">
          {macros.map((macro) => (
            <div key={macro.label}>
              <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                <span className="font-semibold text-ink">{macro.label}</span>
                <span className="text-muted">
                  {formatNumber(macro.value)} / {formatNumber(macro.target)} g
                </span>
              </div>
              <Progress value={getProgressPercent(macro.value, macro.target)} barClassName={macro.barClassName} className="h-2.5" />
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}
