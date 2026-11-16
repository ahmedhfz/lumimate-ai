"use client";

import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isTaskDateKey, type DataResult, type MutationResult } from "@lumimate/shared";
import { getTaskListRange } from "@/lib/features/date/range";
import { taskFailureMessage, taskFailureToastText, type TaskAction } from "@/lib/features/tasks/feedback";
import {
  createTaskMutationController,
  type TaskMutationApi,
  type TaskMutationController,
} from "@/lib/features/tasks/mutation-controller";
import { createSerialQueue } from "@/lib/features/tasks/mutation-queue";
import { createOptimisticJournal, createTaskIdRegistry, type ListTransform } from "@/lib/features/tasks/optimistic";
import { getTodayDateKey } from "@/lib/task-data";
import type { AppTask, TaskFormValues } from "@/lib/task-data";
import type { TaskRecurrenceTemplate } from "@/lib/features/tasks/types";
import {
  type DashboardProfile,
  type TaskAnalytics,
  type TaskQueryRange,
  createTask,
  deleteTask,
  ensureRecurringTasks,
  fetchDashboardProfile,
  fetchTaskAnalytics,
  fetchTaskBundle,
  fetchTaskRecurrence,
  restoreTask,
  stopTaskRecurrence,
  toggleTaskStatus,
  updateTask,
  updateTaskRecurrence,
} from "@/lib/dashboard-data";
import { createClient } from "@/lib/supabase/client";
import { PROFILE_CHANGED_EVENT } from "@/lib/events";
import { isOnline, onReconnect } from "@/lib/offline/connectivity";
import { ONLINE_REQUIRED_MESSAGE, RECURRING_ONLINE_MESSAGE, SESSION_REQUIRED_MESSAGE } from "@/lib/offline/messages";
import { readCache, writeCache } from "@/lib/offline/read-cache";
import { useOfflineRuntime, useReportDataAge } from "@/lib/offline/use-offline";

type DataStatus = DataResult<unknown>["status"];

// Çevrimdışı okuma: her okuma önce cihazdaki son veriyi gösterir (o aralık/ekran henüz gösterilmiyorsa), sonra ağdan
// tazeler ve başarılı sonucu önbelleğe yazar (lib/offline/read-cache.ts). Ağdan okunamazsa önbellekteki veri kalır ve
// `stale` olur; kabuktaki şerit "Son güncelleme …" gösterir (`syncedAt`: verinin sunucudan alındığı an).
const tasksCacheKey = (range: TaskQueryRange) => `tasks:${range.from}:${range.to}`;
const ANALYTICS_CACHE_KEY = "analytics";
const PROFILE_CACHE_KEY = "profile";

/**
 * Sunucuda başarısız olan kaydetmenin bildirimi (görev ekleme, düzenleme, erteleme). Kaydetme iyimser olduğu için
 * panel çoktan kapanmıştır; bildirimi TaskNoticeToast "Tekrar dene"li hata toast'ı olarak gösterir. Aynı türden art
 * arda gelen hatalar (ör. toplu erteleme) tek bildirimde birleşir; "Tekrar dene" hepsini yeniden dener.
 */
export type TaskNotice = {
  id: number;
  action: TaskAction;
  count: number;
  text: string;
  retry: () => void;
};

type TaskDataState = {
  tasks: AppTask[];
  loading: boolean;
  dataStatus: DataStatus;
  error: string;
  /** Geri alınabilir son silme: silme anında (iyimser) dolar, toast kapanınca ya da yeni silmede değişir. */
  deletedTask: AppTask | null;
  /** `tasks` listesinin yüklendiği aralık (ilk yükleme bitene kadar null). */
  loadedRange: TaskQueryRange | null;
  taskNotice: TaskNotice | null;
  /** Gösterilen listenin sunucudan alındığı an (önbellekten gösteriliyorsa önbelleğe yazıldığı an). */
  syncedAt: number | null;
  /** Son tazeleme düştü ya da liste önbellekten: veri bayat olabilir ("Son güncelleme …"). */
  stale: boolean;
};

/** Yüklü aralık bugünü içermiyorsa bugünün ayı için ayrı tutulan anlık görüntü (bkz. todayRangeTasks). */
type TodaySnapshot = {
  range: TaskQueryRange;
  tasks: AppTask[];
  status: DataStatus;
};

export type SaveTaskOptions = {
  /** Hata bildiriminin dili; verilmezse görev kimliğine göre "create" ya da "update". */
  intent?: Extract<TaskAction, "create" | "update" | "postpone" | "move">;
};

/** Sessiz silmenin (dropTask) tutamacı: silinen görevin silmeden önceki hâli ve sunucu sonucu. */
export type TaskDrop = {
  /** Görev listede yoksa ya da internet yoksa null (istek gitmez). */
  task: AppTask | null;
  settled: Promise<MutationResult<void>>;
};

type DashboardTasksApi = TaskDataState & {
  /**
   * Bugünü içeren bir aralığın görevleri: yüklü aralık bugünü kapsıyorsa `tasks` (iyimser güncellemeler dahil),
   * kapsamıyorsa (ör. Plan başka bir haftada/ayda) bugünün ayı için ayrıca yüklenen liste. Kabuk (Lumi önerileri,
   * komut paletinin "bugün" listesi) bunu kullanır; aktif aralık hangi sayfada olursa olsun bugünü doğru anlatır.
   */
  todayRangeTasks: AppTask[];
  /** todayRangeTasks durumu; yalnız "ready" iken bugüne dair sonuç çıkarılır. */
  todayRangeStatus: DataStatus;
  /**
   * todayRangeTasks'ın kapsadığı tarih aralığı (henüz yoksa null). Bugün'ün "Dünden kalanlar"ı yalnız aralık bugünden
   * önceki pencereyi tamamen kapsıyorsa gösterilir (eksik liste "kalan yok" sanılmaz).
   */
  todayRange: TaskQueryRange | null;
  reload: (options?: { showLoading?: boolean; range?: TaskQueryRange }) => Promise<void>;
  ensureRange: (range: TaskQueryRange) => void;
  /**
   * İyimser kaydetme: değişiklik listeye hemen uygulanır ve sonuç sunucuyu beklemeden döner (panel hemen kapanır).
   * Yalnız yerel doğrulama hatası (geçersiz tarih) `ok: false` döner. Sunucu hatasında değişiklik geri alınır ve
   * `taskNotice` yayımlanır ("Tekrar dene"li toast). Yeni (tekrarsız) görev çevrimdışıyken de eklenir: kalıcı kuyrukta
   * bekler ve istemcinin ürettiği kimlikle yazılır. Düzenleme, erteleme ve tekrarlı ekleme internet ister; çevrimdışıyken
   * değişiklik yapılmadan `ok: false` ("İnternet gerekli") döner.
   */
  saveTask: (values: TaskFormValues, taskId?: string, options?: SaveTaskOptions) => Promise<MutationResult<void>>;
  /**
   * İyimser tamamla/yeniden aç; sonuç sunucu cevabıyla döner, hatada değişiklik geri alınmış olur. Çevrimdışıyken kalıcı
   * kuyrukta bekler (sonuç bağlantı gelince döner); bekleyip sonradan reddedilen yazma "Gönderilemedi" listesindedir.
   */
  toggleTask: (task: AppTask) => Promise<MutationResult<void>>;
  /**
   * İyimser silme: görev listeden hemen kalkar ve `deletedTask` aynı anda dolar ("Geri al" toast'ı hemen çıkar).
   * Sonuç sunucu cevabıyla döner; hatada görev geri gelir ve `deletedTask` temizlenir.
   */
  deleteTask: (taskId: string) => Promise<MutationResult<void>>;
  /** `deletedTask`'ı iyimser geri yükler (görev listeye hemen döner); hatada yeniden kalkar. */
  undoDeleteTask: () => Promise<MutationResult<void>>;
  /**
   * Sessiz silme (Bugün'deki "Bırak"): `deleteTask` gibi iyimserdir ama `deletedTask` dolmaz, genel "Görev silindi"
   * toast'ı çıkmaz. Çağıran birden çok görevi tek "Geri al"lı toast'la duyurur ve geri almayı `restoreTask` ile yapar.
   * İnternet yoksa ya da görev listede değilse `task` null döner ve istek gitmez.
   */
  dropTask: (taskId: string) => TaskDrop;
  /** Sessiz silinen görevi iyimser geri yükler (görev listeye hemen döner); hatada yeniden kalkar. */
  restoreTask: (task: AppTask) => Promise<MutationResult<void>>;
  /** Verilirse yalnız o silme hâlâ güncelse temizler (eski toast'ın kapanışı yeni silmeyi silmez). */
  dismissDeletedTask: (task?: AppTask | null) => void;
  /** Bildirim gösterildi/kapandı; yalnız aynı kimlikteki bildirim temizlenir. */
  dismissTaskNotice: (id: number) => void;
  /**
   * Görevin tekrarını durdurur (sunucu onaylı, iyimser değil): yarından itibaren dokunulmamış örnekler kalkar; geçmiş,
   * bugün, tamamlanan ve elle değiştirilen örnekler kalır. Kaldırılan örnek sayısını döner; hatayı çağıran gösterir.
   */
  stopRecurrence: (task: AppTask) => Promise<MutationResult<number>>;
  /** Kuralı günceller (sunucu onaylı); örnekler kuyruk boşalınca yeniden okunur. Hatayı çağıran gösterir. */
  updateRecurrence: (recurrenceId: string, values: TaskFormValues) => Promise<MutationResult<void>>;
  /** Kuralın şablonunu okur (kural düzenleme formu). */
  loadRecurrence: (recurrenceId: string) => Promise<DataResult<TaskRecurrenceTemplate>>;
};

type DashboardAnalyticsApi = {
  analytics: TaskAnalytics | null;
  loading: boolean;
  dataStatus: DataStatus;
  error: string;
  /** Analitiğin sunucudan alındığı an; `stale`: son tazeleme düştü ya da veri önbellekten. */
  syncedAt: number | null;
  stale: boolean;
  reload: () => Promise<void>;
};

type ProfileChangedEventDetail = {
  source?: symbol;
};

const dashboardTasksContext = createContext<DashboardTasksApi | null>(null);
const dashboardProfileContext = createContext<DashboardProfile | null | undefined>(undefined);
const dashboardProfileReloadContext = createContext<(() => Promise<void>) | null>(null);
const dashboardAnalyticsContext = createContext<DashboardAnalyticsApi | null>(null);

function getDefaultTaskRange(todayKey: string = getTodayDateKey()): TaskQueryRange {
  // Plan ve Gün Akışı da aynı yardımcıyı kullanır: bugünün ayında aralıkları bununla aynıdır (geçişte istek atılmaz).
  // Aralık "Dünden kalanlar" penceresini (bugünden önceki 7 gün) her zaman kapsar.
  return getTaskListRange(todayKey, todayKey);
}

function isSameRange(left: TaskQueryRange, right: TaskQueryRange) {
  return left.from === right.from && left.to === right.to;
}

function rangeIncludes(range: TaskQueryRange, dateKey: string) {
  return range.from <= dateKey && dateKey <= range.to;
}

const noTasks: AppTask[] = [];

function getResultError<T>(result: DataResult<T>) {
  return result.status === "error" ? result.error : result.status === "incomplete" ? result.reason : "";
}

const DAY_CHECK_INTERVAL_MS = 60_000;

/**
 * Sekmeye dönünce ve açık kalan sekmede gün değişince `refresh` çağrılır (beslenme kancasıyla aynı desen): arka planda
 * gece geçiren PWA ertesi gün dünkü görevleri/seriyi göstermez, başka cihazdaki değişiklikler de gelir.
 */
function useRefreshOnReturn(refresh: () => void) {
  useEffect(() => {
    let dayKey = getTodayDateKey();
    const run = () => {
      dayKey = getTodayDateKey();
      refresh();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") run();
    };
    const interval = window.setInterval(() => {
      if (getTodayDateKey() !== dayKey) run();
    }, DAY_CHECK_INTERVAL_MS);

    document.addEventListener("visibilitychange", handleVisibility);
    // Bağlantı geri gelince de (çevrimdışıyken gösterilen bayat veri) tazelenir.
    const offReconnect = onReconnect(run);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(interval);
      offReconnect();
    };
  }, [refresh]);
}

/** Görev servislerinin tarayıcı istemcisiyle bağlanmış hâli (denetleyicinin sunucu sınırı). */
const supabaseTaskApi: TaskMutationApi = {
  create: (values) => createTask(createClient(), values),
  update: (id, values) => updateTask(createClient(), id, values),
  setCompletion: (task) => toggleTaskStatus(createClient(), task),
  archive: (id) => deleteTask(createClient(), id),
  restore: (task) => restoreTask(createClient(), task),
  stopRecurrence: (recurrenceId) => stopTaskRecurrence(createClient(), recurrenceId),
  updateRecurrence: (recurrenceId, values) => updateTaskRecurrence(createClient(), recurrenceId, values),
};

/**
 * Okunan aralıktaki tekrar örneklerini sunucuda üretir (ensure_recurring_tasks). Bugünü ya da ileriyi kapsayan her
 * aralık oturumda gün başına bir kez istenir: kural yazmaları zaten bugün + 92 güne kadar üretir, burada yalnız
 * günün ilerlemesiyle açılan pencere doldurulur. Hata listeyi engellemez (konsola yazılır, sonraki okuma yeniden dener).
 * Eklenen örnek sayısını döner.
 */
async function ensureRecurrenceRanges(ranges: TaskQueryRange[], todayKey: string, ensured: Set<string>) {
  const pending = ranges.filter((range) => range.to >= todayKey && !ensured.has(`${todayKey}|${range.from}|${range.to}`));
  if (pending.length === 0) return 0;
  const counts = await Promise.all(
    pending.map(async (range) => {
      const result = await ensureRecurringTasks(createClient(), range).catch(() => null);
      if (!result?.ok) return 0;
      ensured.add(`${todayKey}|${range.from}|${range.to}`);
      return result.data;
    }),
  );
  return counts.reduce((total, count) => total + count, 0);
}

const OK: MutationResult<void> = { ok: true, data: undefined };

function useDashboardTasksController(): DashboardTasksApi {
  const runtime = useOfflineRuntime();
  const eventSource = useRef(Symbol("dashboard-tasks"));
  const activeRange = useRef<TaskQueryRange>(getDefaultTaskRange());
  const latestRequest = useRef(0);
  const tasksRef = useRef<AppTask[]>([]);
  const loadedRangeRef = useRef<TaskQueryRange | null>(null);
  /**
   * Gösterilen listenin aralığı (ağdan ya da önbellekten; okunamadıysa null): arka plan yenilemesi düşerse gösterilen
   * liste korunur.
   */
  const readyRangeRef = useRef<TaskQueryRange | null>(null);
  const noticeSequence = useRef(0);
  const [state, setState] = useState<TaskDataState>({
    tasks: [],
    loading: true,
    dataStatus: "incomplete",
    error: "",
    deletedTask: null,
    loadedRange: null,
    taskNotice: null,
    syncedAt: null,
    stale: false,
  });
  const snapshotRef = useRef<TodaySnapshot | null>(null);
  const [todaySnapshot, setTodaySnapshotState] = useState<TodaySnapshot | null>(null);
  const [memoryQueue] = useState(createSerialQueue);
  // Görev ve su yazmaları tek sıra kuyruğundan gider (kalıcı kuyruğun kuyruğu); çevrimdışı katman yoksa bellekteki sıra.
  const mutations = runtime?.outbox.queue ?? memoryQueue;
  const [taskIds] = useState(createTaskIdRegistry);
  const [journal] = useState(createOptimisticJournal);
  /** Bu oturumda tekrar örnekleri üretilmiş aralıklar (`gün|from|to`). */
  const [ensuredRecurrenceRanges] = useState(() => new Set<string>());

  const setTodaySnapshot = useCallback((snapshot: TodaySnapshot | null) => {
    snapshotRef.current = snapshot;
    setTodaySnapshotState(snapshot);
  }, []);

  /** Listeyi gösterir: sunucu listesine bekleyen iyimser değişiklikler uygulanır. */
  const showTasks = useCallback(
    (range: TaskQueryRange, serverTasks: AppTask[], age: { syncedAt: number; stale: boolean }) => {
      const tasks = journal.apply(taskIds.toClient(serverTasks), range);
      loadedRangeRef.current = range;
      readyRangeRef.current = range;
      tasksRef.current = tasks;
      setState((current) => ({
        ...current,
        tasks,
        loading: false,
        dataStatus: "ready",
        error: "",
        loadedRange: range,
        syncedAt: age.syncedAt,
        stale: age.stale,
      }));
    },
    [journal, taskIds],
  );

  const loadTasks = useCallback(async (options?: { showLoading?: boolean; range?: TaskQueryRange }) => {
    const range = options?.range ?? activeRange.current;
    activeRange.current = range;
    // Arka plan yenilemesi (yazma sonrası, sekmeye dönüş, olay): aralık değişmez, yükleniyor gösterilmez.
    const background = !options?.showLoading && options?.range === undefined;
    // Yalnız en son istek state'e yazar; geç dönen eski aralık yeni aralığı ezmez.
    const requestId = ++latestRequest.current;
    // Okuma sürerken yapılan yazmalar okumayı geçersizlemez: sonuç gelince bekleyen iyimser değişiklikler üstüne uygulanır.
    const readId = journal.startRead();
    setState((current) => ({
      ...current,
      loading: options?.showLoading ? true : current.loading,
      error: "",
    }));

    // Aralık bugünü kapsamıyorsa bugünün ayı ayrıca yüklenir (todayRangeTasks). Yalnız aralık değişiminde
    // (ensureRange) hazır ve güncel bir görüntü yeniden kullanılır; yenilemeler (yazma sonrası, olay) onu da tazeler.
    const todayKey = getTodayDateKey();
    const todayRange = getDefaultTaskRange(todayKey);
    const needsSnapshot = !rangeIncludes(range, todayKey);
    const cached = snapshotRef.current;
    const reuseSnapshot =
      needsSnapshot &&
      options?.range !== undefined &&
      cached !== null &&
      cached.status === "ready" &&
      isSameRange(cached.range, todayRange);
    const fetchSnapshot = needsSnapshot && !reuseSnapshot;

    // Önbellek: aralık henüz gösterilmiyorsa (açılış, Plan'da yeni hafta/ay) cihazdaki son liste ağ cevabından önce
    // gösterilir. Ağ cevabı önce gelirse önbellek yok sayılır.
    let networkDone = false;
    const cachedRange = readCache<AppTask[]>(tasksCacheKey(range));
    const showing = readyRangeRef.current !== null && isSameRange(readyRangeRef.current, range);
    if (!showing) {
      void cachedRange.then((entry) => {
        if (!entry || networkDone || requestId !== latestRequest.current) return;
        showTasks(range, entry.data, { syncedAt: entry.savedAt, stale: false });
      });
    }

    const readRanges = () =>
      Promise.all([
        fetchTaskBundle(createClient(), range),
        fetchSnapshot ? fetchTaskBundle(createClient(), todayRange) : null,
      ]);
    // Tekrar örnekleri okumayla paralel üretilir; yeni örnek eklendiyse (gün ilerledi) liste bir kez daha okunur.
    const [[firstResult, firstSnapshot], inserted] = await Promise.all([
      readRanges(),
      ensureRecurrenceRanges(fetchSnapshot ? [range, todayRange] : [range], todayKey, ensuredRecurrenceRanges),
    ]);
    if (requestId !== latestRequest.current) return;
    const [result, snapshotResult] = inserted > 0 ? await readRanges() : [firstResult, firstSnapshot];
    networkDone = true;
    if (requestId !== latestRequest.current) return;
    const readAt = Date.now();

    if (!needsSnapshot) {
      if (snapshotRef.current) setTodaySnapshot(null);
    } else if (snapshotResult?.status === "ready") {
      void writeCache(tasksCacheKey(todayRange), snapshotResult.data.tasks, readAt);
      setTodaySnapshot({
        range: todayRange,
        // Bu oturumda eklenen görevler ilk (geçici) kimlikleriyle kalır: açık panel ve liste anahtarı değişmez.
        tasks: journal.apply(taskIds.toClient(snapshotResult.data.tasks), todayRange),
        status: "ready",
      });
    } else if (snapshotResult && !(background && cached?.status === "ready")) {
      // Bugünün ayı okunamadı: önbellekteki liste (varsa) kullanılır.
      const entry = await readCache<AppTask[]>(tasksCacheKey(todayRange));
      if (requestId !== latestRequest.current) return;
      setTodaySnapshot({
        range: todayRange,
        tasks: entry ? journal.apply(taskIds.toClient(entry.data), todayRange) : [],
        status: entry ? "ready" : snapshotResult.status,
      });
    }

    if (result.status === "ready") {
      void writeCache(tasksCacheKey(range), result.data.tasks, readAt);
      showTasks(range, result.data.tasks, { syncedAt: readAt, stale: false });
      journal.commit(readId);
      return;
    }

    // Gösterilen liste varken (ağdan ya da önbellekten) yenileme düşerse (ör. çevrimdışı, başarısız yazmanın ardından)
    // liste silinmez: eski ama tutarlı veri kalır, bayat sayılır ve sonraki yenileme yeniden dener.
    if (readyRangeRef.current && isSameRange(readyRangeRef.current, range) && (background || !isOnline())) {
      console.error("[tasks] refresh_failed", getResultError(result));
      setState((current) => ({ ...current, loading: false, stale: true }));
      return;
    }

    // Aralık ilk kez okunuyordu: önbellekte varsa o gösterilir (bayat). Yoksa hata ("Tekrar dene").
    const entry = await cachedRange;
    if (requestId !== latestRequest.current) return;
    if (entry) {
      showTasks(range, entry.data, { syncedAt: entry.savedAt, stale: true });
      return;
    }

    loadedRangeRef.current = range;
    readyRangeRef.current = null;
    tasksRef.current = [];
    setState((current) => ({
      ...current,
      tasks: [],
      loading: false,
      dataStatus: result.status,
      error: getResultError(result),
      loadedRange: range,
      syncedAt: null,
      stale: false,
    }));
  }, [ensuredRecurrenceRanges, journal, setTodaySnapshot, showTasks, taskIds]);

  const ensureRange = useCallback(
    (range: TaskQueryRange) => {
      if (isSameRange(activeRange.current, range)) return;
      void loadTasks({ range, showLoading: true });
    },
    [loadTasks],
  );

  const notifyProfileDataChanged = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent<ProfileChangedEventDetail>(PROFILE_CHANGED_EVENT, {
        detail: { source: eventSource.current },
      }),
    );
  }, []);

  // Arka plan yenilemesi (başka kaynaktan olay, sekmeye dönüş, gün değişimi): süren bir yazma varken atlanır; kuyruktaki
  // son yazma bitince liste zaten yeniden okunur (ara yenileme iyimser durumu geri almasın). Kuyruk gönderemeden
  // bekliyorsa (çevrimdışı, oturum, yeniden deneme) yenileme yapılır: bekleyen değişiklikler okumanın üstüne uygulanır.
  const refreshTasks = useCallback(() => {
    if (!mutations.busy || (runtime && runtime.gate.state !== "open")) void loadTasks();
  }, [loadTasks, mutations, runtime]);

  useEffect(() => {
    void loadTasks({ showLoading: true });
  }, [loadTasks]);

  useEffect(() => {
    const handleTasksChanged = (event: Event) => {
      const detail = event instanceof CustomEvent
        ? (event.detail as ProfileChangedEventDetail | undefined)
        : undefined;
      if (detail?.source !== eventSource.current) refreshTasks();
    };

    window.addEventListener(PROFILE_CHANGED_EVENT, handleTasksChanged);
    return () => window.removeEventListener(PROFILE_CHANGED_EVENT, handleTasksChanged);
  }, [refreshTasks]);

  useRefreshOnReturn(refreshTasks);

  /**
   * Görev yazmaları (lib/features/tasks/mutation-controller.ts): değişiklik ana listeye ve bugün görüntüsüne hemen
   * uygulanır; havadaki okuma (ör. aralık değişimi) atılmaz, sonucuna bekleyen değişiklikler yeniden uygulanır
   * (OptimisticJournal). RPC önceki yazma bitince gider. Başarıda
   * profil/analitik hemen yenilenir (XP/seri liste okumasını beklemez); liste yalnız kuyruktaki son yazma bitince
   * yeniden okunur, böylece önceki yazmanın yenilemesi sonrakinin iyimser durumunu geri almaz.
   */
  // Denetleyici ilk yazmada kurulur (render sırasında ref okunmaz); bağımlılıklar kararlıdır, tek örnek kalır.
  // Ekleme ve tamamlama kalıcı kuyruktan gider (çevrimdışıyken bekler, sayfa kapansa da kaybolmaz).
  const controllerRef = useRef<TaskMutationController | null>(null);
  const getController = useCallback(() => {
    controllerRef.current ??= createTaskMutationController({
      queue: mutations,
      api: supabaseTaskApi,
      ids: taskIds,
      journal,
      durable: runtime
        ? { outbox: runtime.outbox, create: runtime.tasks.create, setCompletion: runtime.tasks.setCompletion }
        : undefined,
      hooks: {
        apply: (transform: ListTransform) => {
          const tasks = transform(tasksRef.current, loadedRangeRef.current ?? activeRange.current);
          if (tasks !== tasksRef.current) {
            tasksRef.current = tasks;
            setState((current) => ({ ...current, tasks, error: "" }));
          }
          const snapshot = snapshotRef.current;
          if (snapshot?.status === "ready") {
            const snapshotTasks = transform(snapshot.tasks, snapshot.range);
            if (snapshotTasks !== snapshot.tasks) setTodaySnapshot({ ...snapshot, tasks: snapshotTasks });
          }
        },
        find: (id: string) =>
          tasksRef.current.find((task) => task.id === id) ??
          snapshotRef.current?.tasks.find((task) => task.id === id) ??
          null,
        settled: ({ ok, idle }) => {
          if (ok) notifyProfileDataChanged();
          if (idle) void loadTasks();
        },
      },
    });
    return controllerRef.current;
  }, [journal, loadTasks, mutations, notifyProfileDataChanged, runtime, setTodaySnapshot, taskIds]);

  // Açılışta cihazda saklı görev yazmaları (ve "Gönderilemedi" listesinden "Tekrar dene") denetleyiciye verilir: iyimser
  // hâlleri kurulur ve sırayla gönderilir.
  useEffect(() => {
    if (!runtime) return;
    runtime.outbox.setHandler("task", (record) => getController().replay(record));
    return () => runtime.outbox.setHandler("task", null);
  }, [getController, runtime]);

  /** İnternet gerektiren yazma şu an yapılamıyorsa nedeni (çevrimdışı ya da oturum yenilenmeli). */
  const onlineBlock = useCallback((): string | null => {
    if (!isOnline()) return ONLINE_REQUIRED_MESSAGE;
    if (runtime?.gate.state === "auth") return SESSION_REQUIRED_MESSAGE;
    return null;
  }, [runtime]);

  const publishNotice = useCallback((action: TaskAction, retry: () => void) => {
    setState((current) => {
      const previous = current.taskNotice;
      const merged = previous?.action === action;
      const count = merged ? previous.count + 1 : 1;
      const retries = merged ? [previous.retry, retry] : [retry];
      noticeSequence.current += 1;
      return {
        ...current,
        taskNotice: {
          id: noticeSequence.current,
          action,
          count,
          text: taskFailureToastText(action, undefined, count),
          retry: () => retries.forEach((run) => run()),
        },
      };
    });
  }, []);

  const dismissTaskNotice = useCallback((id: number) => {
    setState((current) => (current.taskNotice?.id === id ? { ...current, taskNotice: null } : current));
  }, []);

  const saveTask = useCallback(
    (values: TaskFormValues, taskId?: string, options?: SaveTaskOptions): Promise<MutationResult<void>> => {
      if (!isTaskDateKey(values.dueDate)) {
        return Promise.resolve({ ok: false, error: "Geçerli bir görev tarihi seçin." });
      }
      // Düzenleme, erteleme ve tekrarlı ekleme internet ister: çevrimdışıyken değişiklik yapılmadan reddedilir.
      if (taskId || values.recurrence) {
        const blocked = onlineBlock();
        if (blocked) {
          return Promise.resolve({ ok: false, error: !taskId && blocked === ONLINE_REQUIRED_MESSAGE ? RECURRING_ONLINE_MESSAGE : blocked });
        }
      }
      const action = options?.intent ?? (taskId ? "update" : "create");
      const run = () => {
        const controller = getController();
        const { settled } = taskId ? controller.update(taskId, values) : controller.create(values);
        void settled.then((result) => {
          // Bekleyip sonradan gönderilen eklemenin hatası "Gönderilemedi" listesindedir; ayrıca bildirilmez.
          if (result.ok || result.deferred) return;
          setState((current) => ({ ...current, error: result.error }));
          publishNotice(action, run);
        });
      };
      run();
      return Promise.resolve(OK);
    },
    [getController, onlineBlock, publishNotice],
  );

  const toggleTask = useCallback(
    async (task: AppTask): Promise<MutationResult<void>> => {
      const result = await getController().toggle(task).settled;
      // Çevrimdışı tamamlama bağlantı gelene kadar bekler; sonradan reddedilirse "Gönderilemedi" listesinde gösterilir.
      if (result.ok || result.deferred) return OK;
      setState((current) => ({ ...current, error: result.error }));
      return { ok: false, error: taskFailureMessage(task.status === "done" ? "reopen" : "complete") };
    },
    [getController],
  );

  const removeTask = useCallback(
    async (taskId: string): Promise<MutationResult<void>> => {
      if (onlineBlock()) return { ok: false, error: taskFailureMessage("delete") };
      const { task, settled } = getController().remove(taskId);
      if (!task) return settled;

      // Her silme yeni nesnedir: TaskUndoToast her silmeyi bir kez duyurur, aynı görevi yeniden silmek de duyurulur.
      const deleted = { ...task };
      setState((current) => ({ ...current, deletedTask: deleted }));
      const result = await settled;
      if (result.ok) return result;

      setState((current) => ({
        ...current,
        error: result.error,
        deletedTask: current.deletedTask === deleted ? null : current.deletedTask,
      }));
      return { ok: false, error: taskFailureMessage("delete") };
    },
    [getController, onlineBlock],
  );

  const stopRecurrence = useCallback(
    async (task: AppTask): Promise<MutationResult<number>> => {
      const recurrenceId = task.recurrence?.id;
      if (!recurrenceId || onlineBlock()) return { ok: false, error: taskFailureMessage("stop-recurrence") };
      const result = await getController().stopRecurrence(recurrenceId, getTodayDateKey()).settled;
      if (result.ok) return result;
      setState((current) => ({ ...current, error: result.error }));
      return { ok: false, error: taskFailureMessage("stop-recurrence") };
    },
    [getController, onlineBlock],
  );

  const updateRecurrence = useCallback(
    async (recurrenceId: string, values: TaskFormValues): Promise<MutationResult<void>> => {
      const blocked = onlineBlock();
      if (blocked) return { ok: false, error: blocked };
      const result = await getController().updateRecurrence(recurrenceId, values).settled;
      if (result.ok) return result;
      setState((current) => ({ ...current, error: result.error }));
      return { ok: false, error: taskFailureMessage("update-recurrence") };
    },
    [getController, onlineBlock],
  );

  const loadRecurrence = useCallback(
    (recurrenceId: string) => fetchTaskRecurrence(createClient(), recurrenceId),
    [],
  );

  const dismissDeletedTask = useCallback((task?: AppTask | null) => {
    setState((current) =>
      current.deletedTask && (!task || current.deletedTask === task) ? { ...current, deletedTask: null } : current,
    );
  }, []);

  const undoDeleteTask = useCallback(async (): Promise<MutationResult<void>> => {
    const task = state.deletedTask;
    if (!task) return { ok: false, error: "Geri alınacak görev bulunamadı." };
    if (onlineBlock()) return { ok: false, error: taskFailureMessage("restore") };

    setState((current) => ({
      ...current,
      deletedTask: current.deletedTask === task ? null : current.deletedTask,
      error: "",
    }));
    const result = await getController().restore(task).settled;
    if (result.ok) return result;

    setState((current) => ({ ...current, error: result.error }));
    return { ok: false, error: taskFailureMessage("restore") };
  }, [getController, onlineBlock, state.deletedTask]);

  const dropTask = useCallback(
    (taskId: string): TaskDrop => {
      if (onlineBlock()) return { task: null, settled: Promise.resolve({ ok: false, error: taskFailureMessage("delete") }) };
      const { task, settled } = getController().remove(taskId);
      return {
        task,
        settled: settled.then((result): MutationResult<void> => {
          if (result.ok) return OK;
          setState((current) => ({ ...current, error: result.error }));
          return { ok: false, error: taskFailureMessage("delete") };
        }),
      };
    },
    [getController, onlineBlock],
  );

  const restoreDroppedTask = useCallback(
    async (task: AppTask): Promise<MutationResult<void>> => {
      if (onlineBlock()) return { ok: false, error: taskFailureMessage("restore") };
      const result = await getController().restore(task).settled;
      if (result.ok) return OK;
      setState((current) => ({ ...current, error: result.error }));
      return { ok: false, error: taskFailureMessage("restore") };
    },
    [getController, onlineBlock],
  );

  const todayKey = getTodayDateKey();
  const coversToday = state.loadedRange !== null && rangeIncludes(state.loadedRange, todayKey);
  const snapshotCurrent = todaySnapshot !== null && rangeIncludes(todaySnapshot.range, todayKey);
  const todayRangeTasks = coversToday ? state.tasks : snapshotCurrent ? todaySnapshot.tasks : noTasks;
  const todayRangeStatus: DataStatus = coversToday
    ? state.dataStatus
    : snapshotCurrent
      ? todaySnapshot.status
      : "incomplete";
  const todayRange = coversToday ? state.loadedRange : snapshotCurrent ? todaySnapshot.range : null;

  // Bağlam değeri yalnız içeriği değişince yenilenir: profil/analitik güncellemesi görev tüketicilerini yeniden çizmez.
  return useMemo(
    () => ({
      ...state,
      todayRangeTasks,
      todayRangeStatus,
      todayRange,
      reload: loadTasks,
      ensureRange,
      saveTask,
      toggleTask,
      deleteTask: removeTask,
      undoDeleteTask,
      dismissDeletedTask,
      dropTask,
      restoreTask: restoreDroppedTask,
      dismissTaskNotice,
      stopRecurrence,
      updateRecurrence,
      loadRecurrence,
    }),
    [
      state,
      todayRangeTasks,
      todayRangeStatus,
      todayRange,
      loadTasks,
      ensureRange,
      saveTask,
      toggleTask,
      removeTask,
      undoDeleteTask,
      dismissDeletedTask,
      dropTask,
      restoreDroppedTask,
      dismissTaskNotice,
      stopRecurrence,
      updateRecurrence,
      loadRecurrence,
    ],
  );
}

function useDashboardProfileController() {
  const [profile, setProfile] = useState<DashboardProfile | null>(null);
  const latestRequest = useRef(0);
  const shownRef = useRef(false);

  // Yalnız en son isteğin sonucu yazılır (olay ve elle yeniden deneme üst üste binebilir). Profil henüz yoksa cihazdaki
  // son profil hemen gösterilir; okunamazsa (çevrimdışı) eksik profil yerine o kalır.
  const loadProfile = useCallback(async () => {
    const requestId = ++latestRequest.current;
    let networkDone = false;
    const cached = readCache<DashboardProfile>(PROFILE_CACHE_KEY);
    if (!shownRef.current) {
      void cached.then((entry) => {
        if (!entry || networkDone || shownRef.current || requestId !== latestRequest.current) return;
        shownRef.current = true;
        setProfile(entry.data);
      });
    }
    const data = await fetchDashboardProfile(createClient());
    networkDone = true;
    if (requestId !== latestRequest.current) return;
    if (!data.incomplete) {
      void writeCache(PROFILE_CACHE_KEY, data);
      shownRef.current = true;
      setProfile(data);
      return;
    }
    const entry = await cached;
    if (requestId !== latestRequest.current) return;
    shownRef.current = true;
    setProfile((current) => (current && !current.incomplete ? current : (entry?.data ?? data)));
  }, []);

  useEffect(() => {
    void loadProfile();
    window.addEventListener(PROFILE_CHANGED_EVENT, loadProfile);
    return () => {
      // Söküldükten sonra gelen cevap yazılmaz.
      latestRequest.current += 1;
      window.removeEventListener(PROFILE_CHANGED_EVENT, loadProfile);
    };
  }, [loadProfile]);

  // Başka cihazda kazanılan XP de sekmeye dönünce gelir (yenilenen görev listesiyle tutarlı kalır).
  useRefreshOnReturn(loadProfile);

  return { profile, reload: loadProfile };
}

function useDashboardAnalyticsController(): DashboardAnalyticsApi {
  const [state, setState] = useState<Omit<DashboardAnalyticsApi, "reload">>({
    analytics: null,
    loading: true,
    dataStatus: "incomplete",
    error: "",
    syncedAt: null,
    stale: false,
  });

  const latestRequest = useRef(0);
  const shownRef = useRef(false);

  const loadAnalytics = useCallback(async () => {
    const requestId = ++latestRequest.current;
    // Mevcut veri varken arka plan yenilemesi sayfayı loading kartına düşürmez.
    setState((current) => ({ ...current, loading: current.analytics === null, error: "" }));
    // Analitik henüz yoksa cihazdaki son analitik hemen gösterilir (seri, XP); ağ cevabı gelince yerini alır.
    let networkDone = false;
    const cached = readCache<TaskAnalytics>(ANALYTICS_CACHE_KEY);
    if (!shownRef.current) {
      void cached.then((entry) => {
        if (!entry || networkDone || shownRef.current || requestId !== latestRequest.current) return;
        shownRef.current = true;
        setState({ analytics: entry.data, loading: false, dataStatus: "ready", error: "", syncedAt: entry.savedAt, stale: false });
      });
    }
    const result = await fetchTaskAnalytics(createClient());
    networkDone = true;
    if (requestId !== latestRequest.current) return;

    if (result.status === "ready") {
      const readAt = Date.now();
      void writeCache(ANALYTICS_CACHE_KEY, result.data, readAt);
      shownRef.current = true;
      setState({ analytics: result.data, loading: false, dataStatus: "ready", error: "", syncedAt: readAt, stale: false });
      return;
    }

    // Okunamadı: gösterilen analitik ya da önbellekteki kalır (bayat); ikisi de yoksa hata.
    const entry = await cached;
    if (requestId !== latestRequest.current) return;
    setState((current) => {
      if (current.analytics) return { ...current, loading: false, stale: true };
      if (entry) return { analytics: entry.data, loading: false, dataStatus: "ready", error: "", syncedAt: entry.savedAt, stale: true };
      return {
        analytics: null,
        loading: false,
        dataStatus: result.status,
        error: getResultError(result),
        syncedAt: null,
        stale: false,
      };
    });
    if (entry) shownRef.current = true;
  }, []);

  useEffect(() => {
    void loadAnalytics();
    window.addEventListener(PROFILE_CHANGED_EVENT, loadAnalytics);
    return () => window.removeEventListener(PROFILE_CHANGED_EVENT, loadAnalytics);
  }, [loadAnalytics]);

  // Seri ve son 7 gün bugüne göre hesaplanır: gün değişince ya da sekmeye dönünce yeniden okunur.
  useRefreshOnReturn(loadAnalytics);

  return useMemo(() => ({ ...state, reload: loadAnalytics }), [state, loadAnalytics]);
}

export function DashboardDataProvider({ children }: { children: ReactNode }) {
  const tasks = useDashboardTasksController();
  const { profile, reload: reloadProfile } = useDashboardProfileController();
  const analytics = useDashboardAnalyticsController();

  return createElement(
    dashboardTasksContext.Provider,
    { value: tasks },
    createElement(
      dashboardProfileContext.Provider,
      { value: profile },
      createElement(
        dashboardProfileReloadContext.Provider,
        { value: reloadProfile },
        createElement(dashboardAnalyticsContext.Provider, { value: analytics }, children),
      ),
    ),
  );
}

export function useDashboardTasks() {
  const tasks = useContext(dashboardTasksContext);
  if (!tasks) throw new Error("useDashboardTasks must be used inside DashboardDataProvider.");
  return tasks;
}

/** Sağlayıcı dışında (ör. kabuksuz test sayfası) null döner; görev toast köprüleri bunu kullanır. */
export function useOptionalDashboardTasks() {
  return useContext(dashboardTasksContext);
}

// Her sayfa ihtiyaç duyduğu aralığı bildirir; Plan'ın seçtiği aralık diğer sayfalarda kalmaz. Gösterilen listenin yaşı
// kabuktaki şeride bildirilir ("Son güncelleme …").
export function useDashboardTaskRange(range: TaskQueryRange) {
  const { ensureRange, syncedAt, stale } = useDashboardTasks();
  const { from, to } = range;

  useEffect(() => {
    ensureRange({ from, to });
  }, [ensureRange, from, to]);

  useReportDataAge(syncedAt, stale);
}

// Bugünü içeren varsayılan ay aralığı; Today, Gün Akışı ve Öneriler bunu kullanır.
export function useDashboardDefaultTaskRange() {
  const todayKey = getTodayDateKey();
  const range = useMemo(() => getDefaultTaskRange(todayKey), [todayKey]);
  useDashboardTaskRange(range);
}

export function useDashboardProfile() {
  const profile = useContext(dashboardProfileContext);
  if (profile === undefined) throw new Error("useDashboardProfile must be used inside DashboardDataProvider.");
  return profile;
}

/** Profili (XP/rank) yeniden okur; ör. `profile.incomplete` iken "Tekrar dene". Promise okuma bitince çözülür. */
export function useDashboardProfileReload() {
  const reload = useContext(dashboardProfileReloadContext);
  if (!reload) throw new Error("useDashboardProfileReload must be used inside DashboardDataProvider.");
  return reload;
}

export function useDashboardAnalytics() {
  const analytics = useContext(dashboardAnalyticsContext);
  if (!analytics) throw new Error("useDashboardAnalytics must be used inside DashboardDataProvider.");
  return analytics;
}

/** Analitiği (seri, XP) gösteren sayfa, verinin yaşını kabuktaki şeride bildirir. */
export function useReportAnalyticsAge() {
  const { syncedAt, stale } = useDashboardAnalytics();
  useReportDataAge(syncedAt, stale);
}
