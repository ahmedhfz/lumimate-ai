"use client";

import { isAuthRetryableFetchError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database, TaskDateKey } from "@lumimate/shared";
import { addWaterLogWithId, removeWaterLog } from "@/lib/features/nutrition/services/client";
import { createTaskWithId, setTaskCompletion } from "@/lib/features/tasks/services/client";
import type { TaskFormValues } from "@/lib/features/tasks/types";
import { isOnline, reportUnreachable, subscribeConnectivity } from "@/lib/offline/connectivity";
import type { SendResult } from "@/lib/offline/failure";
import { createOutbox, type Outbox } from "@/lib/offline/outbox";
import { clearOutbox, indexedDbOutboxStorage } from "@/lib/offline/outbox-storage";
import { clearCache, pruneCache, setCacheUser } from "@/lib/offline/read-cache";
import { createSendGate, type SendGate, type SessionStatus } from "@/lib/offline/send-gate";
import { createWaterQueue, type WaterQueue } from "@/lib/offline/water-queue";
import { createClient } from "@/lib/supabase/client";

// Çevrimdışı veri katmanının tarayıcıdaki tek örneği (kullanıcı başına): okuma önbelleğinin sahibi, kalıcı yazma
// kuyruğu, gönderme kapısı ve su kuyruğu. Dashboard kabuğu bağlanınca oturumdaki kullanıcıyla kurulur
// (lib/offline/use-offline.ts); kabuk yeniden bağlansa da (ör. girişten dönüş) aynı örnek kalır, kuyruk iki kez
// yüklenmez. Çıkışta `clearOfflineData` örneği kapatır, kuyruğu ve önbelleği siler.
//
// Kuyruğu sayfa boşaltır: Supabase JS ile, bağlantı gelince (online olayı ya da başarılı istek), sekme görünür olunca ve
// açılışta. Gönderimden önce oturum denetlenir; oturum başka bir kullanıcınınsa (başka sekmede başka hesapla giriş)
// kayıt gönderilmez, kuyruk donar.

type AppClient = SupabaseClient<Database>;

export type OfflineTaskSend = {
  create(taskId: string, values: TaskFormValues): Promise<SendResult<string>>;
  setCompletion(taskId: string, completed: boolean): Promise<SendResult<void>>;
};

export type OfflineRuntime = {
  userId: string;
  outbox: Outbox;
  gate: SendGate;
  water: WaterQueue;
  tasks: OfflineTaskSend;
};

let current: (OfflineRuntime & { cleanup: () => void }) | null = null;

async function sessionStatus(userId: string, refresh: boolean): Promise<SessionStatus> {
  const auth = createClient().auth;
  const { data, error } = refresh ? await auth.refreshSession() : await auth.getSession();
  const session = data.session;
  if (session) return session.user.id === userId ? "ok" : "none";
  if (error && isAuthRetryableFetchError(error)) return "network";
  return "none";
}

/** Yazmayı yalnız kuyruğun sahibi kullanıcının oturumuyla gönderir. */
async function asUser<T>(userId: string, run: (supabase: AppClient) => Promise<SendResult<T>>): Promise<SendResult<T>> {
  const supabase = createClient();
  const { data, error } = await supabase.auth.getSession();
  if (!data.session) {
    return { ok: false, error: "", kind: error && isAuthRetryableFetchError(error) ? "network" : "auth" };
  }
  if (data.session.user.id !== userId) return { ok: false, error: "", kind: "auth" };
  return run(supabase);
}

function createRuntime(userId: string): OfflineRuntime & { cleanup: () => void } {
  setCacheUser(userId);
  void pruneCache(userId);

  const gate = createSendGate({
    isOnline,
    subscribeConnectivity,
    reportUnreachable,
    checkSession: () => sessionStatus(userId, false),
    refreshSession: () => sessionStatus(userId, true),
  });
  const outbox = createOutbox({ userId, storage: indexedDbOutboxStorage, gate });
  const water = createWaterQueue(outbox, {
    add: (logId, day, amountMl) => asUser(userId, (supabase) => addWaterLogWithId(supabase, logId, day as TaskDateKey, amountMl)),
    remove: (logId) => asUser(userId, (supabase) => removeWaterLog(supabase, logId)),
  });
  const tasks: OfflineTaskSend = {
    create: (taskId, values) => asUser(userId, (supabase) => createTaskWithId(supabase, taskId, values)),
    setCompletion: (taskId, completed) => asUser(userId, (supabase) => setTaskCompletion(supabase, taskId, completed)),
  };

  // Sekmeye dönünce bekleyen yeniden deneme hemen yapılır; donmuş oturum yeniden denetlenir.
  const handleVisibility = () => {
    if (document.visibilityState === "visible") gate.wake();
  };
  document.addEventListener("visibilitychange", handleVisibility);

  // Oturum değişince: aynı kullanıcı yeniden girdiyse kuyruk açılır; başka hesap girdiyse önbellek kapanır, kuyruk donar.
  // (Geri çağırmanın içinden auth çağrısı yapılmaz; bir sonraki göreve bırakılır.)
  const { data: authListener } = createClient().auth.onAuthStateChange((event, session) => {
    const sessionUser = session?.user.id ?? null;
    window.setTimeout(() => {
      if (sessionUser && sessionUser !== userId) {
        setCacheUser(null);
        gate.freezeAuth();
        return;
      }
      if (sessionUser === userId && (event === "SIGNED_IN" || event === "TOKEN_REFRESHED")) gate.wake();
    }, 0);
  });

  // Saklı kayıtlar dashboard kabuğu bağlanınca yüklenir (OfflineProvider): görev ve su işleyicileri o anda bağlıdır,
  // kayıtlar kaydedildikleri sırayla kuyruğa girer.

  return {
    userId,
    outbox,
    gate,
    water,
    tasks,
    cleanup() {
      document.removeEventListener("visibilitychange", handleVisibility);
      authListener.subscription.unsubscribe();
      outbox.dispose();
      gate.dispose();
    },
  };
}

/** Oturumdaki kullanıcının çevrimdışı katmanı (yalnız tarayıcıda). Başka kullanıcıyla çağrılırsa öncekini kapatır. */
export function getOfflineRuntime(userId: string): OfflineRuntime {
  if (current?.userId === userId) return current;
  current?.cleanup();
  current = createRuntime(userId);
  return current;
}

export function peekOfflineRuntime(): OfflineRuntime | null {
  return current;
}

/**
 * Çıkış: çevrimdışı katman kapanır, bu kullanıcının bekleyen/gönderilemeyen yazmaları ve bütün okuma önbelleği cihazdan
 * silinir. Başka hesapların bekleyen kayıtları (oturumu düşmüş başka hesap) dokunulmadan kalır.
 */
export async function clearOfflineData(): Promise<void> {
  const userId = current?.userId ?? null;
  current?.cleanup();
  current = null;
  setCacheUser(null);
  await Promise.all([clearCache(), userId ? clearOutbox(userId) : Promise.resolve()]);
}
