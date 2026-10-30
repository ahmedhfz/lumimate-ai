"use client";

import { useRef } from "react";
import type { TaskDateKey } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { Chip, IconButton } from "@/components/ui/glass";
import { nutritionDayLabel, nutritionDayNav, shiftNutritionDay } from "@/lib/features/nutrition/view-model";

type NutritionDayNavProps = {
  dayKey: TaskDateKey;
  todayKey: TaskDateKey;
  onSelect: (dayKey: TaskDateKey) => void;
};

// Sınırdaki ok aria-disabled olur (disabled değil): basılıyken sınıra gelinince odak düğmede kalır, body'ye düşmez.
const arrowClass = "aria-disabled:cursor-default aria-disabled:opacity-50";

// Beslenme başlığındaki gün gezinmesi: solda gün ("Bugün" / "Dün" / "28 Ekim Salı", altında tarih ya da "2 gün önce"),
// sağda "Bugün" hapı (geçmiş gündeyken) ve önceki / sonraki gün. Bugünden ileri ve 30 günden geri gidilmez.
// Oklar sağa yaslıdır: gün adının uzunluğu ve hapın görünmesi okların yerini değiştirmez (art arda dokunulabilir).
export function NutritionDayNav({ dayKey, todayKey, onSelect }: NutritionDayNavProps) {
  const prevRef = useRef<HTMLButtonElement>(null);
  const { isToday, canGoBack, canGoForward } = nutritionDayNav(dayKey, todayKey);
  const label = nutritionDayLabel(dayKey, todayKey);

  const goToday = () => {
    // Hap bu seçimle DOM'dan kalkar; odak body'ye düşmesin diye önceki gün okuna geçer.
    prevRef.current?.focus();
    onSelect(todayKey);
  };

  return (
    <div role="group" aria-label="Gün seçimi" className="flex w-full min-w-0 items-center gap-3 md:w-auto">
      <p aria-live="polite" className="min-w-0 flex-1 md:flex-none md:text-right">
        <span className="block text-[17px] font-[650] leading-[22px] tracking-[-0.01em]">{label.title}</span>
        {label.detail ? (
          <span className="lm-mut block text-[13px] font-medium leading-[18px]">
            <span className="sr-only">, </span>
            {label.detail}
          </span>
        ) : null}
      </p>
      <div className="flex flex-none items-center gap-2">
        {isToday ? null : (
          // <1024'te 36 px hap: primitive'in uzatması 1 px kenarlık yüzünden 42 px kalıyor; 44 px'e tamamlanır.
          <Chip surface="glass" onClick={goToday} aria-label="Bugüne dön" className="after:inset-y-[-5px] after:content-['']">
            Bugün
          </Chip>
        )}
        <IconButton
          ref={prevRef}
          label="Önceki gün"
          aria-disabled={!canGoBack || undefined}
          onClick={() => {
            if (canGoBack) onSelect(shiftNutritionDay(dayKey, -1, todayKey));
          }}
          className={arrowClass}
        >
          <SolarIcon name="alt-arrow-left" size={20} />
        </IconButton>
        <IconButton
          label="Sonraki gün"
          aria-disabled={!canGoForward || undefined}
          onClick={() => {
            if (canGoForward) onSelect(shiftNutritionDay(dayKey, 1, todayKey));
          }}
          className={arrowClass}
        >
          <SolarIcon name="alt-arrow-right" size={20} />
        </IconButton>
      </div>
    </div>
  );
}
