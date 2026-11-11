// Bağlantı durumu (tek kaynak). `navigator.onLine` tek başına yanıltabilir: kaptif portalda ya da çalışmayan Wi-Fi'da
// true kalır. Bu yüzden durum iki yoldan çevrimdışına geçer: tarayıcının `offline` olayı ya da Supabase isteğinin ağ
// hatasıyla düşmesi (lib/supabase/client.ts her isteği bildirir). Geri dönüş: `online` olayı, herhangi bir başarılı
// istek ya da arka plandaki küçük yoklama (Supabase Auth sağlık uç noktası; herhangi bir HTTP cevabı "ulaşılıyor"dur).
// Yoklama yalnız tarayıcı çevrimiçi sanırken ve uygulama çevrimdışı durumdayken çalışır; aralıklar artarak 30 sn'ye çıkar.

type Listener = () => void;

const PROBE_DELAYS_MS = [2_000, 4_000, 8_000, 15_000, 30_000];

let online = true;
let started = false;
let probeTimer: ReturnType<typeof setTimeout> | undefined;
let probeAttempt = 0;
const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((listener) => listener());
}

function stopProbe() {
  if (probeTimer !== undefined) clearTimeout(probeTimer);
  probeTimer = undefined;
  probeAttempt = 0;
}

async function probe() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return;
  try {
    await fetch(`${url}/auth/v1/health`, { headers: { apikey: key }, cache: "no-store" });
    setOnline(true);
  } catch {
    // Hâlâ ulaşılamıyor: sonraki yoklama.
  }
}

function scheduleProbe() {
  if (probeTimer !== undefined || online) return;
  const delay = PROBE_DELAYS_MS[Math.min(probeAttempt, PROBE_DELAYS_MS.length - 1)];
  probeTimer = setTimeout(() => {
    probeTimer = undefined;
    probeAttempt += 1;
    void probe().then(() => {
      if (!online) scheduleProbe();
    });
  }, delay);
}

function setOnline(next: boolean) {
  if (next === online) return;
  online = next;
  if (online) stopProbe();
  else scheduleProbe();
  emit();
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  online = navigator.onLine !== false;
  window.addEventListener("online", () => setOnline(true));
  window.addEventListener("offline", () => setOnline(false));
  // Sekmeye dönünce bekleyen yoklama hemen yapılır.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || online) return;
    stopProbe();
    void probe().then(() => {
      if (!online) scheduleProbe();
    });
  });
  if (!online) scheduleProbe();
}

/** Bir istek sunucuya ulaşamadı (fetch ağ hatasıyla düştü). */
export function reportUnreachable() {
  start();
  setOnline(false);
}

/** Bir istek sunucudan cevap aldı (HTTP durumu ne olursa olsun). */
export function reportReachable() {
  start();
  setOnline(true);
}

export function isOnline(): boolean {
  start();
  return online;
}

export function subscribeConnectivity(listener: Listener): () => void {
  start();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Çevrimdışından çevrimiçine geçişte çağrılır: veri kancaları ekrandaki bayat veriyi tazeler. */
export function onReconnect(listener: () => void): () => void {
  let wasOnline = isOnline();
  return subscribeConnectivity(() => {
    if (online && !wasOnline) listener();
    wasOnline = online;
  });
}

/** Çevrimiçi olunca çözülür (zaten çevrimiçiyse hemen). */
export function waitForOnline(): Promise<void> {
  if (isOnline()) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = subscribeConnectivity(() => {
      if (!online) return;
      unsubscribe();
      resolve();
    });
  });
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && (error.name === "AbortError" || error.name === "TimeoutError");
}

/**
 * Supabase istemcisinin fetch'i: sonucu bağlantı durumuna bildirir. İptal edilen istek (sayfa kapanırken) sayılmaz.
 */
export const trackedFetch: typeof fetch = (input, init) =>
  fetch(input, init).then(
    (response) => {
      reportReachable();
      return response;
    },
    (error: unknown) => {
      if (!isAbortError(error)) reportUnreachable();
      throw error;
    },
  );
