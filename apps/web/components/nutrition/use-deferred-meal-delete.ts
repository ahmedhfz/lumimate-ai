"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MutationResult, NutritionDaySummary, TaskDateKey } from "@lumimate/shared";
import { useToast } from "@/components/ui/glass";
import { addMealEntries, deleteMealEntry } from "@/lib/features/nutrition/services/client";
import type { useNutritionDay } from "@/lib/features/nutrition/use-nutrition-day";
import { entryToMealInput } from "@/lib/features/nutrition/view-model";

type MealEntry = NutritionDaySummary["entries"][number];
type RunMutation = ReturnType<typeof useNutritionDay>["runMutation"];

type PendingDelete = {
  state: "pending" | "committing" | "undone";
  /** Silme yazıldıysa sonucu (true = silindi); yazılmadıysa false. */
  committed: Promise<boolean>;
};

/**
 * Öğün kalemi silme, "Geri al" süresince ertelenir: kalem hemen gizlenir (`hiddenIds`), kayıt toast kapanınca (süre
 * dolunca, kapatılınca ya da yeni toast gelince) silinir. "Geri al" böylece kaydı hiç silmeden aynı kimlik, sıra ve
 * saatle bırakır; yeniden ekleme yeni created_at alır, öğünün saatini ve listedeki yerini değiştirirdi (şemada geri
 * yükleme yok). Bekleyen silmeler sayfa gizlenince/kapanırken ve ekrandan çıkılınca beklemeden yazılır; o durumda
 * "Geri al" kalemi aynı değerlerle yeniden ekler. Silme başarısız olursa kalem geri görünür ve hata bildirilir.
 */
export function useDeferredMealDelete(runMutation: RunMutation) {
  const { showToast } = useToast();
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string>>(() => new Set());
  const pendingRef = useRef(new Set<() => Promise<boolean>>());

  const setHidden = useCallback(
    (id: string, hidden: boolean) =>
      setHiddenIds((current) => {
        if (current.has(id) === hidden) return current;
        const next = new Set(current);
        if (hidden) next.add(id);
        else next.delete(id);
        return next;
      }),
    [],
  );

  useEffect(() => {
    const pending = pendingRef.current;
    const flush = () => pending.forEach((commit) => void commit());
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", handleVisibility);
      flush();
    };
  }, []);

  const deleteEntry = useCallback(
    async (entry: MealEntry): Promise<MutationResult<void>> => {
      const pending = pendingRef.current;
      const record: PendingDelete = { state: "pending", committed: Promise.resolve(false) };
      const commit = (): Promise<boolean> => {
        if (record.state !== "pending") return record.committed;
        record.state = "committing";
        pending.delete(commit);
        record.committed = runMutation((supabase) => deleteMealEntry(supabase, entry.id))
          .catch((): MutationResult<void> => ({ ok: false, error: "Kalem silinemedi." }))
          .then((result) => {
            // Başarıda veri yeniden okundu (kalem artık yok); hatada kalem yeniden görünür.
            setHidden(entry.id, false);
            if (!result.ok) showToast({ text: result.error, kind: "info" });
            return result.ok;
          });
        return record.committed;
      };

      pending.add(commit);
      setHidden(entry.id, true);
      showToast({
        text: `${entry.name} silindi`,
        kind: "delete",
        // "Geri al"da toast önce onClose'u, aynı olayda hemen ardından onUndo'yu çağırır: karar bir mikro görev sonra verilir.
        onClose: () => queueMicrotask(() => void commit()),
        onUndo: () => {
          if (record.state === "pending") {
            record.state = "undone";
            pending.delete(commit);
            setHidden(entry.id, false);
            return;
          }
          void record.committed.then((deleted) => {
            if (!deleted) return;
            void runMutation((supabase) =>
              addMealEntries(supabase, entry.eaten_on as TaskDateKey, [entryToMealInput(entry)], entry.raw_input),
            ).then((restored) => {
              if (!restored.ok) showToast({ text: restored.error, kind: "info" });
            });
          });
        },
      });
      return { ok: true, data: undefined };
    },
    [runMutation, setHidden, showToast],
  );

  return { hiddenIds, deleteEntry };
}
