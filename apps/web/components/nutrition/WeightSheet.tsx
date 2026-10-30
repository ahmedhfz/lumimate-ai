"use client";

import { useState, type ChangeEvent } from "react";
import type { MutationResult } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { Button, Sheet } from "@/components/ui/glass";
import { formatDateKey } from "@/lib/features/nutrition/labels";
import { formatKg, formatSignedKg, weightDiffTone } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import { HoldStepButton } from "./HoldStepButton";
import { WEIGHT_TONE_CLASS } from "./meal-visuals";
import styles from "./nutrition.module.css";

const minTenths = 200;
const maxTenths = 4000;

type WeightSheetProps = {
  open: boolean;
  /** Panel açılırken gösterilecek kilo (bugünün ya da son kaydın değeri). */
  initialKg: number | null;
  /** Haftalık fark için 7 gün penceresindeki ilk kayıt. */
  referenceKg: number | null;
  goal: string | null;
  todayKey: string;
  /** Seçili gün geçmişteyse "Dün" ya da "28 Ekim Salı"; bugünse "Bugün". */
  dayTitle?: string;
  onClose: () => void;
  onSave: (weightKg: number) => Promise<MutationResult<void>>;
};

const stepClass = "lg:!h-11 lg:!w-11 lg:border lg:border-lm-glass-border lg:!bg-lm-tint lg:!text-lm-ink lg:!shadow-none";

// Kilo ekle (P2 57, P3 p11): 0,1 kg adımlı ± (basılı tutunca hızlanır) ve kaydırıcı; bugünün kilosu olarak kaydedilir
// (aynı gün yeniden kaydedilirse güncellenir). Haftalık fark canlı hesaplanır.
export function WeightSheet({ open, initialKg, referenceKg, goal, todayKey, dayTitle = "Bugün", onClose, onSave }: WeightSheetProps) {
  // "Bugünkü", "Dünkü"; daha eski günde tarih ("28 Ekim").
  const dayAdjective = dayTitle === "Bugün" ? "Bugünkü" : dayTitle === "Dün" ? "Dünkü" : formatDateKey(todayKey);
  const dayLine = dayTitle === "Bugün" || dayTitle === "Dün" ? `${dayTitle}, ${formatDateKey(todayKey)}` : dayTitle;
  const toTenths = (kg: number | null) => Math.min(maxTenths, Math.max(minTenths, Math.round((kg ?? 70) * 10)));
  const [tenths, setTenths] = useState(() => toTenths(initialKg));
  const [range, setRange] = useState(() => ({ min: Math.min(300, toTenths(initialKg)), max: Math.max(2000, toTenths(initialKg)) }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Her açılışta başlangıç değerine döner (kapanırken son değer görünür kalır).
  const [seenOpen, setSeenOpen] = useState(open);
  if (seenOpen !== open) {
    setSeenOpen(open);
    if (open) {
      const start = toTenths(initialKg);
      setTenths(start);
      setRange({ min: Math.min(300, start), max: Math.max(2000, start) });
      setError("");
      setSaving(false);
    }
  }

  const kg = tenths / 10;
  const diff = referenceKg === null ? null : Math.round((kg - referenceKg) * 10) / 10;
  const tone = diff === null ? "neutral" : weightDiffTone(diff, goal);
  const fillPct = Math.min(100, Math.max(0, ((tenths - range.min) / (range.max - range.min)) * 100));

  const step = (delta: number) => setTenths((value) => Math.min(maxTenths, Math.max(minTenths, value + delta)));

  const handleRange = (event: ChangeEvent<HTMLInputElement>) => {
    const value = Math.round(Number(event.target.value) * 10);
    if (Number.isFinite(value)) setTenths(Math.min(range.max, Math.max(range.min, value)));
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    const result = await onSave(kg);
    setSaving(false);
    if (!result.ok) setError(result.error);
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Kilo ekle"
      description={
        <>
          <span className="lg:hidden">{`${dayLine} · 0,1 kg adımla`}</span>
          <span className="hidden lg:inline">{`${dayAdjective} ölçümünü gir (${formatDateKey(todayKey)}); haftalık fark ve grafik güncellenir.`}</span>
        </>
      }
    >
      <div className="glass-tint rounded-[22px] px-3 pb-[6px] pt-[14px] lg:px-4 lg:pb-3">
        <p className="lm-mut mb-1 hidden px-1 text-[13px] font-[650] lg:block">{`${dayAdjective} kilo`}</p>
        <div className="flex items-center justify-between gap-2">
          <HoldStepButton
            variant="primary"
            size={52}
            label="0,1 kg azalt"
            onStep={() => step(-1)}
            disabled={tenths <= minTenths || saving}
            className={stepClass}
          >
            <SolarIcon name="minus" size={22} />
          </HoldStepButton>
          <div className="flex min-w-0 flex-col items-center">
            <output
              aria-live="polite"
              className="text-[46px] font-[650] leading-[54px] tracking-[-0.04em] max-[359px]:text-[40px]"
            >
              {formatKg(kg)}
              <span className="lm-mut text-[18px] font-semibold tracking-normal"> kg</span>
            </output>
            <span className={cn("min-h-[18px] text-[13px] font-[650] leading-[18px]", WEIGHT_TONE_CLASS[tone])}>
              {diff === null ? "" : diff === 0 ? "Bu hafta değişmedi" : `${formatSignedKg(diff)} kg bu hafta`}
            </span>
          </div>
          <HoldStepButton
            variant="primary"
            size={52}
            label="0,1 kg artır"
            onStep={() => step(1)}
            disabled={tenths >= maxTenths || saving}
            className={stepClass}
          >
            <SolarIcon name="add" size={22} />
          </HoldStepButton>
        </div>
        <div className={styles.range}>
          <span aria-hidden="true" className={styles.rangeTrack}>
            <span className={styles.rangeFill} style={{ width: `${fillPct}%` }} />
          </span>
          <input
            type="range"
            className={styles.rangeInput}
            min={range.min / 10}
            max={range.max / 10}
            step={0.1}
            value={Math.min(range.max, Math.max(range.min, tenths)) / 10}
            onChange={handleRange}
            aria-label="Kilo"
            aria-valuetext={`${formatKg(kg)} kilogram`}
            disabled={saving}
          />
        </div>
      </div>
      {error ? (
        <p className="lm-err" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex gap-2">
        <Button variant="tint" onClick={onClose} className="hidden h-[52px] flex-1 rounded-[18px] font-[650] lg:inline-flex">
          Vazgeç
        </Button>
        <Button className="flex-1 lg:flex-[1.3]" onClick={save} loading={saving}>
          Kaydet
        </Button>
      </div>
    </Sheet>
  );
}
