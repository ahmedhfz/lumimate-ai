"use client";

import { useEffect, useState } from "react";

// Ayarlar → AI: günlük AI hakkı (GET /api/ai/usage; sohbet ve beslenme ayrıştırması aynı hakkı kullanır). Yalnız okur,
// hakkı tüketmez. Okunamazsa ya da cevap beklenen biçimde değilse null döner ve satır gösterilmez (tahmin yazılmaz).

export type AiUsage = { limit: number; used: number; remaining: number; resetsAt: string };

function parseUsage(value: unknown): AiUsage | null {
  if (typeof value !== "object" || value === null) return null;
  const { limit, used, remaining, resetsAt } = value as Record<string, unknown>;
  if (typeof limit !== "number" || typeof used !== "number" || typeof remaining !== "number" || typeof resetsAt !== "string") {
    return null;
  }
  if (!Number.isFinite(limit) || limit <= 0 || !Number.isFinite(remaining) || remaining < 0) return null;
  return { limit, used, remaining, resetsAt };
}

export function useAiUsage(): AiUsage | null {
  const [usage, setUsage] = useState<AiUsage | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/ai/usage", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json().catch(() => null)) as { usage?: unknown } | null;
        const parsed = parseUsage(data?.usage);
        if (parsed && !controller.signal.aborted) setUsage(parsed);
      })
      .catch(() => {
        // Sessiz: satır gizli kalır.
      });
    return () => controller.abort();
  }, []);

  return usage;
}

const resetTimeFormat = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" });

/** "12/30 kaldı"; hak bittiyse "Doldu · 00:00'da yenilenir" (Asistan'daki gösterge ile aynı dil). */
export function aiUsageValue(usage: AiUsage) {
  if (usage.remaining > 0) return `${usage.remaining}/${usage.limit} kaldı`;
  const reset = new Date(usage.resetsAt);
  return Number.isNaN(reset.getTime()) ? "Doldu · yarın yenilenir" : `Doldu · ${resetTimeFormat.format(reset)}'da yenilenir`;
}
