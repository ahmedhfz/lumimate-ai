"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  introPageForPath,
  introPagePath,
  introStateAfterWelcome,
  markIntroDone,
  pendingAutoIntro,
  resetIntroState,
  type AutoIntroKey,
  type IntroPage,
} from "@/lib/onboarding/intro-state";
import { createClient } from "@/lib/supabase/client";
import { IntroControllerContext, flowId, type ActiveFlow, type IntroController, type WelcomeAnswers } from "./intro-controller";
import {
  OnboardingApiProvider,
  dispatchIntroSaved,
  updateUserMeta,
  useUserMetaSnapshot,
  type OnboardingApi,
  type PersonalField,
  type UserMetaUpdateResult,
} from "./OnboardingContext";

// Onboarding durumu (kabukta ShellLayout'u sarar). Hangi tam ekran akışın açık olacağına karar verir:
// - Tanışma: yeni hesap (meta veride intro_state yok VE profiles.onboarding_completed false) dashboard'a girince.
// - Sayfa tanıtımı: bulunulan sayfanın intro_state değeri false iken (tanışmadan sonra ya da "Tanıtımları yeniden göster").
// - Açıkça açılanlar: openIntro(page) ve openPersonalEdit(field).
// Katmanın kendisi IntroHost'tadır (toast sağlayıcısının içinde).

const OK: UserMetaUpdateResult = { ok: true };

/**
 * Tanışma tamamlandı ürün olayı. Tür, eski akışın tamamlanmada yazdığı "onboarding_completed" ile aynıdır (track_product_event
 * yalnız tanımlı türleri kabul eder; şema değişmez). Cevaplar gönderilmez, yalnız atlanıp atlanmadıkları. Hata akışı etkilemez.
 */
function trackWelcomeCompleted({ sex, birthDate }: WelcomeAnswers) {
  void fetch("/api/product-events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      eventType: "onboarding_completed",
      metadata: { flow: "welcome", skipped_sex: !sex, skipped_birth_date: !birthDate },
    }),
  }).catch(() => undefined);
}

export function OnboardingRoot({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { meta, loading, error, userId } = useUserMetaSnapshot();
  const [completion, setCompletion] = useState<{ userId: string; completed: boolean | null } | null>(null);
  const [explicit, setExplicit] = useState<ActiveFlow | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<AutoIntroKey>>(() => new Set());
  const [layerOpen, setLayerOpen] = useState(false);
  const pathnameRef = useRef(pathname);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  // profiles.onboarding_completed yalnız meta veride tanıtım durumu yokken gerekir (yeni hesap ayrımı).
  const needsCompletion = !loading && !error && userId !== null && meta.introState === null;
  const completionUserId = completion?.userId ?? null;
  useEffect(() => {
    if (!needsCompletion || !userId || completionUserId === userId) return;
    let alive = true;
    void createClient()
      .from("profiles")
      .select("onboarding_completed")
      .eq("id", userId)
      .maybeSingle()
      .then(({ data, error: readError }) => {
        if (!alive) return;
        setCompletion({ userId, completed: readError || !data ? null : data.onboarding_completed === true });
      });
    return () => {
      alive = false;
    };
  }, [needsCompletion, userId, completionUserId]);

  const onboardingCompleted = completion && completion.userId === userId ? completion.completed : null;
  const page = introPageForPath(pathname);
  const autoKey =
    loading || error ? null : pendingAutoIntro({ introState: meta.introState, onboardingCompleted, page, dismissed });

  const flow = useMemo<ActiveFlow | null>(() => explicit ?? (autoKey ? { key: autoKey } : null), [explicit, autoKey]);

  const dismiss = useCallback((target: ActiveFlow) => {
    setExplicit((current) => (current && flowId(current) === flowId(target) ? null : current));
    if (target.key === "edit") return;
    const key = target.key;
    setDismissed((current) => new Set(current).add(key));
  }, []);

  const close = useCallback(
    async (target: ActiveFlow): Promise<UserMetaUpdateResult> => {
      dismiss(target);
      if (target.key === "edit" || target.key === "welcome") return OK;
      const key = target.key;
      return updateUserMeta((current) => ({ introState: markIntroDone(current.introState, key) }));
    },
    [dismiss],
  );

  const completeWelcome = useCallback(
    async ({ sex, birthDate }: WelcomeAnswers): Promise<UserMetaUpdateResult> => {
      // Kayıt sürerken akış tanışmada sabit kalır (meta güncellenince bulunulan sayfanın tanıtımı araya girmesin).
      setExplicit({ key: "welcome" });
      const result = await updateUserMeta(() => ({
        ...(sex ? { sex } : {}),
        ...(birthDate ? { birthDate } : {}),
        introState: introStateAfterWelcome(),
      }));
      if (!result.ok) {
        setExplicit(null);
        return result;
      }
      setDismissed((current) => new Set(current).add("welcome"));
      trackWelcomeCompleted({ sex, birthDate });
      // "Şimdi Bugün'den başlayalım": Bugün tanıtımı aynı katmanda devam eder.
      setExplicit({ key: "today" });
      if (introPageForPath(pathnameRef.current) !== "today") router.push(introPagePath("today"));
      dispatchIntroSaved("welcome");
      return result;
    },
    [router],
  );

  const openIntro = useCallback((target: IntroPage) => {
    setDismissed((current) => {
      if (!current.has(target)) return current;
      const next = new Set(current);
      next.delete(target);
      return next;
    });
    setExplicit({ key: target });
  }, []);

  const openPersonalEdit = useCallback((field: PersonalField) => {
    setExplicit({ key: "edit", field });
  }, []);

  const resetIntros = useCallback(async () => {
    const result = await updateUserMeta(() => ({ introState: resetIntroState() }));
    if (!result.ok) throw new Error(result.error);
    setDismissed(new Set());
  }, []);

  const active = flow !== null || layerOpen;

  const api = useMemo<OnboardingApi>(
    () => ({ openIntro, openPersonalEdit, resetIntros, active }),
    [openIntro, openPersonalEdit, resetIntros, active],
  );

  const controller = useMemo<IntroController>(
    () => ({ flow, close, dismiss, completeWelcome, setLayerOpen }),
    [flow, close, dismiss, completeWelcome],
  );

  return (
    <OnboardingApiProvider value={api}>
      <IntroControllerContext.Provider value={controller}>{children}</IntroControllerContext.Provider>
    </OnboardingApiProvider>
  );
}
