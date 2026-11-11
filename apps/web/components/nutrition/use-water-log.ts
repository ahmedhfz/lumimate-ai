"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MutationResult, TaskDateKey } from "@lumimate/shared";
import { useToast } from "@/components/ui/glass";
import { addWaterLog, deleteWaterLog } from "@/lib/features/nutrition/services/client";
import type { useNutritionDay } from "@/lib/features/nutrition/use-nutrition-day";
import { pruneWaterOps, waterUndoTarget, waterView, type WaterOp, type WaterServerState } from "@/lib/features/nutrition/view-model";

type NutritionDayHook = ReturnType<typeof useNutritionDay>;

type FailedWaterOp = Pick<WaterOp, "kind" | "day" | "amountMl" | "logId">;

type UseWaterLogOptions = {
  /** Gösterilen günün sunucu verisi (gün yüklenirken null). */
  server: WaterServerState | null;
  runMutation: NutritionDayHook["runMutation"];
  reload: NutritionDayHook["reload"];
};

/**
 * Su kartının iyimser kuyruğu: "+" ve "−" dokunuşları hemen ekrana yansır ve hiçbiri yutulmaz. İşlemler sırayla yazılır
 * (`add_water_log` her dokunuşta bir kayıt; "−" her seferinde son kaydı geri alır, kayıt başına aynı adım). Henüz
 * gönderilmemiş eklemeyi "−" ağa gitmeden düşürür, gönderilmekte olanı yazılınca siler. Kuyruk boşalınca veri bir kez
 * yeniden okunur. Yazma başarısız olursa işlem geri alınır ve "Tekrar dene"li bildirim çıkar; art arda başarısız
 * olanlar birlikte yeniden denenir.
 */
export function useWaterLog({ server, runMutation, reload }: UseWaterLogOptions) {
  const { showToast } = useToast();
  const opsRef = useRef<readonly WaterOp[]>([]);
  const [ops, setOps] = useState<readonly WaterOp[]>([]);
  const keyRef = useRef(0);
  const runningRef = useRef(false);
  const failures = useRef<{ generation: number; items: FailedWaterOp[] }>({ generation: 0, items: [] });

  const commit = useCallback((next: readonly WaterOp[]) => {
    opsRef.current = next;
    setOps(next);
  }, []);

  const patch = useCallback(
    (key: number, values: Partial<WaterOp> | null) =>
      commit(
        values
          ? opsRef.current.map((op) => (op.key === key ? { ...op, ...values } : op))
          : opsRef.current.filter((op) => op.key !== key),
      ),
    [commit],
  );

  // Yeni okuma gelince yansımış işlemler listeden çıkar (ekran yalnız sunucu verisini gösterir).
  const serverDay = server?.day ?? null;
  const serverFetchedAt = server?.fetchedAt ?? 0;
  useEffect(() => {
    if (serverDay === null) return;
    const next = pruneWaterOps(opsRef.current, { day: serverDay, fetchedAt: serverFetchedAt });
    if (next !== opsRef.current) commit(next);
  }, [serverDay, serverFetchedAt, commit]);

  const enqueue = useCallback(
    (op: FailedWaterOp) => {
      keyRef.current += 1;
      commit([...opsRef.current, { ...op, key: keyRef.current, status: "queued", completedAt: null, cancelled: false }]);
    },
    [commit],
  );

  // `processQueue` ve `fail` birbirini çağırır ("Tekrar dene" kuyruğu yeniden başlatır): ref üzerinden bağlanır.
  const processRef = useRef<() => Promise<void>>(async () => {});

  const fail = useCallback(
    (op: WaterOp, error: string) => {
      const record = failures.current;
      record.items.push({ kind: op.kind, day: op.day, amountMl: op.amountMl, logId: op.logId });
      record.generation += 1;
      const generation = record.generation;
      showToast({
        text: error,
        kind: "error",
        onRetry: () => {
          const items = record.items;
          record.items = [];
          items.forEach(enqueue);
          void processRef.current();
        },
        // "Tekrar dene"de toast önce kapanır, hemen ardından onRetry çalışır: liste bir mikro görev sonra temizlenir.
        // Yeni hata toast'ı bunun yerini alınca (kuşak değişti) liste korunur, birlikte yeniden denenir.
        onClose: () =>
          queueMicrotask(() => {
            if (record.generation === generation) record.items = [];
          }),
      });
    },
    [enqueue, showToast],
  );

  // Ad `process` olamaz: Next'in üretim sunucu derlemesi effect'leri `process.env.…` ile sarar ve yerel bir `process`
  // bağı bunu bozar (sunucu çiziminde "Cannot access before initialization"; tests/unit/process-binding.test.mjs).
  const processQueue = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    let wrote = false;
    for (;;) {
      const op = opsRef.current.find((item) => item.status === "queued");
      if (!op) break;
      patch(op.key, { status: "sending" });
      const day = op.day as TaskDateKey;
      const result: MutationResult<string | null | void> =
        op.kind === "add"
          ? await runMutation((supabase) => addWaterLog(supabase, day, op.amountMl), { reload: false })
          : await runMutation((supabase) => deleteWaterLog(supabase, op.logId ?? ""), { reload: false });
      const latest = opsRef.current.find((item) => item.key === op.key) ?? op;
      if (!result.ok) {
        patch(op.key, null);
        // Gönderilirken geri alınan ekleme yazılamadıysa istenen sonuç oluştu: bildirim yok.
        if (!(latest.kind === "add" && latest.cancelled)) fail(latest, result.error);
        continue;
      }
      wrote = true;
      const completedAt = performance.now();
      if (latest.kind === "add") {
        const logId = typeof result.data === "string" ? result.data : null;
        if (latest.cancelled) {
          // Gönderilirken "−" geldi: ekleme düşer, yazılan kayıt silinir (kimliği yoksa yeniden okumada görünür).
          patch(op.key, null);
          if (logId) enqueue({ kind: "remove", day: op.day, amountMl: op.amountMl, logId });
        } else {
          patch(op.key, { status: "done", logId, completedAt });
        }
      } else {
        patch(op.key, { status: "done", completedAt });
      }
    }
    runningRef.current = false;
    if (wrote) await reload();
  }, [enqueue, fail, patch, reload, runMutation]);

  useEffect(() => {
    processRef.current = processQueue;
  }, [processQueue]);

  const view = useMemo(() => (server ? waterView(server, ops) : null), [server, ops]);

  const add = useCallback(
    (amountMl: number) => {
      if (!server) return;
      enqueue({ kind: "add", day: server.day, amountMl, logId: null });
      void processQueue();
    },
    [enqueue, processQueue, server],
  );

  const undo = useCallback(() => {
    if (!server) return;
    const target = waterUndoTarget(server, opsRef.current);
    if (!target) return;
    if (target.type === "drop") {
      patch(target.key, null);
      return;
    }
    if (target.type === "cancel") {
      patch(target.key, { cancelled: true });
      return;
    }
    enqueue({ kind: "remove", day: server.day, amountMl: target.amountMl, logId: target.logId });
    void processQueue();
  }, [enqueue, patch, processQueue, server]);

  return { waterMl: view?.waterMl ?? 0, canUndo: view?.canUndo ?? false, add, undo };
}
