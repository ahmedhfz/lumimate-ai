"use client";

import { createContext } from "react";
import type { IntroPage } from "@/lib/onboarding/intro-state";
import type { PersonalField, PersonalSex, UserMetaUpdateResult } from "./OnboardingContext";

// OnboardingRoot (kabuk, ShellLayout'un dışında) ile IntroHost (ShellLayout içinde, toast sağlayıcının altında) arasındaki iç sözleşme.

export type ActiveFlow = { key: "welcome" } | { key: IntroPage } | { key: "edit"; field: PersonalField };

export function flowId(flow: ActiveFlow) {
  return flow.key === "edit" ? `edit:${flow.field}` : flow.key;
}

export type WelcomeAnswers = { sex: PersonalSex | null; birthDate: string | null };

export type IntroController = {
  /** Şu an gösterilmesi gereken akış (tanışma, sayfa tanıtımı ya da profil düzenleme); yoksa null. */
  flow: ActiveFlow | null;
  /** Akışı kapatır. Sayfa tanıtımı meta veride tamamlandı işaretlenir (bu oturumda yeniden açılmaz). */
  close: (flow: ActiveFlow) => Promise<UserMetaUpdateResult>;
  /**
   * Akışı yalnız bu oturum için kapatır; meta veriye yazmaz. Okuma ya da kayıt hatasında "Şimdilik geç/kapat": kullanıcı
   * katmanda takılı kalmaz, akış bir sonraki girişte yeniden açılır.
   */
  dismiss: (flow: ActiveFlow) => void;
  /** Tanışma bitti: cevaplar ve sayfa tanıtımlarının durumu yazılır, Bugün tanıtımı aynı katmanda başlar. */
  completeWelcome: (answers: WelcomeAnswers) => Promise<UserMetaUpdateResult>;
  /** Katman (kapanış animasyonu dahil) ekrandayken true; kabuk nav'ı buna göre gizler. */
  setLayerOpen: (open: boolean) => void;
};

export const IntroControllerContext = createContext<IntroController | null>(null);
