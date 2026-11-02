"use client";

import { SolarIcon } from "@/components/icons/solar";
import { Chip } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import styles from "./plan.module.css";

type PlanPeriodNavProps = {
  /** day: Gün Akışı'nın gün gezinmesi. */
  mode: "day" | "week" | "month";
  onPrev: () => void;
  onNext: () => void;
  /** Görünen dönem bugünü içermiyorsa verilir; "Bugün" hapı görünür. */
  onToday?: () => void;
  /** glass = sayfa üstünde (mobil dönem satırı), tint = cam kartın içinde (web kart başlığı). */
  surface: "glass" | "tint";
};

// Önceki / sonraki gün, hafta ya da ay ve bugüne dönüş. Prototipte tek hafta/ay olduğu için gezinme yok; gerçek veride
// eski Plan'daki tarih seçicinin yerini alır (36 px daire, dokunma alanı 44 px). Gün Akışı da gün için kullanır.
export function PlanPeriodNav({ mode, onPrev, onNext, onToday, surface }: PlanPeriodNavProps) {
  const unit = mode === "day" ? "gün" : mode === "week" ? "hafta" : "ay";
  const material = surface === "glass" ? "glass-control" : "glass-tint";

  return (
    <div className={styles.periodNav}>
      {onToday ? (
        <Chip surface={surface} onClick={onToday} aria-label="Bugüne dön" className={styles.todayChip}>
          Bugün
        </Chip>
      ) : null}
      <button
        type="button"
        className={cn("lm-ib lm-hv", material, styles.navButton)}
        onClick={onPrev}
        aria-label={`Önceki ${unit}`}
      >
        <SolarIcon name="alt-arrow-left" size={18} />
      </button>
      <button
        type="button"
        className={cn("lm-ib lm-hv", material, styles.navButton)}
        onClick={onNext}
        aria-label={`Sonraki ${unit}`}
      >
        <SolarIcon name="alt-arrow-right" size={18} />
      </button>
    </div>
  );
}
