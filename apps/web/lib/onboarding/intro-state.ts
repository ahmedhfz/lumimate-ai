// Tanışma ve sayfa tanıtımlarının durumu (auth user_metadata.intro_state). Saf fonksiyonlar; şema değişmez.
// true = görüldü/tamamlandı, false = bekliyor, anahtar yok = açılmaz.

export const INTRO_PAGES = ["today", "plan", "assistant", "nutrition", "progress"] as const;

export type IntroPage = (typeof INTRO_PAGES)[number];
export type IntroState = Partial<Record<"welcome" | IntroPage, boolean>>;
/** Otomatik açılabilen akışlar: tanışma ya da sayfa tanıtımı. */
export type AutoIntroKey = "welcome" | IntroPage;

const PAGE_PATHS: Record<IntroPage, string> = {
  today: "/dashboard/today",
  plan: "/dashboard/plan",
  assistant: "/dashboard/companion",
  nutrition: "/dashboard/nutrition",
  progress: "/dashboard/progress",
};

/** Rotanın tanıtımı (Gün Akışı ve Ayarlar'ın tanıtımı yok). */
export function introPageForPath(pathname: string): IntroPage | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return INTRO_PAGES.find((page) => PAGE_PATHS[page] === path) ?? null;
}

export function introPagePath(page: IntroPage) {
  return PAGE_PATHS[page];
}

/**
 * Tanışma yalnız yeni hesapta açılır: meta veride tanıtım durumu yok VE profiles.onboarding_completed false.
 * onboardingCompleted bilinmiyorsa (okunamadı) açılmaz; mevcut hesap yanlışlıkla tanışmaya düşmez.
 */
export function needsWelcome(introState: IntroState | null, onboardingCompleted: boolean | null) {
  if (introState) return introState.welcome === false;
  return onboardingCompleted === false;
}

export function isIntroPending(introState: IntroState | null, page: IntroPage) {
  return introState?.[page] === false;
}

/** Şu an kendiliğinden açılması gereken akış: önce tanışma, sonra bulunulan sayfanın bekleyen tanıtımı. */
export function pendingAutoIntro({
  introState,
  onboardingCompleted,
  page,
  dismissed,
}: {
  introState: IntroState | null;
  onboardingCompleted: boolean | null;
  page: IntroPage | null;
  /** Bu oturumda kapatılanlar (meta yazımı geciktiyse ya da başarısızsa tekrar açılmaz). */
  dismissed: ReadonlySet<AutoIntroKey>;
}): AutoIntroKey | null {
  if (needsWelcome(introState, onboardingCompleted) && !dismissed.has("welcome")) return "welcome";
  if (page && isIntroPending(introState, page) && !dismissed.has(page)) return page;
  return null;
}

/** Tanışma bitince: bütün sayfa tanıtımları bekler (her sayfaya ilk girişte açılır). */
export function introStateAfterWelcome(): IntroState {
  return { welcome: true, today: false, plan: false, assistant: false, nutrition: false, progress: false };
}

/** Ayarlar → "Tanıtımları yeniden göster": tanışma tekrar açılmaz, sayfa tanıtımları açılır. */
export function resetIntroState(): IntroState {
  return introStateAfterWelcome();
}

export function markIntroDone(current: IntroState | null, key: AutoIntroKey): IntroState {
  return { ...(current ?? {}), [key]: true };
}
