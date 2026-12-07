"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PROFILE_CHANGED_EVENT } from "@/lib/events";
import { defaultUserPreferences, type UserPreferencePayload } from "@/lib/onboarding/preferences";

// Ayarlar AI sekmesinin verisi: AI tercihleri (GET/PATCH /api/user-preferences). Lumi'nin belleği use-memory-document.ts'te.
// Yalnız AI sekmesi ilk açıldığında yüklenir (enabled); sonra sekme değişse de veri tutulur.

export type LoadStatus = "loading" | "ready" | "error";
export type ActionResult<T = void> = { ok: true; data: T } | { ok: false; error: string };

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

const networkError = "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.";

export function usePreferences(enabled: boolean) {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [preferences, setPreferences] = useState<UserPreferencePayload>(defaultUserPreferences);
  const [loadError, setLoadError] = useState("");
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setStatus("loading");
    setLoadError("");
    try {
      const response = await fetch("/api/user-preferences", { cache: "no-store" });
      const data = await readJson<{ preferences?: UserPreferencePayload | null; error?: string }>(response);
      if (requestId !== requestRef.current) return;
      if (!response.ok) throw new Error(data.error || "AI tercihleri yüklenemedi.");
      // Kayıt yoksa (tanıtım cevaplanmamış) varsayılanlar gösterilir; ilk kayıt bütün alanları yazar.
      setPreferences(data.preferences ?? defaultUserPreferences);
      setStatus("ready");
    } catch (error) {
      if (requestId !== requestRef.current) return;
      setLoadError(error instanceof TypeError ? networkError : error instanceof Error ? error.message : "AI tercihleri yüklenemedi.");
      setStatus("error");
    }
  }, []);

  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!enabled || started) return;
    setStarted(true);
    void load();
  }, [enabled, started, load]);

  /** PATCH bütün anahtarları ister (route hasExactKeys); başarıda kabuk/sohbet yenilensin diye olay yayınlanır. */
  const save = useCallback(async (next: UserPreferencePayload): Promise<ActionResult> => {
    try {
      const response = await fetch("/api/user-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: next }),
      });
      const data = await readJson<{ preferences?: UserPreferencePayload; error?: string }>(response);
      if (!response.ok || !data.preferences) return { ok: false, error: data.error || "AI tercihleri kaydedilemedi." };
      setPreferences(data.preferences);
    } catch {
      return { ok: false, error: networkError };
    }
    window.dispatchEvent(new Event(PROFILE_CHANGED_EVENT));
    return { ok: true, data: undefined };
  }, []);

  return { status, preferences, loadError, reload: load, save };
}
