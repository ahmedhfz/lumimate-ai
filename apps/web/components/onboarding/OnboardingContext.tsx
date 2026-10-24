"use client";

import { createContext, useContext, useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import type { IntroPage, IntroState } from "@/lib/onboarding/intro-state";
import { createClient } from "@/lib/supabase/client";

export type { IntroPage, IntroState } from "@/lib/onboarding/intro-state";

export type PersonalSex = "female" | "male";
export type PersonalField = "sex" | "birthDate";

export type UserMeta = {
  sex: PersonalSex | null;
  /** YYYY-MM-DD */
  birthDate: string | null;
  /** null: hiç kaydedilmemiş (yeni hesap ya da tanışmayı görmemiş mevcut hesap). */
  introState: IntroState | null;
};

export type UserMetaPatch = Partial<{ sex: PersonalSex | null; birthDate: string | null; introState: IntroState }>;
export type UserMetaUpdateResult = { ok: true } | { ok: false; error: string };

const EMPTY_META: UserMeta = { sex: null, birthDate: null, introState: null };

function readMeta(data: Record<string, unknown> | undefined): UserMeta {
  const sex = data?.sex === "female" || data?.sex === "male" ? data.sex : null;
  const birthDate = typeof data?.birth_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.birth_date) ? data.birth_date : null;
  const rawIntro = data?.intro_state;
  const introState = rawIntro && typeof rawIntro === "object" && !Array.isArray(rawIntro) ? (rawIntro as IntroState) : null;
  return { sex, birthDate, introState };
}

// Cinsiyet, doğum tarihi ve tanıtım durumu auth user_metadata'da tutulur; şema değişmez.
// Bütün useUserMeta tüketicileri tek bir istemci deposunu paylaşır: tanışmada ya da profilden yapılan güncelleme
// (ör. doğum günü kartı, Ayarlar profil paneli) her yerde aynı anda görünür. Depo ilk tüketici bağlanınca getUser()
// ile ağdan okunur (oturum çerezindeki eski meta veriye güvenilmez), son tüketici ayrılınca sıfırlanır
// (çıkış yapıp başka hesapla girişte önceki kullanıcının verisi kalmaz).

export type UserMetaSnapshot = {
  meta: UserMeta;
  loading: boolean;
  /** getUser başarısızsa true; tanıtımlar bu durumda kendiliğinden açılmaz. */
  error: boolean;
  userId: string | null;
};

const INITIAL_SNAPSHOT: UserMetaSnapshot = { meta: EMPTY_META, loading: true, error: false, userId: null };

let snapshot: UserMetaSnapshot = INITIAL_SNAPSHOT;
let generation = 0;
let writeQueue: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

function emit(next: UserMetaSnapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function loadMeta() {
  const current = ++generation;
  createClient()
    .auth.getUser()
    .then(({ data, error }) => {
      if (current !== generation) return;
      emit({
        meta: readMeta(data.user?.user_metadata),
        loading: false,
        error: Boolean(error) || !data.user,
        userId: data.user?.id ?? null,
      });
    })
    .catch(() => {
      if (current === generation) emit({ ...INITIAL_SNAPSHOT, loading: false, error: true });
    });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) loadMeta();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      generation += 1;
      snapshot = INITIAL_SNAPSHOT;
    }
  };
}

function getSnapshot() {
  return snapshot;
}

function getServerSnapshot() {
  return INITIAL_SNAPSHOT;
}

/**
 * Meta veriyi yazar. Yazmalar sıraya alınır; patch fonksiyon olarak verilirse yazma anındaki güncel meta ile hesaplanır
 * (ör. intro_state iç içe nesne olduğu için tamamı yazılır, araya giren yazma ezilmez).
 */
export function updateUserMeta(patch: UserMetaPatch | ((current: UserMeta) => UserMetaPatch)): Promise<UserMetaUpdateResult> {
  const run = async (): Promise<UserMetaUpdateResult> => {
    const resolved = typeof patch === "function" ? patch(snapshot.meta) : patch;
    const data: Record<string, unknown> = {};
    if ("sex" in resolved) data.sex = resolved.sex;
    if ("birthDate" in resolved) data.birth_date = resolved.birthDate;
    if ("introState" in resolved) data.intro_state = resolved.introState;
    try {
      const { data: result, error } = await createClient().auth.updateUser({ data });
      if (error) return { ok: false, error: error.message };
      emit({
        meta: readMeta(result.user?.user_metadata),
        loading: false,
        error: false,
        userId: result.user?.id ?? snapshot.userId,
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Kaydedilemedi." };
    }
  };
  const next = writeQueue.then(run, run);
  writeQueue = next.catch(() => undefined);
  return next;
}

/** Depo durumu (yükleniyor, hata, kullanıcı id'si dahil). */
export function useUserMetaSnapshot(): UserMetaSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useUserMeta() {
  const state = useUserMetaSnapshot();
  return { meta: state.meta, loading: state.loading, update: updateUserMeta };
}

export type OnboardingApi = {
  /** Sayfa tanıtımını (tam ekran adımlar) aç; ör. Beslenme hedef kurulumu. */
  openIntro: (page: IntroPage) => void;
  /**
   * Profilden tek soruluk tam ekran düzenleme: cinsiyet ya da doğum günü. Açık bir panel (Sheet) varsa önce o kapatılmalı;
   * katman panelin üstünde açılır ve klavyeyi kendisi tutar.
   */
  openPersonalEdit: (field: PersonalField) => void;
  /**
   * Ayarlar → "Tanıtımları yeniden göster": sayfa tanıtımları her sayfada yeniden açılır.
   * Meta veri yazılamazsa Error ile reddeder.
   */
  resetIntros: () => Promise<void>;
  /** Tam ekran onboarding katmanı açıkken true (kabuk nav'ı gizler). */
  active: boolean;
};

const noop = () => {};
const OnboardingCtx = createContext<OnboardingApi>({ openIntro: noop, openPersonalEdit: noop, resetIntros: async () => {}, active: false });

export function OnboardingApiProvider({ value, children }: { value: OnboardingApi; children: ReactNode }) {
  return <OnboardingCtx.Provider value={value}>{children}</OnboardingCtx.Provider>;
}

/** Sağlayıcı kabukta yokken çağrılar etkisizdir. */
export function useOnboarding() {
  return useContext(OnboardingCtx);
}

/**
 * Bir akış kaydedildiğinde (window olayı). Detay: hangi akış.
 * - "nutrition": beslenme profili, hedefler ve bugünün kilosu yazıldı → Beslenme sayfası verisini yeniden okumalı.
 * - "personal": profilden cinsiyet/doğum günü değişti (varsa beslenme profili ve hedefleri de güncellendi).
 * - "today" | "plan" | "assistant" | "progress": AI tercihleri PATCH /api/user-preferences ile kaydedildi. "today"da ana
 *   zorlanma cevaplandıysa ilk görev önerisi de yazıldı (lib/onboarding/draft.ts writeFirstTaskSuggestion): Bugün sayfası
 *   kartı aynı oturumda göstermek için öneriyi yeniden okumalı (readFirstTaskSuggestion).
 * - "welcome": tanışma cevapları (cinsiyet, doğum günü) meta veriye yazıldı.
 */
export type IntroSavedFlow = IntroPage | "welcome" | "personal";
export const INTRO_SAVED_EVENT = "lumimate:intro-saved";

export function dispatchIntroSaved(flow: IntroSavedFlow) {
  window.dispatchEvent(new CustomEvent<{ flow: IntroSavedFlow }>(INTRO_SAVED_EVENT, { detail: { flow } }));
}

/** Örnek: Beslenme sayfası `useIntroSaved((flow) => { if (flow === "nutrition" || flow === "personal") void reload(); })`. */
export function useIntroSaved(handler: (flow: IntroSavedFlow) => void) {
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);
  useEffect(() => {
    const listener = (event: Event) => {
      const flow = (event as CustomEvent<{ flow?: IntroSavedFlow }>).detail?.flow;
      if (flow) handlerRef.current(flow);
    };
    window.addEventListener(INTRO_SAVED_EVENT, listener);
    return () => window.removeEventListener(INTRO_SAVED_EVENT, listener);
  }, []);
}
