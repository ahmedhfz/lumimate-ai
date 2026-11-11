// Gönderme kapısı: kuyruktaki yazma ancak kapı açıkken sunucuya gider (lib/offline/outbox.ts). Kapı kapalıysa nedeni
// ekranda gösterilir:
// - offline: bağlantı yok. Bağlantı gelince önce oturum tazelenir (getSession süresi dolmuş token'ı yeniler), sonra
//   kuyruk boşalır.
// - auth: oturum yok ya da yenilenemedi. Kayıtlar ASLA atılmaz; kuyruk donar, kullanıcıdan yeniden giriş istenir.
//   Oturum geri gelince (başka sekmede giriş, sekmeye dönüş, "Tekrar dene") kapı açılır.
// - retrying: sunucu geçici hata verdi; kuyruk artan aralıklarla yeniden dener (en çok 60 sn). Bağlantı gelince, sekmeye
//   dönülünce ya da "Şimdi dene" ile bekleme kısalır.
// React'ten bağımsızdır; bağlantı ve oturum işlevleri dışarıdan verilir (birim testli).

export type GateState = "open" | "offline" | "auth" | "retrying";

/** Oturum denetiminin sonucu: geçerli, ağ yok (yeniden denenecek) ya da oturum yok. */
export type SessionStatus = "ok" | "network" | "none";

export type SendGate = {
  readonly state: GateState;
  /** Kapı açılınca çözülür (bağlantı + oturum). */
  ready(): Promise<void>;
  /** Sunucu oturumu reddetti (401): oturum bir kez tazelenir; olmazsa kapı "auth"a geçer. */
  recoverAuth(): Promise<void>;
  /** Kuyruk oturumu tazelemeden dondurulur (art arda reddedilen oturum). */
  freezeAuth(): void;
  /** İstek ağ hatasıyla düştü: kapı çevrimdışına geçer. */
  networkFailed(): void;
  /** Geçici hatadan sonra bekleme (`attempt` 1'den başlar); `wake` beklemeyi kısaltır. */
  backoff(attempt: number): Promise<void>;
  /** Bekleyen her şeyi hemen yeniden dener: bekleme biter, donmuş oturum yeniden denetlenir. */
  wake(): void;
  subscribe(listener: () => void): () => void;
  dispose(): void;
};

export type SendGateDeps = {
  isOnline(): boolean;
  subscribeConnectivity(listener: () => void): () => void;
  reportUnreachable(): void;
  /** Mevcut oturum (süresi dolmuşsa tazelenir). */
  checkSession(): Promise<SessionStatus>;
  /** Oturumu zorla tazeler (401 sonrası). */
  refreshSession(): Promise<SessionStatus>;
  setTimer?(run: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
  random?(): number;
};

const MAX_BACKOFF_MS = 60_000;

/** Kapı kapatıldı (çıkış ya da kabuk söküldü): bekleyen iş sonlanır, kaydı cihazda kalır. */
export class GateClosedError extends Error {
  constructor() {
    super("send gate closed");
    this.name = "GateClosedError";
  }
}

export function backoffDelay(attempt: number, random = Math.random): number {
  const base = Math.min(MAX_BACKOFF_MS, 1_000 * 2 ** Math.max(0, attempt - 1));
  // ±20% sarsma: aynı anda düşen sekmeler aynı anda dönmesin.
  return Math.round(base * (0.8 + random() * 0.4));
}

export function createSendGate(deps: SendGateDeps): SendGate {
  const setTimer = deps.setTimer ?? ((run: () => void, ms: number) => setTimeout(run, ms));
  const clearTimer = deps.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const random = deps.random ?? Math.random;
  const listeners = new Set<() => void>();
  /** Kapı durumu değişince (ya da beklenen olay olunca) çözülen bekleyiciler. */
  let waiters: Array<() => void> = [];
  let authFrozen = false;
  let sessionChecked = false;
  let retrying = false;
  let online = deps.isOnline();
  let lastState: GateState | null = null;
  let checking: Promise<SessionStatus> | null = null;
  let disposed = false;

  const state = (): GateState => (!online ? "offline" : authFrozen ? "auth" : retrying ? "retrying" : "open");

  function notify() {
    const next = state();
    const wakeAll = waiters;
    waiters = [];
    wakeAll.forEach((resolve) => resolve());
    if (next !== lastState) {
      lastState = next;
      listeners.forEach((listener) => listener());
    }
  }

  function nextChange() {
    return new Promise<void>((resolve) => waiters.push(resolve));
  }

  const unsubscribe = deps.subscribeConnectivity(() => {
    const next = deps.isOnline();
    if (next === online) return;
    online = next;
    // Bağlantı geri geldi: oturum yeniden denetlenir (çevrimdışıyken süresi dolmuş olabilir), bekleme kısalır.
    if (online) sessionChecked = false;
    notify();
  });

  function freeze() {
    authFrozen = true;
    sessionChecked = false;
    notify();
  }

  function check(run: () => Promise<SessionStatus>) {
    // Eşzamanlı bekleyenler tek denetimi paylaşır.
    checking ??= run().finally(() => {
      checking = null;
    });
    return checking;
  }

  async function ready(): Promise<void> {
    for (;;) {
      if (disposed) throw new GateClosedError();
      online = deps.isOnline();
      if (!online) {
        notify();
        await nextChange();
        continue;
      }
      if (authFrozen) {
        await nextChange();
        continue;
      }
      if (!sessionChecked) {
        const status = await check(deps.checkSession).catch((): SessionStatus => "network");
        if (status === "ok") {
          sessionChecked = true;
          notify();
          return;
        }
        if (status === "network") {
          deps.reportUnreachable();
          online = deps.isOnline();
          // Bağlantı durumu değişmediyse (ör. yalnız Auth uç noktası düştü) kısa bekleyip yeniden denenir.
          if (online) await sleep(2_000);
          continue;
        }
        freeze();
        continue;
      }
      return;
    }
  }

  function sleep(ms: number) {
    return new Promise<void>((resolve) => {
      const handle = setTimer(() => resolve(), ms);
      void nextChange().then(() => {
        clearTimer(handle);
        resolve();
      });
    });
  }

  return {
    get state() {
      return state();
    },
    ready,
    async recoverAuth() {
      const status = await check(deps.refreshSession).catch((): SessionStatus => "network");
      if (status === "ok") {
        sessionChecked = true;
        return;
      }
      if (status === "network") {
        deps.reportUnreachable();
        online = deps.isOnline();
        notify();
        return;
      }
      freeze();
    },
    freezeAuth: freeze,
    networkFailed() {
      deps.reportUnreachable();
      online = deps.isOnline();
      notify();
    },
    async backoff(attempt) {
      retrying = true;
      notify();
      await sleep(backoffDelay(attempt, random));
      retrying = false;
      notify();
    },
    wake() {
      if (authFrozen) {
        // Oturum geri geldiyse (başka sekmede giriş) kapı açılır; gelmediyse donuk kalır.
        void check(deps.checkSession)
          .catch((): SessionStatus => "network")
          .then((status) => {
            if (status !== "ok") return;
            authFrozen = false;
            sessionChecked = true;
            notify();
          });
        return;
      }
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      disposed = true;
      unsubscribe();
      listeners.clear();
      const wakeAll = waiters;
      waiters = [];
      wakeAll.forEach((resolve) => resolve());
    },
  };
}
