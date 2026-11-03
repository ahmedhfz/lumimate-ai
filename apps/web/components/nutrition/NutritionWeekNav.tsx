"use client";

import { useRef } from "react";
import type { TaskDateKey } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { Chip, IconButton } from "@/components/ui/glass";
import { nutritionWeekLabel, nutritionWeekNav, nutritionWeekStart, shiftNutritionWeek } from "@/lib/features/nutrition/weekly";

type NutritionWeekNavProps = {
  weekStart: TaskDateKey;
  todayKey: TaskDateKey;
  onSelect: (weekStart: TaskDateKey) => void;
};

// Sınırdaki ok aria-disabled olur (disabled değil): basılıyken sınıra gelinince odak düğmede kalır, body'ye düşmez.
const arrowClass = "aria-disabled:cursor-default aria-disabled:opacity-50";

// Hafta görünümünün gezinmesi (NutritionDayNav'ın eşi): solda "Bu hafta" ya da "27 Eki – 2 Kas" (uzun tarih ve kaç hafta
// önce olduğu yalnız ekran okuyucuya), sağda "Bu hafta" hapı (geçmiş haftadayken) ve önceki / sonraki hafta. Bu haftadan
// ileri ve 52 haftadan geri gidilmez. Oklar sağa yaslıdır: etiketin uzunluğu okların yerini değiştirmez.
export function NutritionWeekNav({ weekStart, todayKey, onSelect }: NutritionWeekNavProps) {
  const prevRef = useRef<HTMLButtonElement>(null);
  const { isCurrent, canGoBack, canGoForward } = nutritionWeekNav(weekStart, todayKey);
  const label = nutritionWeekLabel(weekStart, todayKey);

  const goCurrent = () => {
    // Hap bu seçimle DOM'dan kalkar; odak body'ye düşmesin diye önceki hafta okuna geçer.
    prevRef.current?.focus();
    onSelect(nutritionWeekStart(todayKey));
  };

  return (
    <div role="group" aria-label="Hafta seçimi" className="flex w-full min-w-0 items-center gap-3 md:w-auto">
      <p aria-live="polite" className="min-w-0 flex-1 md:flex-none md:text-right">
        <span aria-hidden="true" className="block text-lm-headline font-semibold">
          {label.title}
        </span>
        <span className="sr-only">{label.spoken}</span>
      </p>
      <div className="flex flex-none items-center gap-2">
        {isCurrent ? null : (
          // <1024'te 36 px hap: primitive'in uzatması 1 px kenarlık yüzünden 42 px kalıyor; 44 px'e tamamlanır.
          <Chip surface="glass" onClick={goCurrent} aria-label="Bu haftaya dön" className="after:inset-y-[-5px] after:content-['']">
            Bu hafta
          </Chip>
        )}
        <IconButton
          ref={prevRef}
          label="Önceki hafta"
          aria-disabled={!canGoBack || undefined}
          onClick={() => {
            if (canGoBack) onSelect(shiftNutritionWeek(weekStart, -1, todayKey));
          }}
          className={arrowClass}
        >
          <SolarIcon name="alt-arrow-left" size={20} />
        </IconButton>
        <IconButton
          label="Sonraki hafta"
          aria-disabled={!canGoForward || undefined}
          onClick={() => {
            if (canGoForward) onSelect(shiftNutritionWeek(weekStart, 1, todayKey));
          }}
          className={arrowClass}
        >
          <SolarIcon name="alt-arrow-right" size={20} />
        </IconButton>
      </div>
    </div>
  );
}
