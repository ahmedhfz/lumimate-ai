"use client";

import { useEffect } from "react";
import { syncPushOnThisDevice } from "@/lib/push/client";
import { createClient } from "@/lib/supabase/client";
import {
  announceShell,
  appWorkerSupported,
  forgetShellOnThisDevice,
  registerAppWorker,
  removeAppWorker,
  workerKilled,
} from "@/lib/sw/client";

// Dashboard açılışında service worker işleri (görsel çıktısı yok):
// - Worker bildirim izninden bağımsız kaydedilir (çevrimdışı açılış ve paylaş menüsü için); kapatma yolu açıksa kayıt ve
//   önbellekler silinir.
// - Worker'a kabuğun sahibi bildirilir: başka kullanıcının kabukları silinir, sekmeler arka planda önbelleğe alınır.
// - Bu cihazın push aboneliği sunucuyla eşitlenir (pushsubscriptionchange güvenilir değil).
// İlk boyamayı geciktirmemek için kısa beklemeden sonra çalışır; hata sessizdir.
//
// Kabuk denetimi: sayfadaki kullanıcı (sunucu kararı ya da önbellekteki kabuk) ile tarayıcıdaki oturum farklıysa (ör.
// aynı cihazda başka hesapla girildi, eski kabuk önbellekten açıldı) kabuklar silinir ve sayfa bir kez yenilenir.

const SYNC_DELAY_MS = 1500;
const MISMATCH_RELOAD_KEY = "lumimate:shell-mismatch-reload";

function reloadOnce() {
  try {
    const last = Number(window.sessionStorage.getItem(MISMATCH_RELOAD_KEY));
    if (Number.isFinite(last) && Date.now() - last < 60_000) return;
    window.sessionStorage.setItem(MISMATCH_RELOAD_KEY, String(Date.now()));
  } catch {
    return;
  }
  window.location.reload();
}

export function AppWorkerSync({ userId }: { userId: string }) {
  useEffect(() => {
    if (!appWorkerSupported()) return;
    const timer = window.setTimeout(() => {
      void (async () => {
        if (workerKilled()) {
          await removeAppWorker();
          return;
        }
        await registerAppWorker();
        await announceShell(userId);
      })().catch((error: unknown) => {
        console.warn("[sw] register_failed", error instanceof Error ? error.message : "unknown");
      });
      void syncPushOnThisDevice(createClient()).catch((error: unknown) => {
        console.warn("[push] sync_failed", error instanceof Error ? error.message : "unknown");
      });
    }, SYNC_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [userId]);

  useEffect(() => {
    let cancelled = false;
    void createClient()
      .auth.getSession()
      .then(({ data }) => {
        const sessionUser = data.session?.user.id;
        if (cancelled || !sessionUser || sessionUser === userId) return;
        void forgetShellOnThisDevice()
          .catch(() => undefined)
          .then(reloadOnce);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return null;
}
