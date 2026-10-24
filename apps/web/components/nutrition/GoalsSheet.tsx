"use client";

import { useState } from "react";
import {
  calculateNutritionTargets,
  isTaskDateKey,
  type MutationResult,
  type NutritionActivityLevel,
  type NutritionDaySummary,
  type NutritionGoal,
  type NutritionSex,
  type TaskDateKey,
} from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { Button, Sheet } from "@/components/ui/glass";
import type { NutritionProfileValues } from "@/lib/features/nutrition/services/client";
import {
  GOAL_STEPS,
  formatInteger,
  formatMacroLine,
  sameMacroTargets,
  stepGoalValue,
  type GoalKey,
  type GoalValues,
} from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import { HoldStepButton } from "./HoldStepButton";
import { MACRO_TONES, STEP_ACTIONS_CLASS } from "./meal-visuals";
import { useCountUp } from "./use-count-up";
import styles from "./nutrition.module.css";

type NutritionProfile = NonNullable<NutritionDaySummary["profile"]>;

type GoalsSheetProps = {
  open: boolean;
  profile: NutritionProfile;
  latestWeightKg: number | null;
  todayKey: string;
  onClose: () => void;
  /** Kaydı yapar; başarıda sayfa paneli kapatıp toast gösterir. */
  onSave: (values: NutritionProfileValues) => Promise<MutationResult<void>>;
  /**
   * Boy, kilo, hedef ve hareket bilgilerini güncelle: sayfa paneli kapatıp Beslenme tanıtımını (tam ekran adımlar,
   * mevcut profille ön dolu) açar. Eski "Profil ve hedefler" formunun bu alanları düzenleme yeteneği burada kalır.
   */
  onEditProfile?: () => void;
};

function savedGoals(profile: NutritionProfile): GoalValues {
  return {
    kcal: profile.kcal_target,
    protein: profile.protein_g_target,
    carbs: profile.carbs_g_target,
    fat: profile.fat_g_target,
    water: profile.water_ml_target,
  };
}

/** Profil ve son kiloyla formül (Mifflin-St Jeor) önerisi; hesaplanamıyorsa null. Su hedefi kayıtlı değer kalır. */
function recommendedGoals(profile: NutritionProfile, latestWeightKg: number | null, todayKey: string): GoalValues | null {
  if (latestWeightKg === null || !isTaskDateKey(profile.birth_date) || !isTaskDateKey(todayKey)) return null;
  try {
    const targets = calculateNutritionTargets({
      sex: profile.sex as NutritionSex,
      birthDate: profile.birth_date,
      heightCm: Number(profile.height_cm),
      weightKg: latestWeightKg,
      activityLevel: profile.activity_level as NutritionActivityLevel,
      goal: profile.goal as NutritionGoal,
      today: todayKey,
    });
    return {
      kcal: targets.kcalTarget,
      protein: targets.proteinGTarget,
      carbs: targets.carbsGTarget,
      fat: targets.fatGTarget,
      water: profile.water_ml_target,
    };
  } catch {
    return null;
  }
}

function toProfileValues(profile: NutritionProfile, goals: GoalValues, overridden: boolean): NutritionProfileValues {
  return {
    sex: profile.sex as NutritionSex,
    birthDate: profile.birth_date as TaskDateKey,
    heightCm: Number(profile.height_cm),
    activityLevel: profile.activity_level as NutritionActivityLevel,
    goal: profile.goal as NutritionGoal,
    kcalTarget: goals.kcal,
    proteinGTarget: goals.protein,
    carbsGTarget: goals.carbs,
    fatGTarget: goals.fat,
    targetsOverridden: overridden,
    waterMlTarget: goals.water,
  };
}

const rows: { key: GoalKey; label: string; unit: string; stepLabel: string }[] = [
  { key: "kcal", label: "Kalori", unit: "kcal", stepLabel: "50 kcal adım" },
  { key: "protein", label: "Protein", unit: "g", stepLabel: "5 g adım" },
  { key: "carbs", label: "Karbonhidrat", unit: "g", stepLabel: "5 g adım" },
  { key: "fat", label: "Yağ", unit: "g", stepLabel: "5 g adım" },
  { key: "water", label: "Su", unit: "ml", stepLabel: "250 ml adım" },
];

const tiles = [
  { key: "protein", tone: MACRO_TONES.protein, unit: "g", kcalPerUnit: 4 },
  { key: "carbs", tone: MACRO_TONES.carbs, unit: "g", kcalPerUnit: 4 },
  { key: "fat", tone: MACRO_TONES.fat, unit: "g", kcalPerUnit: 9 },
  { key: "water", tone: MACRO_TONES.water, unit: "ml", kcalPerUnit: 0 },
] as const;

const stepClass = "text-lm-pri-text lg:border lg:border-lm-glass-border lg:bg-lm-tint lg:text-lm-ink";

type GoalsSummaryProps = {
  /** Kayıtlı hedefler: görünümde sayarak gelir. */
  saved: GoalValues;
  /** Elle düzenlerken taslak değerler (anında gösterilir; mobilde özet gizlenir), görünümde null. */
  draft: GoalValues | null;
  badge: { text: string; tone: "ok" | "pri" };
};

// Günlük kalori kutusu ve dört hedef kutusu. Sayaçlar yalnız panel açıkken (Sheet içeriği bağlıyken) çalışır ve her
// açılışta 0'dan sayar; kapalı panel sayfa açılışında boşuna kare çizmez.
function GoalsSummary({ saved, draft, badge }: GoalsSummaryProps) {
  const animated: GoalValues = {
    kcal: useCountUp(saved.kcal),
    protein: useCountUp(saved.protein),
    carbs: useCountUp(saved.carbs),
    fat: useCountUp(saved.fat),
    water: useCountUp(saved.water),
  };
  const shown = draft ?? saved;
  const display = (key: GoalKey) => (draft ? draft[key] : animated[key]);
  const share = (key: GoalKey, kcalPerUnit: number) =>
    key === "water"
      ? Math.min(100, Math.round(shown.water / 30))
      : shown.kcal
        ? Math.min(100, Math.round(((shown[key] * kcalPerUnit) / shown.kcal) * 100))
        : 0;

  return (
    <div className={cn(draft && "hidden lg:block")}>
      <div className="glass-tint flex flex-col items-center gap-1 rounded-[22px] p-[14px] text-center lg:flex-row lg:items-end lg:justify-between lg:gap-3 lg:px-[18px] lg:py-4 lg:text-left">
        <span className="flex min-w-0 flex-col gap-[2px]">
          <span className="lm-mut text-[13px] font-semibold leading-[18px]">Günlük kalori</span>
          <span className="text-[44px] font-[650] leading-[52px] tracking-[-0.04em] lg:text-[48px] lg:leading-[54px]">
            {formatInteger(display("kcal"))}
            <span className="lm-mut ml-[6px] text-[16px] font-semibold tracking-normal">kcal</span>
          </span>
        </span>
        <span
          className={cn(
            "hidden flex-none rounded-full px-[10px] py-[5px] text-[12px] font-[650] leading-4 lg:inline-block",
            badge.tone === "ok" ? "bg-lm-ok-soft text-lm-ok-text" : "bg-lm-pri-soft text-lm-pri-text",
          )}
        >
          {badge.text}
        </span>
      </div>
      <ul className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {tiles.map((tile) => (
          <li key={tile.key} className="glass-tint flex min-w-0 flex-col gap-1 rounded-[18px] px-[14px] py-3 lg:gap-[6px] lg:px-[13px]">
            <span className="flex items-center gap-[6px]">
              <span aria-hidden="true" className="h-2 w-2 flex-none rounded-full lg:hidden" style={{ background: tile.tone.dot }} />
              <span className="lm-mut text-[12px] font-semibold leading-4">{tile.tone.label}</span>
            </span>
            <span className="text-[20px] font-[650] leading-[26px] tracking-[-0.02em]">
              {formatInteger(display(tile.key))}
              <span className="lm-mut text-[13px] font-semibold tracking-normal"> {tile.unit}</span>
            </span>
            <span aria-hidden="true" className="hidden h-[5px] overflow-hidden rounded-full bg-lm-track lg:block">
              <span className={styles.barFill} style={{ width: `${share(tile.key, tile.kcalPerUnit)}%`, background: tile.tone.fill }} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Hedefleri düzenle (P2 58/59, P3 p14/p14b). Görünüm her zaman kayıtlı hedefi gösterir (sayfadaki "Hedef … kcal" ile
// aynı); "Hedefleri onayla" yazmadan kapatır. Bilgilerine ve son kilona göre hesaplanan öneri kayıtlı hedeften
// farklıysa ayrı bir satırda sunulur: "Öneriyi uygula" öneriyi kaydeder ve elle ayarlı işaretini kaldırır.
// "Elle düzenle": kayıtlı hedeflerden başlayan ± adımlar; kaydedince hedefler elle ayarlı (targets_overridden) olur,
// yalnız su değiştiyse bu işaret korunur.
export function GoalsSheet({ open, profile, latestWeightKg, todayKey, onClose, onSave, onEditProfile }: GoalsSheetProps) {
  const saved = savedGoals(profile);
  const recommended = recommendedGoals(profile, latestWeightKg, todayKey);
  const suggestion = recommended && !sameMacroTargets(recommended, saved) ? recommended : null;
  const overridden = Boolean(profile.targets_overridden);

  const [mode, setMode] = useState<"view" | "edit">("view");
  const [draft, setDraft] = useState<GoalValues>(saved);
  const [saving, setSaving] = useState<"edit" | "suggestion" | null>(null);
  const [error, setError] = useState("");

  // Her açılışta görünüm moduna ve kayıtlı değerlere döner.
  const [seenOpen, setSeenOpen] = useState(open);
  if (seenOpen !== open) {
    setSeenOpen(open);
    if (open) {
      setMode("view");
      setDraft(saved);
      setError("");
      setSaving(null);
    }
  }

  const editing = mode === "edit";

  const step = (key: GoalKey, direction: 1 | -1) =>
    setDraft((current) => ({ ...current, [key]: stepGoalValue(key, current[key], direction) }));

  const run = async (action: "edit" | "suggestion", values: NutritionProfileValues) => {
    setSaving(action);
    setError("");
    const result = await onSave(values);
    setSaving(null);
    if (!result.ok) setError(result.error);
  };

  const confirm = () => {
    if (saving) return;
    if (!editing) {
      onClose();
      return;
    }
    const macrosChanged = !sameMacroTargets(draft, saved);
    if (!macrosChanged && draft.water === saved.water) {
      onClose();
      return;
    }
    void run("edit", toProfileValues(profile, draft, macrosChanged ? true : overridden));
  };

  const applySuggestion = () => {
    if (saving || !suggestion) return;
    void run("suggestion", toProfileValues(profile, { ...suggestion, water: saved.water }, false));
  };

  const secondary = () => {
    if (saving) return;
    setError("");
    if (editing) {
      setMode("view");
      return;
    }
    setDraft(saved);
    setMode("edit");
  };

  const note = editing
    ? "Değerleri ayarla; kaydedince bütün beslenme hedeflerin güncellenir."
    : overridden
      ? "Elle ayarladığın kalori ve makro hedeflerin. Onayla ya da elle düzenle."
      : "Kalori ve makro hedeflerin. Onayla ya da elle düzenle.";
  const badge = editing
    ? ({ text: "Elle düzenleniyor", tone: "ok" } as const)
    : overridden
      ? ({ text: "Elle ayarlı", tone: "pri" } as const)
      : ({ text: "Kayıtlı hedef", tone: "ok" } as const);

  return (
    <Sheet open={open} onClose={onClose} title="Hedefleri düzenle" description={note} size="lg">
      <GoalsSummary saved={saved} draft={editing ? draft : null} badge={badge} />

      {!editing && suggestion ? (
        <div className="glass-tint mt-2 flex flex-wrap items-center gap-x-3 gap-y-0 rounded-[18px] py-[6px] pl-[14px] pr-[6px]">
          <p className="min-w-[min(100%,220px)] flex-1 py-1 text-[13px] leading-[18px]">
            <span className="block font-[650]">{`Güncel öneri: ${formatInteger(suggestion.kcal)} kcal`}</span>
            {/* Dar ekranda ayraç satır sonunda kalır: "Bilgilerine ve son kilona göre ·" / "P 138 g · K 365 g · Y 74 g". */}
            <span className="lm-mut block font-medium">
              <span>{"Bilgilerine ve son kilona göre ·"}</span>{" "}
              <span className="whitespace-nowrap">{formatMacroLine(suggestion.protein, suggestion.carbs, suggestion.fat)}</span>
            </span>
          </p>
          <Button
            variant="ghost"
            onClick={applySuggestion}
            loading={saving === "suggestion"}
            disabled={saving !== null && saving !== "suggestion"}
            aria-label={`Öneriyi uygula: günlük ${formatInteger(suggestion.kcal)} kcal`}
            className="ml-auto flex-none gap-[6px] px-[10px]"
          >
            Öneriyi uygula
          </Button>
        </div>
      ) : null}

      {editing ? (
        <ul aria-label="Hedef değerleri" className="grid gap-2 lg:mt-2 lg:grid-cols-2">
          {rows.map((row) => {
            const limits = GOAL_STEPS[row.key];
            return (
              <li
                key={row.key}
                className={cn(
                  "glass-tint flex min-h-[60px] items-center gap-1 rounded-[18px] pl-[14px] pr-1 max-[359px]:pl-3",
                  row.key === "water" && "lg:col-span-2",
                )}
              >
                <span className="block min-w-0 flex-1">
                  <span className="block text-[15px] font-[650] leading-5 max-[359px]:text-[14px]">{row.label}</span>
                  <span className="lm-mut block text-[12px] font-medium leading-4 lg:hidden">{row.stepLabel}</span>
                </span>
                <HoldStepButton
                  variant="plain"
                  label={`${row.label} hedefini azalt`}
                  onStep={() => step(row.key, -1)}
                  disabled={draft[row.key] <= limits.min || saving !== null}
                  className={stepClass}
                >
                  <SolarIcon name="minus-circle" size={22} className="lg:hidden" />
                  <SolarIcon name="minus" size={18} className="hidden lg:block" />
                </HoldStepButton>
                <output
                  aria-label={`${row.label} hedefi`}
                  className="min-w-[76px] whitespace-nowrap text-center text-[18px] font-bold leading-6 max-[359px]:min-w-0 max-[359px]:text-[16px] lg:min-w-[64px] lg:text-[16px]"
                >
                  {formatInteger(draft[row.key])} {row.unit}
                </output>
                <HoldStepButton
                  variant="plain"
                  label={`${row.label} hedefini artır`}
                  onStep={() => step(row.key, 1)}
                  disabled={draft[row.key] >= limits.max || saving !== null}
                  className={stepClass}
                >
                  <SolarIcon name="add-circle" size={22} className="lg:hidden" />
                  <SolarIcon name="add" size={18} className="hidden lg:block" />
                </HoldStepButton>
              </li>
            );
          })}
        </ul>
      ) : null}

      {error ? (
        <p className="lm-err" role="alert">
          {error}
        </p>
      ) : null}

      <div className={cn(STEP_ACTIONS_CLASS, "mt-4")}>
        <Button variant="tint" onClick={secondary} disabled={saving !== null} className="h-[52px] flex-1 rounded-[18px] font-[650]">
          {editing ? "Vazgeç" : "Elle düzenle"}
        </Button>
        <Button onClick={confirm} loading={saving === "edit"} disabled={saving === "suggestion"} className="flex-[1.3]">
          {editing ? "Kaydet" : "Hedefleri onayla"}
        </Button>
      </div>
      {onEditProfile && !editing ? (
        <Button
          variant="ghost"
          onClick={onEditProfile}
          disabled={saving !== null}
          className="mx-auto mt-2 flex gap-[6px] text-center text-[13px]"
        >
          <SolarIcon name="user-rounded" size={16} className="flex-none" />
          Boy, kilo ve hedefini güncelle
        </Button>
      ) : null}
    </Sheet>
  );
}
