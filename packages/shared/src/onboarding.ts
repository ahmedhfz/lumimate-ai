export const ONBOARDING_SCHEMA_VERSION = 1;
export const ONBOARDING_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const onboardingDraftIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const aiToneOptions = [
  "friend",
  "life_coach",
  "calm_supporter",
  "direct_assistant",
] as const;

export const supportStyleOptions = [
  "shrink_scope",
  "pick_priority",
  "starter_step",
  "simplify_plan",
] as const;

export const planningStyleOptions = [
  "next_step",
  "top_three",
  "time_blocks",
  "flexible_list",
] as const;

export const motivationDriverOptions = [
  "clarity",
  "small_progress",
  "gentle_reminder",
  "accountability",
] as const;

export const proactivityLevelOptions = [
  "on_demand",
  "balanced",
  "active",
] as const;

export const mainStruggleOptions = [
  "unclear_priority",
  "starting",
  "too_many_tasks",
  "low_energy",
] as const;

export const onboardingSourcePlatformOptions = ["web", "mobile"] as const;

export type AiTone = (typeof aiToneOptions)[number];
export type SupportStyle = (typeof supportStyleOptions)[number];
export type PlanningStyle = (typeof planningStyleOptions)[number];
export type MotivationDriver = (typeof motivationDriverOptions)[number];
export type ProactivityLevel = (typeof proactivityLevelOptions)[number];
export type MainStruggle = (typeof mainStruggleOptions)[number];
export type OnboardingSourcePlatform = (typeof onboardingSourcePlatformOptions)[number];

export type OnboardingAnswers = {
  aiTone: AiTone;
  supportStyle: SupportStyle;
  planningStyle: PlanningStyle;
  motivationDriver: MotivationDriver;
  proactivityLevel: ProactivityLevel;
  mainStruggle: MainStruggle;
};

export type OnboardingPreview = {
  title: string;
  bullets: string[];
  firstTaskSuggestion: string;
};

export type OnboardingDraft = {
  draftId: string;
  schemaVersion: typeof ONBOARDING_SCHEMA_VERSION;
  sourcePlatform: OnboardingSourcePlatform;
  answers: OnboardingAnswers;
  preview: OnboardingPreview;
  createdAt: string;
  expiresAt: string;
};

export type CompleteOnboardingPayload = OnboardingDraft;

export type OnboardingValidationResult =
  | { ok: true; answers: OnboardingAnswers }
  | { ok: false; errors: string[] };

const onboardingAnswerKeys = [
  "aiTone",
  "supportStyle",
  "planningStyle",
  "motivationDriver",
  "proactivityLevel",
  "mainStruggle",
] as const;

export const onboardingLabels = {
  aiTone: {
    friend: "Arkadaş",
    life_coach: "Yaşam Koçu",
    calm_supporter: "Sakin Destekçi",
    direct_assistant: "Direkt Yardımcı",
  },
  supportStyle: {
    shrink_scope: "Kapsamı küçült",
    pick_priority: "Öncelik seç",
    starter_step: "Başlatıcı adım ver",
    simplify_plan: "Planı sadeleştir",
  },
  planningStyle: {
    next_step: "Tek sonraki adım",
    top_three: "Üç öncelik",
    time_blocks: "Zaman blokları",
    flexible_list: "Esnek liste",
  },
  motivationDriver: {
    clarity: "Netlik",
    small_progress: "Küçük ilerleme",
    gentle_reminder: "Nazik hatırlatma",
    accountability: "Sorumluluk hissi",
  },
  proactivityLevel: {
    on_demand: "Sadece sorunca",
    balanced: "Dengeli",
    active: "Daha aktif",
  },
  mainStruggle: {
    unclear_priority: "Öncelik bulanık",
    starting: "Başlamak zor",
    too_many_tasks: "Çok görev yığılıyor",
    low_energy: "Enerji düşüyor",
  },
} as const;

export const onboardingSteps = [
  {
    id: "aiTone",
    question: "LumiMate AI seninle nasıl konuşsun?",
    options: aiToneOptions,
  },
  {
    id: "mainStruggle",
    question: "Günün en çok nerede dağılıyor?",
    options: mainStruggleOptions,
  },
  {
    id: "planningStyle",
    question: "Planı nasıl görmek istersin?",
    options: planningStyleOptions,
  },
  {
    id: "motivationDriver",
    question: "Seni ne ilerletir?",
    options: motivationDriverOptions,
  },
  {
    id: "proactivityLevel",
    question: "AI ne kadar proaktif olsun?",
    options: proactivityLevelOptions,
  },
  {
    id: "supportStyle",
    question: "Zor günde LumiMate AI ne yapsın?",
    options: supportStyleOptions,
  },
] as const;

const aiToneDescriptions: Record<AiTone, string> = {
  friend: "daha doğal ve yakın bir dille konuşan",
  life_coach: "hedefi ve davranışı birlikte netleştiren",
  calm_supporter: "baskıyı azaltıp sakin ilerleten",
  direct_assistant: "kısa, net ve aksiyon odaklı kalan",
};

const planningDescriptions: Record<PlanningStyle, string> = {
  next_step: "önce tek sonraki adımı çıkarır",
  top_three: "günü en fazla üç önceliğe indirir",
  time_blocks: "işleri zaman bloklarına böler",
  flexible_list: "planı esnek bir liste olarak tutar",
};

const struggleSuggestions: Record<MainStruggle, string> = {
  unclear_priority: "Bugün için en kritik işi seç",
  starting: "İki dakikalık başlangıç adımını yaz",
  too_many_tasks: "Listeyi üç önceliğe indir",
  low_energy: "Düşük enerjiyle yapılacak küçük adımı seç",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOption<T extends readonly string[]>(value: unknown, options: T): value is T[number] {
  return typeof value === "string" && (options as readonly string[]).includes(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const actualKeys = Object.keys(value);
  return actualKeys.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

export function isOnboardingAnswers(value: unknown): value is OnboardingAnswers {
  if (!isRecord(value)) {
    return false;
  }

  return (
    hasExactKeys(value, onboardingAnswerKeys) &&
    isOption(value.aiTone, aiToneOptions) &&
    isOption(value.supportStyle, supportStyleOptions) &&
    isOption(value.planningStyle, planningStyleOptions) &&
    isOption(value.motivationDriver, motivationDriverOptions) &&
    isOption(value.proactivityLevel, proactivityLevelOptions) &&
    isOption(value.mainStruggle, mainStruggleOptions)
  );
}

export function isOnboardingDraftId(value: unknown): value is string {
  return typeof value === "string" && onboardingDraftIdPattern.test(value);
}

export function validateOnboardingAnswers(value: unknown): OnboardingValidationResult {
  if (isOnboardingAnswers(value)) {
    return { ok: true, answers: value };
  }

  const errors: string[] = [];
  const candidate: Record<string, unknown> = isRecord(value) ? value : {};

  if (isRecord(value) && !hasExactKeys(value, onboardingAnswerKeys)) {
    errors.push("Unexpected onboarding answer fields.");
  }

  if (!isOption(candidate.aiTone, aiToneOptions)) errors.push("Invalid aiTone.");
  if (!isOption(candidate.supportStyle, supportStyleOptions)) errors.push("Invalid supportStyle.");
  if (!isOption(candidate.planningStyle, planningStyleOptions)) errors.push("Invalid planningStyle.");
  if (!isOption(candidate.motivationDriver, motivationDriverOptions)) errors.push("Invalid motivationDriver.");
  if (!isOption(candidate.proactivityLevel, proactivityLevelOptions)) errors.push("Invalid proactivityLevel.");
  if (!isOption(candidate.mainStruggle, mainStruggleOptions)) errors.push("Invalid mainStruggle.");

  return { ok: false, errors };
}

export function buildOnboardingPreview(answers: OnboardingAnswers): OnboardingPreview {
  const tone = onboardingLabels.aiTone[answers.aiTone];
  const planning = onboardingLabels.planningStyle[answers.planningStyle];
  const struggle = onboardingLabels.mainStruggle[answers.mainStruggle];
  const support = onboardingLabels.supportStyle[answers.supportStyle];

  return {
    title: `${tone} ajan profili hazır`,
    bullets: [
      `LumiMate AI ${aiToneDescriptions[answers.aiTone]} bir asistan gibi davranır.`,
      `Planlama tarzı: ${planning}. Zorlandığın alan: ${struggle}.`,
      `Zor günlerde varsayılan destek: ${support}; ${planningDescriptions[answers.planningStyle]}.`,
    ],
    firstTaskSuggestion: struggleSuggestions[answers.mainStruggle],
  };
}

export function createOnboardingDraft(params: {
  draftId: string;
  answers: OnboardingAnswers;
  now?: Date;
  sourcePlatform?: OnboardingSourcePlatform;
}): OnboardingDraft {
  const now = params.now ?? new Date();
  const expiresAt = new Date(now.getTime() + ONBOARDING_DRAFT_TTL_MS);

  return {
    draftId: params.draftId,
    schemaVersion: ONBOARDING_SCHEMA_VERSION,
    sourcePlatform: params.sourcePlatform ?? "web",
    answers: params.answers,
    preview: buildOnboardingPreview(params.answers),
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };
}

export function isOnboardingDraftExpired(
  draft: Pick<OnboardingDraft, "expiresAt">,
  now = new Date(),
) {
  const expiresAt = Date.parse(draft.expiresAt);
  return !Number.isFinite(expiresAt) || expiresAt <= now.getTime();
}
