import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createOnboardingDraft, type OnboardingAnswers } from "@lumimate/shared";
import { hasE2ECredentials } from "./auth";

type OnboardingClientContext = {
  supabase: SupabaseClient;
  userId: string;
};

export const onboardingTestAnswers: OnboardingAnswers = {
  aiTone: "direct_assistant",
  supportStyle: "pick_priority",
  planningStyle: "next_step",
  motivationDriver: "clarity",
  proactivityLevel: "balanced",
  mainStruggle: "unclear_priority",
};

export const hasOnboardingTestEnv = Boolean(
  hasE2ECredentials &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

export async function isOnboardingDatabaseReady() {
  if (!hasOnboardingTestEnv) {
    return false;
  }

  try {
    const { supabase } = await createE2EOnboardingClient();
    const { error } = await supabase.from("user_preferences").select("user_id").limit(1);
    return !error;
  } catch {
    return false;
  }
}

export async function createE2EOnboardingClient(): Promise<OnboardingClientContext> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;

  if (!supabaseUrl || !supabaseAnonKey || !email || !password) {
    throw new Error("Onboarding E2E env is missing.");
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey);
  const {
    data: { user },
    error,
  } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !user) {
    throw error ?? new Error("Onboarding E2E auth failed.");
  }

  return { supabase, userId: user.id };
}

export function createE2EOnboardingDraft(draftId: string) {
  return createOnboardingDraft({
    draftId,
    answers: onboardingTestAnswers,
    sourcePlatform: "web",
  });
}
