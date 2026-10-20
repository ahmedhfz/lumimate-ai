"use client";

import { useState } from "react";
import { Droplet, Undo2 } from "lucide-react";
import type { MutationResult, NutritionDaySummary } from "@lumimate/shared";
import { getProgressPercent } from "@/lib/features/nutrition/calculations";
import { formatNumber } from "@/lib/features/nutrition/labels";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Progress } from "@/components/ui/Progress";
import { nutritionTouchTargetClassName } from "@/components/nutrition/form-styles";

const WATER_STEP_ML = 250;

type WaterCardProps = {
  waterMl: number;
  targetMl: number;
  logs: NutritionDaySummary["water_logs"];
  onAdd: (amountMl: number) => Promise<MutationResult<void>>;
  onUndo: (logId: string) => Promise<MutationResult<void>>;
};

export function WaterCard({ waterMl, targetMl, logs, onAdd, onUndo }: WaterCardProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // water_logs eski→yeni sıralıdır; geri al son eklemeyi siler.
  const lastLog = logs.at(-1) ?? null;

  const run = async (action: () => Promise<MutationResult<void>>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await action();
    setBusy(false);
    if (!result.ok) setError(result.error);
  };

  return (
    <Card className="p-4 sm:p-5" padding="none">
      <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
        <Droplet size={20} className="text-helper" aria-hidden="true" /> Su
      </h2>
      <p className="mt-2 text-sm text-muted">
        <span className="text-xl font-semibold text-ink">{formatNumber(waterMl)}</span> / {formatNumber(targetMl)} ml
      </p>
      <Progress value={getProgressPercent(waterMl, targetMl)} barClassName="bg-helper" className="mt-3 h-2.5" />
      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="lg" className={nutritionTouchTargetClassName} onClick={() => run(() => onAdd(WATER_STEP_ML))} disabled={busy}>
          +{WATER_STEP_ML} ml
        </Button>
        <Button
          variant="secondary"
          size="lg"
          className={nutritionTouchTargetClassName}
          onClick={() => lastLog && run(() => onUndo(lastLog.id))}
          disabled={busy || !lastLog}
        >
          <Undo2 size={18} aria-hidden="true" /> Son eklemeyi geri al
        </Button>
      </div>
      {error ? <p className="mt-2 text-sm font-semibold text-rose" role="alert">{error}</p> : null}
    </Card>
  );
}
