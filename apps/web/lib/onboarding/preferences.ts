import {
  aiToneOptions,
  mainStruggleOptions,
  motivationDriverOptions,
  onboardingLabels,
  planningStyleOptions,
  proactivityLevelOptions,
  supportStyleOptions,
  type AiTone,
  type MainStruggle,
  type MotivationDriver,
  type OnboardingAnswers,
  type PlanningStyle,
  type ProactivityLevel,
  type SupportStyle,
} from "@lumimate/shared";

export type UserPreferencePayload = OnboardingAnswers;

export const defaultUserPreferences: UserPreferencePayload = {
  aiTone: "calm_supporter",
  supportStyle: "pick_priority",
  planningStyle: "next_step",
  motivationDriver: "clarity",
  proactivityLevel: "balanced",
  mainStruggle: "unclear_priority",
};

type PreferenceRow = {
  ai_tone?: unknown;
  support_style?: unknown;
  planning_style?: unknown;
  motivation_driver?: unknown;
  proactivity_level?: unknown;
  main_struggle?: unknown;
};

function pickOption<T extends readonly string[]>(value: unknown, options: T, fallback: T[number]) {
  return typeof value === "string" && (options as readonly string[]).includes(value) ? (value as T[number]) : fallback;
}

export function mapPreferenceRow(row: PreferenceRow | null | undefined): UserPreferencePayload {
  return {
    aiTone: pickOption(row?.ai_tone, aiToneOptions, defaultUserPreferences.aiTone) as AiTone,
    supportStyle: pickOption(row?.support_style, supportStyleOptions, defaultUserPreferences.supportStyle) as SupportStyle,
    planningStyle: pickOption(row?.planning_style, planningStyleOptions, defaultUserPreferences.planningStyle) as PlanningStyle,
    motivationDriver: pickOption(row?.motivation_driver, motivationDriverOptions, defaultUserPreferences.motivationDriver) as MotivationDriver,
    proactivityLevel: pickOption(row?.proactivity_level, proactivityLevelOptions, defaultUserPreferences.proactivityLevel) as ProactivityLevel,
    mainStruggle: pickOption(row?.main_struggle, mainStruggleOptions, defaultUserPreferences.mainStruggle) as MainStruggle,
  };
}

export function buildPreferenceContext(preferences: UserPreferencePayload | null) {
  if (!preferences) {
    return null;
  }

  return {
    aiTone: onboardingLabels.aiTone[preferences.aiTone],
    supportStyle: onboardingLabels.supportStyle[preferences.supportStyle],
    planningStyle: onboardingLabels.planningStyle[preferences.planningStyle],
    motivationDriver: onboardingLabels.motivationDriver[preferences.motivationDriver],
    proactivityLevel: onboardingLabels.proactivityLevel[preferences.proactivityLevel],
    mainStruggle: onboardingLabels.mainStruggle[preferences.mainStruggle],
  };
}
