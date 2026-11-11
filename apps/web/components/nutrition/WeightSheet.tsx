"use client";

import { useState, type ChangeEvent, type CSSProperties } from "react";
import type { MutationResult } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { Button, Sheet } from "@/components/ui/glass";
import { formatDateKey } from "@/lib/features/nutrition/labels";
import { formatKg, formatSignedKg, weightDiffTone } from "@/lib/features/nutrition/view-model";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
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

// Kilo ekle (P2 57, P3 p11): 0,1 kg adımlı nötr ± (basılı tutunca hızlanır) ve kaydırıcı; bugünün kilosu olarak kaydedilir
// (aynı gün yeniden kaydedilirse güncellenir). Haftalık fark canlı hesaplanır. Kaydırıcı "cam kap + sıvı" dilindedir:
// izi yatay bir cam tüp, sıvı tutamağa kadar dolar (değer = sıvı seviyesi).
export function WeightSheet({ open, initialKg, referenceKg, goal, todayKey, dayTitle = "Bugün", onClose, onSave }: WeightSheetProps) {
  // Kilo kaydı internet ister (çevrimdışı kuyrukta yalnız görev ve su vardır).
  const canWrite = useCanWriteOnline();
  // Panel alt satırı yalnız ölçümün günü: "Bugün, 30 Ekim", "Dün, 29 Ekim" ya da "28 Ekim Salı".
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
      description={dayLine}
    >
      <div className="pt-[6px]">
        <div className="flex items-center justify-between gap-2">
          <HoldStepButton
            variant="tint"
            size={52}
            label="0,1 kg azalt"
            onStep={() => step(-1)}
            disabled={tenths <= minTenths || saving}
          >
            <SolarIcon name="minus" size={22} />
          </HoldStepButton>
          <div className="flex min-w-0 flex-col items-center">
            <output aria-live="polite" className="lm-num text-lm-display max-[359px]:text-lm-title1">
              {formatKg(kg)}
              <span className="lm-mut text-lm-headline font-medium"> kg</span>
            </output>
            <span className={`min-h-[18px] text-lm-footnote font-medium ${WEIGHT_TONE_CLASS[tone]}`}>
              {diff === null ? "" : diff === 0 ? "Bu hafta değişmedi" : `${formatSignedKg(diff)} kg bu hafta`}
            </span>
          </div>
          <HoldStepButton
            variant="tint"
            size={52}
            label="0,1 kg artır"
            onStep={() => step(1)}
            disabled={tenths >= maxTenths || saving}
          >
            <SolarIcon name="add" size={22} />
          </HoldStepButton>
        </div>
        <div className={styles.range}>
          {/* İz yatay bir cam tüp: sıvı tutamağa (beyaz inci) kadar dolar. */}
          <span
            aria-hidden="true"
            className={cn("lm-vessel lm-tube lm-tube-h", styles.rangeTrack)}
            style={{ "--range-fill": fillPct / 100 } as CSSProperties}
          >
            <span className={cn("lm-liquid", styles.rangeLiquid)} data-tone="pri" />
            <span className="lm-tube-shine" />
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
      {!canWrite ? <OnlineRequiredNote className="mt-3" text="Kaydetmek için internet gerekli" /> : null}
      <div className="mt-4 flex gap-2">
        <Button variant="tint" size="lg" onClick={onClose} className="hidden flex-1 lg:inline-flex">
          Vazgeç
        </Button>
        <Button className="flex-1 lg:flex-[1.3]" onClick={save} loading={saving} disabled={!canWrite}>
          Kaydet
        </Button>
      </div>
    </Sheet>
  );
}
