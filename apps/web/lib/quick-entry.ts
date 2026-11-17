// Hızlı giriş: ana ekran kısayolları (manifest `shortcuts`) ve paylaş menüsü (`share_target` → `/share`) uygulamayı
// adresle açar; adres ekleme panelini söyler (`?add=`). Kabuk (ShellLayout) görev panelini, Beslenme öğün ekleme
// panelini açar. İkisi de parametreleri bir kez okur ve adresten siler: yenileme ve geri tuşu paneli yeniden açmaz.
//
//   ?add=task[&title=…]          görev ekleme paneli (bugün tarihli), başlık doluysa o başlıkla
//   ?add=meal[&method=camera]    Beslenme'de öğün ekleme paneli; method=camera ile kamera açık
//   ?add=meal&meal=<öğün>        öğün hatırlatması: panel o öğünle açılır (breakfast | lunch | dinner | snack)
//   ?add=meal&method=shared&share=<kimlik>          paylaş menüsünden gelen fotoğraf (worker cihaza yazdı) analize gider
//   ?add=meal&method=shared&share_error=<neden>     fotoğraf alınamadı; Beslenme nedenini söyler (lib/sw/share.ts)

/** Adresten okunup silinen parametreler (diğerleri, ör. Beslenme `view`, korunur). */
const QUICK_ADD_PARAMS = ["add", "title", "method", "meal", "share", "share_error"] as const;

/** Adresle seçilebilen öğünler (meal_entries.meal ile aynı). */
const QUICK_MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
export type QuickMeal = (typeof QUICK_MEALS)[number];

/** Adresle gelen görev başlığının en çok uzunluğu (paylaşılan uzun bağlantı da sığar). */
const QUICK_TITLE_MAX = 2000;

/** Paylaşılan fotoğrafın neden alınamadığı: çok büyük, görsel değil, kaydedilemedi, worker yoktu (sunucuya düştü). */
export const SHARE_PROBLEMS = ["too-large", "unsupported", "failed", "retry"] as const;
export type ShareProblem = (typeof SHARE_PROBLEMS)[number];

/** Paylaşılan fotoğrafın cihazdaki kaydının kimliği. */
export const SHARE_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/u;

export type SharedPhoto = { id: string } | { problem: ShareProblem };

export type QuickAdd =
  | { kind: "task"; title: string }
  | { kind: "meal"; method: "camera" | null; meal?: QuickMeal }
  | { kind: "meal"; method: "shared"; shared: SharedPhoto };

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
  if (add !== "meal") return null;
  const method = params.get("method");
  if (method === "shared") return { kind: "meal", method: "shared", shared: readSharedPhoto(params) };
  const meal = params.get("meal");
  return {
    kind: "meal",
    method: method === "camera" ? "camera" : null,
    ...((QUICK_MEALS as readonly string[]).includes(meal ?? "") ? { meal: meal as QuickMeal } : {}),
  };
}

function readSharedPhoto(params: SearchParamsLike): SharedPhoto {
  const id = params.get("share");
  if (id && SHARE_ID_PATTERN.test(id)) return { id };
  const problem = params.get("share_error");
  return { problem: (SHARE_PROBLEMS as readonly string[]).includes(problem ?? "") ? (problem as ShareProblem) : "failed" };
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

// "Günü kapat" paneli (Bugün): akşam bildirimi (ayrı iş) bu adresi açar. Bugün ekranı listeyi okuyunca paneli saatten
// bağımsız bir kez açar ve parametreyi aynı yolla (bir sonraki görev turunda replaceState) siler.
//
//   /dashboard/today?close=day
export const closeDayHref = "/dashboard/today?close=day";

/** Adres "Günü kapat" panelini istiyor mu. */
export function readCloseDay(params: SearchParamsLike): boolean {
  return params.get("close") === "day";
}

/** `close` parametresini adresten siler (diğer parametreler kalır; geçmişe kayıt eklenmez). */
export function clearCloseDayFromUrl() {
  window.setTimeout(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("close")) return;
    url.searchParams.delete("close");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, 0);
}
