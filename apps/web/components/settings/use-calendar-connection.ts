"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/glass";
import { notifyCalendarChanged } from "@/lib/features/calendar/use-calendar-events";
import {
  calendarReturnToast,
  disabledCalendarConnection,
  disconnectedCalendarConnection,
  isSafeConnectUrl,
  parseCalendarConnection,
  readCalendarReturn,
  revokeFailedFromResponse,
  type CalendarConnection,
  type CalendarReturnOutcome,
} from "./calendar-connection-model";
import type { ActionResult, LoadStatus } from "./use-settings-data";

// Ayarlar → AI → Bağlantılar: Google Takvim bağlantısının verisi (GET/DELETE /api/integrations/google-calendar,
// POST .../connect). Diğer AI verileri gibi yalnız AI sekmesi ilk açıldığında yüklenir ve sekme değişse de tutulur
// (kancayı SettingsScreen çağırır). Sunucunun hata metni gösterilmez; metinler burada (teknik terimsiz).

const endpoint = "/api/integrations/google-calendar";
const networkError = "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.";

export type CalendarConnectResult = { ok: true } | { ok: false; error: string; retryable: boolean };

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

export function useCalendarConnection(enabled: boolean) {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [connection, setConnection] = useState<CalendarConnection | null>(null);
  // Bağlantı kesildi ama Google'daki izin kaldırılamadı: kullanıcıya kalıcı not (sayfadan ayrılana kadar).
  const [revokeFailed, setRevokeFailed] = useState(false);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setStatus("loading");
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      // 404: özellik bu ortamda yok; backend'i olmayan kontrol gösterilmez (bölüm gizlenir).
      const parsed =
        response.status === 404
          ? disabledCalendarConnection
          : response.ok
            ? parseCalendarConnection(await readJson(response))
            : null;
      if (requestId !== requestRef.current) return;
      if (!parsed) throw new Error("calendar status");
      setConnection(parsed);
      setStatus("ready");
    } catch {
      if (requestId !== requestRef.current) return;
      setStatus("error");
    }
  }, []);

  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!enabled || started) return;
    setStarted(true);
    void load();
  }, [enabled, started, load]);

  /**
   * Google'ın izin sayfasının adresini alır ve oraya gider (CSP form-action 'self' olduğu için form gönderilmez).
   * Başarıda sayfa ayrılır; çağıran meşgul durumunu bırakmaz. 404: özellik kapalı, bölüm gizlenir.
   */
  const connect = useCallback(async (): Promise<CalendarConnectResult> => {
    let url = "";
    try {
      const response = await fetch(`${endpoint}/connect`, { method: "POST", cache: "no-store" });
      if (response.status === 404) {
        requestRef.current += 1;
        setConnection(disabledCalendarConnection);
        setStatus("ready");
        return { ok: false, error: "Google Takvim bağlantısı şu an kullanılamıyor", retryable: false };
      }
      const data = (await readJson(response)) as { url?: unknown } | null;
      url = response.ok && typeof data?.url === "string" ? data.url : "";
    } catch {
      return { ok: false, error: networkError, retryable: true };
    }
    if (!isSafeConnectUrl(url, window.location.origin)) {
      return { ok: false, error: "Google'a geçilemedi", retryable: true };
    }
    window.location.assign(url);
    return { ok: true };
  }, []);

  /**
   * Bağlantıyı keser (sunucu kaydı her durumda siler). revokeFailed: Google'daki izin kaldırılmaya çalışıldı ama
   * kaldırılamadı; kullanıcı ayrıca kaldırmalı. İptal edilecek anahtar yoksa (yeniden bağlanmalı durumu) false.
   */
  const disconnect = useCallback(async (): Promise<ActionResult<{ revokeFailed: boolean }>> => {
    let revokeFailed = true;
    try {
      const response = await fetch(endpoint, { method: "DELETE", cache: "no-store" });
      const data = await readJson(response);
      if (!response.ok) return { ok: false, error: "Bağlantı kesilemedi. Tekrar dene." };
      // Cevap beklenen biçimde değilse izin kaldırılmamış sayılır (kullanıcıya fazladan not, eksik değil).
      revokeFailed = revokeFailedFromResponse(data);
    } catch {
      return { ok: false, error: networkError };
    }
    requestRef.current += 1;
    setConnection(disconnectedCalendarConnection);
    setStatus("ready");
    setRevokeFailed(revokeFailed);
    // Plan ve Bugün'ün etkinlikleri cihazdan da silinir (bağlantı yokken gösterilmez).
    notifyCalendarChanged();
    return { ok: true, data: { revokeFailed } };
  }, []);

  return { status, connection, revokeFailed, reload: load, connect, disconnect };
}

export type CalendarConnectionApi = ReturnType<typeof useCalendarConnection>;

// Dönüş toast'ı, sayfa çizilip toast'ın canlı bölgesi yerleştikten sonra gösterilir (aynı anda eklenen canlı bölge
// ekran okuyucuda okunmayabilir).
const returnToastDelayMs = 500;

/**
 * OAuth dönüşündeki `?calendar=` sonucunu bir kez toast olarak gösterir. Parametre okununca URL'den (geçmişe yeni kayıt
 * eklemeden) silinir: sayfa yenilenince toast yeniden çıkmaz. Sonuç ref'te tutulur; geliştirmede effect iki kez
 * çalışsa da toast bir kez çıkar. onRetry: "Tekrar dene" (bağlanma bilgilendirmesini yeniden açar).
 */
export function useCalendarReturnNotice(onRetry: () => void) {
  const { showToast } = useToast();
  const outcomeRef = useRef<CalendarReturnOutcome | null | undefined>(undefined);
  const retryRef = useRef(onRetry);

  useEffect(() => {
    retryRef.current = onRetry;
  });

  useEffect(() => {
    if (outcomeRef.current === undefined) {
      const result = readCalendarReturn(window.location.search);
      outcomeRef.current = result?.outcome ?? null;
      if (result) {
        // Next, history.replaceState'i useSearchParams ile eşler (Ayarlar sekmesi aynı yolu kullanır).
        window.history.replaceState(null, "", `${window.location.pathname}${result.cleanedSearch}${window.location.hash}`);
        // Yeni (belki başka hesabın) bağlantısı: cihazdaki eski etkinlikler bırakılır, Plan ve Bugün yeniden okur.
        if (result.outcome === "connected") notifyCalendarChanged();
      }
    }
    const outcome = outcomeRef.current;
    if (!outcome) return;
    const timer = window.setTimeout(() => {
      outcomeRef.current = null;
      const toast = calendarReturnToast(outcome);
      showToast({
        text: toast.text,
        kind: toast.kind,
        onRetry: toast.retry ? () => retryRef.current() : undefined,
      });
    }, returnToastDelayMs);
    return () => window.clearTimeout(timer);
  }, [showToast]);
}
