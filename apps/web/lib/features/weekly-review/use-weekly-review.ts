"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TaskDateKey } from "@lumimate/shared";
import { isOnline, onReconnect } from "@/lib/offline/connectivity";
import { readCache, writeCache } from "@/lib/offline/read-cache";
import { useOnline } from "@/lib/offline/use-offline";
import { createClient } from "@/lib/supabase/client";
import { buildRuleBasedReview } from "./rule-based";
import {
  buildWeeklyReviewInput,
  buildWeeklyStats,
  parseObservations,
  parseWeeklyReviewPayload,
  weeklyReviewInputHash,
  type StoredWeeklyReview,
  type WeeklyReviewPayload,
  type WeeklyStats,
} from "./stats";
import { RULE_REASON_NOTES, buildStatRows, decideNarrative, type ReviewNarrative, type RuleReason, type StatRow } from "./view-model";

// Haftalık değerlendirme paneli verisi. Sayılar tarayıcıdan, oturumla `get_weekly_review` RPC'sinden okunur (RLS) ve
// cihazdaki okuma önbelleğine yazılır (çevrimdışıyken son görülen hafta). Metin: saklı Lumi metni bu sayılardan
// üretildiyse o; değilse (ilk açılış ya da veri değişti) ve hak varsa POST /api/ai/weekly-review ile Lumi yazar, bu
// arada sayılar görünür ve gözlem alanı bekler. Lumi'ye ulaşılamazsa, hak dolduysa ya da çevrimdışıysa aynı sayılardan
// kural tabanlı metin gösterilir: panel AI'ya bağlı değildir. Bir sayı kümesi için oturumda en çok bir otomatik deneme
// yapılır (başarısızlık döngüye girmez); "Yeniden yaz" kullanıcının elindedir.

type LoadState = {
  weekStart: TaskDateKey | null;
  payload: WeeklyReviewPayload | null;
  loading: boolean;
  error: string;
};

type ReviewApiResponse = {
  review?: {
    observations?: unknown;
    suggestion?: unknown;
    inputHash?: unknown;
    generationCount?: unknown;
    generatedAt?: unknown;
  };
  code?: unknown;
  generationCount?: unknown;
};

type GenerateResult =
  | { ok: true; review: StoredWeeklyReview }
  | { ok: false; reason: RuleReason; generationCount?: number; noData?: boolean };

const cacheName = (weekStart: string) => `weeklyReview:${weekStart}`;

async function fetchWeeklyReview(weekStart: TaskDateKey): Promise<{ ok: true; payload: WeeklyReviewPayload } | { ok: false; error: string }> {
  try {
    const { data, error } = await createClient().rpc("get_weekly_review", { p_week_start: weekStart });
    if (error) return { ok: false, error: "Haftanın verileri yüklenemedi." };
    const payload = parseWeeklyReviewPayload(data);
    return payload ? { ok: true, payload } : { ok: false, error: "Haftanın verileri yüklenemedi." };
  } catch {
    return { ok: false, error: "Haftanın verileri yüklenemedi." };
  }
}

async function requestGeneration(weekStart: TaskDateKey, regenerate: boolean): Promise<GenerateResult> {
  try {
    const response = await fetch("/api/ai/weekly-review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(regenerate ? { week: weekStart, regenerate: true } : { week: weekStart }),
    });
    const data = (await response.json().catch(() => ({}))) as ReviewApiResponse;
    if (response.ok && data.review) {
      const observations = parseObservations(data.review.observations);
      const suggestion = typeof data.review.suggestion === "string" ? data.review.suggestion : null;
      const inputHash = typeof data.review.inputHash === "string" ? data.review.inputHash : null;
      if (observations && suggestion && inputHash) {
        return {
          ok: true,
          review: {
            observations,
            suggestion,
            inputHash,
            generationCount: typeof data.review.generationCount === "number" ? data.review.generationCount : 1,
            generatedAt: typeof data.review.generatedAt === "string" ? data.review.generatedAt : null,
          },
        };
      }
    }
    if (data.code === "limit") {
      return { ok: false, reason: "limit", generationCount: typeof data.generationCount === "number" ? data.generationCount : undefined };
    }
    return { ok: false, reason: "unavailable", noData: data.code === "no_data" };
  } catch {
    return { ok: false, reason: isOnline() ? "unavailable" : "offline" };
  }
}

export type WeeklyReviewView = {
  status: "loading" | "error" | "ready";
  error: string;
  stats: WeeklyStats | null;
  rows: StatRow[];
  /** Metin; Lumi yazarken null (sayılar görünür, gözlem alanı bekler). */
  narrative: ReviewNarrative | null;
  generating: boolean;
  /**
   * Lumi yeniden yazabilir: çevrimiçi, bu hafta için yazma hakkı kaldı ve metin Lumi'nin ya da Lumi'ye ulaşılamadığı için
   * kural tabanlı. Düğme adı `regenerateLabel`.
   */
  canRegenerate: boolean;
  regenerateLabel: string;
  /** Elle yeniden yazma olmadı; önceki Lumi metni duruyor. */
  notice: string | null;
  regenerate: () => void;
  retry: () => void;
};

export function useWeeklyReview(weekStart: TaskDateKey | null): WeeklyReviewView {
  const online = useOnline();
  const memory = useRef(new Map<string, WeeklyReviewPayload>());
  const latestRequest = useRef(0);
  const [state, setState] = useState<LoadState>({ weekStart: null, payload: null, loading: false, error: "" });
  // Bu oturumda denenmiş sayı kümeleri (hafta|parmak izi) ve sonuçları; başarısız deneme otomatik tekrarlanmaz.
  const [failures, setFailures] = useState<Record<string, RuleReason>>({});
  const [pending, setPending] = useState<string | null>(null);
  const attempted = useRef(new Set<string>());

  /** Haftayı okur; ağdan okunduysa true. */
  const load = useCallback(async (start: TaskDateKey): Promise<boolean> => {
    const request = ++latestRequest.current;
    let networkDone = false;
    const cached = readCache<WeeklyReviewPayload>(cacheName(start));
    void cached.then((entry) => {
      if (!entry || networkDone || request !== latestRequest.current) return;
      const payload = parseWeeklyReviewPayload(toRpcShape(entry.data));
      if (!payload) return;
      setState((current) => (current.weekStart === start && current.payload ? current : { weekStart: start, payload, loading: false, error: "" }));
    });
    const result = await fetchWeeklyReview(start);
    networkDone = true;
    if (result.ok) {
      memory.current.set(start, result.payload);
      void writeCache(cacheName(start), toRpcShape(result.payload));
    }
    if (request !== latestRequest.current) return result.ok;
    if (result.ok) {
      setState({ weekStart: start, payload: result.payload, loading: false, error: "" });
      return true;
    }
    const entry = await cached;
    if (request !== latestRequest.current) return false;
    const fallback = entry ? parseWeeklyReviewPayload(toRpcShape(entry.data)) : null;
    setState((current) => {
      if (current.weekStart === start && current.payload) return { ...current, loading: false };
      if (fallback) return { weekStart: start, payload: fallback, loading: false, error: "" };
      return { weekStart: start, payload: null, loading: false, error: result.error };
    });
    return false;
  }, []);

  useEffect(() => {
    if (!weekStart) return;
    const known = memory.current.get(weekStart);
    setState(known ? { weekStart, payload: known, loading: false, error: "" } : { weekStart, payload: null, loading: true, error: "" });
    void load(weekStart);
  }, [weekStart, load]);

  // Bağlantı gelince görünen hafta tazelenir (çevrimdışıyken gösterilen önbellek).
  useEffect(() => {
    if (!weekStart) return;
    return onReconnect(() => {
      // Çevrimdışıyken düşen deneme bağlantı gelince yeniden denenebilir.
      setFailures((current) => Object.fromEntries(Object.entries(current).filter(([, reason]) => reason !== "offline")));
      void load(weekStart);
    });
  }, [weekStart, load]);

  const payload = state.weekStart === weekStart ? state.payload : null;
  // Gösterilen hafta (önbellekten gelmiş olsa da) üretim sonucunun yazılacağı tabandır.
  useEffect(() => {
    if (weekStart && payload) memory.current.set(weekStart, payload);
  }, [weekStart, payload]);
  const computed = useMemo(() => {
    if (!payload) return null;
    const stats = buildWeeklyStats(payload);
    const inputHash = weeklyReviewInputHash(buildWeeklyReviewInput(stats));
    return { stats, inputHash, rows: buildStatRows(stats), rule: buildRuleBasedReview(stats) };
  }, [payload]);

  const attemptKey = computed && weekStart ? `${weekStart}|${computed.inputHash}` : null;
  const decision =
    computed && payload
      ? decideNarrative({
          stats: computed.stats,
          review: payload.review,
          generationLimit: payload.generationLimit,
          inputHash: computed.inputHash,
          online,
          failure: attemptKey ? (failures[attemptKey] ?? null) : null,
        })
      : null;

  const generate = useCallback(
    async (start: TaskDateKey, key: string, regenerate: boolean) => {
      setPending(key);
      const result = await requestGeneration(start, regenerate);
      setPending((current) => (current === key ? null : current));
      const base = memory.current.get(start);
      if (result.ok) {
        if (base) {
          const next = { ...base, review: result.review };
          memory.current.set(start, next);
          void writeCache(cacheName(start), toRpcShape(next));
          setState((current) => (current.weekStart === start ? { ...current, payload: next } : current));
        }
        // Sunucu metni kendi okuduğu sayılardan yazdı; arada veri değiştiyse (parmak izi farklı) sayılar tazelenir.
        // Tazelenemezse ya da tazelenen sayılar yine bu (eski) sayılarsa bu sayılar için kural tabanlı metin gösterilir:
        // bekleme sonsuz sürmez.
        if (!key.endsWith(`|${result.review.inputHash}`)) {
          const refreshed = (await load(start)) ? memory.current.get(start) : null;
          const refreshedKey = refreshed ? `${start}|${weeklyReviewInputHash(buildWeeklyReviewInput(buildWeeklyStats(refreshed)))}` : null;
          if (refreshedKey === null || refreshedKey === key) setFailures((current) => ({ ...current, [key]: "unavailable" }));
        }
        return;
      }
      if (result.reason === "limit" && base?.review && result.generationCount !== undefined) {
        const next = { ...base, review: { ...base.review, generationCount: result.generationCount } };
        memory.current.set(start, next);
        setState((current) => (current.weekStart === start ? { ...current, payload: next } : current));
      }
      setFailures((current) => ({ ...current, [key]: result.reason }));
    },
    [load],
  );

  // İlk açılış ya da veri değişti: Lumi bir kez otomatik yazar.
  useEffect(() => {
    if (!weekStart || !attemptKey || decision?.action !== "generate" || attempted.current.has(attemptKey)) return;
    attempted.current.add(attemptKey);
    void generate(weekStart, attemptKey, false);
  }, [weekStart, attemptKey, decision?.action, generate]);

  const regenerate = useCallback(() => {
    if (!weekStart || !attemptKey || pending) return;
    attempted.current.add(attemptKey);
    setFailures((current) => {
      const next = { ...current };
      delete next[attemptKey];
      return next;
    });
    void generate(weekStart, attemptKey, true);
  }, [weekStart, attemptKey, pending, generate]);

  const retry = useCallback(() => {
    if (!weekStart) return;
    setState((current) => ({ ...current, loading: true, error: "" }));
    void load(weekStart);
  }, [weekStart, load]);

  if (!computed || !payload || !decision) {
    return {
      status: state.weekStart === weekStart && state.error && !state.loading ? "error" : "loading",
      error: state.error,
      stats: null,
      rows: [],
      narrative: null,
      generating: false,
      canRegenerate: false,
      regenerateLabel: "",
      notice: null,
      regenerate,
      retry,
    };
  }

  // "generate": Lumi yazıyor (istek yolda ya da bu karede başlıyor); her deneme ya saklı metni günceller ya da bu sayılar
  // için bir başarısızlık nedeni bırakır, bekleme kendiliğinden biter. "Yeniden yaz" sürerken eski metin yerine bekleme.
  const generating = decision.action === "generate" || (pending !== null && pending === attemptKey);
  let narrative: ReviewNarrative | null = null;
  if (!generating && decision.action === "stored" && payload.review?.observations && payload.review.suggestion) {
    narrative = { source: "ai", observations: payload.review.observations, suggestion: payload.review.suggestion, note: null };
  } else if (!generating && decision.action === "rule") {
    narrative = { source: "rule", ...computed.rule, note: decision.reason ? RULE_REASON_NOTES[decision.reason] : null };
  }

  const remaining = payload.generationLimit - (payload.review?.generationCount ?? 0);
  const failure = attemptKey ? (failures[attemptKey] ?? null) : null;
  const retryable = narrative?.source === "ai" || (narrative?.source === "rule" && (failure === "unavailable" || failure === "offline"));
  return {
    status: "ready",
    error: "",
    stats: computed.stats,
    rows: computed.rows,
    narrative,
    generating,
    canRegenerate: retryable && remaining > 0 && online,
    regenerateLabel: narrative?.source === "ai" ? "Yeniden yaz" : "Lumi ile yaz",
    notice: narrative?.source === "ai" && failure && failure !== "limit" ? "Lumi yeniden yazamadı; önceki metin duruyor." : null,
    regenerate,
    retry,
  };
}

/** Önbellekte RPC biçimi saklanır: okurken aynı doğrulamadan (parseWeeklyReviewPayload) geçer. */
function toRpcShape(payload: WeeklyReviewPayload | Record<string, unknown>): Record<string, unknown> {
  if (!("weekStart" in payload)) return payload as Record<string, unknown>;
  const value = payload as WeeklyReviewPayload;
  return {
    week_start: value.weekStart,
    today: value.today,
    streak_days: value.streakDays,
    generation_limit: value.generationLimit,
    nutrition_profile: value.nutrition
      ? {
          goal: value.nutrition.goal,
          kcal_target: value.nutrition.kcalTarget,
          protein_g_target: value.nutrition.proteinTargetG,
          water_ml_target: value.nutrition.waterTargetMl,
        }
      : null,
    review: value.review
      ? {
          generation_count: value.review.generationCount,
          observations: value.review.observations,
          suggestion: value.review.suggestion,
          input_hash: value.review.inputHash,
          generated_at: value.review.generatedAt,
        }
      : null,
    days: value.days.map((day) => ({
      day: day.day,
      tasks_total: day.tasksTotal,
      tasks_done: day.tasksDone,
      meal_entries: day.mealEntries,
      kcal: day.kcal,
      protein_g: day.proteinG,
      water_ml: day.waterMl,
      weight_kg: day.weightKg,
    })),
  };
}
