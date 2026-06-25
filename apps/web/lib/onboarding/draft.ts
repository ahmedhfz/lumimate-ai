import {
  ONBOARDING_SCHEMA_VERSION,
  ONBOARDING_DRAFT_TTL_MS,
  buildOnboardingPreview,
  isOnboardingAnswers,
  isOnboardingDraftId,
  isOnboardingDraftExpired,
  type OnboardingAnswers,
  type OnboardingDraft,
} from "@lumimate/shared";

export const onboardingDraftStorageKey = "lumimate:onboarding-draft:v1";
export const onboardingFirstTaskStorageKey = "lumimate:onboarding-first-task:v1";

type FirstTaskSuggestion = {
  title: string;
  createdAt: string;
};

function isBrowser() {
  return typeof window !== "undefined";
}

function createDraftId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  const randomHex = () => Math.floor(Math.random() * 0xffff).toString(16).padStart(4, "0");
  return `${randomHex()}${randomHex()}-${randomHex()}-4${randomHex().slice(1)}-8${randomHex().slice(1)}-${randomHex()}${randomHex()}${randomHex()}`;
}

export function readOnboardingDraft(): OnboardingDraft | null {
  if (!isBrowser()) return null;

  try {
    const rawDraft = window.localStorage.getItem(onboardingDraftStorageKey);
    if (!rawDraft) return null;

    const draft = JSON.parse(rawDraft) as Partial<OnboardingDraft>;
    if (
      typeof draft.draftId !== "string" ||
      !isOnboardingDraftId(draft.draftId) ||
      draft.schemaVersion !== ONBOARDING_SCHEMA_VERSION ||
      draft.sourcePlatform !== "web" ||
      typeof draft.createdAt !== "string" ||
      typeof draft.expiresAt !== "string" ||
      !isOnboardingAnswers(draft.answers) ||
      isOnboardingDraftExpired({ expiresAt: draft.expiresAt })
    ) {
      clearOnboardingDraft();
      return null;
    }

    return {
      draftId: draft.draftId,
      schemaVersion: ONBOARDING_SCHEMA_VERSION,
      sourcePlatform: "web",
      answers: draft.answers,
      preview: buildOnboardingPreview(draft.answers),
      createdAt: draft.createdAt,
      expiresAt: draft.expiresAt,
    };
  } catch {
    clearOnboardingDraft();
    return null;
  }
}

export function writeOnboardingDraft(answers: OnboardingAnswers) {
  if (!isBrowser()) return null;

  const existingDraft = readOnboardingDraft();
  const createdAt = existingDraft?.createdAt ? new Date(existingDraft.createdAt) : new Date();
  const expiresAt = new Date(createdAt.getTime() + ONBOARDING_DRAFT_TTL_MS);
  const draft: OnboardingDraft = {
    draftId: existingDraft?.draftId ?? createDraftId(),
    schemaVersion: ONBOARDING_SCHEMA_VERSION,
    sourcePlatform: "web",
    answers,
    preview: buildOnboardingPreview(answers),
    createdAt: createdAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };

  window.localStorage.setItem(onboardingDraftStorageKey, JSON.stringify(draft));
  return draft;
}

export function clearOnboardingDraft() {
  if (!isBrowser()) return;
  window.localStorage.removeItem(onboardingDraftStorageKey);
}

export function writeFirstTaskSuggestion(title: string) {
  if (!isBrowser()) return;
  const cleanTitle = title.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!cleanTitle) return;

  const suggestion: FirstTaskSuggestion = {
    title: cleanTitle,
    createdAt: new Date().toISOString(),
  };
  window.localStorage.setItem(onboardingFirstTaskStorageKey, JSON.stringify(suggestion));
}

export function readFirstTaskSuggestion() {
  if (!isBrowser()) return null;

  try {
    const rawSuggestion = window.localStorage.getItem(onboardingFirstTaskStorageKey);
    if (!rawSuggestion) return null;

    const suggestion = JSON.parse(rawSuggestion) as Partial<FirstTaskSuggestion>;
    const title = typeof suggestion.title === "string" ? suggestion.title.replace(/\s+/g, " ").trim() : "";

    return title ? title.slice(0, 120) : null;
  } catch {
    return null;
  }
}

export function clearFirstTaskSuggestion() {
  if (!isBrowser()) return;
  window.localStorage.removeItem(onboardingFirstTaskStorageKey);
}
