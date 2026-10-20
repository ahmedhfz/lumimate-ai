"use client";

import { FormEvent, useId, useState } from "react";
import {
  DEFAULT_WATER_ML_TARGET,
  NUTRITION_ACTIVITY_LEVELS,
  NUTRITION_GOALS,
  NUTRITION_SEXES,
  calculateNutritionTargets,
  isTaskDateKey,
  type MutationResult,
  type NutritionActivityLevel,
  type NutritionDaySummary,
  type NutritionGoal,
  type NutritionSex,
  type NutritionTargets,
  type TaskDateKey,
} from "@lumimate/shared";
import { ACTIVITY_LABELS, GOAL_LABELS, SEX_LABELS, formatNumber } from "@/lib/features/nutrition/labels";
import { parseDraftNumber } from "@/lib/features/nutrition/meal-draft";
import type { NutritionProfileValues } from "@/lib/features/nutrition/services/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  nutritionInputClassName,
  nutritionLabelClassName,
  nutritionTouchTargetClassName,
} from "@/components/nutrition/form-styles";

type NutritionProfile = NonNullable<NutritionDaySummary["profile"]>;

type NutritionProfileFormProps = {
  profile: NutritionProfile | null;
  latestWeightKg: number | null;
  todayKey: TaskDateKey;
  onSubmit: (values: NutritionProfileValues, weightKg: number | null) => Promise<MutationResult<void>>;
  onCancel?: () => void;
};

type TargetDraft = { kcal: string; protein: string; carbs: string; fat: string };

function readInRange(value: string, min: number, max: number, decimals = 0) {
  // Tam sayı alanında "1.200" binlik ayırıcı olabilir; sessizce 1'e yuvarlanmasın.
  if (decimals === 0 && /[.,]/.test(value)) return null;
  const parsed = parseDraftNumber(value);
  if (parsed === null || Number.isNaN(parsed)) return null;
  const factor = 10 ** decimals;
  const rounded = Math.round(parsed * factor) / factor;
  return rounded >= min && rounded <= max ? rounded : null;
}

function shiftYears(dateKey: TaskDateKey, years: number) {
  return `${Number(dateKey.slice(0, 4)) + years}${dateKey.slice(4)}`;
}

function toTargetDraft(targets: NutritionTargets): TargetDraft {
  return {
    kcal: String(targets.kcalTarget),
    protein: String(targets.proteinGTarget),
    carbs: String(targets.carbsGTarget),
    fat: String(targets.fatGTarget),
  };
}

function ChoiceGroup<T extends string>({
  legend,
  name,
  options,
  value,
  labels,
  onChange,
}: {
  legend: string;
  name: string;
  options: readonly T[];
  value: T | "";
  labels: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className={nutritionLabelClassName}>{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option}
            className={cn(
              // Radio sr-only olduğu için global odak outline'ı görünür label'a taşınır (2px primary, 3px offset).
              "flex min-h-11 cursor-pointer items-center rounded-[14px] border px-4 text-sm font-semibold transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[3px] has-[:focus-visible]:outline-primary",
              value === option ? "border-primary/50 bg-lilac text-primary" : "border-border text-muted hover:border-primary/30",
            )}
          >
            <input
              type="radio"
              name={name}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
              className="sr-only"
            />
            {labels[option]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Beslenme profili kurulumu ve düzenlemesi. Hedefler calculateNutritionTargets ile hesaplanır;
 * kullanıcı elle düzenlerse targets_overridden true kaydedilir ve profil değişince yeniden hesaplanmaz.
 */
export function NutritionProfileForm({ profile, latestWeightKg, todayKey, onSubmit, onCancel }: NutritionProfileFormProps) {
  const formId = useId();
  const [sex, setSex] = useState<NutritionSex | "">((profile?.sex as NutritionSex | undefined) ?? "");
  const [birthDate, setBirthDate] = useState(profile?.birth_date ?? "");
  const [height, setHeight] = useState(profile ? String(profile.height_cm) : "");
  const [weight, setWeight] = useState(latestWeightKg === null ? "" : String(latestWeightKg));
  const [activityLevel, setActivityLevel] = useState<NutritionActivityLevel>(
    (profile?.activity_level as NutritionActivityLevel | undefined) ?? "light",
  );
  const [goal, setGoal] = useState<NutritionGoal | "">((profile?.goal as NutritionGoal | undefined) ?? "");
  const [water, setWater] = useState(String(profile?.water_ml_target ?? DEFAULT_WATER_ML_TARGET));
  const [overridden, setOverridden] = useState(profile?.targets_overridden ?? false);
  const [targetDraft, setTargetDraft] = useState<TargetDraft>(() =>
    profile
      ? {
          kcal: String(profile.kcal_target),
          protein: String(profile.protein_g_target),
          carbs: String(profile.carbs_g_target),
          fat: String(profile.fat_g_target),
        }
      : { kcal: "", protein: "", carbs: "", fat: "" },
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const heightCm = readInRange(height, 100, 250, 1);
  const weightKg = readInRange(weight, 20, 400, 1);
  // upsert_nutrition_profile ile aynı sınır: doğum tarihi (bugün − 100 yıl) ile (bugün − 13 yıl) arasında.
  const validAge = isTaskDateKey(birthDate) && birthDate >= shiftYears(todayKey, -100) && birthDate <= shiftYears(todayKey, -13);
  const calculated =
    sex && goal && heightCm !== null && weightKg !== null && validAge && isTaskDateKey(birthDate)
      ? calculateNutritionTargets({ sex, birthDate, heightCm, weightKg, activityLevel, goal, today: todayKey })
      : null;

  const toggleOverride = (checked: boolean) => {
    setOverridden(checked);
    // Elle düzenleme hesaplanan değerlerden başlar; daha önce elle girilmiş hedefler korunur.
    const keepSavedOverride = profile?.targets_overridden && targetDraft.kcal;
    if (checked && calculated && !keepSavedOverride) setTargetDraft(toTargetDraft(calculated));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    if (!sex) return setError("Cinsiyet seç.");
    if (!isTaskDateKey(birthDate) || !validAge) return setError("Doğum tarihi 13 ile 100 yaş arasını vermeli.");
    if (heightCm === null) return setError("Boy 100 ile 250 cm arasında olmalı.");
    if (weightKg === null) return setError("Kilo 20 ile 400 kg arasında olmalı.");
    if (!goal) return setError("Hedef seç.");
    const waterMl = readInRange(water, 500, 6000);
    if (waterMl === null) return setError("Su hedefi 500 ile 6000 ml arasında olmalı.");

    let targets: NutritionTargets | null = calculated;
    if (overridden) {
      const kcal = readInRange(targetDraft.kcal, 800, 6000);
      const protein = readInRange(targetDraft.protein, 0, 500);
      const carbs = readInRange(targetDraft.carbs, 0, 1000);
      const fat = readInRange(targetDraft.fat, 0, 400);
      if (kcal === null) return setError("Kalori hedefi 800 ile 6000 kcal arasında olmalı.");
      if (protein === null || carbs === null || fat === null) {
        return setError("Makro hedefleri: protein 0–500, karbonhidrat 0–1000, yağ 0–400 g olmalı.");
      }
      targets = { kcalTarget: kcal, proteinGTarget: protein, carbsGTarget: carbs, fatGTarget: fat };
    }
    if (!targets) return setError("Hedefler hesaplanamadı.");

    setError("");
    setSaving(true);
    const result = await onSubmit(
      {
        sex,
        birthDate,
        heightCm,
        activityLevel,
        goal,
        ...targets,
        targetsOverridden: overridden,
        waterMlTarget: waterMl,
      },
      // Düzenlemede kilo değişmediyse bugüne yeni kilo kaydı yazılmaz.
      profile && weightKg === latestWeightKg ? null : weightKg,
    );
    setSaving(false);
    if (!result.ok) setError(result.error);
  };

  const shownTargets = overridden ? null : calculated;

  return (
    <Card className="p-4 sm:p-6" padding="none">
      <h2 className="text-xl font-semibold text-ink">{profile ? "Profili ve hedefleri düzenle" : "Beslenme profilini oluştur"}</h2>
      <p className="mt-1 text-sm text-muted">
        Günlük kalori ve makro hedeflerin bu bilgilerle hesaplanır (Mifflin-St Jeor). Bilgiler yalnız sana görünür.
      </p>

      <form onSubmit={handleSubmit} className="mt-5 grid gap-5" noValidate>
        <ChoiceGroup legend="Cinsiyet" name={`${formId}-sex`} options={NUTRITION_SEXES} value={sex} labels={SEX_LABELS} onChange={setSex} />

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor={`${formId}-birth`} className={nutritionLabelClassName}>Doğum tarihi</label>
            <input
              id={`${formId}-birth`}
              type="date"
              value={birthDate}
              max={todayKey}
              onChange={(event) => setBirthDate(event.target.value)}
              className={nutritionInputClassName}
            />
          </div>
          <div>
            <label htmlFor={`${formId}-height`} className={nutritionLabelClassName}>Boy (cm)</label>
            <input id={`${formId}-height`} inputMode="decimal" value={height} onChange={(event) => setHeight(event.target.value)} className={nutritionInputClassName} />
          </div>
          <div>
            <label htmlFor={`${formId}-weight`} className={nutritionLabelClassName}>Kilo (kg)</label>
            <input id={`${formId}-weight`} inputMode="decimal" value={weight} onChange={(event) => setWeight(event.target.value)} className={nutritionInputClassName} />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${formId}-activity`} className={nutritionLabelClassName}>Aktivite seviyesi</label>
            <select
              id={`${formId}-activity`}
              value={activityLevel}
              onChange={(event) => setActivityLevel(event.target.value as NutritionActivityLevel)}
              aria-describedby={`${formId}-activity-description`}
              className={nutritionInputClassName}
            >
              {NUTRITION_ACTIVITY_LEVELS.map((level) => (
                <option key={level} value={level}>{ACTIVITY_LABELS[level].label}</option>
              ))}
            </select>
            {/* Açıklama seçenek metninde değil burada: kapalı select dar ekranda kesilmez. */}
            <p id={`${formId}-activity-description`} className="mt-1 text-xs text-muted">
              {ACTIVITY_LABELS[activityLevel].description}
            </p>
          </div>
          <div>
            <label htmlFor={`${formId}-water`} className={nutritionLabelClassName}>Günlük su hedefi (ml)</label>
            <input id={`${formId}-water`} inputMode="numeric" value={water} onChange={(event) => setWater(event.target.value)} className={nutritionInputClassName} />
          </div>
        </div>

        <ChoiceGroup legend="Hedef" name={`${formId}-goal`} options={NUTRITION_GOALS} value={goal} labels={GOAL_LABELS} onChange={setGoal} />

        <section className="rounded-[18px] border border-border bg-lilac/40 p-4" aria-labelledby={`${formId}-targets`}>
          <h3 id={`${formId}-targets`} className="text-sm font-semibold text-ink">Günlük hedefler</h3>
          {shownTargets ? (
            <p className="mt-2 text-sm text-ink">
              <span className="text-lg font-semibold text-primary">{formatNumber(shownTargets.kcalTarget)} kcal</span>
              {" "}· Protein {shownTargets.proteinGTarget} g · Karbonhidrat {shownTargets.carbsGTarget} g · Yağ {shownTargets.fatGTarget} g
            </p>
          ) : !overridden ? (
            <p className="mt-2 text-sm text-muted">Bilgileri doldurunca hedefler burada hesaplanır.</p>
          ) : null}

          <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-ink">
            <input
              type="checkbox"
              checked={overridden}
              onChange={(event) => toggleOverride(event.target.checked)}
              className="h-5 w-5 accent-[rgb(var(--color-primary))]"
            />
            Hedefleri elle düzenle
          </label>

          {overridden ? (
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  { key: "kcal", label: "Kalori (kcal)" },
                  { key: "protein", label: "Protein (g)" },
                  { key: "carbs", label: "Karbonhidrat (g)" },
                  { key: "fat", label: "Yağ (g)" },
                ] as const
              ).map((field) => (
                <div key={field.key}>
                  <label htmlFor={`${formId}-target-${field.key}`} className={nutritionLabelClassName}>{field.label}</label>
                  <input
                    id={`${formId}-target-${field.key}`}
                    inputMode="numeric"
                    value={targetDraft[field.key]}
                    onChange={(event) => setTargetDraft((current) => ({ ...current, [field.key]: event.target.value }))}
                    className={nutritionInputClassName}
                  />
                </div>
              ))}
              {calculated ? (
                <p className="col-span-full text-xs text-muted">
                  Hesaplanan öneri: {formatNumber(calculated.kcalTarget)} kcal · P {calculated.proteinGTarget} g · K {calculated.carbsGTarget} g · Y {calculated.fatGTarget} g
                </p>
              ) : null}
            </div>
          ) : null}
        </section>

        {error ? <p className="text-sm font-semibold text-rose" role="alert">{error}</p> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {onCancel ? (
            <Button variant="secondary" size="lg" className={nutritionTouchTargetClassName} onClick={onCancel} disabled={saving}>
              Vazgeç
            </Button>
          ) : null}
          <Button type="submit" size="lg" className={nutritionTouchTargetClassName} disabled={saving}>
            {saving ? "Kaydediliyor..." : profile ? "Kaydet" : "Profili oluştur"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
