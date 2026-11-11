"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/glass";
import { actionStatusLabel, type ActionView, type ToolDomain } from "@/lib/ai/tools/action-view";
import { invalidateCache } from "@/lib/offline/read-cache";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import {
  cachePrefixesForDomains,
  eventsForDomains,
  readActionOpResponse,
  type ActionOp,
  type ActionOpOutcome,
} from "./action-model";

// Eylem kartlarının kararları: POST /api/ai/actions/{id} gövde { op: "approve" | "reject" | "undo" }. Cevaptaki kart
// sohbetteki karta yazılır; veri değiştiyse ilgili ekranlara olay gönderilir. Aynı kartta istek sürerken ikinci istek
// atılmaz (çift dokunuş). Sonuç: "Geri al" tek toast ("Geri alındı"); onay/ret kartın kendisinde ve ekran okuyucu
// duyurusunda; hata kartta kısa not ve toast (bağlantı/sunucu hatasında "Tekrar dene").

/**
 * Asistanın değiştirdiği veriyi gösteren ekranlara haber verir (görevler: profil olayı, beslenme: kendi olayı). Açık
 * olmayan ekranın cihazdaki okuma önbelleği önce silinir: ekran açılınca asistandan önceki hâl gösterilmez.
 */
export function notifyDataChanged(domains: readonly ToolDomain[]) {
  if (typeof window === "undefined") return;
  for (const prefix of cachePrefixesForDomains(domains)) void invalidateCache(prefix);
  for (const name of eventsForDomains(domains)) window.dispatchEvent(new Event(name));
}

export type AssistantActionsState = {
  /** Kartta süren istek (kart id → işlem). */
  ops: ReadonlyMap<string, ActionOp>;
  /** Son isteği başarısız olan kartın kısa notu (kart id → metin); yeni istekte kalkar. */
  notes: ReadonlyMap<string, string>;
  run: (view: ActionView, op: ActionOp) => void;
  /** İnternet yok ya da oturum yenilenmeli: kart düğmeleri kapalı görünür ("İnternet gerekli"). */
  offline: boolean;
};

type UseAssistantActionsOptions = {
  /** Uç noktanın döndürdüğü güncel kart: sohbetteki karta yazılır. */
  onAction: (view: ActionView) => void;
  /** Ekran okuyucu duyurusu (ekranın canlı bölgesi). */
  announce?: (text: string) => void;
};

function withEntry<V>(map: ReadonlyMap<string, V>, key: string, value: V | null): ReadonlyMap<string, V> {
  if (value === null && !map.has(key)) return map;
  const next = new Map(map);
  if (value === null) next.delete(key);
  else next.set(key, value);
  return next;
}

async function requestActionOp(id: string, op: ActionOp): Promise<ActionOpOutcome> {
  try {
    const response = await fetch(`/api/ai/actions/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op }),
    });
    const body: unknown = await response.json().catch(() => null);
    return readActionOpResponse(op, { httpStatus: response.status, body });
  } catch {
    return readActionOpResponse(op, {
      httpStatus: null,
      body: null,
      offline: typeof navigator !== "undefined" && navigator.onLine === false,
    });
  }
}

export function useAssistantActions({ onAction, announce }: UseAssistantActionsOptions): AssistantActionsState {
  const { showToast } = useToast();
  const offline = !useCanWriteOnline();
  const [ops, setOps] = useState<ReadonlyMap<string, ActionOp>>(() => new Map());
  const [notes, setNotes] = useState<ReadonlyMap<string, string>>(() => new Map());
  // Eşzamanlı ikinci istek engeli (state güncellemesi bir sonraki çizimi bekler; çift dokunuş aynı karede gelir).
  const inFlightRef = useRef(new Set<string>());
  const callbacksRef = useRef({ onAction, announce, showToast });

  useEffect(() => {
    callbacksRef.current = { onAction, announce, showToast };
  }, [announce, onAction, showToast]);

  const run = useCallback((view: ActionView, op: ActionOp) => {
    const execute = async () => {
      if (inFlightRef.current.has(view.id)) return;
      inFlightRef.current.add(view.id);
      setOps((current) => withEntry(current, view.id, op));
      setNotes((current) => withEntry(current, view.id, null));

      const outcome = await requestActionOp(view.id, op);
      inFlightRef.current.delete(view.id);
      setOps((current) => withEntry(current, view.id, null));

      // Sayfadan çıkılmış olsa da veri yenileme olayı ve toast (kabukta) yine gider.
      const callbacks = callbacksRef.current;
      if (outcome.action) callbacks.onAction(outcome.action);
      // Başarısız işlem de veriyi değiştirmiş olabilir (zaman aşımı): sunucu `changed` gönderdiyse ekranlar yenilenir.
      notifyDataChanged(outcome.domains);

      if (outcome.ok) {
        const status = outcome.action?.status;
        if (op === "undo" && status === "undone") {
          callbacks.showToast({ text: "Geri alındı", kind: "done", short: true });
        } else if (status) {
          callbacks.announce?.(`${actionStatusLabel(status)}: ${outcome.action?.title ?? view.title}`);
        }
        return;
      }

      setNotes((current) => withEntry(current, view.id, outcome.note));
      callbacks.showToast({
        text: outcome.toastText,
        kind: "error",
        onRetry: outcome.retryable ? () => void execute() : undefined,
      });
    };

    void execute();
  }, []);

  return { ops, notes, run, offline };
}
