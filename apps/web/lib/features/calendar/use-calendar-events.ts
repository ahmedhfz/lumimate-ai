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
  connection: CalendarConnectionState;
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
const noopSubscribe = () => () => {};
const unavailableSnapshot = { connection: "disabled" as const, payload: null, fetchedAt: null, stale: false };

/**
 * Aralığın etkinlikleri. Sağlayıcı yoksa (kabuksuz sayfa, test) etkinlik yoktur. Bağlantı yoksa ya da yenilenmesi
 * gerekiyorsa `byDate` boştur; ekran bugünkü gibi çalışır.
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

  return {
    connection: snapshot.connection,
    byDate,
    calendars: showEvents && payload ? payload.calendars : noCalendars,
    ready: showEvents,
    incomplete: Boolean(showEvents && payload && (payload.partial || payload.truncated)),
  };
}

/** Takvim değişti (Ayarlar'da seçim/bağlantı): etkinlik katmanı önbelleği bırakıp yeniden okur. */
export function notifyCalendarChanged() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CALENDAR_CHANGED_EVENT));
}
