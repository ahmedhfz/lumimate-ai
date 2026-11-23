// Asistan araç çağırma sözleşmesi: araç tanımı, çağrı bağlamı, tur durumu ve sonuç tipleri.
//
// BİR ARAÇ NASIL YAZILIR (ör. `lib/ai/tools/task-tools.ts`):
//   1. Girdiyi `validate.ts` kurucularıyla tanımla: `const input = object({ title: string({ max: 120 }), ... })`.
//      `inputSchema: input.schema` ve `validate: (raw) => input.parse(raw)` aynı tanımdan gelir (şema ile doğrulama
//      kaymaz). Model kayda takma kimlikle (`t1`) başvurur: alan `ref("task")`, çözüm `prepare` içinde `resolveRef`.
//   2. Okuma aracı: `kind: "read"` + `run(params, ctx)`. Harici/güvenilmeyen içerik döndüren okuma `source: "external"`
//      taşır; yürütücü sonucu güvenilmez zarfa alır ve turu kirli (`tainted`, `externalRead`) işaretler.
//   3. Yazma aracı: `kind: "write"`, `risk`, `prepare` (takma kimlikleri çöz, mevcut kaydı oku, `args` + `preview` üret;
//      yapılacak bir şey yoksa `noop("Görev zaten tamamlanmış.")`), `parseArgs` (DB'de saklanan args'ın doğrulayıcısı;
//      onayda yeniden geçer), `execute` (yaz, `undo` yükü ve gerekirse uygulanan sonucun kart özeti `card` üret) ve ya
//      `undo` ya da açıkça `undoable: false`.
//      Bağlantı aracı (`effect: "client_link"`, ör. `whatsapp.ts`): sunucuda yan etkisi yoktur; `kind: "write"`,
//      `risk: "direct"`, `undoable: false`, `prepare` önizlemeye `clientLink` koyar, `execute` hiçbir şey yazmaz. Kayıt
//      ve kart diğer yazmalar gibi tutulur; kart "Taslak hazır" der, bağlantıyı istemci kurar, gönderen kullanıcıdır.
//   4. Dosya tanım dizisini dışa aktarır (`export const TASK_TOOLS = [...]`); `registry.ts` bunları tek yerde toplar.
//      Araç dosyası `registry.ts` ya da `executor.ts` içe aktarmaz (döngüsel bağımlılık olur).
//
// KURALLAR
//   - Modele gerçek UUID verilmez: sonuçtaki kayıtlar `aliasFor(ctx.turn.refs, kind, id)` ile takma kimliğe çevrilir.
//   - Ham DB/sağlayıcı hatası modele ya da istemciye gitmez: hata `{ code, message }` (kısa kod, kısa Türkçe mesaj).
//   - `args` yalnız niyeti taşır (gerçek kimlikler + normalleştirilmiş değerler); parmak izi bundan hesaplanır. Aynı
//     kullanıcı mesajında aynı araç + aynı args bir kez uygulanır: "iki bardak su" gibi tekrar, parametre (miktar/adet)
//     ile ifade edilmelidir, aynı çağrıyı iki kez yapmakla değil.
//   - `modelResult` ve saklanan sonuç kısadır; harici metnin tamamı (etkinlik açıklaması vb.) saklanmaz.
//   - Kart metni (`preview`, `card`) kullanıcının kendi verisinden ya da aracın kendi cümlelerinden kurulur. Takvim gibi
//     güvenilmeyen harici metin karta yalnız temizlenmiş görünümüyle (sanitize.ts: bağlantı/e-posta gizli, kısaltılmış)
//     girer; ham hali hiçbir zaman.
//   - Bayatlık denetimi araca aittir: `execute` (onaylı yolda kart 30 dk önce hazırlanmış olabilir) ve `undo` (kayıt
//     sonradan değiştiyse) gerekiyorsa `stale_record` döner.
//   - "Zaten böyle" (görev zaten tamamlanmış, değer zaten aynı) hata değildir: `prepare` `noop(mesaj)` döner; kayıt ve
//     kart açılmaz, model `is_error` olmayan `{ status: "no_change", message }` alır, tur sayaçlarında yazma sayılmaz.

import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@lumimate/shared";
import type { ActionMode, ActionPreview, ActionResultCard, ActionView, ToolDomain } from "./action-view.ts";
import type { RefTable } from "./refs.ts";

export type { Json };
export type JsonObject = { [key: string]: Json | undefined };

/** Araç hatası: kısa snake_case kod + kısa Türkçe mesaj. Model de kullanıcı da bunu görür; ham hata içermez. */
export type ToolError = { code: string; message: string };

export type Result<T> = { ok: true; value: T } | { ok: false; error: ToolError };

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function fail(code: string, message: string): { ok: false; error: ToolError } {
  return { ok: false, error: { code, message } };
}

export type ToolDb = SupabaseClient<Database>;

/** `chat`: sohbet turu. `approval`: kullanıcının kart/geri al düğmesi. `scheduled`: zamanlanmış iş (kullanıcı yok). */
export type ToolOrigin = "chat" | "approval" | "scheduled";
export type ToolKind = "read" | "write";
/** Aracın beyan ettiği risk: `direct` küçük iş (hemen uygulanır, geri al sunulur), `approval` onay kartı ister. */
export type ToolRisk = ActionMode;
/**
 * `internal`: yalnız kullanıcının kendi verisi (Supabase). `external`: dışarı giden yan etki (takvim yazması); her zaman
 * onay ister. `client_link`: sunucuda yan etki yok, istemciye kullanıcının kendi tıklayacağı bir bağlantı/eylem döner;
 * onay kartına düşmez (kullanıcının dokunuşu onaydır), doğrudan yazma tavanına sayılmaz, kirli turda kartına kontrol
 * uyarısı eklenir (policy.ts). `memory`: kullanıcının bellek belgesi (`update_memory`): kullanıcı kararıyla onay kartına
 * düşmez (sormadan yazılır, kart "Geri al" sunar), doğrudan yazma tavanına sayılmaz; kirli turda yazmayı araç kendisi
 * reddeder (onay yerine yazmama).
 */
export type ToolEffect = "internal" | "external" | "client_link" | "memory";

/** Yazmanın onaya düşme nedeni (modele ve telemetriye kısa kod olarak gider). */
export type ApprovalReason =
  | "scheduled_origin"
  | "external_effect"
  | "tool_risk"
  | "call_risk"
  | "untrusted_context"
  | "direct_write_limit";

/**
 * Tek bir kullanıcı mesajının cevabı boyunca (model döngüsü, en fazla 4 model isteği) taşınan durum. `createTurnState`
 * (policy.ts) ile kurulur; döngü her istekte aynı nesneyi kullanır.
 */
export type TurnState = {
  modelRequests: number;
  toolCalls: number;
  directWrites: number;
  /**
   * Yazma politikasının kirlilik bayrağı: güvenilmeyen harici içerik (takvim metni, web araması sonucu) bu turda modele
   * verildi ya da sohbet geçmişi penceresindeki işaretli bir cevaptan devralındı (`createTurnState({ tainted: true })`).
   * Sonraki bütün yazmalar onaya düşer. Harici okuma aracı yürütücüde, web araması sonucu döngüde (yanıt geldiğinde,
   * araçlar çalışmadan önce) koyar.
   */
  tainted: boolean;
  /**
   * Bu turda güvenilmeyen harici içerik modele GERÇEKTEN verildi (devralınan kirlilik sayılmaz). Turun cevabı yalnız buna
   * göre işaretlenir (`metadata.untrustedContext`): işaret zincirlenmez, işaretli cevap geçmiş penceresinden çıkınca
   * etkisi biter.
   */
  externalRead: boolean;
  /** Tur içi takma kimlikler (`t1` → gerçek UUID). Yalnız sunucuda yaşar. */
  refs: RefTable;
  /**
   * Bu turda işlenen yazma çağrıları: `${userMessageId}:${parmak izi}` → cevap sözü. Aynı tur içinde (paralel ya da
   * tekrar) aynı çağrı ikinci kez uygulanmaz, ilkinin cevabını alır. Yürütücü yönetir; döngü dokunmaz.
   */
  writes: Map<string, Promise<CallReply>>;
  /** `isAvailable` sonuçları: tur içinde sabit kalır (modele sunulan araç kümesi = çalıştırılabilen küme). */
  availability: Map<string, boolean>;
  /**
   * Kullanıcının bu turda modele giden KENDİ yazdığı metinler: cevaplanan mesaj ve geçmiş penceresindeki kullanıcı
   * mesajları (`userAuthoredTexts`, today-assistant.ts). Model, bağlam, bellek ve araç sonuçları girmez. Araç, modelin
   * verdiği bir değerin (ör. WhatsApp numarası) kullanıcıdan geldiğini buradan doğrular. Onay/geri al bağlamında boştur.
   */
  userTexts: readonly string[];
  /**
   * Tur, kullanıcının açık bellek komutudur ("Bunu hatırla: …", "… unut"; sohbet modeli çağrılmaz). Yalnız sohbet
   * route'u koyar; model bu alanı etkileyemez. Bellek aracı buna göre kaynağı (`explicit_command`) ve modelsiz yedek
   * yolu seçer.
   */
  memoryCommand?: "remember" | "forget";
};

export type ToolContext = {
  /** Kullanıcının yetkisiyle çalışan istemci (RLS geçerli). Yürütücü `lib/supabase/server`'a bağımlı değildir. */
  db: ToolDb;
  userId: string;
  /** Turun başladığı an; süreler (onay 30 dk, geri al 24 sa) ve "bugün" buna göre hesaplanır. */
  now: Date;
  /** Kullanıcı saat dilimi (bugün `TASK_TIME_ZONE`, Europe/Istanbul). */
  timeZone: string;
  origin: ToolOrigin;
  turn: TurnState;
};

/** Aracın her aşamasına (prepare, run, execute, undo) verilen bağlam: zaman aşımında iptal edilen sinyal dahil. */
export type ToolCallContext = ToolContext & {
  /** Zaman aşımında iptal edilir; `fetch` ve Supabase sorgularına (`.abortSignal(signal)`) geçirilmesi önerilir. */
  signal: AbortSignal;
};

/**
 * `execute` bağlamı: `actionId` (`ai_tool_calls.id`) dış API'de idempotency anahtarı olarak kullanılabilir;
 * `userMessageId` eylemin bağlı olduğu kullanıcı mesajıdır (ör. bellek sürümünün sohbet bağı).
 */
export type ExecuteContext = ToolCallContext & { actionId: string; userMessageId?: string | null };

/** Girdi şeması: Anthropic `input_schema`. Kök her zaman `additionalProperties: false` olan nesnedir. */
export type ToolInputSchema = {
  type: "object";
  properties: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties: false;
  description?: string;
};

export type JsonSchema = { [key: string]: unknown };

type ToolDefinitionBase<P> = {
  /** `^[a-z_]{1,64}$`, benzersiz. Modelin göreceği ad. */
  name: string;
  /** Tam sayı ≥ 1. args biçimi ya da anlamı değişince artırılır: eski sürümle hazırlanmış onay kartı çalışmaz. */
  version: number;
  /** Modele giden açıklama: ne yapar, ne zaman kullanılır, ne zaman kullanılmaz. */
  description: string;
  inputSchema: ToolInputSchema;
  /** Anthropic strict tool use (şema garantisi). Strict şemada min/max/minLength/maxLength kullanılamaz. */
  strict?: boolean;
  domain: ToolDomain;
  effect: ToolEffect;
  /** Sonucu güvenilmeyen harici içerik taşır (takvim metni): sonuç zarflanır, tur kirlenir. */
  source?: "external";
  /** Her aşamanın zaman aşımı; yoksa `DEFAULT_TOOL_TIMEOUT_MS`. */
  timeoutMs?: number;
  /** Araç bu kullanıcı/bağlam için sunulmalı mı (ör. takvim bağlı mı). Tur içinde bir kez sorulur. */
  isAvailable?(ctx: ToolContext): boolean | Promise<boolean>;
  /**
   * `isAvailable` false iken nedeni (ör. `calendar_reauth`: "bağlantıyı Ayarlar'dan yenile"). Onay kartı, geri al ve
   * model bu hatayı görür; verilmezse ya da null dönerse genel "kullanılamıyor" hatası. Ağa çıkmamalı (tur önbelleği).
   */
  unavailableError?(ctx: ToolContext): ToolError | null | Promise<ToolError | null>;
  /** Modelin ham girdisini elle doğrular. Bilinmeyen alan reddedilir; hata kısa Türkçe. */
  validate(raw: unknown): Result<P>;
};

export type ReadToolDefinition<P = unknown> = ToolDefinitionBase<P> & {
  kind: "read";
  /** Sonuç modele gider: kısa, takma kimlikli, UUID'siz. */
  run(params: P, ctx: ToolCallContext): Promise<Result<Json>>;
};

/** `prepare` çıktısı. `args` saklanır ve onayda birebir çalıştırılır; `preview` kartta gösterilir. */
export type PreparedAction<A extends JsonObject> = {
  args: A;
  preview: ActionPreview;
  /** Bu çağrı aracın riskinden bağımsız olarak onay ister (ör. toplu değişiklik). Yalnız yükseltir, düşürmez. */
  requiresApproval?: boolean;
};

/**
 * Yapılacak bir şey yok (görev zaten tamamlanmış, kilo zaten aynı): kayıt ve kart açılmaz, model `is_error` olmayan
 * `{ status: "no_change", message }` alır. Hata değildir; tur sayaçlarında yazma ya da hata sayılmaz. `noop()` ile kur.
 */
export type NoopAction = { noop: true; message: string };

/** `prepare` sonucu: çalıştırılacak eylem ya da "yapacak bir şey yok". */
export type PrepareOutcome<A extends JsonObject> = PreparedAction<A> | NoopAction;

/** `prepare` için "yapacak bir şey yok" sonucu (kısa Türkçe açıklama modele gider). */
export function noop(message: string): { ok: true; value: NoopAction } {
  return { ok: true, value: { noop: true, message } };
}

export function isNoopAction(value: unknown): value is NoopAction {
  return typeof value === "object" && value !== null && (value as { noop?: unknown }).noop === true;
}

export type ExecuteOutcome = {
  /** Modele dönen sonuç (yürütücü `{ status: "applied", result }` içine koyar). Kısa, takma kimlikli, UUID'siz. */
  modelResult: Json;
  /** Geri alma yükü (ör. eklenen kaydın kimliği, eski değerler). Yoksa eylem geri alınamaz. */
  undo?: Json;
  /**
   * Uygulanan sonucun kart özeti (ör. öğünün hesaplanan kalemleri, kısmi toplu sonuç). Saklanan `result`'ta durur ve
   * uygulanmış kartta önizlemenin üstüne konur; yoksa kart önizlemeyi gösterir. Yürütücü sınırlar (başlık 120, en
   * fazla 8 satır ve 4 uyarı, 140 karakter; tek satıra indirilir); DB'ye sığmazsa saklanmaz. Ham harici metin taşımaz.
   */
  card?: ActionResultCard;
};

type WriteToolCore<P, A extends JsonObject> = ToolDefinitionBase<P> & {
  kind: "write";
  risk: ToolRisk;
  /**
   * Takma kimlikleri çözer, mevcut kaydı okur; yazmaz. Hata (`unknown_ref`, `not_found`) modele döner; yapılacak bir
   * şey yoksa `noop(mesaj)`.
   */
  prepare(params: P, ctx: ToolCallContext): Promise<Result<PrepareOutcome<A>>>;
  /** DB'den gelen args'ı doğrular (onay anında ve sürüm kayması karşısında savunma). */
  parseArgs(stored: unknown): Result<A>;
  /** Yazmayı yapar. Onaylı yolda kart hazırlandıktan sonra kayıt değişmiş olabilir: gerekirse `stale_record`. */
  execute(args: A, ctx: ExecuteContext): Promise<Result<ExecuteOutcome>>;
  /**
   * İsteğe bağlı. Onay ve geri al öncesi, araç genel olarak kullanılabilirken (`isAvailable`) BU eylemin hedefi şu an
   * kullanılamıyorsa nedeni: `stored` onayda saklanan args, geri alda saklanan geri alma yüküdür (ikisi de doğrulanmamış
   * DB değeri). Ör. çok hesaplı takvimde eylemin Google hesabı yeniden bağlanmalı. Hata dönerse satır sahiplenilmez:
   * kart beklemede (ya da "Geri al" ile) kalır, kullanıcı nedeni giderip süre içinde yeniden dener. Kalıcı sorunlar
   * (hesap silinmiş) burada değil `execute`/`undo`'da hata olarak döner ve satırı kapatır. Ağa çıkmamalı (tur önbelleği).
   */
  targetUnavailableError?(stored: unknown, ctx: ToolContext): ToolError | null | Promise<ToolError | null>;
};

/** Yazma aracı ya geri alınabilir (`undo`) ya da bunu açıkça reddeder (`undoable: false`). */
export type WriteToolDefinition<P = unknown, A extends JsonObject = JsonObject> = WriteToolCore<P, A> &
  (
    | {
        /**
         * Saklanan `undo` yükünü doğrular ve geri alır. Kayıt sonradan değiştiyse `stale_record` ile reddeder.
         * İdempotent olmalı: başarısız/zaman aşımına uğramış geri alma yeniden denenebilir (kayıt zaten yoksa başarı).
         */
        undo(payload: unknown, ctx: ToolCallContext): Promise<Result<null>>;
        undoable?: undefined;
      }
    | { undo?: undefined; undoable: false }
  );

export type ToolDefinition<P = unknown, A extends JsonObject = JsonObject> = ReadToolDefinition<P> | WriteToolDefinition<P, A>;

/**
 * Kayıt defterinin tuttuğu karışık araç listesi. Somut tipli tanımlar (`WriteToolDefinition<AddTaskParams, AddTaskArgs>`)
 * buraya atanabilir (metot parametreleri iki yönlüdür). args tipi `interface` değil `type` olmalı (JSON'a atanabilsin).
 */
export type AnyToolDefinition = ToolDefinition<unknown, JsonObject>;

/** Yürütücünün modele vereceği cevap (tool_use_id'den bağımsız; tur içi tekrar aynı cevabı kendi kimliğiyle alır). */
export type CallReply = {
  content: string;
  isError: boolean;
  action: ActionView | null;
  telemetry: Omit<ToolCallTelemetry, "latencyMs">;
};

/** Gözlem için güvenli özet (ham girdi/sonuç yok); döngü `ai_logs`'a ya da Sentry etiketine bundan yazabilir. */
export type ToolCallTelemetry = {
  tool: string;
  kind: ToolKind | null;
  /**
   * `noop`: yazma aracı "yapacak bir şey yok" dedi (kayıt yok; yazma da hata da sayılmaz). `link_ready`: bağlantı aracı
   * (`client_link`) kartı hazırladı; sunucuda yazma olmadığı için yazma sayılmaz.
   */
  outcome: "ok" | "applied" | "link_ready" | "awaiting_approval" | "duplicate" | "noop" | "error";
  errorCode: string | null;
  approvalReason: ApprovalReason | null;
  latencyMs: number;
};

export type ToolCallRequest = {
  /** Modelin `tool_use.id`'si. */
  toolUseId: string;
  name: string;
  input: unknown;
};

/**
 * Yazma kaydının bağlandığı sohbet noktası: sohbet ve kaydedilmiş `role = 'user'` mesajı (DB ikisini de zorunlu tutar).
 * Okuma için null olabilir; yazma bağ olmadan `missing_action_anchor` ile reddedilir.
 */
export type ToolCallAnchors = {
  threadId: string | null;
  userMessageId: string | null;
};

export type ToolCallOutcome = {
  /** Modelin bir sonraki isteğindeki kullanıcı mesajına aynen eklenir (`is_error` dahil). */
  toolResult: Anthropic.Beta.BetaToolResultBlockParam;
  /** Yazma çağrısında kart modeli (doğrudan: applied/failed; onaylı: pending). Okumada null. */
  action: ActionView | null;
  telemetry: ToolCallTelemetry;
};

/** approve/reject/undo sonucu. Çift tıklama hata değildir: `ok: true` ve güncel kart döner. */
export type ActionDecisionOutcome =
  | { ok: true; action: ActionView }
  | { ok: false; error: ToolError; action: ActionView | null };
