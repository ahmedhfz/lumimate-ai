"use client";

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useToast } from "@/components/ui/glass";
import type { useNutritionDay } from "@/lib/features/nutrition/use-nutrition-day";
import { waterUndoTarget, waterView, type WaterOp, type WaterServerState } from "@/lib/features/nutrition/view-model";
import type { WaterFailure } from "@/lib/offline/water-queue";
import { useOfflineRuntime, useOutboxSnapshot } from "@/lib/offline/use-offline";

type NutritionDayHook = ReturnType<typeof useNutritionDay>;

type UseWaterLogOptions = {
  /** Gösterilen günün sunucu verisi (gün yüklenirken null). */
  server: WaterServerState | null;
  reload: NutritionDayHook["reload"];
};

const noOps: readonly WaterOp[] = [];
const noopSubscribe = () => () => {};
const emptyOps = () => noOps;

/**
 * Su kartı: "+" ve "−" dokunuşları hemen ekrana yansır ve hiçbiri yutulmaz. İşlemler kalıcı kuyruktan sırayla yazılır
 * (lib/offline/water-queue.ts): çevrimdışıyken bekler, sayfa kapanıp açılsa da kaybolmaz. "−" henüz gönderilmemiş
 * eklemeyi ağa gitmeden düşürür, gönderilmekte olanı ya da yazılmışı siler (kayıt başına aynı adım). Su yazmaları bitip
 * kuyrukta su işlemi kalmayınca gün bir kez yeniden okunur. Az önce yapılan yazma reddedilirse işlem geri alınır ve
 * "Tekrar dene"li bildirim çıkar; art arda başarısız olanlar birlikte yeniden denenir. Bekleyip sonradan reddedilen
 * yazma "Gönderilemedi" listesindedir.
 */
export function useWaterLog({ server, reload }: UseWaterLogOptions) {
  const { showToast } = useToast();
  const runtime = useOfflineRuntime();
  const water = runtime?.water ?? null;
  const { gate } = useOutboxSnapshot();
  const ops = useSyncExternalStore(water ? water.subscribe : noopSubscribe, water ? water.getOps : emptyOps, emptyOps);
  const failures = useRef<{ generation: number; items: WaterFailure[] }>({ generation: 0, items: [] });

  // Yeni okuma gelince yansımış işlemler listeden çıkar (ekran yalnız sunucu verisini gösterir).
  const serverDay = server?.day ?? null;
  const serverFetchedAt = server?.fetchedAt ?? 0;
  useEffect(() => {
    if (serverDay === null || !water) return;
    water.prune({ day: serverDay, fetchedAt: serverFetchedAt });
  }, [serverDay, serverFetchedAt, water]);

  // Su yazmaları bitince (kuyrukta su kalmayınca) gün yeniden okunur: toplam ve kimlikler sunucudan kesinleşir.
  useEffect(() => {
    if (!water) return;
    return water.onWritten(({ idle }) => {
      if (idle) void reload();
    });
  }, [reload, water]);

  useEffect(() => {
    if (!water) return;
    return water.onFailure((failure) => {
      const record = failures.current;
      record.items.push(failure);
      record.generation += 1;
      const generation = record.generation;
      showToast({
        text: failure.error,
        kind: "error",
        onRetry: () => {
          const items = record.items;
          record.items = [];
          items.forEach((item) => item.retry());
        },
        // "Tekrar dene"de toast önce kapanır, hemen ardından onRetry çalışır: liste bir mikro görev sonra temizlenir.
        // Yeni hata toast'ı bunun yerini alınca (kuşak değişti) liste korunur, birlikte yeniden denenir.
        onClose: () =>
          queueMicrotask(() => {
            if (record.generation === generation) record.items = [];
          }),
      });
    });
  }, [showToast, water]);

  const view = useMemo(() => (server ? waterView(server, ops) : null), [server, ops]);

  // Kuyruk gönderemeden beklerken (çevrimdışı, oturum) gösterilen günün bekleyen eklemeleri: kartta "bekliyor" notu.
  const pendingMl = useMemo(() => {
    if (!server || gate === "open") return 0;
    return ops
      .filter((op) => op.day === server.day && op.kind === "add" && op.status !== "done")
      .reduce((sum, op) => sum + op.amountMl, 0);
  }, [gate, ops, server]);

  const add = useCallback(
    (amountMl: number) => {
      if (!server || !water) return;
      water.add(server.day, amountMl);
    },
    [server, water],
  );

  const undo = useCallback(() => {
    if (!server || !water) return;
    const target = waterUndoTarget(server, water.getOps());
    if (!target) return;
    if (target.type === "drop") {
      water.drop(target.key);
      return;
    }
    if (target.type === "cancel") {
      // Gönderilmekte olan ekleme: kimliği bilindiği için silmesi kuyrukta hemen ardına girer.
      const op = water.getOps().find((item) => item.key === target.key);
      if (op?.logId) water.remove(op.logId, op.day, op.amountMl);
      return;
    }
    water.remove(target.logId, server.day, target.amountMl);
  }, [server, water]);

  return { waterMl: view?.waterMl ?? 0, canUndo: view?.canUndo ?? false, pendingMl, add, undo };
}
