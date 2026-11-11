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
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { Button, LiquidTube, Sheet } from "@/components/ui/glass";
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
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import { cn } from "@/lib/utils";
import { HoldStepButton } from "./HoldStepButton";
import { MACRO_TONES, STEP_ACTIONS_CLASS } from "./meal-visuals";
import styles from "./nutrition.module.css";
import { useAfterFirstFrame } from "./use-first-frame";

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

const rows: { key: GoalKey; label: string; unit: string }[] = [
  { key: "kcal", label: "Kalori", unit: "kcal" },
  { key: "protein", label: "Protein", unit: "g" },
  { key: "carbs", label: "Karbonhidrat", unit: "g" },
  { key: "fat", label: "Yağ", unit: "g" },
  { key: "water", label: "Su", unit: "ml" },
];

const tiles = [
  { key: "protein", tone: MACRO_TONES.protein, liquid: "pri", unit: "g" },
  { key: "carbs", tone: MACRO_TONES.carbs, liquid: "help", unit: "g" },
  { key: "fat", tone: MACRO_TONES.fat, liquid: "warn", unit: "g" },
  { key: "water", tone: MACRO_TONES.water, liquid: "help", unit: "ml" },
] as const;

type GoalsSummaryProps = {
  /** Kayıtlı hedefler. */
  saved: GoalValues;
  /** Elle düzenlerken taslak değerler (anında gösterilir; mobilde özet gizlenir), görünümde null. */
  draft: GoalValues | null;
  /** Kalori ve makro hedefleri elle ayarlıysa (targets_overridden) görünümde "Elle ayarlı" hapı. */
  overridden: boolean;
};

// Günlük kalori ve dört küçük cam kap ("cam kap + sıvı" dili; kutu ve çizgi yok): makro hedefleri üç şişe, su hedefi
// küçük bir bardak. Şişelerin seviyesi makroların kalori paylarını birbirine göre gösterir (düzenlerken canlı değişir),
// bardak 3 litreye göre dolar. Kaplar süstür; değeri altındaki rakam söyler. Rakamlar açılışta doğrudan görünür (sayaç yok): panel her
// açıldığında hedefler 0'dan sayılmaz; yalnız sıvılar dolar.
function GoalsSummary({ saved, draft, overridden }: GoalsSummaryProps) {
  const ready = useAfterFirstFrame();
  const shown = draft ?? saved;
  const display = (key: GoalKey) => shown[key];
  // Şişeler makro dengesini karşılaştırır: en büyük kalori payı olan makro şişenin %86'sına kadar dolar, diğerleri ona
  // oranla (mutlak pay %25–45 arasında kaldığı için küçük şişede seviyeler ayırt edilmiyordu). Bardak 3 litreye göre.
  const macroKcal = { protein: shown.protein * 4, carbs: shown.carbs * 4, fat: shown.fat * 9 };
  const topKcal = Math.max(macroKcal.protein, macroKcal.carbs, macroKcal.fat);
  const level = (key: (typeof tiles)[number]["key"]) =>
    key === "water" ? Math.min(100, Math.round(shown.water / 30)) : topKcal > 0 ? Math.round((macroKcal[key] / topKcal) * 86) : 0;

  return (
    <div className={cn(draft && "hidden lg:block")}>
      <div className="flex items-end justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-[2px]">
          <span className="lm-mut text-lm-footnote font-medium">Günlük kalori</span>
          <span className="lm-num text-lm-display">
            {formatInteger(display("kcal"))}
            <span className="lm-mut ml-[6px] text-lm-body font-medium">kcal</span>
          </span>
        </span>
        {overridden && !draft ? (
          <span className="mb-[10px] flex-none rounded-full bg-lm-pri-soft px-[10px] py-[5px] text-lm-caption font-medium text-lm-pri-text">
            Elle ayarlı
          </span>
        ) : null}
      </div>
      <ul className={styles.goalVessels}>
        {tiles.map((tile) => {
          const shownLevel = ready ? level(tile.key) : 0;
          return (
            <li key={tile.key} className={styles.goalVessel}>
              {tile.key === "water" ? (
                <span aria-hidden="true" className={cn(styles.glass, styles.glassMini)}>
                  <span className={styles.glassFill} style={{ height: `${shownLevel}%` }}>
                    <span className={styles.glassBody} />
                  </span>
                  <span className={styles.glassShine} />
                </span>
              ) : (
                <LiquidTube value={shownLevel} tone={tile.liquid} shine className="h-[58px] w-[24px]" />
              )}
              <span className="lm-mut mt-[8px] max-w-full truncate text-lm-caption font-medium">{tile.tone.short}</span>
              <span className="whitespace-nowrap text-lm-headline font-semibold max-[359px]:text-lm-body">
                {formatInteger(display(tile.key))}
                <span className="lm-mut text-lm-caption font-medium"> {tile.unit}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Hedefleri düzenle (P2 58/59, P3 p14/p14b). Görünüm her zaman kayıtlı hedefi gösterir (sayfadaki "Hedef … kcal" ile
// aynı); "Tamam" yazmadan kapatır (görünümde kaydedilecek değişiklik yoktur). Bilgilerine ve son kilona göre
// hesaplanan öneri kayıtlı hedeften farklıysa ayrı bir satırda sunulur: "Öneriyi uygula" öneriyi kaydeder ve elle
// ayarlı işaretini kaldırır.
// "Elle düzenle": kayıtlı hedeflerden başlayan, ince çizgiyle ayrılmış ± adım satırları; kaydedince hedefler elle ayarlı (targets_overridden) olur,
// yalnız su değiştiyse bu işaret korunur.
export function GoalsSheet({ open, profile, latestWeightKg, todayKey, onClose, onSave, onEditProfile }: GoalsSheetProps) {
  // Hedef kaydı internet ister: çevrimdışıyken "Kaydet" ve "Öneriyi uygula" devre dışı, nedeni panelde yazar.
  const canWrite = useCanWriteOnline();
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

  return (
    <Sheet open={open} onClose={onClose} title="Hedefleri düzenle" size="lg">
      <GoalsSummary saved={saved} draft={editing ? draft : null} overridden={overridden} />

      {!editing && suggestion ? (
        <div className="glass-tint mt-3 flex flex-wrap items-center gap-x-3 gap-y-0 rounded-[14px] py-[6px] pl-[14px] pr-[6px]">
          <p className="min-w-[min(100%,180px)] flex-1 py-1 text-lm-footnote">
            <span className="block font-semibold">{`Güncel öneri: ${formatInteger(suggestion.kcal)} kcal`}</span>
            <span className="lm-mut block">
              {formatMacroLine(suggestion.protein, suggestion.carbs, suggestion.fat)}
            </span>
          </p>
          <Button
            variant="ghost"
            onClick={applySuggestion}
            loading={saving === "suggestion"}
            disabled={(saving !== null && saving !== "suggestion") || !canWrite}
            aria-label={`Öneriyi uygula: günlük ${formatInteger(suggestion.kcal)} kcal`}
            className="ml-auto flex-none gap-[6px] px-[10px]"
          >
            Öneriyi uygula
          </Button>
        </div>
      ) : null}

      {editing ? (
        <ul aria-label="Hedef değerleri" className="m-0 flex list-none flex-col p-0 lg:mt-3">
          {rows.map((row, index) => {
            const limits = GOAL_STEPS[row.key];
            return (
              <li
                key={row.key}
                className={cn("flex min-h-[60px] items-center gap-2", index > 0 && "border-t border-[var(--line)]")}
              >
                <span className="block min-w-0 flex-1 text-lm-body font-medium max-[359px]:text-lm-footnote">{row.label}</span>
                <HoldStepButton
                  variant="tint"
                  label={`${row.label} hedefini azalt`}
                  onStep={() => step(row.key, -1)}
                  disabled={draft[row.key] <= limits.min || saving !== null}
                >
                  <SolarIcon name="minus" size={18} />
                </HoldStepButton>
                <output
                  aria-label={`${row.label} hedefi`}
                  className="w-[104px] flex-none whitespace-nowrap text-center text-lm-headline font-semibold max-[359px]:w-[84px] max-[359px]:text-lm-body"
                >
                  {formatInteger(draft[row.key])} {row.unit}
                </output>
                <HoldStepButton
                  variant="tint"
                  label={`${row.label} hedefini artır`}
                  onStep={() => step(row.key, 1)}
                  disabled={draft[row.key] >= limits.max || saving !== null}
                >
                  <SolarIcon name="add" size={18} />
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

      {!canWrite ? <OnlineRequiredNote className="mt-3" text="Hedefleri kaydetmek için internet gerekli" /> : null}
      <div className={cn(STEP_ACTIONS_CLASS, "mt-4")}>
        <Button variant="tint" size="lg" onClick={secondary} disabled={saving !== null} className="flex-1">
          {editing ? "Vazgeç" : "Elle düzenle"}
        </Button>
        <Button
          onClick={confirm}
          loading={saving === "edit"}
          disabled={saving === "suggestion" || (editing && !canWrite)}
          className="flex-[1.3]"
        >
          {editing ? "Kaydet" : "Tamam"}
        </Button>
      </div>
      {onEditProfile && !editing ? (
        <Button
          variant="ghost"
          onClick={onEditProfile}
          disabled={saving !== null}
          className="mx-auto mt-2 flex gap-[6px] text-center"
        >
          <SolarIcon name="user-rounded" size={16} className="flex-none" />
          Boy, kilo ve hedefini güncelle
        </Button>
      ) : null}
    </Sheet>
  );
}
