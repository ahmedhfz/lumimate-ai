// Parça (chunk) yükleme hatasından kurtulma. Önbellekteki eski bir kabuk yeni yayının sunucusunda olmayan bir parçayı
// isterse (Vercel eski yayının dosyalarını sunmaz) ya da çevrimdışıyken hiç indirilmemiş bir parça gerekirse Turbopack
// `ChunkLoadError` atar. Çevrimiçiyken sayfa bir kez tazelenir: ağ önce gelen yeni kabuk doğru parçalara işaret eder.
// Döngü olmasın diye 30 sn içinde ikinci kez tazelenmez; çevrimdışıyken tazelenmez (aynı kabuk yine açılırdı).

const RELOAD_KEY = "lumimate:chunk-reload";
const RELOAD_WINDOW_MS = 30_000;

export function isChunkLoadError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  if (name === "ChunkLoadError") return true;
  return (
    typeof message === "string" &&
    /Failed to load chunk|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|Importing a module script failed/iu.test(message)
  );
}

/** Sayfayı bir kez tazeler; tazelediyse true. */
export function reloadForChunkError(): boolean {
  if (typeof window === "undefined" || navigator.onLine === false) return false;
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_KEY));
    if (Number.isFinite(last) && Date.now() - last < RELOAD_WINDOW_MS) return false;
    window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}
