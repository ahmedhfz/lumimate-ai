import { SHARE_ID_PATTERN, taskEntryHref, type ShareProblem } from "../quick-entry";
import { sharedTaskTitle, type SharedFields } from "../share-target";

// Paylaş menüsü (manifest `share_target`, POST multipart): metin/bağlantı görev ekleme paneline, fotoğraf Beslenme'de
// öğün analizine gider. Saf kurallar; worker (lib/sw/worker-core.ts) ve sunucu yedeği (app/share/route.ts) kullanır.
//
// Fotoğraf sunucuya gönderilmez: worker isteği yakalar, dosyayı cihazdaki paylaşım önbelleğine yazar ve sayfayı
// `?add=meal&method=shared&share=<kimlik>` ile açar; sayfa dosyayı oradan alıp mevcut fotoğraf analizine verir.

/** Manifest `params.files[].name`. */
export const SHARE_FILE_FIELD = "media";

/** Fotoğraf hazırlama sınırıyla aynı (components/nutrition/label-image.ts). */
export const SHARE_MAX_BYTES = 30 * 1024 * 1024;

/** Paylaşılan fotoğraf en çok bu kadar bekler (giriş ekranı arada kalsa da yeter). */
export const SHARE_TTL_MS = 24 * 60 * 60 * 1000;

export { SHARE_ID_PATTERN };
export type { ShareProblem };

type BlobLike = { size: number; type: string; name?: string };
type FormValue = string | BlobLike;
export type ShareFormLike = { get(name: string): FormValue | null; getAll(name: string): FormValue[] };

export type ParsedShare<TFile extends BlobLike = BlobLike> = {
  fields: SharedFields;
  /** Analize gidecek ilk görsel (yoksa null). */
  image: TFile | null;
  /** Görsel dışındaki ya da fazladan gelen dosya sayısı (yalnız ilk görsel kullanılır). */
  ignoredFiles: number;
  /** Dosya geldi ama kullanılamadı. */
  problem: Extract<ShareProblem, "too-large" | "unsupported"> | null;
};

function isBlob(value: unknown): value is BlobLike {
  return typeof value === "object" && value !== null && typeof (value as BlobLike).size === "number" && typeof (value as BlobLike).type === "string";
}

function text(value: FormValue | null): string | null {
  return typeof value === "string" ? value : null;
}

export function parseShareForm<TFile extends BlobLike = BlobLike>(form: ShareFormLike): ParsedShare<TFile> {
  const fields: SharedFields = { title: text(form.get("title")), text: text(form.get("text")), url: text(form.get("url")) };
  const files = form.getAll(SHARE_FILE_FIELD).filter(isBlob).filter((file) => file.size > 0);
  const images = files.filter((file) => file.type.toLowerCase().startsWith("image/"));
  const usable = images.find((file) => file.size <= SHARE_MAX_BYTES) ?? null;
  let problem: ParsedShare["problem"] = null;
  if (!usable && files.length > 0) problem = images.length > 0 ? "too-large" : "unsupported";
  return {
    fields,
    image: usable as TFile | null,
    ignoredFiles: usable ? files.length - 1 : files.length,
    problem,
  };
}

/** Paylaşılan fotoğrafla öğün ekleme. */
export function sharedPhotoHref(id: string): string {
  return `/dashboard/nutrition?${new URLSearchParams({ add: "meal", method: "shared", share: id }).toString()}`;
}

/** Fotoğraf alınamadıysa: Beslenme açılır ve ne olduğu söylenir. */
export function shareProblemHref(problem: ShareProblem): string {
  return `/dashboard/nutrition?${new URLSearchParams({ add: "meal", method: "shared", share_error: problem }).toString()}`;
}

/** Fotoğrafsız paylaşım: eskisi gibi görev ekleme paneli (başlık metinden/bağlantıdan). */
export function sharedTextHref(fields: SharedFields): string {
  return taskEntryHref(sharedTaskTitle(fields));
}

/** Paylaşım önbelleğindeki kaydın yolu. */
export function shareEntryPath(id: string): string {
  return `/__lumimate/share/${id}`;
}

/** Kayıttaki dosya adı (başlıkta taşınır; görünmez karakter ve uzunluk sınırlı). */
export function safeFileName(name: string | undefined): string {
  const cleaned = (name ?? "").replace(/[\p{Cc}\p{Cf}/\\]+/gu, "").trim().slice(0, 120);
  return cleaned || "paylasilan-fotograf";
}
