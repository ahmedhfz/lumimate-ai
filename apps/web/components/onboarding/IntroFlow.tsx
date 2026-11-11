"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  calculateAgeYears,
  calculateNutritionTargets,
  DEFAULT_WATER_ML_TARGET,
  type NutritionActivityLevel,
  type NutritionDaySummary,
  type NutritionGoal,
  type OnboardingAnswers,
  type TaskDateKey,
} from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { firstNameOf } from "@/components/layout/LumiIsland";
import { Button, IconButton, useLmReducedMotion, useToast } from "@/components/ui/glass";
import { getTodayDateKey } from "@/lib/features/date/today-key";
import { fetchNutritionDay, saveNutritionProfile, type NutritionProfileValues } from "@/lib/features/nutrition/services/client";
import { birthKeyFromParts, initialBirthSelection, type BirthParts } from "@/lib/onboarding/birth-date";
import { clampHeightCm, clampWeightDg, defaultBodyFor } from "@/lib/onboarding/body-metrics";
import { writeFirstTaskSuggestion } from "@/lib/onboarding/draft";
import {
  AI_TONE_SAMPLES,
  CHOICES,
  firstTaskSuggestion,
  flowSteps,
  introSummary,
  isPreferenceKey,
  meetSubtitle,
  STEP_SUBS,
  STEP_TITLES,
  type ChoiceKey,
} from "@/lib/onboarding/intro-copy";
import { defaultUserPreferences } from "@/lib/onboarding/preferences";
import { createClient } from "@/lib/supabase/client";
import { useDashboardProfile } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import type { ActiveFlow, IntroController } from "./intro-controller";
import {
  BirthdayWheel,
  ChoiceList,
  HeightRuler,
  IntroOrb,
  IntroSummaryTick,
  NutritionGoalEditor,
  NutritionResultView,
  SexPicker,
  ToneSample,
  WeightRuler,
  type GoalTargets,
} from "./IntroVisuals";
import { dispatchIntroSaved, updateUserMeta, useUserMeta, type PersonalSex } from "./OnboardingContext";
import styles from "./onboarding.module.css";

// Tam ekran tek soruluk adım akışı (prototip P2 obDefs/obGo/obNext/obBack/obSkip/obClose/finishWelcome, renderVals "Onboarding katmanı").
// Akış başına bir kez bağlanır (IntroHost anahtarlar); adımlar ve başlangıç değerleri akış başında dondurulur.

type Phase = "idle" | "out" | "in";
type NutritionProfile = NonNullable<NutritionDaySummary["profile"]>;
type NutritionSeed = { profile: NutritionProfile | null; latestWeightKg: number | null };
type SeedState = { status: "loading" } | { status: "error" } | { status: "ready"; seed: NutritionSeed | null };
/** Adımdaki hata. deferrable: kayıt hatası; "Şimdilik geç" ile akış bu oturum için kapanabilir (kullanıcı takılı kalmaz). */
type StepError = { text: string; deferrable?: boolean };

/** Kayıtlı bilgilerin okunması bu süreyi aşarsa yükleme hata durumuna geçer (Tekrar dene / Şimdilik kapat). */
const SEED_TIMEOUT_MS = 12_000;

type FlowProps = {
  flow: ActiveFlow;
  controller: IntroController;
  /** Kabuk başka akışa geçerken: içerik bulanıklaşarak çıkar. */
  leaving: boolean;
  /** Bu akış öncekinin yerine geldiyse içerik sağdan kayarak girer (ilk açılışta katman solarak açılır). */
  entering: boolean;
};

const PAGE_INTROS = new Set(["today", "plan", "assistant", "progress"]);

/** Adım geçişi: çıkış 260 ms, giriş 50 ms sonra yerleşir (prototip obFx). Görsel alan 70 ms gecikmeli. */
function phaseStyle(phase: Phase, direction: 1 | -1, delayMs: number): CSSProperties {
  if (phase === "out") {
    return {
      opacity: 0,
      transform: `translateX(${-32 * direction}px)`,
      filter: "blur(8px)",
      transition: "opacity 240ms ease, transform 260ms ease-in, filter 240ms ease",
    };
  }
  if (phase === "in") {
    return { opacity: 0, transform: `translateX(${32 * direction}px)`, filter: "blur(8px)", transition: "none" };
  }
  const delay = delayMs ? ` ${delayMs}ms` : "";
  return {
    opacity: 1,
    transform: "none",
    filter: "none",
    transition: `opacity 460ms${delay} ease, transform 620ms${delay} var(--ease-premium), filter 460ms${delay} ease`,
  };
}

async function loadPreferences(): Promise<OnboardingAnswers | null> {
  try {
    const response = await fetch("/api/user-preferences", { cache: "no-store" });
    if (!response.ok) return null;
    const body = (await response.json()) as { preferences?: OnboardingAnswers | null };
    return body.preferences ?? defaultUserPreferences;
  } catch {
    return null;
  }
}

/**
 * Profilden cinsiyet/doğum günü değişince beslenme profili (varsa) aynı değerlerle güncellenir.
 * Hedefler elle düzenlenmemişse ve kayıtlı kilo varsa yeni yaş/cinsiyetle yeniden hesaplanır.
 */
async function syncNutritionProfile(patch: { sex?: PersonalSex; birthDate?: TaskDateKey }) {
  const supabase = createClient();
  const todayKey = getTodayDateKey();
  const day = await fetchNutritionDay(supabase, todayKey);
  if (day.status === "error") return { ok: false as const, error: day.error };
  if (day.status !== "ready" || !day.data.profile) return { ok: true as const };
  const profile = day.data.profile;
  const sex = patch.sex ?? (profile.sex as PersonalSex);
  const birthDate = patch.birthDate ?? (profile.birth_date as TaskDateKey);
  const latestWeightKg = day.data.latest_weight?.weight_kg ?? null;
  const recalculated =
    !profile.targets_overridden && latestWeightKg !== null
      ? calculateNutritionTargets({
          sex,
          birthDate,
          heightCm: Number(profile.height_cm),
          weightKg: Number(latestWeightKg),
          activityLevel: profile.activity_level as NutritionActivityLevel,
          goal: profile.goal as NutritionGoal,
          today: todayKey,
        })
      : null;
  return saveNutritionProfile(
    supabase,
    {
      sex,
      birthDate,
      heightCm: Number(profile.height_cm),
      activityLevel: profile.activity_level as NutritionActivityLevel,
      goal: profile.goal as NutritionGoal,
      kcalTarget: recalculated?.kcalTarget ?? profile.kcal_target,
      proteinGTarget: recalculated?.proteinGTarget ?? profile.protein_g_target,
      carbsGTarget: recalculated?.carbsGTarget ?? profile.carbs_g_target,
      fatGTarget: recalculated?.fatGTarget ?? profile.fat_g_target,
      targetsOverridden: profile.targets_overridden,
      waterMlTarget: profile.water_ml_target,
    },
    null,
  );
}

export function IntroFlow(props: FlowProps) {
  const { meta } = useUserMeta();
  // Beslenme: kayıtlı profil ve son kilo cetvelleri ön doldurur; eksik cinsiyet/doğum günü sorulur.
  // Profil düzenleme: bilgi meta veride yoksa (redesign öncesi hesap) beslenme profilindeki değerden başlanır; Ayarlar
  // profil paneli de aynı yedeği gösterir. Karar akış başında dondurulur.
  const [needsSeed] = useState(() => {
    const { flow } = props;
    if (flow.key === "nutrition") return true;
    if (flow.key !== "edit") return false;
    return flow.field === "sex" ? meta.sex === null : meta.birthDate === null;
  });
  const [seedState, setSeedState] = useState<SeedState>(() => (needsSeed ? { status: "loading" } : { status: "ready", seed: null }));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!needsSeed) return;
    let done = false;
    let timer = 0;
    const finish = (next: SeedState) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      setSeedState(next);
    };
    // Yanıt gelmezse yükleme sürüp gitmez: hata durumuna geçer.
    timer = window.setTimeout(() => finish({ status: "error" }), SEED_TIMEOUT_MS);
    void fetchNutritionDay(createClient(), getTodayDateKey())
      .catch(() => null)
      .then((result) => {
        // Varsayılanlarla açılmak yalnız okuma başarılıysa ve kayıtlı profil gerçekten yoksa olur. Hata ya da eksik veride
        // akış başlamaz: kayıtlı profilin (boy, hedefler, su hedefi, son kilo) üzerine varsayılanlar yazılmasın.
        finish(
          result?.status === "ready"
            ? { status: "ready", seed: { profile: result.data.profile, latestWeightKg: result.data.latest_weight?.weight_kg ?? null } }
            : { status: "error" },
        );
      });
    return () => {
      done = true;
      window.clearTimeout(timer);
    };
  }, [needsSeed, attempt]);

  const retry = () => {
    setSeedState({ status: "loading" });
    setAttempt((current) => current + 1);
  };

  if (seedState.status !== "ready") {
    return <IntroSeedState flow={props.flow} controller={props.controller} failed={seedState.status === "error"} onRetry={retry} />;
  }
  return <IntroSteps {...props} seed={seedState.seed} />;
}

/**
 * Kayıtlı bilgiler okunurken ya da okunamadığında. Yüklenirken çıkış vardır (beslenmede adımlardaki gibi "Atla", profil
 * düzenlemede "Vazgeç"). Okunamazsa akış başlamaz: "Tekrar dene" ya da "Şimdilik kapat" (yalnız bu oturum; meta veriye
 * yazılmaz, tanıtım sonraki girişte yeniden açılır). Esc görünen kapatma kontrolüyle aynı işi yapar (data-intro-escape).
 */
function IntroSeedState({
  flow,
  controller,
  failed,
  onRetry,
}: {
  flow: ActiveFlow;
  controller: IntroController;
  failed: boolean;
  onRetry: () => void;
}) {
  const { showToast } = useToast();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const edit = flow.key === "edit";

  useEffect(() => {
    if (failed) titleRef.current?.focus({ preventScroll: true });
  }, [failed]);

  const skip = () => {
    void controller.close(flow).then((result) => {
      if (!result.ok) showToast({ text: "Tanıtım durumu kaydedilemedi; bir sonraki girişte yeniden açılabilir.", kind: "info" });
    });
  };

  return (
    <div className={styles.col} data-seed={failed ? "error" : "loading"}>
      <div className={styles.top}>
        <span className={styles.slot}>
          {edit && !failed ? (
            <IconButton label="Vazgeç" data-intro-escape="" onClick={skip}>
              <SolarIcon name="close" size={20} />
            </IconButton>
          ) : null}
        </span>
        <span className={cn(styles.slot, styles.slotEnd)}>
          {!edit && !failed ? (
            <button
              type="button"
              data-intro-escape=""
              className="lm-link justify-center"
              style={{ minWidth: 44, color: "var(--ink2)" }}
              onClick={skip}
            >
              Atla
            </button>
          ) : null}
        </span>
      </div>
      {failed ? (
        <div className={styles.head}>
          <h1 ref={titleRef} tabIndex={-1} className={styles.title}>
            Bilgilerine ulaşamadım
          </h1>
          <p className={cn("lm-sub", styles.sub)}>Bağlantını kontrol edip tekrar dene.</p>
        </div>
      ) : null}
      {failed ? (
        <div className={styles.visual}>
          <span aria-hidden="true" className={cn("glass-control", styles.seedIcon)}>
            <SolarIcon name="danger-triangle" size={34} />
          </span>
        </div>
      ) : (
        <div className={styles.visual} role="status">
          <span className={styles.loading}>
            <span aria-hidden="true" className="lm-spin" />
          </span>
          <span className="sr-only">Bilgilerin yükleniyor</span>
        </div>
      )}
      <div className={styles.foot}>
        {failed ? (
          <div className={styles.dual}>
            <Button variant="tint" className={styles.second} data-intro-escape="" onClick={() => controller.dismiss(flow)}>
              Şimdilik kapat
            </Button>
            <Button className={styles.first} onClick={onRetry}>
              Tekrar dene
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function IntroSteps({ flow, controller, leaving, entering, seed }: FlowProps & { seed: NutritionSeed | null }) {
  const { meta } = useUserMeta();
  const profile = useDashboardProfile();
  const { showToast } = useToast();
  const reduceMotion = useLmReducedMotion();
  const firstName = firstNameOf(profile?.displayName);
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const colRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const timers = useRef<number[]>([]);
  const prefsRef = useRef<OnboardingAnswers | null>(null);

  // Akış başında dondurulan değerler: adım listesi (beslenmede eksik bilgiye göre) ve cetvellerin başlangıcı.
  const [init] = useState(() => {
    const todayKey = getTodayDateKey();
    const nutritionProfile = seed?.profile ?? null;
    const knownSex: PersonalSex | null = meta.sex ?? ((nutritionProfile?.sex as PersonalSex | undefined) || null);
    const knownBirth = (meta.birthDate ?? nutritionProfile?.birth_date ?? null) as TaskDateKey | null;
    const body = defaultBodyFor(knownSex);
    const birth = initialBirthSelection(knownBirth, todayKey);
    const initialAnswers: Partial<Record<ChoiceKey, string>> = nutritionProfile
      ? { goal: nutritionProfile.goal, activity: nutritionProfile.activity_level }
      : {};
    return {
      todayKey,
      plan: flowSteps(flow.key, {
        needSex: !knownSex,
        needBirthDate: !knownBirth,
        editField: flow.key === "edit" ? flow.field : undefined,
      }),
      knownSex,
      knownBirth,
      birth: birth.parts,
      birthChosen: birth.chosen,
      heightCm: nutritionProfile ? clampHeightCm(Number(nutritionProfile.height_cm)) : body.heightCm,
      weightDg: seed?.latestWeightKg != null ? clampWeightDg(Number(seed.latestWeightKg) * 10) : body.weightDg,
      answers: initialAnswers,
      waterMl: nutritionProfile?.water_ml_target ?? DEFAULT_WATER_ML_TARGET,
    };
  });
  const { steps, end } = init.plan;
  const todayKey = init.todayKey;

  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>(entering && !reduceMotion ? "in" : "idle");
  const [direction, setDirection] = useState<1 | -1>(1);
  const [sex, setSex] = useState<PersonalSex | null>(init.knownSex);
  const [birth, setBirth] = useState<BirthParts>(init.birth);
  // Kayıtlı doğum günü yoksa çark "seçilmedi" açılır; kullanıcı çarkı oynatana kadar "Devam" kapalı kalır.
  const [birthChosen, setBirthChosen] = useState(init.birthChosen);
  const [heightCm, setHeightCm] = useState(init.heightCm);
  const [weightDg, setWeightDg] = useState(init.weightDg);
  const [answers, setAnswers] = useState<Partial<Record<ChoiceKey, string>>>(init.answers);
  const [saved, setSaved] = useState<{ sex: PersonalSex | null; birthDate: TaskDateKey | null }>({
    sex: init.knownSex,
    birthDate: init.knownBirth,
  });
  const [goalsMode, setGoalsMode] = useState<"view" | "edit">("view");
  const [calculated, setCalculated] = useState<GoalTargets | null>(null);
  const [goalDraft, setGoalDraft] = useState<GoalTargets | null>(null);
  const [summaryText, setSummaryText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<StepError | null>(null);
  const [moreBelow, setMoreBelow] = useState(false);

  const step = steps[index] ?? null;
  const kind = step ? step.kind : end;
  const choiceKey = step?.kind === "choice" ? step.key : null;
  const choice = choiceKey ? CHOICES[choiceKey] : null;
  const settled = phase === "idle";
  const locked = !settled || busy || leaving;

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => window.clearTimeout(timer));
  }, []);

  // İçerik katmana sığmıyor mu (kısa ekran): alt butonlar yapışkan kalır, altından kayan içerik zemine solar ve aşağıda
  // içerik kaldıkça alt bölümün üstünde kaydırma ipucu görünür.
  useEffect(() => {
    const col = colRef.current;
    const scroller = col?.parentElement;
    if (!col || !scroller) return;
    const measure = () => {
      const max = scroller.scrollHeight - scroller.clientHeight;
      setOverflow(max > 1);
      setMoreBelow(max - scroller.scrollTop > 24);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(col);
    observer.observe(scroller);
    scroller.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", measure);
    };
  }, []);

  // Başka akıştan gelince içerik sağdan girer.
  useEffect(() => {
    if (phase !== "in" || index !== 0) return;
    const timer = window.setTimeout(() => setPhase("idle"), 50);
    return () => window.clearTimeout(timer);
  }, [phase, index]);

  // Her yeni adımda odak başlığa gider (ekran okuyucu yeni soruyu okur; devre dışı kalan butonda odak kaybolmaz).
  useEffect(() => {
    if (settled) titleRef.current?.focus({ preventScroll: true });
  }, [index, settled, goalsMode]);

  // Sayfa tanıtımı: mevcut tercihler (yoksa varsayılanlar) cevaplanmayan sorular ezilmesin diye birleştirilir.
  useEffect(() => {
    if (!PAGE_INTROS.has(flow.key)) return;
    let alive = true;
    void loadPreferences().then((preferences) => {
      if (alive && preferences) prefsRef.current = preferences;
    });
    return () => {
      alive = false;
    };
  }, [flow.key]);

  const later = (ms: number, run: () => void) => {
    timers.current.push(window.setTimeout(run, ms));
  };

  // Yeni adım kısa ekranda kaydırılmış konumda değil, başlığından başlar.
  const resetScroll = () => {
    colRef.current?.parentElement?.scrollTo({ top: 0 });
  };

  const go = (next: number, dir: 1 | -1, apply?: () => void) => {
    if (reduceMotion) {
      apply?.();
      setIndex(next);
      resetScroll();
      return;
    }
    setDirection(dir);
    setPhase("out");
    later(260, () => {
      apply?.();
      setIndex(next);
      setPhase("in");
      resetScroll();
    });
    later(310, () => setPhase("idle"));
  };

  const savePreferences = async (nextAnswers: Partial<Record<ChoiceKey, string>>) => {
    if (!PAGE_INTROS.has(flow.key)) return true;
    const page = flow.key as "today" | "plan" | "assistant" | "progress";
    const answered = Object.fromEntries(
      Object.entries(nextAnswers).filter(([key, value]) => isPreferenceKey(key as ChoiceKey) && value),
    ) as Partial<OnboardingAnswers>;
    setBusy(true);
    const base = prefsRef.current ?? (await loadPreferences());
    if (!base) {
      setBusy(false);
      // Hiçbir soru cevaplanmadıysa yazılacak bir şey yok; özet gerçek tercihleri gösteremeyeceği için tanıtım kapanır
      // (kullanıcı okunamayan tercihler yüzünden katmanda takılı kalmaz).
      if (Object.keys(answered).length === 0) {
        closeFlow();
        return false;
      }
      setError({ text: "Tercihlerin okunamadı. Bağlantını kontrol edip tekrar dene.", deferrable: true });
      return false;
    }
    prefsRef.current = base;
    const merged: OnboardingAnswers = { ...base, ...answered };
    if (Object.keys(answered).length > 0) {
      const response = await fetch("/api/user-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: merged }),
      }).catch(() => null);
      if (!response?.ok) {
        setBusy(false);
        setError({ text: "Tercihlerin kaydedilemedi. Tekrar dene.", deferrable: true });
        return false;
      }
      prefsRef.current = merged;
      // İlk görev önerisi (Bugün'deki "İlk küçük adım" kartı ve first_task_cta_* olayları): yalnız ana zorlanma bu tanıtımda
      // gerçekten cevaplandıysa. Özetteki "İlk önerim" ile aynı cümle.
      if (page === "today" && answered.mainStruggle) writeFirstTaskSuggestion(firstTaskSuggestion(merged));
      dispatchIntroSaved(page);
    }
    setSummaryText(introSummary(page, merged));
    setBusy(false);
    return true;
  };

  const calculateTargets = (nextAnswers: Partial<Record<ChoiceKey, string>>): GoalTargets | null => {
    if (!saved.sex || !saved.birthDate || !nextAnswers.goal || !nextAnswers.activity) return null;
    const targets = calculateNutritionTargets({
      sex: saved.sex,
      birthDate: saved.birthDate,
      heightCm,
      weightKg: weightDg / 10,
      activityLevel: nextAnswers.activity as NutritionActivityLevel,
      goal: nextAnswers.goal as NutritionGoal,
      today: todayKey,
    });
    return { kcal: targets.kcalTarget, protein: targets.proteinGTarget, carbs: targets.carbsGTarget, fat: targets.fatGTarget };
  };

  const advance = async (skip: boolean) => {
    if (locked || !step) return;
    setError(null);
    let nextAnswers = answers;
    if (step.kind === "sex") {
      if (skip) setSex(saved.sex);
      else setSaved((current) => ({ ...current, sex }));
    }
    if (step.kind === "bday" && !skip) {
      const key = birthKeyFromParts(birth);
      setSaved((current) => ({ ...current, birthDate: key }));
    }
    if (step.kind === "choice" && skip && answers[step.key]) {
      nextAnswers = { ...answers };
      delete nextAnswers[step.key];
      setAnswers(nextAnswers);
    }
    const next = index + 1;
    if (next >= steps.length && end === "summary") {
      const ok = await savePreferences(nextAnswers);
      if (!ok) return;
    }
    if (next >= steps.length && end === "result") {
      const targets = calculateTargets(nextAnswers);
      if (!targets) {
        setError({ text: "Hedefleri hesaplamak için bilgiler eksik." });
        return;
      }
      go(next, 1, () => {
        setCalculated(targets);
        setGoalDraft(targets);
        setGoalsMode("view");
      });
      return;
    }
    go(next, 1);
  };

  const back = () => {
    if (locked || index === 0 || flow.key === "edit") return;
    setError(null);
    go(Math.min(index, steps.length) - 1, -1, () => setGoalsMode("view"));
  };

  const closeFlow = () => {
    if (busy) return;
    void controller.close(flow).then((result) => {
      if (!result.ok) showToast({ text: "Tanıtım durumu kaydedilemedi; bir sonraki girişte yeniden açılabilir.", kind: "info" });
    });
  };

  // Atla: soruyu cevapsız geçer. Beslenmede adımlar hedef hesabı için birbirine bağlı; orada tanıtımın tamamını kapatır.
  const skip = () => {
    if (locked) return;
    if (flow.key === "nutrition") {
      closeFlow();
      return;
    }
    void advance(true);
  };

  const finishWelcome = async () => {
    setBusy(true);
    setError(null);
    const result = await controller.completeWelcome({ sex: saved.sex, birthDate: saved.birthDate });
    if (!result.ok) {
      setBusy(false);
      setError({ text: "Bilgilerin kaydedilemedi. Bağlantını kontrol edip tekrar dene.", deferrable: true });
    }
  };

  // Kayıt hatasında "Şimdilik geç": akış yalnız bu oturum için kapanır (meta yazılmadığı için sonraki girişte yeniden açılır).
  const defer = () => {
    if (busy) return;
    controller.dismiss(flow);
  };

  const saveEdit = async () => {
    if (flow.key !== "edit") return;
    const patch = flow.field === "sex" ? (sex ? { sex } : null) : { birthDate: birthKeyFromParts(birth) };
    if (!patch) return;
    setBusy(true);
    setError(null);
    const metaResult = await updateUserMeta(patch);
    if (!metaResult.ok) {
      setBusy(false);
      setError({ text: "Bilgin kaydedilemedi. Bağlantını kontrol edip tekrar dene." });
      return;
    }
    const nutritionResult = await syncNutritionProfile(patch);
    if (!nutritionResult.ok) {
      setBusy(false);
      setError({ text: "Beslenme profilin güncellenemedi. Tekrar dene." });
      return;
    }
    dispatchIntroSaved("personal");
    showToast({ text: "Profil güncellendi", kind: "done" });
    void controller.close(flow);
  };

  const saveNutrition = async (targets: GoalTargets, overridden: boolean) => {
    const goal = answers.goal as NutritionGoal | undefined;
    const activity = answers.activity as NutritionActivityLevel | undefined;
    if (!saved.sex || !saved.birthDate || !goal || !activity) {
      setError({ text: "Hedefleri kaydetmek için bilgiler eksik." });
      return;
    }
    // Kayıtlı bilgiler okunmadan (seed yok) yazılmaz: kayıtlı profil varsayılanlarla ezilmesin. IntroFlow okuma başarısızken
    // adımları zaten açmaz; bu, yazma yolundaki ikinci güvence.
    if (!seed) {
      setError({ text: "Kayıtlı bilgilerin okunamadı; hedefler kaydedilmedi." });
      return;
    }
    setBusy(true);
    setError(null);
    const values: NutritionProfileValues = {
      sex: saved.sex,
      birthDate: saved.birthDate,
      heightCm,
      activityLevel: activity,
      goal,
      kcalTarget: targets.kcal,
      proteinGTarget: targets.protein,
      carbsGTarget: targets.carbs,
      fatGTarget: targets.fat,
      targetsOverridden: overridden,
      waterMlTarget: init.waterMl,
    };
    const weightKg = weightDg / 10;
    // Kayıtlı profilde kilo değişmediyse bugüne yeni kilo kaydı yazılmaz (Beslenme profil formuyla aynı kural).
    const writeWeight = !seed.profile || seed.latestWeightKg === null || Math.abs(Number(seed.latestWeightKg) - weightKg) > 0.01;
    const result = await saveNutritionProfile(createClient(), values, writeWeight ? { day: getTodayDateKey(), weightKg } : null);
    if (!result.ok) {
      setBusy(false);
      setError({ text: result.error });
      return;
    }
    // Tanışmada atlanan bilgiler meta veriye de yazılır (doğum günü kartı ve profil buradan okur).
    if (meta.sex !== values.sex || meta.birthDate !== values.birthDate) {
      await updateUserMeta({ sex: values.sex, birthDate: values.birthDate });
    }
    dispatchIntroSaved("nutrition");
    closeFlow();
  };

  const primary = () => {
    if (locked) return;
    if (kind === "meet") return void finishWelcome();
    if (kind === "summary") return closeFlow();
    if (flow.key === "edit") return void saveEdit();
    void advance(false);
  };

  const goalsFirst = () => {
    if (locked || !calculated) return;
    if (goalsMode === "edit" && goalDraft) {
      const changed = (["kcal", "protein", "carbs", "fat"] as const).some((key) => goalDraft[key] !== calculated[key]);
      void saveNutrition(goalDraft, changed);
      return;
    }
    void saveNutrition(calculated, false);
  };

  const goalsSecond = () => {
    if (locked || !calculated) return;
    setError(null);
    if (goalsMode === "edit") go(index, 1, () => {
      setGoalsMode("view");
      setGoalDraft(calculated);
    });
    else go(index, 1, () => setGoalsMode("edit"));
  };

  // --- Metinler ---
  // Alt cümle yalnız ekranın başka yerde göstermediği bilgiyi taşırsa: karşılama, cinsiyetin neden sorulduğu, özet ve
  // tanışma sonu. Diğer adımlarda görsel kendini anlatır (yaş çarkın altında, cetvel ipucu, seçenek açıklamaları, butonlar).
  let title = "";
  let sub = "";
  switch (kind) {
    case "hello":
      title = firstName ? `Hoş geldin, ${firstName}` : "Hoş geldin";
      sub = STEP_SUBS.hello;
      break;
    case "sex":
      title = STEP_TITLES.sex;
      sub = STEP_SUBS.sex;
      break;
    case "bday":
    case "height":
    case "weight":
      title = STEP_TITLES[kind];
      break;
    case "choice":
      title = choice?.question ?? "";
      break;
    case "summary":
      title = STEP_TITLES.summary;
      sub = summaryText;
      break;
    case "result":
      title = STEP_TITLES.result;
      break;
    case "meet":
      title = STEP_TITLES.meet;
      sub = meetSubtitle(firstName, saved.birthDate ? calculateAgeYears(saved.birthDate, todayKey) : null);
      break;
  }

  const questionSteps = steps.filter((item) => item.kind !== "hello");
  const questionIndex = index - (steps[0]?.kind === "hello" ? 1 : 0);
  const showSegments = kind !== "hello" && questionSteps.length >= 2;

  const canBack = flow.key !== "edit" && index > 0;
  const canClose = flow.key === "edit";
  const canSkip = step !== null && flow.key !== "edit" && step.kind !== "hello";
  const primaryDisabled =
    (kind === "choice" && !!choiceKey && !answers[choiceKey]) || (kind === "sex" && !sex) || (kind === "bday" && !birthChosen);
  // Kayıt hatası (tanışma sonu ya da tanıtımın son sorusu): ana buton yeniden dener, yanında "Şimdilik geç" çıkar.
  const deferrable = Boolean(error?.deferrable) && kind !== "result";
  const primaryLabel = deferrable
    ? "Tekrar dene"
    : kind === "hello"
      ? "Başlayalım"
      : kind === "meet"
        ? "Uygulamaya geç"
        : kind === "summary"
          ? "Tamam"
          : flow.key === "edit"
            ? "Kaydet"
            : "Devam";
  const visualPhase: Phase = leaving ? "out" : phase;

  // --- Görsel ---
  let visual: ReactNode = null;
  if (kind === "hello" || kind === "meet") visual = <IntroOrb confetti={kind === "meet"} />;
  else if (kind === "summary") visual = <IntroSummaryTick />;
  else if (kind === "sex") visual = <SexPicker value={sex} onChange={(value) => !locked && setSex(value)} />;
  else if (kind === "bday") {
    const age = calculateAgeYears(birthKeyFromParts(birth), todayKey);
    const ageId = `${titleId}-age`;
    // Kutlamadan hiç bahsedilmez (SPEC §5): doğum günü kartı Bugün'de sürpriz olarak çıkar.
    visual = (
      <>
        <BirthdayWheel
          value={birth}
          todayKey={todayKey}
          pristine={!birthChosen}
          describedBy={ageId}
          onChange={(value) => {
            setBirth(value);
            setBirthChosen(true);
          }}
        />
        <p id={ageId} aria-live="polite" className={styles.age} data-pristine={!birthChosen || undefined}>
          {birthChosen ? `${age} yaşındasın` : "Henüz seçilmedi"}
        </p>
      </>
    );
  } else if (kind === "height") visual = <HeightRuler value={heightCm} onChange={(value) => setHeightCm(value)} />;
  else if (kind === "weight") visual = <WeightRuler value={weightDg} heightCm={heightCm} onChange={(value) => setWeightDg(value)} />;
  else if (kind === "choice" && choice && choiceKey) {
    const selected = answers[choiceKey] ?? null;
    visual = (
      <>
        <ChoiceList
          def={choice}
          value={selected}
          labelledBy={titleId}
          onChange={(value) => {
            if (!locked) setAnswers((current) => ({ ...current, [choiceKey]: value }));
          }}
        />
        {choiceKey === "aiTone" ? (
          // Canlı bölge ton adımı boyunca hep durur; yalnız içteki örnek (giriş animasyonu için) her seçimde yeniden bağlanır.
          // Önceden var olmayan bir canlı bölgeyi ekran okuyucular çoğu zaman duyurmaz.
          <div aria-live="polite" className={styles.sampleSlot}>
            {selected ? <ToneSample key={selected} text={AI_TONE_SAMPLES[selected as keyof typeof AI_TONE_SAMPLES]} /> : null}
          </div>
        ) : null}
      </>
    );
  } else if (kind === "result" && calculated) {
    visual =
      goalsMode === "edit" && goalDraft ? (
        <NutritionGoalEditor value={goalDraft} onChange={setGoalDraft} />
      ) : (
        <NutritionResultView targets={calculated} waterMl={init.waterMl} />
      );
  }

  return (
    <div ref={colRef} className={styles.col} data-overflow={overflow} data-phase={visualPhase}>
      <div className={styles.top}>
        <span className={styles.slot}>
          {canBack ? (
            <IconButton label="Önceki soru" onClick={back}>
              <SolarIcon name="alt-arrow-left" size={22} />
            </IconButton>
          ) : null}
          {canClose ? (
            // Esc bu butonla aynı işi yapar (IntroHost data-intro-escape'e tıklar); kayıt sürerken ikisi de etkisizdir.
            <IconButton label="Vazgeç" data-intro-escape="" onClick={closeFlow}>
              <SolarIcon name="close" size={20} />
            </IconButton>
          ) : null}
        </span>
        {showSegments ? (
          <span className={styles.segs}>
            {questionSteps.map((_, segmentIndex) => (
              // Cam boncuk: geçilen ve içinde bulunulan soru sıvıyla dolar; içinde bulunulan biraz büyüktür.
              <span key={segmentIndex} aria-hidden="true" className={cn("lm-vessel", styles.seg)} data-current={segmentIndex === questionIndex}>
                <span className={cn("lm-liquid", styles.segFill)} style={{ height: segmentIndex <= questionIndex ? "100%" : "0%" }} />
              </span>
            ))}
            <span className="sr-only">
              {questionIndex < questionSteps.length
                ? `Soru ${questionIndex + 1} / ${questionSteps.length}`
                : `${questionSteps.length} soru tamamlandı`}
            </span>
          </span>
        ) : null}
        <span className={cn(styles.slot, styles.slotEnd)}>
          {canSkip ? (
            <button type="button" className="lm-link justify-center" style={{ minWidth: 44, color: "var(--ink2)" }} onClick={skip}>
              Atla
            </button>
          ) : null}
        </span>
      </div>

      <div className={styles.head} style={phaseStyle(visualPhase, direction, 0)}>
        <h1 id={titleId} ref={titleRef} tabIndex={-1} className={styles.title}>
          {title}
        </h1>
        {sub ? <p className={cn("lm-sub", styles.sub)}>{sub}</p> : null}
      </div>

      <div className={styles.visual} style={phaseStyle(visualPhase, direction, 70)}>
        {visual}
      </div>

      <div className={styles.foot}>
        {/* Kısa ekranda aşağıda içerik kaldıkça kaydırma ipucu (yalnız görsel; içerik Tab ile de erişilir). */}
        <span aria-hidden="true" className={cn("glass-control", styles.more)} data-show={moreBelow && settled}>
          <SolarIcon name="alt-arrow-down" size={18} />
        </span>
        {error ? (
          <p role="alert" className={styles.error}>
            {error.text}
          </p>
        ) : null}
        {deferrable ? (
          <div className={styles.dual}>
            <Button variant="tint" className={styles.second} data-intro-escape="" onClick={defer} disabled={busy}>
              Şimdilik geç
            </Button>
            <Button className={styles.first} onClick={primary} loading={busy}>
              {primaryLabel}
            </Button>
          </div>
        ) : kind === "result" ? (
          <div className={styles.dual}>
            <Button variant="tint" className={styles.second} onClick={goalsSecond} disabled={busy}>
              {goalsMode === "edit" ? "Vazgeç" : "Elle düzenle"}
            </Button>
            <Button className={styles.first} onClick={goalsFirst} loading={busy}>
              {goalsMode === "edit" ? "Kaydet" : "Hedefleri onayla"}
            </Button>
          </div>
        ) : (
          <Button className={styles.primary} onClick={primary} disabled={primaryDisabled} loading={busy}>
            {primaryLabel}
          </Button>
        )}
      </div>
    </div>
  );
}
