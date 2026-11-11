// Asistanın görev araçları: bul (find_tasks), ekle (create_task), tamamla/geri aç (set_task_done), düzenle
// (update_task), sil (delete_task, onaylı), toplu taşı (move_tasks, onaylı).
//
// VERİ YOLU: Yazmalar yalnız mevcut görev RPC'lerinden geçer (create/update_task_with_label, set_task_completion,
// archive/restore_task_with_progress). Okumalar: `list_tasks_in_date_range` (find_tasks) ve tek tek görev durumu için
// RLS'li `tasks` / `task_label_links` / `task_labels` select'leri (`updated_at` yalnız tablodan okunur). Model gerçek
// kimlik görmez: görevler tur içi takma adla (t1, t2…) anılır.
//
// RPC'LERİN BİLİNEN DAVRANIŞLARI (araçlar bunlara göre yazıldı):
//   - create/update_task_with_label kategori etiketini `p_color` ile upsert eder ve çakışmada etiketin rengini EZER
//     (boş renk 'purple' olur). Bu yüzden her yazmada kategorinin MEVCUT etiket rengi okunup aynen geçirilir; etiket
//     yoksa uygulamanın o kategori için kullandığı varsayılan renk (`categoryDefaultColor`). Renk args'ta saklanmaz,
//     yazma anında çözülür (onay kartı 30 dk bekleyebilir).
//   - `p_due_date` her zaman verilir (yoksa saatler sessizce null olur). Saat `HH:MM` gider; RPC İstanbul saatine göre
//     `timestamptz` üretir, okurken `clockFromTimestamp` ile geri çevrilir.
//   - set_task_completion yalnız todo/done yazar: `in_progress` görev tamamlanıp geri alınırsa `todo` olur (kabul).
//     Yeniden tamamlamada `completed_at` yeni an olur.
//   - Silme arşivlemedir; geri al `restore_task_with_progress` ile önceki durumu (tamamlandı ve XP dahil) getirir.
//   - list_tasks_in_date_range en fazla 63 günlük aralık ve sayfa başına 500 satır kabul eder; arşivlenmişi döndürmez.
//   - Görevler RPC gereği `source = 'manual'` kaydedilir (RPC kaynak parametresi almıyor).
//
// GERİ AL VE BAYATLIK: Yazmadan hemen sonra görevin `updated_at`'i okunur ve geri al yüküne konur. Geri al, görev o
// andan sonra değiştiyse (`updated_at` farklı) `stale_record` ile reddeder ("Bu görev sonradan değişti"); görev zaten
// hedef durumdaysa başarı sayar (geri al yeniden denenebilir, idempotent). Yazmadan sonraki okuma başarısız olursa
// eylem geri alınamaz kaydedilir (yazma yine "yapıldı" raporlanır, çünkü yapıldı).
//
// "ZATEN BÖYLE" DURUMU: Görev zaten istenen durumdaysa `prepare` `noop(mesaj)` döner: hata değildir, eylem kaydı
// açılmaz, kart çıkmaz; model `no_change` durumunu ve mesajı alır.
//
// KART ÖZETİ: `move_tasks` uygulandıktan sonra kart, kaç görevin taşındığını ve atlananları gösterir (kısmi sonuç);
// diğer araçların önizlemesi uygulanan sonucun aynısıdır.
//
// TEKRARLAYAN GÖREVLER (migration 20261111120000): örnekler gerçek `tasks` satırıdır (`recurrence_id` +
// `occurrence_date`). Araçlar uygulamanın "yalnız bu görev" davranışını izler: tamamlama, düzenleme, taşıma ve silme
// mevcut görev RPC'leriyle yalnız o satırı değiştirir; düzenlenen ya da taşınan örnek kural güncellemesinde ezilmez,
// silinen (arşivlenen) örnek o gün için yeniden üretilmez. Kuralı kuran ya da değiştiren araç yoktur. `find_tasks`
// uygulamanın listeleri gibi aralığın örneklerini önce `ensure_recurring_tasks` ile üretir (idempotent; hata aramayı
// engellemez) ve tekrarlı örneği `recurring: true` ile işaretler; kartlar "yalnız bu gün" notunu gösterir.

import {
  DEFAULT_TASK_CATEGORY,
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  normalizeTaskCategory,
  type TaskDateKey,
  type TaskPriority,
} from "@lumimate/shared";
import { categoryDefaultColor, priorityLabel } from "@/lib/features/tasks/constants";
import { TOOL_ERROR } from "./constants.ts";
import type { ActionDiffRow } from "./action-view.ts";
import { aliasFor, normalizeRefAlias, resolveRef } from "./refs.ts";
import {
  clip,
  clockFromTimestamp,
  clockToMinutes,
  dateKeyIn,
  dayLabel,
  daysBetween,
  matchesQuery,
  minutesToClock,
  sameLabelName,
  timeRangeLabel,
  whenLabel,
} from "./task-format.ts";
import {
  fail,
  noop,
  ok,
  type AnyToolDefinition,
  type ReadToolDefinition,
  type Result,
  type ToolCallContext,
  type WriteToolDefinition,
} from "./types.ts";
import {
  arrayOf,
  boolean,
  dateKey,
  enumOf,
  invalidInput,
  nullable,
  object,
  optional,
  ref,
  string,
  timeOfDay,
  uuid,
  type InferValidator,
} from "./validate.ts";

// =====================================================================================================================
// Sabitler
// =====================================================================================================================

/** find_tasks modele en fazla bu kadar görev verir; fazlası `truncated` + toplam sayı. */
export const FIND_TASKS_LIMIT = 20;
/** `list_tasks_in_date_range` sınırları (migration 20260714173000). */
const RANGE_MAX_DAYS = 63;
const LIST_PAGE_SIZE = 500;
const LIST_MAX_PAGES = 10;
/** move_tasks bir çağrıda en fazla bu kadar görev taşır. */
const MOVE_MAX_TASKS = 20;
const MAX_LABELS = 500;
const TITLE_MAX = 200;
const DESCRIPTION_MAX = 1000;
/**
 * Geri al yükü DB'ye sığsın (omurga `MAX_STORED_JSON_BYTES` = 6000 bayt): eski değerlerin JSON'u bundan büyükse
 * (çok uzun eski not) düzenleme baştan "geri alınamaz" gösterilir. Kimlik ve damga için pay bırakıldı.
 */
const UNDO_BEFORE_BUDGET_BYTES = 5_500;
const utf8Length = (text: string) => new TextEncoder().encode(text).length;

const STALE_MESSAGE = "Bu görev sonradan değişti; geri alınmadı.";
const GONE_MESSAGE = "Bu görev sonradan silindi; geri alınmadı.";
const NOT_FOUND_MESSAGE = "Görev bulunamadı; silinmiş olabilir.";
/** Tekrarlı örnekte kart notu (uygulamanın "yalnız bu görev" metniyle aynı anlam). */
const SINGLE_OCCURRENCE_LINE = "Yalnız bu görev değişir; tekrarın diğer günleri aynı kalır.";
const SINGLE_OCCURRENCE_DELETE_LINE = "Yalnız bu günkü görev silinir; tekrar sürer.";
const SINGLE_OCCURRENCE_MOVE_LINE = "Tekrarlayan görevlerde yalnız o günkü görev taşınır; tekrar sürer.";

const OPEN_STATUSES = new Set(["todo", "in_progress"]);

// =====================================================================================================================
// Veri erişimi (yalnız okuma select'leri ve görev RPC'leri)
// =====================================================================================================================

type Label = { id: string; name: string; color: string | null };

/** Görevin araçların kullandığı hali. Saatler `HH:MM` (İstanbul), yoksa null. */
type TaskState = {
  id: string;
  title: string;
  description: string;
  status: string;
  priority: TaskPriority;
  date: string | null;
  start: string | null;
  end: string | null;
  updatedAt: string;
  category: string;
  /** Tekrarlayan görevin örneği (`recurrence_id` dolu). */
  recurring: boolean;
};

/** `update_task_with_label`'a giden bütün alanlar (renk hariç). */
type TaskFields = {
  title: string;
  description: string;
  priority: TaskPriority;
  date: string;
  start: string | null;
  end: string | null;
  category: string;
};

type Loaded = { tasks: Map<string, TaskState>; labels: Label[] };

function logDbProblem(operation: string, error: { code?: string } | null) {
  // Ham DB mesajı (kullanıcı verisi içerebilir) loglanmaz; yalnız işlem ve kod.
  console.error(`[ai-tools] tasks.${operation}_failed`, error?.code ?? "");
}

function readFailed() {
  return fail(TOOL_ERROR.failed, "Görev bilgileri okunamadı; biraz sonra tekrar denenebilir.");
}

function cleanPriority(value: string): TaskPriority {
  return (TASK_PRIORITIES as readonly string[]).includes(value) ? (value as TaskPriority) : "medium";
}

async function loadLabels(ctx: ToolCallContext): Promise<Result<Label[]>> {
  const { data, error } = await ctx.db
    .from("task_labels")
    .select("id, name, color")
    .eq("user_id", ctx.userId)
    .limit(MAX_LABELS)
    .abortSignal(ctx.signal);
  if (error) {
    logDbProblem("labels_read", error);
    return readFailed();
  }
  return ok((data ?? []).map((row) => ({ id: row.id, name: row.name, color: row.color })));
}

/**
 * Görevleri (arşivlenmiş dahil) ve kullanıcının etiketlerini okur. Kategori, `list_tasks_in_date_range` ile aynı kuralla
 * görevin ilk etiketidir (bağ zamanı, sonra etiket kimliği); etiketsiz görev "İş" sayılır.
 */
async function loadTasks(ctx: ToolCallContext, ids: readonly string[]): Promise<Result<Loaded>> {
  const unique = [...new Set(ids)];
  const [taskRead, linkRead, labelRead] = await Promise.all([
    ctx.db
      .from("tasks")
      .select("id, title, description, status, priority, due_date, start_time, end_time, updated_at, recurrence_id")
      .eq("user_id", ctx.userId)
      .in("id", unique)
      .abortSignal(ctx.signal),
    ctx.db
      .from("task_label_links")
      .select("task_id, label_id, created_at")
      .eq("user_id", ctx.userId)
      .in("task_id", unique)
      .abortSignal(ctx.signal),
    loadLabels(ctx),
  ]);

  if (taskRead.error || linkRead.error) {
    logDbProblem("tasks_read", taskRead.error ?? linkRead.error);
    return readFailed();
  }
  if (!labelRead.ok) return labelRead;

  const labelsById = new Map(labelRead.value.map((label) => [label.id, label]));
  const firstLink = new Map<string, { label_id: string; created_at: string }>();
  for (const link of linkRead.data ?? []) {
    const current = firstLink.get(link.task_id);
    const earlier =
      !current ||
      link.created_at < current.created_at ||
      (link.created_at === current.created_at && link.label_id < current.label_id);
    if (earlier) firstLink.set(link.task_id, link);
  }

  const tasks = new Map<string, TaskState>();
  for (const row of taskRead.data ?? []) {
    const link = firstLink.get(row.id);
    const label = link ? labelsById.get(link.label_id) : undefined;
    tasks.set(row.id, {
      id: row.id,
      title: row.title,
      description: row.description ?? "",
      status: row.status,
      priority: cleanPriority(row.priority),
      date: row.due_date,
      start: clockFromTimestamp(row.start_time),
      end: clockFromTimestamp(row.end_time),
      updatedAt: row.updated_at,
      category: normalizeTaskCategory(label?.name ?? DEFAULT_TASK_CATEGORY),
      recurring: Boolean(row.recurrence_id),
    });
  }

  return ok({ tasks, labels: labelRead.value });
}

/** Yazmadan sonra `updated_at` (geri al bayatlık denetimi için). Okunamazsa null: eylem geri alınamaz kaydedilir. */
async function readUpdatedAt(ctx: ToolCallContext, ids: readonly string[]): Promise<Map<string, string> | null> {
  const { data, error } = await ctx.db
    .from("tasks")
    .select("id, updated_at")
    .eq("user_id", ctx.userId)
    .in("id", [...new Set(ids)])
    .abortSignal(ctx.signal);
  if (error) {
    logDbProblem("updated_at_read", error);
    return null;
  }
  return new Map((data ?? []).map((row) => [row.id, row.updated_at]));
}

/**
 * RPC'ye gidecek etiket rengi: kategorinin mevcut etiketinin rengi aynen (RPC çakışmada rengi ezdiği için); etiket
 * yoksa ya da rengi boşsa uygulamanın varsayılanı.
 */
function labelColorFor(labels: readonly Label[], category: string): string {
  const existing =
    labels.find((label) => label.name.trim() === category.trim()) ?? labels.find((label) => sameLabelName(label.name, category));
  if (existing?.color && existing.color.trim()) return existing.color;
  return categoryDefaultColor[category] ?? "purple";
}

function fieldsOf(task: TaskState): TaskFields | null {
  if (!task.date) return null;
  return {
    title: task.title,
    description: task.description,
    priority: task.priority,
    date: task.date,
    start: task.start,
    end: task.end,
    category: task.category,
  };
}

async function writeTask(ctx: ToolCallContext, taskId: string, fields: TaskFields, color: string): Promise<boolean> {
  const { error } = await ctx.db
    .rpc("update_task_with_label", {
      p_task_id: taskId,
      p_title: fields.title,
      p_description: fields.description || null,
      p_category: fields.category,
      p_color: color,
      p_priority: fields.priority,
      p_due_date: fields.date,
      p_start_time: fields.start,
      p_end_time: fields.end,
    })
    .abortSignal(ctx.signal);
  if (error) {
    logDbProblem("update", error);
    return false;
  }
  return true;
}

async function setCompletion(ctx: ToolCallContext, taskId: string, completed: boolean): Promise<boolean> {
  const { error } = await ctx.db
    .rpc("set_task_completion", { p_task_id: taskId, p_completed: completed })
    .abortSignal(ctx.signal);
  if (error) {
    logDbProblem("completion", error);
    return false;
  }
  return true;
}

const isActive = (task: TaskState | undefined): task is TaskState => task !== undefined && task.status !== "archived";
const isDoneStatus = (status: string) => status === "done";
const today = (ctx: ToolCallContext) => dateKeyIn(ctx.now, ctx.timeZone);
const taskAlias = (ctx: ToolCallContext, id: string) => aliasFor(ctx.turn.refs, "task", id);

/** Takma adı çözer ve görevi okur; arşivlenmiş ya da bulunmayan görev `not_found`. */
async function resolveActiveTask(ctx: ToolCallContext, alias: string): Promise<Result<{ task: TaskState; labels: Label[] }>> {
  const id = resolveRef(ctx.turn.refs, "task", alias);
  if (!id.ok) return id;
  const loaded = await loadTasks(ctx, [id.value]);
  if (!loaded.ok) return loaded;
  const task = loaded.value.tasks.get(id.value);
  if (!isActive(task)) return fail(TOOL_ERROR.notFound, NOT_FOUND_MESSAGE);
  return ok({ task, labels: loaded.value.labels });
}

function compactTime(start: string | null, end: string | null) {
  const time = timeRangeLabel(start, end);
  return time ? { time } : {};
}

// =====================================================================================================================
// Ortak girdi alanları
// =====================================================================================================================

const TASK_REF = ref("task", { description: "Görevin takma adı (find_tasks sonucundaki t1 gibi)." });
const TITLE = string({ max: TITLE_MAX, description: "Görev başlığı; kısa, kullanıcının dediği gibi." });
const DESCRIPTION = string({ max: DESCRIPTION_MAX, min: 0, multiline: true, description: "Görevin notu/açıklaması." });
const PRIORITY = enumOf(TASK_PRIORITIES, {
  description: "Öncelik: low düşük, medium orta (varsayılan), high yüksek, urgent acil.",
});
const CATEGORY = enumOf(TASK_CATEGORIES, { description: "Kategori; kullanıcı belirtmediyse verme." });

function checkTimeOrder(start: string | undefined, end: string | undefined) {
  if (start !== undefined && end !== undefined && clockToMinutes(end) < clockToMinutes(start)) {
    return invalidInput("end_time", "bitiş saati başlangıçtan önce olamaz (görev tek bir güne aittir).");
  }
  return null;
}

// =====================================================================================================================
// find_tasks (okuma)
// =====================================================================================================================

const findInput = object({
  from: dateKey({ description: "Aralığın ilk günü." }),
  to: optional(dateKey({ description: "Aralığın son günü (dahil); verilmezse yalnız from günü. Aralık en fazla 63 gün." })),
  status: optional(
    enumOf(["open", "done", "all"] as const, {
      description: "open: yapılmamış (varsayılan), done: tamamlanmış, all: hepsi.",
    }),
  ),
  query: optional(string({ max: 100, description: "Başlık, not ya da kategoride geçmesi gereken kelimeler." })),
});

type FindParams = InferValidator<typeof findInput>;

type ListRow = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string;
  start_time: string | null;
  end_time: string | null;
  category: string;
  /** Tekrarlı örnekte kuralın kimliği (20261111120000 ile eklenen dönüş sütunu; eski sürümde yok). */
  recurrence_id?: string | null;
};

/**
 * Aralığın tekrar örneklerini üretir (uygulamanın görev listeleriyle aynı: idempotent, bugünden önceye ve bugün + 92
 * günden sonraya üretmez). Hata aramayı engellemez; var olan örneklerle devam edilir.
 */
async function ensureRecurringTasks(ctx: ToolCallContext, from: string, to: string) {
  if (to < today(ctx)) return;
  const { error } = await ctx.db.rpc("ensure_recurring_tasks", { p_from: from, p_to: to }).abortSignal(ctx.signal);
  if (error) logDbProblem("ensure_recurring", error);
}

const findTasks: ReadToolDefinition<FindParams> = {
  name: "find_tasks",
  version: 1,
  kind: "read",
  domain: "tasks",
  effect: "internal",
  description:
    "Kullanıcının görevlerini bir tarih aralığında arar ve en fazla 20 tanesini takma adıyla (t1, t2…) döndürür. " +
    "Bir görevi tamamlamadan, düzenlemeden, silmeden ya da taşımadan önce takma adını almak için önce bunu çağır. " +
    'Tarihler YYYY-MM-DD; "yarın", "bu hafta" gibi ifadeleri bağlamdaki bugünün tarihinden hesapla. Aralık en fazla ' +
    "63 gün. query başlık, not ve kategoride geçen kelimeleri arar (büyük/küçük harf ve Türkçe karakter fark etmez). " +
    "truncated: true ise aralığı ya da aramayı daralt. recurring: true tekrarlayan bir görevin o günkü örneğidir; " +
    "araçlar yalnız o günü değiştirir, tekrarın kendisini değiştiremez.",
  inputSchema: findInput.schema,
  validate(raw) {
    const parsed = findInput.parse(raw);
    if (!parsed.ok) return parsed;
    const to = parsed.value.to ?? parsed.value.from;
    const span = daysBetween(parsed.value.from, to);
    if (span < 0) return invalidInput("to", "from tarihinden önce olamaz.");
    if (span >= RANGE_MAX_DAYS) return invalidInput("to", `aralık en fazla ${RANGE_MAX_DAYS} gün olabilir; daha kısa bir aralık sor.`);
    return parsed;
  },
  async run(params, ctx) {
    const to = params.to ?? params.from;
    const status = params.status ?? "open";
    const matches: ListRow[] = [];
    let cursor: { date: string; id: string } | null = null;
    let complete = false;

    await ensureRecurringTasks(ctx, params.from, to);

    for (let page = 0; page < LIST_MAX_PAGES; page += 1) {
      const { data, error } = await ctx.db
        .rpc("list_tasks_in_date_range", {
          p_from: params.from,
          p_to: to,
          p_cursor_due_date: cursor?.date ?? null,
          p_cursor_id: cursor?.id ?? null,
          p_limit: LIST_PAGE_SIZE,
        })
        .abortSignal(ctx.signal);
      if (error) {
        logDbProblem("list", error);
        return readFailed();
      }

      const rows = (data ?? []) as ListRow[];
      for (const row of rows) {
        const statusMatches =
          status === "all" ? true : status === "done" ? isDoneStatus(row.status) : OPEN_STATUSES.has(row.status);
        if (!statusMatches) continue;
        if (params.query && !matchesQuery(params.query, [row.title, row.description, row.category])) continue;
        matches.push(row);
      }

      const last = rows.at(-1);
      if (rows.length < LIST_PAGE_SIZE || !last) {
        complete = true;
        break;
      }
      cursor = { date: last.due_date, id: last.id };
    }

    // Gün, sonra saatliler saate göre (saatsizler sonda), sonra başlık.
    const sorted = matches
      .map((row) => ({ row, start: clockFromTimestamp(row.start_time) }))
      .sort((a, b) => {
        if (a.row.due_date !== b.row.due_date) return a.row.due_date < b.row.due_date ? -1 : 1;
        if (a.start !== b.start) {
          if (a.start === null) return 1;
          if (b.start === null) return -1;
          return a.start < b.start ? -1 : 1;
        }
        return a.row.title.localeCompare(b.row.title, "tr");
      });

    const todayKey = today(ctx);
    const tasks = sorted.slice(0, FIND_TASKS_LIMIT).map(({ row, start }) => ({
      id: taskAlias(ctx, row.id),
      title: clip(row.title, TITLE_MAX),
      date: row.due_date,
      day: dayLabel(row.due_date, todayKey),
      ...compactTime(start, clockFromTimestamp(row.end_time)),
      status: row.status,
      priority: cleanPriority(row.priority),
      category: normalizeTaskCategory(row.category),
      ...(row.recurrence_id ? { recurring: true } : {}),
    }));

    const truncated = matches.length > FIND_TASKS_LIMIT || !complete;
    return ok({
      range: { from: params.from, to },
      total: matches.length,
      tasks,
      ...(truncated
        ? {
            truncated: true,
            note: complete
              ? `Toplam ${matches.length} görevden ilk ${FIND_TASKS_LIMIT} tanesi gösterildi; aralığı ya da aramayı daralt.`
              : "Aralık çok kalabalık, tamamı okunamadı; aralığı ya da aramayı daralt.",
          }
        : {}),
    });
  },
};

// =====================================================================================================================
// create_task (doğrudan yazma)
// =====================================================================================================================

const createInput = object({
  title: TITLE,
  date: dateKey({
    description: "Görevin günü. Kullanıcı gün söylemediyse bugün; göreli günleri bağlamdaki bugünden hesapla.",
  }),
  priority: optional(PRIORITY),
  start_time: optional(timeOfDay({ description: "Başlangıç saati; yalnız kullanıcı saat söylediyse." })),
  end_time: optional(timeOfDay({ description: "Bitiş saati; başlangıç saati olmadan verilmez." })),
  category: optional(CATEGORY),
  description: optional(DESCRIPTION),
});

type CreateParams = InferValidator<typeof createInput>;

const createArgs = object({
  title: string({ max: TITLE_MAX }),
  date: dateKey(),
  priority: enumOf(TASK_PRIORITIES),
  category: enumOf(TASK_CATEGORIES),
  startTime: optional(timeOfDay()),
  endTime: optional(timeOfDay()),
  description: optional(string({ max: DESCRIPTION_MAX, multiline: true })),
});

type CreateArgs = InferValidator<typeof createArgs>;

const createUndo = object({ taskId: uuid(), updatedAt: string({ max: 64 }) });

const createTask: WriteToolDefinition<CreateParams, CreateArgs> = {
  name: "create_task",
  version: 1,
  kind: "write",
  risk: "direct",
  strict: true,
  domain: "tasks",
  effect: "internal",
  description:
    "Kullanıcının istediği yeni görevi ekler; hemen uygulanır ve kullanıcı kartta geri alabilir. Yalnız kullanıcı " +
    "görev eklemeyi istediğinde kullan. Gün söylenmediyse bugünün tarihini ver; göreli günleri bağlamdaki bugünden " +
    "hesapla. Saati yalnız kullanıcı söylediyse ver; bitiş saati başlangıçsız verilemez. Birden çok görev için her " +
    "birini ayrı çağrıyla ve kendi başlığıyla ekle (aynı mesajda aynı bilgilerle ikinci çağrı yeni görev açmaz). " +
    "Tekrarlayan (her gün, her hafta) görev kuramazsın: günleri tek tek ekleme; bir kez ekle ve tekrarın uygulamadaki " +
    "görev formundan kurulabileceğini söyle. Ne ekleneceği belirsizse önce kullanıcıya sor.",
  inputSchema: createInput.schema,
  validate(raw) {
    const parsed = createInput.parse(raw);
    if (!parsed.ok) return parsed;
    const { start_time: start, end_time: end } = parsed.value;
    if (end !== undefined && start === undefined) {
      return invalidInput("end_time", "başlangıç saati (start_time) olmadan bitiş saati verilemez.");
    }
    return checkTimeOrder(start, end) ?? parsed;
  },
  async prepare(params, ctx) {
    const args: CreateArgs = {
      title: params.title,
      date: params.date,
      priority: params.priority ?? "medium",
      category: params.category ?? DEFAULT_TASK_CATEGORY,
      ...(params.start_time !== undefined ? { startTime: params.start_time } : {}),
      ...(params.end_time !== undefined ? { endTime: params.end_time } : {}),
      ...(params.description ? { description: params.description } : {}),
    };

    const lines = [whenLabel(args.date, args.startTime ?? null, args.endTime ?? null, today(ctx)), `Kategori: ${args.category}`];
    if (args.priority !== "medium") lines.push(`Öncelik: ${priorityLabel[args.priority]}`);
    if (args.description) lines.push(`Not: ${clip(args.description, 80)}`);

    return ok({ args, preview: { title: `Görev ekle: ${args.title}`, lines, warnings: [], undoable: true } });
  },
  parseArgs: (stored) => createArgs.parse(stored),
  async execute(args, ctx) {
    const labels = await loadLabels(ctx);
    if (!labels.ok) return labels;

    const { data: taskId, error } = await ctx.db
      .rpc("create_task_with_label", {
        p_title: args.title,
        p_description: args.description ?? null,
        p_category: args.category,
        p_color: labelColorFor(labels.value, args.category),
        p_priority: args.priority,
        p_due_date: args.date,
        p_start_time: args.startTime ?? null,
        p_end_time: args.endTime ?? null,
      })
      .abortSignal(ctx.signal);
    if (error || typeof taskId !== "string") {
      logDbProblem("create", error);
      return fail(TOOL_ERROR.failed, "Görev eklenemedi.");
    }

    const stamps = await readUpdatedAt(ctx, [taskId]);
    const updatedAt = stamps?.get(taskId);
    return ok({
      modelResult: {
        task: taskAlias(ctx, taskId),
        title: args.title,
        date: args.date,
        day: dayLabel(args.date, today(ctx)),
        ...compactTime(args.startTime ?? null, args.endTime ?? null),
      },
      ...(updatedAt ? { undo: { taskId, updatedAt } } : {}),
    });
  },
  async undo(payload, ctx) {
    const parsed = createUndo.parse(payload);
    if (!parsed.ok) return fail("invalid_undo", "Geri alma bilgisi geçersiz.");
    const { taskId, updatedAt } = parsed.value;

    const loaded = await loadTasks(ctx, [taskId]);
    if (!loaded.ok) return loaded;
    const task = loaded.value.tasks.get(taskId);
    // Görev zaten yok ya da silinmiş: geri almanın istediği durum bu.
    if (!isActive(task)) return ok(null);
    if (task.updatedAt !== updatedAt) return fail(TOOL_ERROR.staleRecord, STALE_MESSAGE);

    const { error } = await ctx.db.rpc("archive_task_with_progress", { p_task_id: taskId }).abortSignal(ctx.signal);
    if (error) {
      logDbProblem("archive", error);
      return fail(TOOL_ERROR.failed, "Görev geri alınamadı.");
    }
    return ok(null);
  },
};

// =====================================================================================================================
// set_task_done (doğrudan yazma)
// =====================================================================================================================

const setDoneInput = object({
  task: TASK_REF,
  done: boolean({ description: "true: tamamlandı olarak işaretle; false: yeniden yapılacak (açık) yap." }),
});

type SetDoneParams = InferValidator<typeof setDoneInput>;

const setDoneArgs = object({ taskId: uuid(), done: boolean() });
type SetDoneArgs = InferValidator<typeof setDoneArgs>;

const setDoneUndo = object({
  taskId: uuid(),
  previousStatus: enumOf(["todo", "in_progress", "done", "skipped"] as const),
  updatedAt: string({ max: 64 }),
});

const alreadyMessage = (done: boolean) =>
  done ? "Görev zaten tamamlanmış; değişiklik yapılmadı." : "Görev zaten açık (tamamlanmamış); değişiklik yapılmadı.";

const setTaskDone: WriteToolDefinition<SetDoneParams, SetDoneArgs> = {
  name: "set_task_done",
  version: 1,
  kind: "write",
  risk: "direct",
  strict: true,
  domain: "tasks",
  effect: "internal",
  description:
    "Görevi tamamlandı (done: true) ya da yeniden yapılacak (done: false) olarak işaretler; hemen uygulanır, " +
    "kullanıcı geri alabilir. task, find_tasks'ın verdiği takma addır. Hangi görev olduğu belirsizse (birden çok " +
    "aday) kullanıcıya sor.",
  inputSchema: setDoneInput.schema,
  validate: (raw) => setDoneInput.parse(raw),
  async prepare(params, ctx) {
    const resolved = await resolveActiveTask(ctx, params.task);
    if (!resolved.ok) return resolved;
    const { task } = resolved.value;
    if (isDoneStatus(task.status) === params.done) return noop(alreadyMessage(params.done));

    return ok({
      args: { taskId: task.id, done: params.done },
      preview: {
        title: `${params.done ? "Görevi tamamla" : "Görevi yeniden aç"}: ${task.title}`,
        lines: [whenLabel(task.date, task.start, task.end, today(ctx))],
        warnings: [],
        undoable: true,
      },
    });
  },
  parseArgs: (stored) => setDoneArgs.parse(stored),
  async execute(args, ctx) {
    const loaded = await loadTasks(ctx, [args.taskId]);
    if (!loaded.ok) return loaded;
    const task = loaded.value.tasks.get(args.taskId);
    if (!isActive(task)) return fail(TOOL_ERROR.notFound, NOT_FOUND_MESSAGE);

    const result = { task: taskAlias(ctx, task.id), title: task.title, done: args.done };
    // Kart hazırlandıktan sonra (onay yolu) kullanıcı aynı şeyi elle yapmış olabilir: yazma yok, geri al da yok.
    if (isDoneStatus(task.status) === args.done) {
      return ok({ modelResult: { ...result, note: "Görev zaten bu durumdaydı." } });
    }

    if (!(await setCompletion(ctx, task.id, args.done))) return fail(TOOL_ERROR.failed, "Görev güncellenemedi.");

    const updatedAt = (await readUpdatedAt(ctx, [task.id]))?.get(task.id);
    return ok({
      modelResult: result,
      ...(updatedAt ? { undo: { taskId: task.id, previousStatus: task.status, updatedAt } } : {}),
    });
  },
  async undo(payload, ctx) {
    const parsed = setDoneUndo.parse(payload);
    if (!parsed.ok) return fail("invalid_undo", "Geri alma bilgisi geçersiz.");
    const { taskId, previousStatus, updatedAt } = parsed.value;

    const loaded = await loadTasks(ctx, [taskId]);
    if (!loaded.ok) return loaded;
    const task = loaded.value.tasks.get(taskId);
    if (!isActive(task)) return fail(TOOL_ERROR.staleRecord, GONE_MESSAGE);

    const wasDone = isDoneStatus(previousStatus);
    if (isDoneStatus(task.status) === wasDone) return ok(null);
    if (task.updatedAt !== updatedAt) return fail(TOOL_ERROR.staleRecord, STALE_MESSAGE);

    // `in_progress` geri dönmez: RPC yalnız todo/done yazar.
    return (await setCompletion(ctx, taskId, wasDone)) ? ok(null) : fail(TOOL_ERROR.failed, "Görev geri alınamadı.");
  },
};

// =====================================================================================================================
// update_task (doğrudan yazma)
// =====================================================================================================================

const updateInput = object({
  task: TASK_REF,
  title: optional(TITLE),
  date: optional(dateKey({ description: "Yeni gün; göreli günleri bağlamdaki bugünden hesapla." })),
  priority: optional(PRIORITY),
  start_time: optional(
    timeOfDay({ description: "Yeni başlangıç saati. Yalnız bu verilirse görevin süresi korunur (bitiş de kayar)." }),
  ),
  end_time: optional(timeOfDay({ description: "Yeni bitiş saati; görevin başlangıç saati yoksa start_time da ver." })),
  clear_time: optional(boolean({ description: "true: görevin saatlerini kaldırır (saatsiz görev olur)." })),
  category: optional(CATEGORY),
  description: optional(
    string({ max: DESCRIPTION_MAX, min: 0, multiline: true, description: 'Yeni not; "" notu siler.' }),
  ),
});

type UpdateParams = InferValidator<typeof updateInput>;

const updateArgs = object({
  taskId: uuid(),
  title: optional(string({ max: TITLE_MAX })),
  date: optional(dateKey()),
  priority: optional(enumOf(TASK_PRIORITIES)),
  startTime: optional(timeOfDay()),
  endTime: optional(timeOfDay()),
  clearTime: optional(boolean()),
  category: optional(enumOf(TASK_CATEGORIES)),
  description: optional(string({ max: DESCRIPTION_MAX, min: 0, multiline: true })),
});

type UpdateArgs = InferValidator<typeof updateArgs>;

const updateUndo = object({
  taskId: uuid(),
  updatedAt: string({ max: 64 }),
  before: object({
    title: optional(string({ max: 4000, multiline: true })),
    date: optional(dateKey()),
    start: optional(nullable(timeOfDay())),
    end: optional(nullable(timeOfDay())),
    priority: optional(enumOf(TASK_PRIORITIES)),
    category: optional(string({ max: 200 })),
    description: optional(string({ max: 6000, min: 0, multiline: true })),
  }),
});

type UpdateBefore = InferValidator<typeof updateUndo>["before"];
type FieldKey = "title" | "date" | "time" | "priority" | "category" | "description";

/**
 * İstenen değişiklikleri mevcut alanlara uygular. Saat kuralları: `clearTime` iki saati de kaldırır; yalnız başlangıç
 * verilirse süre korunur (bitiş kayar, gün sonunda 23:59'da durur); yalnız bitiş verilirse görevin başlangıcı olmalıdır.
 */
function mergeChanges(current: TaskFields, changes: UpdateArgs): Result<TaskFields> {
  let { start, end } = current;

  if (changes.clearTime) {
    start = null;
    end = null;
  } else if (changes.startTime !== undefined) {
    const nextStart = changes.startTime;
    if (changes.endTime !== undefined) {
      end = changes.endTime;
    } else if (end !== null) {
      end =
        start !== null
          ? minutesToClock(clockToMinutes(nextStart) + Math.max(0, clockToMinutes(end) - clockToMinutes(start)))
          : clockToMinutes(end) >= clockToMinutes(nextStart)
            ? end
            : null;
    }
    start = nextStart;
  } else if (changes.endTime !== undefined) {
    if (start === null) return invalidInput("end_time", "görevin başlangıç saati yok; bitişle birlikte start_time da ver.");
    end = changes.endTime;
  }

  if (start !== null && end !== null && clockToMinutes(end) < clockToMinutes(start)) {
    return invalidInput("end_time", "bitiş saati başlangıçtan önce olamaz.");
  }

  return ok({
    title: changes.title ?? current.title,
    description: changes.description ?? current.description,
    priority: changes.priority ?? current.priority,
    date: changes.date ?? current.date,
    category: changes.category ?? current.category,
    start,
    end,
  });
}

function changedKeys(before: TaskFields, after: TaskFields): FieldKey[] {
  const keys: FieldKey[] = [];
  if (before.title !== after.title) keys.push("title");
  if (before.date !== after.date) keys.push("date");
  if (before.start !== after.start || before.end !== after.end) keys.push("time");
  if (before.priority !== after.priority) keys.push("priority");
  if (!sameLabelName(before.category, after.category)) keys.push("category");
  if (before.description !== after.description) keys.push("description");
  return keys;
}

function diffRows(before: TaskFields, after: TaskFields, keys: readonly FieldKey[], todayKey: string): ActionDiffRow[] {
  const note = (text: string) => (text ? clip(text, 60) : null);
  return keys.map((key) => {
    switch (key) {
      case "title":
        return { label: "Başlık", before: before.title, after: after.title };
      case "date":
        return { label: "Gün", before: dayLabel(before.date, todayKey), after: dayLabel(after.date, todayKey) };
      case "time":
        return { label: "Saat", before: timeRangeLabel(before.start, before.end), after: timeRangeLabel(after.start, after.end) };
      case "priority":
        return { label: "Öncelik", before: priorityLabel[before.priority], after: priorityLabel[after.priority] };
      case "category":
        return { label: "Kategori", before: before.category, after: after.category };
      case "description":
        return { label: "Not", before: note(before.description), after: note(after.description) };
    }
  });
}

/** Geri al için değişen alanların eski değerleri (değişmeyenler geri alırken görevin o anki halinden alınır). */
function beforeSnapshot(before: TaskFields, keys: readonly FieldKey[]): UpdateBefore {
  const has = (key: FieldKey) => keys.includes(key);
  return {
    ...(has("title") ? { title: before.title } : {}),
    ...(has("date") ? { date: before.date as TaskDateKey } : {}),
    ...(has("time") ? { start: before.start, end: before.end } : {}),
    ...(has("priority") ? { priority: before.priority } : {}),
    ...(has("category") ? { category: before.category } : {}),
    ...(has("description") ? { description: before.description } : {}),
  };
}

function applyBefore(current: TaskFields, before: UpdateBefore): TaskFields {
  return {
    title: before.title ?? current.title,
    description: before.description ?? current.description,
    priority: before.priority ?? current.priority,
    date: before.date ?? current.date,
    category: before.category ?? current.category,
    start: before.start !== undefined ? before.start : current.start,
    end: before.end !== undefined ? before.end : current.end,
  };
}

const updateTask: WriteToolDefinition<UpdateParams, UpdateArgs> = {
  name: "update_task",
  version: 1,
  kind: "write",
  risk: "direct",
  strict: true,
  domain: "tasks",
  effect: "internal",
  description:
    "Tek bir görevin başlığını, gününü, saatini, önceliğini, kategorisini ya da notunu değiştirir; yalnız değişecek " +
    "alanları gönder. Hemen uygulanır, kullanıcı geri alabilir. task, find_tasks'ın verdiği takma addır. Yalnız " +
    'start_time verilirse süre korunur. clear_time: true saatleri kaldırır; description: "" notu siler. Birden çok ' +
    "görevi aynı güne taşımak için move_tasks kullan. Görev ya da istenen değişiklik belirsizse kullanıcıya sor.",
  inputSchema: updateInput.schema,
  validate(raw) {
    const parsed = updateInput.parse(raw);
    if (!parsed.ok) return parsed;
    const params = parsed.value;
    const hasTime = params.start_time !== undefined || params.end_time !== undefined;
    if (params.clear_time === true && hasTime) {
      return invalidInput("clear_time", "saat verilirken clear_time kullanılmaz; ya saatleri ver ya da kaldır.");
    }
    const hasChange =
      params.title !== undefined ||
      params.date !== undefined ||
      params.priority !== undefined ||
      params.category !== undefined ||
      params.description !== undefined ||
      hasTime ||
      params.clear_time === true;
    if (!hasChange) return invalidInput("", "Değiştirilecek en az bir alan ver.");
    return checkTimeOrder(params.start_time, params.end_time) ?? parsed;
  },
  async prepare(params, ctx) {
    const resolved = await resolveActiveTask(ctx, params.task);
    if (!resolved.ok) return resolved;
    const { task } = resolved.value;
    const current = fieldsOf(task);
    if (!current) return fail(TOOL_ERROR.notFound, "Görevin günü yok; bu görev buradan düzenlenemez.");

    const args: UpdateArgs = {
      taskId: task.id,
      ...(params.title !== undefined ? { title: params.title } : {}),
      ...(params.date !== undefined ? { date: params.date } : {}),
      ...(params.priority !== undefined ? { priority: params.priority } : {}),
      ...(params.start_time !== undefined ? { startTime: params.start_time } : {}),
      ...(params.end_time !== undefined ? { endTime: params.end_time } : {}),
      ...(params.clear_time === true ? { clearTime: true } : {}),
      ...(params.category !== undefined ? { category: params.category } : {}),
      ...(params.description !== undefined ? { description: params.description } : {}),
    };

    const merged = mergeChanges(current, args);
    if (!merged.ok) return merged;
    const keys = changedKeys(current, merged.value);
    if (keys.length === 0) return noop("Görev zaten bu şekilde; değişiklik yapılmadı.");

    // Değişen eski metin çok uzunsa geri al yükü DB'ye sığmaz: kart baştan "geri alınamaz" gösterir.
    const undoable = utf8Length(JSON.stringify(beforeSnapshot(current, keys))) <= UNDO_BEFORE_BUDGET_BYTES;

    return ok({
      args,
      preview: {
        title: `Görevi düzenle: ${task.title}`,
        lines: task.recurring ? [SINGLE_OCCURRENCE_LINE] : [],
        diff: diffRows(current, merged.value, keys, today(ctx)),
        warnings: undoable ? [] : ["Eski not çok uzun olduğu için bu değişiklik geri alınamaz."],
        undoable,
      },
    });
  },
  parseArgs: (stored) => updateArgs.parse(stored),
  async execute(args, ctx) {
    // Taze okuma üzerine birleştirilir: onay yolunda kart beklerken yapılan başka değişiklikler ezilmez.
    const loaded = await loadTasks(ctx, [args.taskId]);
    if (!loaded.ok) return loaded;
    const task = loaded.value.tasks.get(args.taskId);
    if (!isActive(task)) return fail(TOOL_ERROR.notFound, NOT_FOUND_MESSAGE);
    const current = fieldsOf(task);
    if (!current) return fail(TOOL_ERROR.notFound, "Görevin günü yok; bu görev buradan düzenlenemez.");

    const merged = mergeChanges(current, args);
    if (!merged.ok) return merged;
    const next = merged.value;
    const keys = changedKeys(current, next);
    const todayKey = today(ctx);
    const result = {
      task: taskAlias(ctx, task.id),
      title: next.title,
      date: next.date,
      day: dayLabel(next.date, todayKey),
      ...compactTime(next.start, next.end),
    };
    if (keys.length === 0) return ok({ modelResult: { ...result, note: "Görev zaten bu şekildeydi." } });

    if (!(await writeTask(ctx, task.id, next, labelColorFor(loaded.value.labels, next.category)))) {
      return fail(TOOL_ERROR.failed, "Görev kaydedilemedi.");
    }

    const updatedAt = (await readUpdatedAt(ctx, [task.id]))?.get(task.id);
    return ok({
      modelResult: { ...result, changed: keys },
      ...(updatedAt ? { undo: { taskId: task.id, updatedAt, before: beforeSnapshot(current, keys) } } : {}),
    });
  },
  async undo(payload, ctx) {
    const parsed = updateUndo.parse(payload);
    if (!parsed.ok) return fail("invalid_undo", "Geri alma bilgisi geçersiz.");
    const { taskId, updatedAt, before } = parsed.value;

    const loaded = await loadTasks(ctx, [taskId]);
    if (!loaded.ok) return loaded;
    const task = loaded.value.tasks.get(taskId);
    if (!isActive(task)) return fail(TOOL_ERROR.staleRecord, GONE_MESSAGE);
    const current = fieldsOf(task);
    if (!current) return fail(TOOL_ERROR.staleRecord, STALE_MESSAGE);

    const restored = applyBefore(current, before);
    if (changedKeys(current, restored).length === 0) return ok(null);
    if (task.updatedAt !== updatedAt) return fail(TOOL_ERROR.staleRecord, STALE_MESSAGE);

    // Eski kategorinin etiket rengi şu anki haliyle geçirilir (arada etiket rengi değiştiyse ezilmez).
    const color = labelColorFor(loaded.value.labels, restored.category);
    return (await writeTask(ctx, taskId, restored, color)) ? ok(null) : fail(TOOL_ERROR.failed, "Görev geri alınamadı.");
  },
};

// =====================================================================================================================
// delete_task (onaylı yazma)
// =====================================================================================================================

const deleteInput = object({ task: TASK_REF });
type DeleteParams = InferValidator<typeof deleteInput>;

const deleteArgs = object({ taskId: uuid(), expectedUpdatedAt: string({ max: 64 }) });
type DeleteArgs = InferValidator<typeof deleteArgs>;

const deleteUndo = object({ taskId: uuid() });

const deleteTask: WriteToolDefinition<DeleteParams, DeleteArgs> = {
  name: "delete_task",
  version: 1,
  kind: "write",
  risk: "approval",
  domain: "tasks",
  effect: "internal",
  description:
    "Görevi siler. Kullanıcıya onay kartı gösterilir; kullanıcı onaylamadan silinmez, onaydan sonra geri alınabilir. " +
    "Yalnız kullanıcı açıkça silmek istediğinde kullan; task, find_tasks'ın verdiği takma addır. Hangi görev olduğu " +
    "belirsizse önce kullanıcıya sor.",
  inputSchema: deleteInput.schema,
  validate: (raw) => deleteInput.parse(raw),
  async prepare(params, ctx) {
    const resolved = await resolveActiveTask(ctx, params.task);
    if (!resolved.ok) return resolved;
    const { task } = resolved.value;
    const done = isDoneStatus(task.status);

    return ok({
      args: { taskId: task.id, expectedUpdatedAt: task.updatedAt },
      preview: {
        title: `Görevi sil: ${task.title}`,
        lines: [
          whenLabel(task.date, task.start, task.end, today(ctx)),
          `Kategori: ${task.category}`,
          ...(done ? ["Durum: tamamlandı"] : []),
          ...(task.recurring ? [SINGLE_OCCURRENCE_DELETE_LINE] : []),
        ],
        warnings: done ? ["Tamamlanmış bir görev; silinince kazandırdığı XP de düşer."] : [],
        undoable: true,
      },
    });
  },
  parseArgs: (stored) => deleteArgs.parse(stored),
  async execute(args, ctx) {
    const loaded = await loadTasks(ctx, [args.taskId]);
    if (!loaded.ok) return loaded;
    const task = loaded.value.tasks.get(args.taskId);
    if (!isActive(task)) return fail(TOOL_ERROR.notFound, "Görev bulunamadı; zaten silinmiş olabilir.");
    // Kart gösterildikten sonra görev değiştiyse onaylanan şey artık o görev değildir: silinmez.
    if (task.updatedAt !== args.expectedUpdatedAt) {
      return fail(TOOL_ERROR.staleRecord, "Görev kart hazırlandıktan sonra değişti; silinmedi. Gerekirse yeniden iste.");
    }

    const { error } = await ctx.db.rpc("archive_task_with_progress", { p_task_id: task.id }).abortSignal(ctx.signal);
    if (error) {
      logDbProblem("archive", error);
      return fail(TOOL_ERROR.failed, "Görev silinemedi.");
    }
    return ok({ modelResult: { deleted: taskAlias(ctx, task.id), title: task.title }, undo: { taskId: task.id } });
  },
  async undo(payload, ctx) {
    const parsed = deleteUndo.parse(payload);
    if (!parsed.ok) return fail("invalid_undo", "Geri alma bilgisi geçersiz.");
    const { taskId } = parsed.value;

    const loaded = await loadTasks(ctx, [taskId]);
    if (!loaded.ok) return loaded;
    const task = loaded.value.tasks.get(taskId);
    if (!task) return fail(TOOL_ERROR.notFound, "Görev artık yok; geri getirilemedi.");
    // Zaten geri gelmiş (başka bir yoldan ya da önceki deneme): geri almanın istediği durum bu.
    if (task.status !== "archived") return ok(null);

    const { error } = await ctx.db.rpc("restore_task_with_progress", { p_task_id: taskId }).abortSignal(ctx.signal);
    if (error) {
      logDbProblem("restore", error);
      return fail(TOOL_ERROR.failed, "Görev geri getirilemedi.");
    }
    return ok(null);
  },
};

// =====================================================================================================================
// move_tasks (onaylı, toplu yazma)
// =====================================================================================================================

const moveInput = object({
  tasks: arrayOf(TASK_REF, { min: 2, max: MOVE_MAX_TASKS, description: "Taşınacak görevlerin takma adları." }),
  date: dateKey({ description: "Yeni gün; göreli günleri bağlamdaki bugünden hesapla." }),
});
type MoveParams = InferValidator<typeof moveInput>;

const moveArgs = object({
  taskIds: arrayOf(uuid(), { min: 1, max: MOVE_MAX_TASKS }),
  date: dateKey(),
});
type MoveArgs = InferValidator<typeof moveArgs>;

const moveUndo = object({
  items: arrayOf(object({ taskId: uuid(), from: dateKey(), updatedAt: string({ max: 64 }) }), { min: 1, max: MOVE_MAX_TASKS }),
});

/** Kart en fazla 8 satır gösterir (omurga sınırı): sığmayan görevler son satırda özetlenir. */
const MOVE_PREVIEW_LINES = 8;

const moveTasks: WriteToolDefinition<MoveParams, MoveArgs> = {
  name: "move_tasks",
  version: 1,
  kind: "write",
  risk: "approval",
  domain: "tasks",
  effect: "internal",
  // 20 görev × (RPC + XP yeniden hesabı) sırayla yazılır; varsayılan 10 sn sınırı dar kalabilir.
  timeoutMs: 25_000,
  description:
    "2-20 görevi aynı güne taşır (saatleri korunur). Kullanıcıya onay kartı gösterilir; onaylanmadan taşınmaz. " +
    "tasks, find_tasks'ın verdiği takma adlardır. Tek görev için update_task kullan.",
  inputSchema: moveInput.schema,
  validate(raw) {
    const parsed = moveInput.parse(raw);
    if (!parsed.ok) return parsed;
    const unique = [...new Set(parsed.value.tasks.map(normalizeRefAlias))];
    if (unique.length < 2) return invalidInput("tasks", "en az iki farklı görev ver; tek görev için update_task kullan.");
    return ok({ ...parsed.value, tasks: unique });
  },
  async prepare(params, ctx) {
    const ids: string[] = [];
    for (const alias of params.tasks) {
      const id = resolveRef(ctx.turn.refs, "task", alias);
      if (!id.ok) return id;
      ids.push(id.value);
    }

    const loaded = await loadTasks(ctx, ids);
    if (!loaded.ok) return loaded;
    const tasks: TaskState[] = [];
    for (const [index, id] of ids.entries()) {
      const task = loaded.value.tasks.get(id);
      if (!isActive(task)) return fail(TOOL_ERROR.notFound, `${params.tasks[index]} bulunamadı; silinmiş olabilir.`);
      tasks.push(task);
    }

    const toMove = tasks.filter((task) => task.date !== params.date);
    const already = tasks.filter((task) => task.date === params.date);
    const todayKey = today(ctx);
    if (toMove.length === 0) return noop("Görevlerin hepsi zaten o günde; değişiklik yapılmadı.");

    const alreadyLine = already.length > 0 ? clip(`Zaten o günde: ${already.map((task) => task.title).join(", ")}`, 140) : null;
    const recurringLine = toMove.some((task) => task.recurring) ? SINGLE_OCCURRENCE_MOVE_LINE : null;
    const budget = MOVE_PREVIEW_LINES - (alreadyLine ? 1 : 0) - (recurringLine ? 1 : 0);
    const shown = toMove.length <= budget ? toMove : toMove.slice(0, budget - 1);
    const rest = toMove.slice(shown.length);
    const lines = [
      ...shown.map((task) => `${clip(task.title, 70)} · ${whenLabel(task.date, task.start, task.end, todayKey)}`),
      ...(rest.length > 0 ? [clip(`ve ${rest.length} görev daha: ${rest.map((task) => task.title).join(", ")}`, 140)] : []),
      ...(alreadyLine ? [alreadyLine] : []),
      ...(recurringLine ? [recurringLine] : []),
    ];

    return ok({
      args: { taskIds: toMove.map((task) => task.id), date: params.date },
      preview: {
        title: `${toMove.length} görevi taşı: ${dayLabel(params.date, todayKey)}`,
        lines,
        warnings: [],
        undoable: true,
      },
    });
  },
  parseArgs: (stored) => moveArgs.parse(stored),
  async execute(args, ctx) {
    const loaded = await loadTasks(ctx, args.taskIds);
    if (!loaded.ok) return loaded;

    const moved: { id: string; from: string; title: string }[] = [];
    const unchanged: { alias: string; title: string }[] = [];
    const failed: { task: string; reason: string; title: string }[] = [];

    // Sırayla: görev RPC'leri kullanıcı başına kilit alır (paralel yazma zaten sıraya girer), kısmi sonuç belirli kalır.
    for (const id of args.taskIds) {
      const alias = taskAlias(ctx, id);
      const task = loaded.value.tasks.get(id);
      const title = task?.title ?? "Silinmiş görev";
      if (ctx.signal.aborted) {
        failed.push({ task: alias, reason: "denenmedi", title });
        continue;
      }
      const fields = isActive(task) ? fieldsOf(task) : null;
      if (!fields) {
        failed.push({ task: alias, reason: "bulunamadı", title });
        continue;
      }
      if (fields.date === args.date) {
        unchanged.push({ alias, title });
        continue;
      }
      const color = labelColorFor(loaded.value.labels, fields.category);
      if (await writeTask(ctx, id, { ...fields, date: args.date }, color)) moved.push({ id, from: fields.date, title });
      else failed.push({ task: alias, reason: "kaydedilemedi", title });
    }

    if (moved.length === 0 && failed.length > 0) {
      return fail(TOOL_ERROR.failed, unchanged.length > 0 ? "Görevler taşınamadı (bazıları zaten o gündeydi)." : "Görevler taşınamadı.");
    }

    const stamps = moved.length > 0 ? await readUpdatedAt(ctx, moved.map((item) => item.id)) : null;
    const items = moved.flatMap((item) => {
      const updatedAt = stamps?.get(item.id);
      return updatedAt ? [{ taskId: item.id, from: item.from, updatedAt }] : [];
    });
    const day = dayLabel(args.date, today(ctx));
    const names = (list: readonly { title: string }[]) => list.map((item) => item.title).join(", ");

    return ok({
      modelResult: {
        date: args.date,
        day,
        moved: moved.map((item) => taskAlias(ctx, item.id)),
        ...(unchanged.length > 0 ? { already_on_date: unchanged.map((item) => item.alias) } : {}),
        ...(failed.length > 0
          ? {
              failed: failed.map(({ task, reason }) => ({ task, reason })),
              note: `${moved.length} görev taşındı, ${failed.length} görev taşınamadı.`,
            }
          : {}),
      },
      // Uygulanan sonucun kartı: kaç görev taşındı, hangileri atlandı (kısmi sonuç). Başlıklar kullanıcının kendi verisi.
      card: {
        title: moved.length > 0 ? `${moved.length} görev taşındı: ${day}` : `Görevler zaten o gündeydi: ${day}`,
        lines: [
          ...(moved.length > 0 ? [`Taşınan: ${names(moved)}`] : []),
          ...(unchanged.length > 0 ? [`Zaten o gündeydi: ${names(unchanged)}`] : []),
        ],
        warnings:
          failed.length > 0
            ? [`${failed.length} görev taşınamadı: ${failed.map((item) => `${item.title} (${item.reason})`).join(", ")}`]
            : [],
      },
      // Taşınanların hepsinin damgası okunamadıysa kısmi geri al vermek yanıltıcı olur: geri alınamaz kaydedilir.
      ...(items.length === moved.length && items.length > 0 ? { undo: { items } } : {}),
    });
  },
  async undo(payload, ctx) {
    const parsed = moveUndo.parse(payload);
    if (!parsed.ok) return fail("invalid_undo", "Geri alma bilgisi geçersiz.");
    const { items } = parsed.value;

    const loaded = await loadTasks(ctx, items.map((item) => item.taskId));
    if (!loaded.ok) return loaded;

    let restored = 0;
    let stale = 0;
    let failedWrites = 0;
    for (const item of items) {
      const task = loaded.value.tasks.get(item.taskId);
      const fields = isActive(task) ? fieldsOf(task) : null;
      if (!task || !fields) {
        stale += 1;
        continue;
      }
      // Zaten eski gününde (önceki deneme ya da elle): geri almanın istediği durum bu.
      if (fields.date === item.from) {
        restored += 1;
        continue;
      }
      if (task.updatedAt !== item.updatedAt) {
        stale += 1;
        continue;
      }
      if (await writeTask(ctx, task.id, { ...fields, date: item.from }, labelColorFor(loaded.value.labels, fields.category))) {
        restored += 1;
      } else {
        failedWrites += 1;
      }
    }

    if (stale === 0 && failedWrites === 0) return ok(null);
    const summary = `${items.length} görevden ${restored} tanesi eski gününe alındı`;
    if (stale > 0) {
      return fail(TOOL_ERROR.staleRecord, `${summary}; ${stale} görev sonradan değiştiği için geri alınmadı.`);
    }
    return fail(TOOL_ERROR.failed, `${summary}; ${failedWrites} görev kaydedilemedi, tekrar denenebilir.`);
  },
};

// =====================================================================================================================
// Dışa aktarım (kayıt defteri sırası: okuma, doğrudan yazmalar, onaylı yazmalar)
// =====================================================================================================================

export const TASK_TOOLS: AnyToolDefinition[] = [findTasks, createTask, setTaskDone, updateTask, deleteTask, moveTasks];
