// Asistan eylem kartlarının saf modeli (React yok). Sunucunun kartı (`ActionView`), istemci saati ve kartta süren istek
// → kartın görünen durumu, metinleri ve düğmeleri. Ayrıca: akıştan/geçmişten gelen kartların ayrıştırılması ve id ile
// tekilleştirilmesi, POST /api/ai/actions/{id} cevabının yorumlanması ve değişen veriye göre gönderilecek pencere olayları.
// Sözleşme: lib/ai/tools/action-view.ts (kart), lib/ai/chat-sse.ts (akış). Testler: tests/unit/assistant-action-model.test.mjs.

import {
  actionErrorMessage,
  actionViewStatusLabel,
  getActionControls,
  isActionStatus,
  type ActionDiffRow,
  type ActionStatus,
  type ActionView,
  type ToolDomain,
} from "@/lib/ai/tools/action-view";
import { buildClientLinkUrl, parseClientLink } from "@/lib/ai/tools/client-link";
import { CALENDAR_CHANGED_EVENT, MEMORY_CHANGED_EVENT, NUTRITION_CHANGED_EVENT, PROFILE_CHANGED_EVENT } from "@/lib/events";
import { CALENDAR_EVENTS_CACHE_PREFIX } from "@/lib/features/calendar/calendar-events-model";
import { ONLINE_REQUIRED } from "@/lib/offline/messages";
import type { ChatMessage } from "./types";

/** Kart düğmelerinin uç noktaya gönderdiği işlem. */
export type ActionOp = "approve" | "reject" | "undo";

const DOMAINS: readonly ToolDomain[] = ["tasks", "nutrition", "calendar", "memory"];

/** Bellek kartındaki "Yönet": Ayarlar › AI sekmesi ve bellek paneli. */
export const MEMORY_MANAGE_HREF = "/dashboard/settings?tab=ai-memory&open=memory";

// ---------------------------------------------------------------------------------------------------------------
// Ayrıştırma ve birleştirme

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function textList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(cleanText).filter(Boolean) : [];
}

function diffRows(value: unknown): ActionDiffRow[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rows = value.flatMap((row): ActionDiffRow[] => {
    if (!isRecord(row)) return [];
    const label = cleanText(row.label);
    const before = cleanText(row.before) || null;
    const after = cleanText(row.after) || null;
    return label && (before !== null || after !== null) ? [{ label, before, after }] : [];
  });
  return rows.length ? rows : undefined;
}

/**
 * Sunucudan gelen tek kart (akış olayı, `done.actions`, geçmiş, uç nokta cevabı). Zorunlu alanı (id, başlık, durum)
 * eksikse null; bilinmeyen alanlar atılır. Eksik ekran (`domain`) görev sayılır: yenileme zararsızdır, kart gizlenmez.
 */
export function parseActionView(raw: unknown): ActionView | null {
  if (!isRecord(raw)) return null;
  const id = cleanText(raw.id);
  const title = cleanText(raw.title);
  if (!id || !title || !isActionStatus(raw.status)) return null;

  const diff = diffRows(raw.diff);
  const undoExpiresAt = cleanText(raw.undoExpiresAt);
  const expiresAt = cleanText(raw.expiresAt);
  const errorCode = cleanText(raw.errorCode);
  // Bağlantı kartının verisi (WhatsApp alıcısı ve metni) aynen korunur: metin kırpılmaz, satır sonları kalır.
  const clientLink = parseClientLink(raw.clientLink);

  return {
    id,
    tool: cleanText(raw.tool),
    domain: (cleanText(raw.domain) || "tasks") as ToolDomain,
    risk: raw.risk === "approval" ? "approval" : "direct",
    status: raw.status,
    title,
    lines: textList(raw.lines),
    ...(diff ? { diff } : {}),
    warnings: textList(raw.warnings),
    undoable: raw.undoable === true,
    ...(undoExpiresAt ? { undoExpiresAt } : {}),
    ...(expiresAt ? { expiresAt } : {}),
    ...(errorCode ? { errorCode } : {}),
    ...(raw.resultSummary === true ? { resultSummary: true as const } : {}),
    ...(clientLink ? { clientLink } : {}),
  };
}

/**
 * Kartları id ile tekilleştirerek birleştirir: var olan kart yerinde güncellenir (son gelen kazanır), yeni kart sona
 * eklenir. Aynı kart akışta birden çok kez gelebilir (çalışıyor → yapıldı); `done.actions` son durumları taşır.
 */
export function upsertActions(current: readonly ActionView[] | undefined, incoming: readonly ActionView[]): ActionView[] {
  const next = current ? [...current] : [];
  for (const view of incoming) {
    const index = next.findIndex((item) => item.id === view.id);
    if (index === -1) next.push(view);
    else next[index] = view;
  }
  return next;
}

/** Sunucunun kart dizisi: geçersizler atlanır, id ile tekilleşir (son gelen kazanır); boşsa undefined. */
export function parseActionViews(raw: unknown): ActionView[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const views = upsertActions(
    undefined,
    raw.map(parseActionView).filter((view): view is ActionView => view !== null),
  );
  return views.length ? views : undefined;
}

/** `changed` alanı: yalnız bilinen ekranlar, tekrarsız, sabit sırada. */
export function parseChangedDomains(raw: unknown): ToolDomain[] {
  if (!Array.isArray(raw)) return [];
  return DOMAINS.filter((domain) => raw.includes(domain));
}

/**
 * Sohbetteki bir cevabın kartlarını günceller (id ile tekilleşir, son gelen kazanır). Akışta kart metinden önce
 * gelebilir: cevap balonu henüz yoksa `create` ile boş metinli akan cevap olarak açılır (metin gelince dolar).
 */
export function withMessageActions(
  items: ChatMessage[],
  messageId: string,
  views: readonly ActionView[],
  { create = false }: { create?: boolean } = {},
): ChatMessage[] {
  if (items.some((message) => message.id === messageId)) {
    return items.map((message) =>
      message.id === messageId ? { ...message, actions: upsertActions(message.actions, views) } : message,
    );
  }
  if (!create || !views.length) return items;
  return [...items, { id: messageId, role: "assistant", content: "", streaming: true, actions: upsertActions(undefined, views) }];
}

/** Uç noktadan gelen güncel kartı, onu taşıyan cevaba yazar (kart sohbette yoksa liste aynen döner). */
export function withUpdatedAction(items: ChatMessage[], view: ActionView): ChatMessage[] {
  if (!items.some((message) => message.actions?.some((item) => item.id === view.id))) return items;
  return items.map((message) =>
    message.actions?.some((item) => item.id === view.id)
      ? { ...message, actions: upsertActions(message.actions, [view]) }
      : message,
  );
}

/** Araç durum metni ("Görevlere bakıyor…"); boşsa null. Taşmasın diye kısaltılır. */
export function parseToolLabel(raw: unknown): string | null {
  const label = cleanText(raw);
  return label ? label.slice(0, 80) : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Değişen veri → pencere olayları

/** Veriyi değiştirmiş (uygulanmış) kartların ekranları. Taslak kartı (WhatsApp) veri değiştirmez. */
export function appliedDomains(actions: readonly ActionView[] | undefined): ToolDomain[] {
  return DOMAINS.filter((domain) =>
    actions?.some((view) => view.domain === domain && view.status === "applied" && !view.clientLink),
  );
}

export function mergeDomains(...groups: readonly (readonly ToolDomain[])[]): ToolDomain[] {
  return DOMAINS.filter((domain) => groups.some((group) => group.includes(domain)));
}

/**
 * Değişen ekran → gönderilecek olay. Görevler mevcut profil olayıyla yenilenir (use-dashboard-data görev listesini
 * yeniden okur); beslenme ekranı kendi olayını dinler; takvim etkinlikleri (Plan ve Bugün) takvim olayıyla Google'dan
 * yeniden okunur.
 */
export function eventsForDomains(domains: readonly ToolDomain[]): string[] {
  const events: string[] = [];
  if (domains.includes("tasks")) events.push(PROFILE_CHANGED_EVENT);
  if (domains.includes("nutrition")) events.push(NUTRITION_CHANGED_EVENT);
  if (domains.includes("calendar")) events.push(CALENDAR_CHANGED_EVENT);
  if (domains.includes("memory")) events.push(MEMORY_CHANGED_EVENT);
  return events;
}

/**
 * Değişen ekran → silinecek okuma önbelleği önekleri (lib/offline/read-cache.ts). Asistan ekranı açıkken beslenme
 * ekranları kapalıdır: önbellekte asistandan önceki gün kalır ve ekran açılınca ağ cevabından önce o gösterilirdi.
 * Takvim etkinliklerinin önbelleği de aynı nedenle silinir (açık olmayan Plan'ın başka bir ayı asistandan önceki hâli
 * göstermesin). Görevlerin önbelleği silinmez: kabuktaki veri katmanı profil olayıyla listeyi yeniden okuyup önbelleği
 * yazar.
 */
export function cachePrefixesForDomains(domains: readonly ToolDomain[]): string[] {
  const prefixes: string[] = [];
  if (domains.includes("nutrition")) prefixes.push("nutrition:");
  if (domains.includes("calendar")) prefixes.push(CALENDAR_EVENTS_CACHE_PREFIX);
  return prefixes;
}

// ---------------------------------------------------------------------------------------------------------------
// Kart modeli

/** `link`: bağlantı kartı (WhatsApp taslağı) hazır; metin, alıcı ve "WhatsApp'ta aç" gösterilir. */
export type ActionCardKind = "done" | "pending" | "working" | "failed" | "quiet" | "link";
export type ActionGlyph = "check" | "clock" | "spinner" | "alert" | "close" | "undo" | "draft";

/**
 * Bağlantı kartının içeriği. `href` tarayıcıda, kart modeli kurulurken üretilir (sunucu URL kurmaz). `text` gönderilecek
 * metnin tamamıdır; kart kırpmadan gösterir.
 */
export type ActionLinkModel = {
  kind: "whatsapp";
  href: string;
  text: string;
  /** Numara verildi mi (yoksa WhatsApp kişi seçicisi açılır). */
  hasRecipient: boolean;
};
export type ActionTone = "ok" | "pri" | "rose" | "muted";

/** Başlığın önündeki marka logosu (`components/icons/brand.tsx` adlarıyla aynı). */
export type ActionBrand = "google-calendar" | "whatsapp";

/**
 * Eylem dış bir hizmete gidiyorsa onun logosu: Google Takvim eylemleri ve WhatsApp taslağı. Uygulama içi eylemlerde
 * (görev, beslenme) null. Logo durumu söylemez; durum soldaki dairededir.
 */
export function actionBrand(view: Pick<ActionView, "domain" | "clientLink"> & { tool?: string }): ActionBrand | null {
  if (view.clientLink?.kind === "whatsapp") return "whatsapp";
  // Google Görevler araçları takvimin alanını paylaşır ama Google Takvim'i anmaz: logo yalnız o hizmeti anan yerde.
  if (view.tool?.startsWith("google_tasks_")) return null;
  if (view.domain === "calendar") return "google-calendar";
  return null;
}

export type ActionButtonModel = {
  op: ActionOp;
  label: string;
  /** Erişilebilir ad: görünen etiket ve kartın başlığı ("Geri al: Görev ekle: Raporu bitir"). */
  name: string;
  /** Bu düğmenin isteği sürüyor (spinner, aria-busy). */
  busy: boolean;
  /** Kartta başka bir istek sürüyor ya da internet yok: basılamaz (odak kaybolmasın diye aria-disabled). */
  disabled: boolean;
};

export type ActionCardModel = {
  kind: ActionCardKind;
  /** İstemci saatiyle durum (süresi geçen onay kartı `expired`). */
  status: ActionStatus;
  statusLabel: string;
  glyph: ActionGlyph;
  tone: ActionTone;
  /** Başlığın önündeki marka logosu (her durumda aynı); uygulama içi eylemde null. */
  brand: ActionBrand | null;
  title: string;
  /** Ayrıntı satırları (yapıldı ve onay bekliyor kartlarında). */
  lines: string[];
  /**
   * Satırlar ayrı ayrı mı gösterilir: onay bekleyen kart ve uygulanan sonucun özeti (ör. öğünün kalemleri) liste;
   * yapıldı kartının önizleme satırları tek satırda "·" ile birleşir.
   */
  linesAsList: boolean;
  /** "Önce → sonra" satırları yalnız onay bekleyen kartta. */
  diff: ActionDiffRow[];
  /** Uyarılar onay bekleyen kartta ve uygulanan sonucun özetinde (ör. toplu taşımada atlanan görevler). */
  warnings: string[];
  /** Kısa neden ("Yapılamadı · Kayıt bulunamadı."); yoksa null. */
  reason: string | null;
  buttons: ActionButtonModel[];
  /** Düğmeler internet olmadığı için kapalı: kart "İnternet gerekli" notunu gösterir (uygulamanın diğer yazmaları gibi). */
  offline: boolean;
  /** Ekran okuyucu için durum özeti (kartın aria-describedby'ı). */
  description: string;
  /** Yalnız `link` kartında: açılacak bağlantı ve metin. */
  link: ActionLinkModel | null;
  /** Yalnız bellek kartında ("Bellek güncellendi"): değişen satırlar ve "Yönet" bağlantısı. */
  memory: ActionMemoryModel | null;
};

export type ActionMemoryChange = { kind: "add" | "delete" | "replace"; section: string; before: string | null; after: string | null };

export type ActionMemoryModel = { changes: ActionMemoryChange[]; manageHref: string };

/** Kartın önce → sonra satırlarından bellek değişiklikleri: yalnız sonra = eklendi, yalnız önce = silindi. */
export function memoryChanges(view: Pick<ActionView, "diff">): ActionMemoryChange[] {
  return (view.diff ?? []).map((row) => ({
    kind: row.before === null ? "add" : row.after === null ? "delete" : "replace",
    section: row.label,
    before: row.before,
    after: row.after,
  }));
}

const BUTTON_LABELS: Record<ActionOp, string> = { approve: "Onayla", reject: "Vazgeç", undo: "Geri al" };

const KIND: Record<ActionStatus, ActionCardKind> = {
  pending: "pending",
  running: "working",
  undoing: "working",
  applied: "done",
  undo_failed: "done",
  failed: "failed",
  rejected: "quiet",
  expired: "quiet",
  undone: "quiet",
};

const GLYPH: Record<ActionStatus, { glyph: ActionGlyph; tone: ActionTone }> = {
  pending: { glyph: "clock", tone: "pri" },
  running: { glyph: "spinner", tone: "pri" },
  undoing: { glyph: "spinner", tone: "pri" },
  applied: { glyph: "check", tone: "ok" },
  // Geri alma başarısız: değişiklik yerinde duruyor (yapıldı); neden ayrıca gül tonunda yazılır.
  undo_failed: { glyph: "check", tone: "ok" },
  failed: { glyph: "alert", tone: "rose" },
  rejected: { glyph: "close", tone: "muted" },
  expired: { glyph: "clock", tone: "muted" },
  undone: { glyph: "undo", tone: "muted" },
};

/** Bağlantı kartının durum satırı ve ekran okuyucu açıklaması: taslak hazır ama gönderilmedi. */
const LINK_STATUS_LINE = "Taslak hazır · gönderilmedi";
const LINK_DESCRIPTION = "Taslak hazır, henüz gönderilmedi. WhatsApp'ta açıp kendin gönderirsin";

function timeOf(iso: string | undefined) {
  const time = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(time) ? time : null;
}

/** Kartın istemci saatiyle durumu: süresi geçen onay kartı `expired` (sunucuda satır tembel olarak `pending` kalır). */
export function displayActionStatus(view: ActionView, now: Date): ActionStatus {
  const expiresAt = timeOf(view.expiresAt);
  return view.status === "pending" && expiresAt !== null && expiresAt <= now.getTime() ? "expired" : view.status;
}

/**
 * Kartın görünüşü. `op`: kartta süren istek (Onayla / Vazgeç / Geri al); `note`: son isteğin başarısızlık notu (durum
 * değişmediyse kartta gösterilir); `offline`: internet yok ya da oturum yenilenmeli (`useCanWriteOnline` false): düğmeler
 * kapalı görünür, süren istek varsa onun düğmesi yerinde kalır.
 */
export function actionCardModel(
  view: ActionView,
  { now, op = null, note = null, offline = false }: { now: Date; op?: ActionOp | null; note?: string | null; offline?: boolean },
): ActionCardModel {
  const status = displayActionStatus(view, now);

  // Taslak hazır (WhatsApp): sunucuda bir şey yapılmadı, gönderen kullanıcıdır. Onay/geri al yok; bağlantı bizim
  // sunucumuza gitmediği için çevrimdışıyken de kapanmaz (WhatsApp mesajı kendi kuyruğunda bekletir).
  if (view.clientLink && status === "applied") {
    return {
      kind: "link",
      status,
      statusLabel: LINK_STATUS_LINE,
      glyph: "draft",
      tone: "pri",
      brand: actionBrand(view),
      title: view.title,
      lines: view.lines,
      linesAsList: true,
      diff: [],
      warnings: view.warnings,
      reason: null,
      buttons: [],
      offline: false,
      description: LINK_DESCRIPTION,
      link: {
        kind: view.clientLink.kind,
        href: buildClientLinkUrl(view.clientLink),
        text: view.clientLink.text,
        hasRecipient: view.clientLink.phone !== null,
      },
      memory: null,
    };
  }

  const controls = getActionControls(view, now);
  const kind = KIND[status];

  const button = (buttonOp: ActionOp): ActionButtonModel => ({
    op: buttonOp,
    label: BUTTON_LABELS[buttonOp],
    name: `${BUTTON_LABELS[buttonOp]}: ${view.title}`,
    busy: op === buttonOp,
    disabled: op !== null ? op !== buttonOp : offline,
  });

  // Süren isteğin düğmeleri, durum bu arada değişse de (ör. onay süresi doldu) cevap gelene kadar yerinde kalır.
  const buttons: ActionButtonModel[] = [];
  if (controls.canApprove || op === "approve" || op === "reject") buttons.push(button("approve"), button("reject"));
  else if (controls.canUndo || op === "undo") buttons.push(button("undo"));

  // Taslak kartının diğer durumları (hazırlanıyor, hazırlanamadı) da "Yapıldı/Yapılamadı" demez.
  const statusLabel = actionViewStatusLabel(view, status);
  const statusReason =
    status === "failed" || status === "undo_failed" ? `${statusLabel} · ${actionErrorMessage(view.errorCode)}` : null;
  const reason = statusReason ?? (kind === "quiet" || kind === "working" ? null : note);
  const offlineBlocked = offline && op === null && buttons.length > 0;
  const description = [statusReason ? null : statusLabel, reason, offlineBlocked ? ONLINE_REQUIRED : null]
    .filter(Boolean)
    .join(". ");

  // Uygulanan sonucun özeti (sunucu `resultSummary`): satırları liste, uyarıları yapıldı kartında da görünür.
  const summary = kind === "done" && view.resultSummary === true;

  return {
    kind,
    status,
    statusLabel,
    ...GLYPH[status],
    brand: actionBrand(view),
    title: view.title,
    lines: kind === "done" || kind === "pending" ? view.lines : [],
    linesAsList: kind === "pending" || summary,
    diff: kind === "pending" ? (view.diff ?? []) : [],
    warnings: kind === "pending" || summary ? view.warnings : [],
    reason,
    buttons,
    offline: offlineBlocked,
    description,
    link: null,
    // Bellek kartı uygulanmışken değişen satırları ve "Yönet"i gösterir (geri alınınca sessiz tek satır).
    memory: view.domain === "memory" && kind === "done" ? { changes: memoryChanges(view), manageHref: MEMORY_MANAGE_HREF } : null,
  };
}

/**
 * Kartın görünüşünün kendiliğinden değişeceği sonraki an (onay süresi ya da geri alma penceresi biter); yoksa null.
 * Kart bu anda yeniden çizilir (düğme kaybolur, "Süresi doldu").
 */
export function nextActionChangeAt(view: ActionView, now: Date): number | null {
  const times: number[] = [];
  const future = (iso: string | undefined) => {
    const time = timeOf(iso);
    if (time !== null && time > now.getTime()) times.push(time);
  };
  if (view.status === "pending") future(view.expiresAt);
  if (view.undoable && (view.status === "applied" || view.status === "undo_failed")) future(view.undoExpiresAt);
  return times.length ? Math.min(...times) : null;
}

export type ActionRun = { risk: ActionView["risk"]; actions: ActionView[] };

/**
 * Kartları yüzeylere böler: art arda gelen doğrudan eylemler tek kartta ince çizgili satırlardır; her onaylı eylem ve
 * her taslak (bağlantı) kartı kendi kartındadır (onaylanınca ya da reddedilince de yeri ve yüzeyi değişmez).
 */
export function groupActionRuns(actions: readonly ActionView[]): ActionRun[] {
  const runs: ActionRun[] = [];
  for (const view of actions) {
    const last = runs.at(-1);
    const joinable = (item: ActionView) => item.risk === "direct" && !item.clientLink;
    if (joinable(view) && last && joinable(last.actions[0])) last.actions.push(view);
    else runs.push({ risk: view.risk, actions: [view] });
  }
  return runs;
}

/**
 * Lumi'nin cevabıyla birlikte duyurulan kart özeti: "2 işlem yapıldı, 1 taslak hazır, 1 işlem onayını bekliyor". Kart
 * yoksa boş. Taslak "yapıldı" sayılmaz (gönderen kullanıcıdır).
 */
export function actionsSummary(actions: readonly ActionView[] | undefined, now: Date): string {
  if (!actions?.length) return "";
  const count = { applied: 0, drafts: 0, pending: 0, failed: 0 };
  for (const view of actions) {
    const status = displayActionStatus(view, now);
    if (status === "applied" && view.clientLink) count.drafts += 1;
    else if (status === "applied" || status === "pending" || status === "failed") count[status] += 1;
  }
  return [
    count.applied ? `${count.applied} işlem yapıldı` : "",
    count.drafts ? `${count.drafts} taslak hazır` : "",
    count.pending ? `${count.pending} işlem onayını bekliyor` : "",
    count.failed ? `${count.failed} işlem yapılamadı` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** Cevabın ekran okuyucu duyurusu; kart varsa özeti eklenir ("Lumi: Ekledim. 2 işlem yapıldı."). */
export function replyAnnouncement(reply: string, actions: readonly ActionView[] | undefined, now: Date): string {
  const base = `Lumi: ${reply.trim()}`;
  const summary = actionsSummary(actions, now);
  if (!summary) return base;
  return `${base}${/[.!?…]$/u.test(base) ? " " : ". "}${summary}.`;
}

/** Araç durum metinleri arka arkaya gelebilir (bir turda 8 araca kadar): ekran okuyucuya en çok bu aralıkla, değişince söylenir. */
export const TOOL_ANNOUNCE_GAP_MS = 2_500;

export function shouldAnnounceTool(previous: { label: string; at: number } | null, label: string, at: number): boolean {
  if (!label) return false;
  return !previous || (label !== previous.label && at - previous.at >= TOOL_ANNOUNCE_GAP_MS);
}

// ---------------------------------------------------------------------------------------------------------------
// POST /api/ai/actions/{id} cevabı

export type ActionOpOutcome =
  | { ok: true; action: ActionView | null; domains: ToolDomain[] }
  | {
      ok: false;
      action: ActionView | null;
      /** Başarısız işlem de veriyi değiştirmiş olabilir (ör. zaman aşımı): sunucunun `changed`'ı yine yenilenir. */
      domains: ToolDomain[];
      /** Kartta gösterilen kısa not ("Geri alınamadı · Geri alma süresi doldu."). */
      note: string;
      /** Tek toast'ın metni. */
      toastText: string;
      /** Aynı işlemi yeniden denemek işe yarayabilir (bağlantı/sunucu hatası): toast'ta "Tekrar dene". */
      retryable: boolean;
    };

const OP_FAILURE: Record<ActionOp, string> = { approve: "Onaylanamadı", reject: "Vazgeçilemedi", undo: "Geri alınamadı" };
const SESSION_EXPIRED_MESSAGE = "Oturumun sona ermiş. Sayfayı yenileyip yeniden giriş yap.";

/** Başarılı işlemin yenileyeceği ekranlar: sunucunun `changed`'ı; yoksa sonuca göre (uygulandı / geri alındı → kartın ekranı). */
export function domainsAfterOp(op: ActionOp, action: ActionView | null, changed: unknown): ToolDomain[] {
  if (Array.isArray(changed)) return parseChangedDomains(changed);
  if (!action) return [];
  const changedData = (op === "approve" && action.status === "applied") || (op === "undo" && action.status === "undone");
  return changedData ? parseChangedDomains([action.domain]) : [];
}

/** Dönen kart aynı işleme hâlâ açık mı (değilse yeniden denemek anlamsız). */
function stillAllows(op: ActionOp, action: ActionView | null) {
  if (!action) return true;
  if (op === "undo") return action.undoable && (action.status === "applied" || action.status === "undo_failed");
  return action.status === "pending";
}

/**
 * Uç nokta cevabını yorumlar. `httpStatus` null: istek sunucuya ulaşmadı. Sözleşme: 200 başarı (çift tıklama da 200 ve
 * güncel kart), 401, 403, 404 bulunamadı, 409 geri alınamaz, 410 süresi dolmuş, 422 diğer başarısızlık, 500. Hata
 * metni koddan üretilir (`actionErrorMessage`); sunucunun ham metni gösterilmez.
 */
export function readActionOpResponse(
  op: ActionOp,
  { httpStatus, body, offline = false }: { httpStatus: number | null; body: unknown; offline?: boolean },
): ActionOpOutcome {
  const headline = OP_FAILURE[op];

  if (httpStatus === null) {
    return {
      ok: false,
      action: null,
      domains: [],
      note: `${headline} · Bağlantı kurulamadı.`,
      toastText: offline ? `Bağlantı yok · ${headline}` : headline,
      retryable: true,
    };
  }

  const data = isRecord(body) ? body : {};
  const action = parseActionView(data.action);

  if (httpStatus >= 200 && httpStatus < 300 && data.ok !== false) {
    return { ok: true, action, domains: domainsAfterOp(op, action, data.changed) };
  }

  const code = isRecord(data.error) ? cleanText(data.error.code) : "";
  const fallbackCode = httpStatus === 410 ? (op === "undo" ? "undo_expired" : "expired") : httpStatus === 409 ? "not_undoable" : null;
  const message =
    httpStatus === 401
      ? "Oturumun sona ermiş."
      : httpStatus === 403
        ? "Bu işlem için iznin yok."
        : httpStatus === 404
          ? "İşlem bulunamadı."
          : actionErrorMessage(code || fallbackCode);
  const transient = httpStatus >= 500 || httpStatus === 408 || code === "action_store_failed";

  return {
    ok: false,
    action,
    domains: parseChangedDomains(data.changed),
    note: `${headline} · ${message}`,
    toastText: httpStatus === 401 ? SESSION_EXPIRED_MESSAGE : headline,
    retryable: transient && stillAllows(op, action),
  };
}
