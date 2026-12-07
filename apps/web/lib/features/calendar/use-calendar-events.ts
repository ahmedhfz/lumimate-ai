"use client";

import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { CALENDAR_CHANGED_EVENT } from "@/lib/events";
import { isOnline, onReconnect, trackedFetch } from "@/lib/offline/connectivity";
import { invalidateCache, readCache, writeCache } from "@/lib/offline/read-cache";
import {
  eventsByDate,
  reauthAccountsOf,
  type CalendarAccountState,
  type CalendarConnectionState,
  type CalendarRange,
  type DayEvent,
  type DisplayCalendar,
} from "./calendar-events-model";
import {
  createCalendarEventsStore,
  type CalendarEventsFetchResult,
  type CalendarEventsStore,
} from "./calendar-events-store";

// Plan ve Bugün'ün Google Takvim etkinlikleri (salt okunur). Depo dashboard kabuğunda bir kez kurulur
// (`CalendarEventsProvider`); ekranlar `useCalendarEvents(aralık)` ile ister. Görev veri katmanından (use-dashboard-data)
// bağımsızdır: etkinlikler görev sayısına, seriye ve yüzdeye girmez, görev listesinin yüklenmesini beklemez ya da
// geciktirmez. Model ve tazelik kuralları: calendar-events-model.ts, calendar-events-store.ts.

const ENDPOINT = "/api/integrations/google-calendar/events";
const CHECK_INTERVAL_MS = 60_000;

async function fetchEvents(range: CalendarRange): Promise<CalendarEventsFetchResult> {
  if (!isOnline()) return { ok: false, reason: "offline" };
  try {
    const response = await trackedFetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(range),
      cache: "no-store",
    });
    if (!response.ok) return { ok: false, reason: "http" };
    return { ok: true, body: await response.json().catch(() => null) };
  } catch {
    return { ok: false, reason: "network" };
  }
}

function createBrowserStore(): CalendarEventsStore {
  return createCalendarEventsStore({
    fetchEvents,
    readCache: (name) => readCache<unknown>(name),
    writeCache: (name, data, savedAt) => writeCache(name, data, savedAt),
    invalidateCache,
    isOnline,
    now: () => Date.now(),
  });
}

const calendarEventsContext = createContext<CalendarEventsStore | null>(null);

/**
 * Depoyu kurar ve tazeleme tetiklerini bağlar: sekmeye dönüş, bağlantının gelmesi, dakikalık kontrol (yalnız sekme
 * görünürken; veri 5 dakikadan eskiyse okunur) ve takvim değişikliği olayı (asistan yazdı, Ayarlar'da seçim değişti).
 */
export function CalendarEventsProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createBrowserStore);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") store.refreshStale();
    };
    const invalidate = () => store.invalidate();
    const interval = window.setInterval(refresh, CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener(CALENDAR_CHANGED_EVENT, invalidate);
    const offReconnect = onReconnect(() => store.refreshStale());
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener(CALENDAR_CHANGED_EVENT, invalidate);
      offReconnect();
    };
  }, [store]);

  return createElement(calendarEventsContext.Provider, { value: store }, children);
}

export type CalendarEventsView = {
  /** Genel durum: en az bir hesap etkinse "active" (bkz. calendar-events-model.ts). */
  connection: CalendarConnectionState;
  /** Bağlı Google hesapları ve son okumadaki durumları (bilinmiyorsa boş). */
  accounts: readonly CalendarAccountState[];
  /** Bağlantısı yenilenmesi gereken hesaplar: Plan'daki not bunları adıyla söyler; diğer hesapların etkinlikleri görünür. */
  reauthAccounts: readonly CalendarAccountState[];
  /** Birden çok hesap bağlı: ayrıntı paneli takvim adının yanında hesabın e-postasını gösterir. */
  multipleAccounts: boolean;
  /** Gün → o günün etkinlikleri (yalnız etkinliği olan günler). Veri yoksa boş harita. */
  byDate: ReadonlyMap<string, DayEvent[]>;
  calendars: readonly DisplayCalendar[];
  /** Aralığın verisi var (önbellekten ya da sunucudan). */
  ready: boolean;
  /** Seçili takvimlerden biri okunamadı ya da etkinlik tavanı aşıldı. */
  incomplete: boolean;
};

const emptyByDate: ReadonlyMap<string, DayEvent[]> = new Map();
const noCalendars: readonly DisplayCalendar[] = [];
const noAccounts: readonly CalendarAccountState[] = [];
const noopSubscribe = () => () => {};
const unavailableSnapshot = { connection: "disabled" as const, accounts: noAccounts, payload: null, fetchedAt: null, stale: false };

/**
 * Aralığın etkinlikleri. Sağlayıcı yoksa (kabuksuz sayfa, test) etkinlik yoktur. Hiçbir hesap bağlı değilse ya da
 * hepsinin yenilenmesi gerekiyorsa `byDate` boştur; ekran bugünkü gibi çalışır. Bir hesap yenilenmeliyken diğer
 * hesapların etkinlikleri görünür, o hesap `reauthAccounts`'tadır.
 */
export function useCalendarEvents(range: CalendarRange): CalendarEventsView {
  const store = useContext(calendarEventsContext);
  const { from, to } = range;

  useEffect(() => {
    if (!store) return;
    return store.retain({ from, to });
  }, [store, from, to]);

  const snapshot = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    () => (store ? store.getSnapshot({ from, to }) : unavailableSnapshot),
    () => unavailableSnapshot,
  );

  const payload = snapshot.payload;
  const showEvents = payload !== null && snapshot.connection !== "not_connected" && snapshot.connection !== "needs_reauth";
  const byDate = useMemo(
    () => (showEvents && payload ? eventsByDate(payload.events, { from, to }) : emptyByDate),
    [showEvents, payload, from, to],
  );

  const accounts = snapshot.accounts;
  const reauthAccounts = useMemo(() => reauthAccountsOf(accounts), [accounts]);
  // Hesap listesi bilinmiyorsa (hesapsız eski biçimli cevap) takvimlerin hesaplarından çıkarılır.
  const calendars = showEvents && payload ? payload.calendars : noCalendars;
  const multipleAccounts =
    accounts.length > 1 || (accounts.length === 0 && new Set(calendars.map((calendar) => calendar.accountId)).size > 1);

  return {
    connection: snapshot.connection,
    accounts,
    reauthAccounts,
    multipleAccounts,
    byDate,
    calendars,
    ready: showEvents,
    incomplete: Boolean(showEvents && payload && (payload.partial || payload.truncated)),
  };
}

/** Takvim değişti (Ayarlar'da seçim/bağlantı): etkinlik katmanı önbelleği bırakıp yeniden okur. */
export function notifyCalendarChanged() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CALENDAR_CHANGED_EVENT));
}
