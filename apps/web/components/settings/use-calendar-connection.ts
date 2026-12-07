"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/glass";
import { notifyCalendarChanged } from "@/lib/features/calendar/use-calendar-events";
import {
  calendarReturnToast,
  connectIntentStorageKey,
  disabledCalendarConnection,
  findAccount,
  isSafeConnectUrl,
  parseCalendarConnection,
  parseConnectIntent,
  readCalendarReturn,
  retryTargetFor,
  revokeFailedFromResponse,
  serializeConnectIntent,
  withDefaultAccount,
  withoutAccount,
  type CalendarConnectIntent,
  type CalendarConnectTarget,
  type CalendarConnection,
  type CalendarReturnOutcome,
} from "./calendar-connection-model";
import type { ActionResult, LoadStatus } from "./use-settings-data";

// Ayarlar → AI → Bağlantılar: Google hesaplarının (Google Takvim) verisi. GET/PATCH/DELETE
// /api/integrations/google-calendar, POST .../connect. Diğer AI verileri gibi yalnız AI sekmesi ilk açıldığında yüklenir
// ve sekme değişse de tutulur (kancayı SettingsScreen çağırır). Sunucunun hata metni gösterilmez; metinler burada
// (teknik terimsiz). Kaldırma ve varsayılan değişikliği Plan ve Bugün'e (ve asistan bağlamına) haber verir.

const endpoint = "/api/integrations/google-calendar";
const networkError = "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.";
const accountGoneError = "Bu hesap artık bağlı değil. Liste yenilendi.";

export type CalendarConnectResult = { ok: true } | { ok: false; error: string; retryable: boolean };
export type CalendarDefaultResult = { ok: true; email: string } | { ok: false; error: string; retryable: boolean };

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

function errorCode(value: unknown): string | null {
  return typeof value === "object" && value !== null && typeof (value as { code?: unknown }).code === "string"
    ? (value as { code: string }).code
    : null;
}

function writeConnectIntent(target: CalendarConnectTarget) {
  try {
    window.sessionStorage.setItem(connectIntentStorageKey, serializeConnectIntent(target));
  } catch {
    // Depo kapalı (gizli pencere vb.): dönüşteki "Tekrar dene" yeni hesap ekleme akışını açar.
  }
}

function takeConnectIntent(): CalendarConnectIntent | null {
  try {
    const raw = window.sessionStorage.getItem(connectIntentStorageKey);
    window.sessionStorage.removeItem(connectIntentStorageKey);
    return parseConnectIntent(raw);
  } catch {
    return null;
  }
}

export function useCalendarConnection(enabled: boolean) {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [connection, setConnection] = useState<CalendarConnection | null>(null);
  // Kaldırıldı ama Google'daki izni kaldırılamadı: hesap başına kalıcı not (sayfadan ayrılana kadar).
  const [revokeFailedEmails, setRevokeFailedEmails] = useState<string[]>([]);
  const requestRef = useRef(0);
  // Güncel liste (istek dönüşlerinde kapanış değeri eski kalmasın); yalnız apply günceller.
  const connectionRef = useRef<CalendarConnection | null>(null);

  const apply = useCallback((next: CalendarConnection) => {
    connectionRef.current = next;
    setConnection(next);
    setStatus("ready");
  }, []);

  /**
   * Listeyi okur. `silent`: ekrandaki liste iskelete dönmez, okunamazsa olduğu gibi kalır (işlemden sonra tazeleme).
   * Ekranda henüz liste yoksa sessiz okuma da hata durumunu gösterir (yükleniyor durumunda takılı kalınmaz).
   */
  const fetchConnection = useCallback(
    async (silent: boolean) => {
      const requestId = ++requestRef.current;
      const quiet = silent && connectionRef.current !== null;
      if (!quiet) setStatus("loading");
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
        if (!parsed) throw new Error("calendar accounts");
        apply(parsed);
      } catch {
        if (requestId !== requestRef.current || quiet) return;
        setStatus("error");
      }
    },
    [apply],
  );

  const load = useCallback(() => fetchConnection(false), [fetchConnection]);
  const refresh = useCallback(() => fetchConnection(true), [fetchConnection]);

  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!enabled || started) return;
    setStarted(true);
    void load();
  }, [enabled, started, load]);

  /**
   * Google'ın izin sayfasının adresini alır ve oraya gider (CSP form-action 'self' olduğu için form gönderilmez). Yeni
   * hesapta gövde gönderilmez; yeniden bağlamada ve Görevler izninde hesap kimliği gider. Başarıda sayfa ayrılır;
   * çağıran meşgul durumunu bırakmaz. Kodsuz 404: özellik kapalı, bölüm gizlenir.
   */
  const connect = useCallback(
    async (target: CalendarConnectTarget): Promise<CalendarConnectResult> => {
      let url = "";
      try {
        const response = await fetch(
          `${endpoint}/connect`,
          target.mode === "add"
            ? { method: "POST", cache: "no-store" }
            : {
                method: "POST",
                cache: "no-store",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ accountId: target.accountId }),
              },
        );
        const data = await readJson(response);
        const code = errorCode(data);
        if (response.status === 404 && code === "account_not_found") {
          void refresh();
          return { ok: false, error: accountGoneError, retryable: false };
        }
        if (response.status === 404) {
          requestRef.current += 1;
          apply(disabledCalendarConnection);
          return { ok: false, error: "Google Takvim bağlantısı şu an kullanılamıyor", retryable: false };
        }
        if (response.status === 409 && code === "limit_reached") {
          void refresh();
          const max = connectionRef.current?.maxAccounts ?? 3;
          return { ok: false, error: `En fazla ${max} Google hesabı bağlanabilir. Önce birini kaldır.`, retryable: false };
        }
        url = response.ok && typeof (data as { url?: unknown } | null)?.url === "string" ? (data as { url: string }).url : "";
      } catch {
        return { ok: false, error: networkError, retryable: true };
      }
      if (!isSafeConnectUrl(url, window.location.origin)) {
        return { ok: false, error: "Google'a geçilemedi", retryable: true };
      }
      writeConnectIntent(target);
      window.location.assign(url);
      return { ok: true };
    },
    [apply, refresh],
  );

  /**
   * Hesabı kaldırır (sunucu kaydı her durumda siler; diğer hesaplara dokunulmaz). revokeFailed: Google'daki izin
   * kaldırılmaya çalışıldı ama kaldırılamadı; kullanıcı ayrıca kaldırmalı. İptal edilecek anahtar yoksa (yeniden
   * bağlanmalı durumu) ya da hesap zaten yoksa false. Varsayılan hesap kaldırıldıysa varsayılan değişir: liste sessizce
   * yeniden okunur.
   */
  const disconnect = useCallback(
    async (accountId: string): Promise<ActionResult<{ revokeFailed: boolean; email: string }>> => {
      const email = findAccount(connectionRef.current, accountId)?.email ?? "Google hesabı";
      let revokeFailed = true;
      try {
        const response = await fetch(`${endpoint}?accountId=${encodeURIComponent(accountId)}`, {
          method: "DELETE",
          cache: "no-store",
        });
        const data = await readJson(response);
        if (!response.ok) return { ok: false, error: "Hesap kaldırılamadı. Tekrar dene." };
        // Cevap beklenen biçimde değilse izin kaldırılmamış sayılır (kullanıcıya fazladan not, eksik değil).
        revokeFailed = revokeFailedFromResponse(data);
      } catch {
        return { ok: false, error: networkError };
      }
      requestRef.current += 1;
      const current = connectionRef.current;
      if (current) apply(withoutAccount(current, accountId));
      if (revokeFailed) setRevokeFailedEmails((emails) => (emails.includes(email) ? emails : [...emails, email]));
      // Plan ve Bugün'ün etkinlikleri cihazdan bırakılır ve yeniden okunur (kaldırılan hesabınkiler gösterilmez).
      notifyCalendarChanged();
      void refresh();
      return { ok: true, data: { revokeFailed, email } };
    },
    [apply, refresh],
  );

  /** Varsayılan hesabı değiştirir (Lumi hesap söylenmezse buraya yazar). Cevap güncel listedir. */
  const setDefault = useCallback(
    async (accountId: string): Promise<CalendarDefaultResult> => {
      let data: unknown;
      try {
        const response = await fetch(endpoint, {
          method: "PATCH",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ defaultAccountId: accountId }),
        });
        data = await readJson(response);
        if (response.status === 404 && errorCode(data) === "account_not_found") {
          void refresh();
          return { ok: false, error: accountGoneError, retryable: false };
        }
        if (!response.ok) return { ok: false, error: "Varsayılan hesap değiştirilemedi.", retryable: true };
      } catch {
        return { ok: false, error: networkError, retryable: true };
      }
      requestRef.current += 1;
      const parsed = parseCalendarConnection(data);
      const current = connectionRef.current;
      const next = parsed?.enabled ? parsed : current ? withDefaultAccount(current, accountId) : null;
      if (next) apply(next);
      // Aynı etkinlik iki hesapta görünüyorsa hangisinin kalacağı varsayılana bağlı; asistan bağlamı da değişir.
      notifyCalendarChanged();
      return { ok: true, email: findAccount(next, accountId)?.email ?? "Google hesabı" };
    },
    [apply, refresh],
  );

  return { status, connection, revokeFailedEmails, reload: load, connect, disconnect, setDefault };
}

export type CalendarConnectionApi = ReturnType<typeof useCalendarConnection>;

// Dönüş toast'ı, sayfa çizilip toast'ın canlı bölgesi yerleştikten sonra gösterilir (aynı anda eklenen canlı bölge
// ekran okuyucuda okunmayabilir). Hesabın e-postası söylenebilsin diye liste okunana kadar beklenir; liste çok
// gecikirse (ya da hiç okunmazsa) toast genel metinle yine çıkar.
const returnToastDelayMs = 500;
const returnToastFallbackMs = 6000;

type PendingReturn = { outcome: CalendarReturnOutcome; accountId: string | null; intent: CalendarConnectIntent | null };

/**
 * OAuth dönüşündeki `?calendar=` (ve `account=`) sonucunu bir kez toast olarak gösterir. Parametreler okununca URL'den
 * (geçmişe yeni kayıt eklemeden) silinir: sayfa yenilenince toast yeniden çıkmaz. Sonuç ref'te tutulur; geliştirmede
 * effect iki kez çalışsa da toast bir kez çıkar. onRetry: "Tekrar dene" (aynı işin bağlanma panelini yeniden açar).
 */
export function useCalendarReturnNotice({
  status,
  connection,
  onRetry,
}: {
  status: LoadStatus;
  connection: CalendarConnection | null;
  onRetry: (target: CalendarConnectTarget) => void;
}) {
  const { showToast } = useToast();
  const pendingRef = useRef<PendingReturn | null | undefined>(undefined);
  const retryRef = useRef(onRetry);
  const connectionRef = useRef(connection);

  useEffect(() => {
    retryRef.current = onRetry;
    connectionRef.current = connection;
  });

  const show = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    const current = connectionRef.current?.enabled ? connectionRef.current : null;
    const toast = calendarReturnToast(pending.outcome, {
      account: findAccount(current, pending.accountId),
      maxAccounts: current?.maxAccounts,
    });
    const target = toast.retry ? retryTargetFor(pending.intent, current) : null;
    showToast({
      text: toast.text,
      kind: toast.kind,
      onRetry: target ? () => retryRef.current(target) : undefined,
    });
  }, [showToast]);

  useEffect(() => {
    if (pendingRef.current !== undefined) return;
    const result = readCalendarReturn(window.location.search);
    if (!result) {
      pendingRef.current = null;
      return;
    }
    // Niyet her dönüşte tüketilir (tanınmayan sonuçta da): sonraki bir dönüşte eski niyet kullanılmasın.
    const intent = takeConnectIntent();
    pendingRef.current = result.outcome ? { outcome: result.outcome, accountId: result.accountId, intent } : null;
    // Next, history.replaceState'i useSearchParams ile eşler (Ayarlar sekmesi aynı yolu kullanır).
    window.history.replaceState(null, "", `${window.location.pathname}${result.cleanedSearch}${window.location.hash}`);
    // Yeni ya da yenilenen hesap: cihazdaki eski etkinlikler bırakılır, Plan ve Bugün yeniden okur.
    if (result.outcome === "connected") notifyCalendarChanged();
  }, []);

  useEffect(() => {
    if (!pendingRef.current || status === "loading") return;
    const timer = window.setTimeout(show, returnToastDelayMs);
    return () => window.clearTimeout(timer);
  }, [status, show]);

  useEffect(() => {
    const timer = window.setTimeout(show, returnToastFallbackMs);
    return () => window.clearTimeout(timer);
  }, [show]);
}
