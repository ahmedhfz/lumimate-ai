// Hızlı giriş: ana ekran kısayolları (manifest `shortcuts`) ve paylaş menüsü (`share_target` → `/share`) uygulamayı
// adresle açar; adres ekleme panelini söyler (`?add=`). Kabuk (ShellLayout) görev panelini, Beslenme öğün ekleme
// panelini açar. İkisi de parametreleri bir kez okur ve adresten siler: yenileme ve geri tuşu paneli yeniden açmaz.
//
//   ?add=task[&title=…]          görev ekleme paneli (bugün tarihli), başlık doluysa o başlıkla
//   ?add=meal[&method=camera]    Beslenme'de öğün ekleme paneli; method=camera ile kamera açık

/** Adresten okunup silinen parametreler (diğerleri, ör. Beslenme `view`, korunur). */
const QUICK_ADD_PARAMS = ["add", "title", "method"] as const;

/** Adresle gelen görev başlığının en çok uzunluğu (paylaşılan uzun bağlantı da sığar). */
const QUICK_TITLE_MAX = 2000;

export type QuickAdd = { kind: "task"; title: string } | { kind: "meal"; method: "camera" | null };

type SearchParamsLike = { get(name: string): string | null; toString(): string };

export const quickEntryUrls = {
  task: "/dashboard/today?add=task",
  meal: "/dashboard/nutrition?add=meal",
  mealPhoto: "/dashboard/nutrition?add=meal&method=camera",
  share: "/share",
} as const;

function cleanTitle(value: string | null) {
  if (!value) return "";
  return Array.from(value.replace(/[\p{Cc}\s]+/gu, " ").trim()).slice(0, QUICK_TITLE_MAX).join("").trim();
}

/** Adresin istediği ekleme paneli; yoksa null. */
export function readQuickAdd(params: SearchParamsLike): QuickAdd | null {
  const add = params.get("add");
  if (add === "task") return { kind: "task", title: cleanTitle(params.get("title")) };
  if (add === "meal") return { kind: "meal", method: params.get("method") === "camera" ? "camera" : null };
  return null;
}

/** Hızlı giriş parametreleri çıkarılmış sorgu ("?view=week" ya da ""). */
export function withoutQuickAdd(params: SearchParamsLike): string {
  const rest = new URLSearchParams(params.toString());
  for (const name of QUICK_ADD_PARAMS) rest.delete(name);
  const query = rest.toString();
  return query ? `?${query}` : "";
}

/**
 * Hızlı giriş parametrelerini adresten siler: geçmişe kayıt eklenmez, sunucuya istek gitmez (Ayarlar sekmesi ve Beslenme
 * görünümüyle aynı yol). Next, `history.replaceState`'i useSearchParams ile eşler; ama bu eşlemeyi kökteki router mount
 * effect'inde kurar ve ilk açılışta çocukların effect'leri ondan önce çalışır. Erken yazılan adresi Next sonradan eski
 * hâline döndürebilir; bu yüzden yazma bir sonraki görev turuna bırakılır. (router.replace sayfayı sunucudan yeniden
 * çizdirir: adres saniyeler sonra temizleniyor, ilk açılışta çağrı yer yer düşüyordu.)
 */
export function clearQuickAddFromUrl() {
  window.setTimeout(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("add")) return;
    window.history.replaceState(null, "", `${url.pathname}${withoutQuickAdd(url.searchParams)}${url.hash}`);
  }, 0);
}

/** Görev ekleme panelini (başlıkla) açan adres. */
export function taskEntryHref(title = ""): string {
  const params = new URLSearchParams({ add: "task" });
  if (title) params.set("title", title);
  return `/dashboard/today?${params.toString()}`;
}
