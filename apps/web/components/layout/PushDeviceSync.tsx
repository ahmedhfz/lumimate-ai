"use client";

import { useEffect } from "react";
import { syncPushOnThisDevice } from "@/lib/push/client";
import { createClient } from "@/lib/supabase/client";

// Uygulama açılışında bu cihazın push aboneliğini sunucuyla eşitler (pushsubscriptionchange güvenilir değil) ve
// kapatma yolu açıksa service worker kaydını siler. İlk boyamayı geciktirmemek için kısa bir beklemeden sonra çalışır;
// hata sessizdir (Ayarlar bölümü durumu ayrıca okur). Görsel çıktısı yoktur.
export function PushDeviceSync() {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void syncPushOnThisDevice(createClient()).catch((error: unknown) => {
        console.warn("[push] sync_failed", error instanceof Error ? error.message : "unknown");
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  return null;
}
