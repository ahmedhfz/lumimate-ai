"use client";

import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3 } from "lucide-react";
import type { NutritionWeekDay } from "@lumimate/shared";
import { formatNumber, formatWeekdayKey } from "@/lib/features/nutrition/labels";
import { Card } from "@/components/ui/Card";

type WeeklyKcalChartProps = {
  week: NutritionWeekDay[] | null;
  kcalTarget: number;
};

export function WeeklyKcalChart({ week, kcalTarget }: WeeklyKcalChartProps) {
  const data = (week ?? []).map((day) => ({ day: formatWeekdayKey(day.day), kcal: day.kcal }));
  // Ortalama yalnız kayıt girilen günlerden hesaplanır; boş gün ortalamayı düşürmez.
  const loggedDays = (week ?? []).filter((day) => day.entry_count > 0);
  const average = loggedDays.length ? Math.round(loggedDays.reduce((sum, day) => sum + day.kcal, 0) / loggedDays.length) : 0;

  return (
    <Card className="p-4 sm:p-5" padding="none">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
          <BarChart3 size={20} className="text-primary" aria-hidden="true" /> Son 7 gün
        </h2>
        <p className="text-sm text-muted">Ortalama {formatNumber(average)} kcal</p>
      </div>
      {week === null ? (
        <p className="mt-4 text-sm text-muted">Haftalık özet yüklenemedi.</p>
      ) : (
        <div className="mt-3 h-[200px] w-full" role="img" aria-label={`Son 7 günün kalori grafiği, ortalama ${average} kcal`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 12, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#E7E0F4" strokeDasharray="4 4" />
              <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: "#52607F", fontSize: 12 }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: "#52607F", fontSize: 12 }} allowDecimals={false} />
              <Tooltip
                cursor={{ fill: "rgba(109,74,255,0.06)" }}
                formatter={(value) => [`${formatNumber(Number(value))} kcal`, "Kalori"]}
                contentStyle={{ border: "1px solid #E9E3F5", borderRadius: 16, boxShadow: "0 18px 48px rgba(65, 40, 130, 0.08)" }}
              />
              <ReferenceLine y={kcalTarget} stroke="#F6A23A" strokeDasharray="6 4" ifOverflow="extendDomain" />
              <Bar dataKey="kcal" radius={[8, 8, 0, 0]} fill="#7C55FF" maxBarSize={36} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <p className="mt-2 text-xs text-muted">Kesikli çizgi günlük hedefin ({formatNumber(kcalTarget)} kcal).</p>
    </Card>
  );
}
