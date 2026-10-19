"use client";

import { FormEvent, useId, useState } from "react";
import { Scale } from "lucide-react";
import type { MutationResult, NutritionDaySummary } from "@lumimate/shared";
import { formatDateKey, formatNumber } from "@/lib/features/nutrition/labels";
import { parseDraftNumber } from "@/lib/features/nutrition/meal-draft";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { nutritionInputClassName, nutritionLabelClassName } from "@/components/nutrition/form-styles";

type WeightCardProps = {
  weightKg: number | null;
  latestWeight: NutritionDaySummary["latest_weight"];
  onSave: (weightKg: number) => Promise<MutationResult<void>>;
};

export function WeightCard({ weightKg, latestWeight, onSave }: WeightCardProps) {
  const inputId = useId();
  const [value, setValue] = useState(weightKg === null ? "" : String(weightKg));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "error" | "success"; text: string } | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parseDraftNumber(value);

    if (parsed === null || Number.isNaN(parsed) || parsed < 20 || parsed > 400) {
      setMessage({ type: "error", text: "Kilo 20 ile 400 kg arasında olmalı." });
      return;
    }

    setSaving(true);
    setMessage(null);
    const result = await onSave(Math.round(parsed * 10) / 10);
    setSaving(false);
    setMessage(result.ok ? { type: "success", text: "Bugünün kilosu kaydedildi." } : { type: "error", text: result.error });
  };

  return (
    <Card className="p-4 sm:p-5" padding="none">
      <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
        <Scale size={20} className="text-primary" aria-hidden="true" /> Kilo
      </h2>
      <p className="mt-2 text-sm text-muted">
        {latestWeight ? (
          <>
            Son kayıt: <span className="font-semibold text-ink">{formatNumber(latestWeight.weight_kg)} kg</span> ({formatDateKey(latestWeight.logged_on)})
          </>
        ) : (
          "Henüz kilo kaydı yok."
        )}
      </p>
      <form onSubmit={handleSubmit} className="mt-4 flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor={inputId} className={nutritionLabelClassName}>Bugünün kilosu (kg)</label>
          <input
            id={inputId}
            inputMode="decimal"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            className={nutritionInputClassName}
          />
        </div>
        <Button type="submit" size="md" disabled={saving}>
          {saving ? "Kaydediliyor..." : "Kaydet"}
        </Button>
      </form>
      {message ? (
        <p className={message.type === "error" ? "mt-2 text-sm font-semibold text-rose" : "mt-2 text-sm font-semibold text-success"} role="status">
          {message.text}
        </p>
      ) : null}
    </Card>
  );
}
