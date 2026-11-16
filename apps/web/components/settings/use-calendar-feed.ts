"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  createdFeed,
  createFeedErrorMessage,
  deleteFeedErrorMessage,
  mapCalendarFeed,
  type CalendarFeed,
  type CreatedCalendarFeed,
} from "./calendar-feed-model";
import type { ActionResult, LoadStatus } from "./use-settings-data";

// Ayarlar → AI → Bağlantılar → Takvim adresi: adresin verisi. Oturumla doğrudan RPC (get_calendar_feed,
// create_calendar_feed, delete_calendar_feed; kişisel API anahtarlarıyla aynı yol, Next route'u yok). Belirteç yalnız
// üretim cevabında gelir; tam adres panelin belleğinde durur, burada saklanmaz. Diğer AI verileri gibi yalnız AI sekmesi
// ilk açıldığında yüklenir. Ham hata metni gösterilmez.

const networkError = "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.";

export function useCalendarFeed(enabled: boolean) {
  const supabase = useMemo(() => createClient(), []);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [feed, setFeed] = useState<CalendarFeed | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setStatus("loading");
    try {
      const { data, error } = await supabase.rpc("get_calendar_feed");
      if (requestId !== requestRef.current) return;
      if (error) throw error;
      setFeed(mapCalendarFeed(data));
      setStatus("ready");
    } catch {
      if (requestId !== requestRef.current) return;
      setStatus("error");
    }
  }, [supabase]);

  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!enabled || started) return;
    setStarted(true);
    void load();
  }, [enabled, started, load]);

  /** Adres üretir ya da yeniler (eski adres hemen çalışmaz). Tam adres yalnız dönen değerdedir. */
  const create = useCallback(
    async (origin: string): Promise<ActionResult<CreatedCalendarFeed>> => {
      const replacing = feed !== null;
      let created: CreatedCalendarFeed;
      let next: CalendarFeed;
      try {
        const { data, error } = await supabase.rpc("create_calendar_feed");
        const first = Array.isArray(data) ? data[0] : null;
        if (error || !first?.token) return { ok: false, error: createFeedErrorMessage(error, replacing) };
        created = createdFeed(origin, first.token, first.replaced);
        next = { prefix: first.token_prefix, createdAt: first.created_at, lastFetchedAt: null };
      } catch {
        return { ok: false, error: networkError };
      }
      requestRef.current += 1;
      setFeed(next);
      setStatus("ready");
      return { ok: true, data: created };
    },
    [supabase, feed],
  );

  /** Adresi kapatır (geri alınamaz; takvim uygulaması artık okuyamaz). */
  const remove = useCallback(async (): Promise<ActionResult> => {
    try {
      const { error } = await supabase.rpc("delete_calendar_feed");
      if (error) return { ok: false, error: deleteFeedErrorMessage(error) };
    } catch {
      return { ok: false, error: networkError };
    }
    requestRef.current += 1;
    setFeed(null);
    setStatus("ready");
    return { ok: true, data: undefined };
  }, [supabase]);

  return { status, feed, reload: load, create, remove };
}

export type CalendarFeedApi = ReturnType<typeof useCalendarFeed>;
