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
import { getMonthGridRange } from "@/lib/features/date/range";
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

type DataStatus = DataResult<unknown>["status"];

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
};

/** Yüklü aralık bugünü içermiyorsa bugünün ayı için ayrı tutulan anlık görüntü (bkz. todayRangeTasks). */
type TodaySnapshot = {
  range: TaskQueryRange;
  tasks: AppTask[];
  status: DataStatus;
};

export type SaveTaskOptions = {
  /** Hata bildiriminin dili; verilmezse görev kimliğine göre "create" ya da "update". */
  intent?: Extract<TaskAction, "create" | "update" | "postpone">;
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
  reload: (options?: { showLoading?: boolean; range?: TaskQueryRange }) => Promise<void>;
  ensureRange: (range: TaskQueryRange) => void;
  /**
   * İyimser kaydetme: değişiklik listeye hemen uygulanır ve sonuç sunucuyu beklemeden döner (panel hemen kapanır).
   * Yalnız yerel doğrulama hatası (geçersiz tarih) `ok: false` döner. Sunucu hatasında değişiklik geri alınır ve
   * `taskNotice` yayımlanır ("Tekrar dene"li toast). Yeni görev sunucu cevabına kadar geçici kimlikle listededir.
   */
  saveTask: (values: TaskFormValues, taskId?: string, options?: SaveTaskOptions) => Promise<MutationResult<void>>;
  /** İyimser tamamla/yeniden aç; sonuç sunucu cevabıyla döner, hatada değişiklik geri alınmış olur. */
  toggleTask: (task: AppTask) => Promise<MutationResult<void>>;
  /**
   * İyimser silme: görev listeden hemen kalkar ve `deletedTask` aynı anda dolar ("Geri al" toast'ı hemen çıkar).
   * Sonuç sunucu cevabıyla döner; hatada görev geri gelir ve `deletedTask` temizlenir.
   */
  deleteTask: (taskId: string) => Promise<MutationResult<void>>;
  /** `deletedTask`'ı iyimser geri yükler (görev listeye hemen döner); hatada yeniden kalkar. */
  undoDeleteTask: () => Promise<MutationResult<void>>;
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
  // Plan da aynı yardımcıyı kullanır: bugünün ayında Plan'ın aralığı bununla aynıdır (Plan'a geçişte istek atılmaz).
  return getMonthGridRange(todayKey);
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
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(interval);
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
  const eventSource = useRef(Symbol("dashboard-tasks"));
  const activeRange = useRef<TaskQueryRange>(getDefaultTaskRange());
  const latestRequest = useRef(0);
  const tasksRef = useRef<AppTask[]>([]);
  const loadedRangeRef = useRef<TaskQueryRange | null>(null);
  /** Son başarılı okumanın aralığı (okuma başarısızsa null): arka plan yenilemesi hatasında gösterilen liste korunur. */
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
  });
  const snapshotRef = useRef<TodaySnapshot | null>(null);
  const [todaySnapshot, setTodaySnapshotState] = useState<TodaySnapshot | null>(null);
  const [mutations] = useState(createSerialQueue);
  const [taskIds] = useState(createTaskIdRegistry);
  const [journal] = useState(createOptimisticJournal);
  /** Bu oturumda tekrar örnekleri üretilmiş aralıklar (`gün|from|to`). */
  const [ensuredRecurrenceRanges] = useState(() => new Set<string>());

  const setTodaySnapshot = useCallback((snapshot: TodaySnapshot | null) => {
    snapshotRef.current = snapshot;
    setTodaySnapshotState(snapshot);
  }, []);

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
    if (requestId !== latestRequest.current) return;

    if (!needsSnapshot) {
      if (snapshotRef.current) setTodaySnapshot(null);
    } else if (snapshotResult && !(background && snapshotResult.status !== "ready" && cached?.status === "ready")) {
      setTodaySnapshot({
        range: todayRange,
        // Bu oturumda eklenen görevler ilk (geçici) kimlikleriyle kalır: açık panel ve liste anahtarı değişmez.
        tasks:
          snapshotResult.status === "ready" ? journal.apply(taskIds.toClient(snapshotResult.data.tasks), todayRange) : [],
        status: snapshotResult.status,
      });
    }

    // Gösterilen liste varken arka plan yenilemesi düşerse (ör. çevrimdışı, başarısız yazmanın ardından) liste silinmez:
    // eski ama tutarlı veri kalır, sonraki yenileme yeniden dener. Aralık değişimi ve elle "Tekrar dene" hatayı gösterir.
    if (result.status !== "ready" && background && readyRangeRef.current && isSameRange(readyRangeRef.current, range)) {
      console.error("[tasks] background_refresh_failed", getResultError(result));
      setState((current) => ({ ...current, loading: false }));
      return;
    }

    loadedRangeRef.current = range;
    readyRangeRef.current = result.status === "ready" ? range : null;
    if (result.status === "ready") {
      const tasks = journal.apply(taskIds.toClient(result.data.tasks), range);
      journal.commit(readId);
      tasksRef.current = tasks;
      setState((current) => ({
        ...current,
        tasks,
        loading: false,
        dataStatus: "ready",
        error: "",
        loadedRange: range,
      }));
      return;
    }

    tasksRef.current = [];
    setState((current) => ({
      ...current,
      tasks: [],
      loading: false,
      dataStatus: result.status,
      error: getResultError(result),
      loadedRange: range,
    }));
  }, [ensuredRecurrenceRanges, journal, setTodaySnapshot, taskIds]);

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
  // son yazma bitince liste zaten yeniden okunur (ara yenileme iyimser durumu geri almasın).
  const refreshTasks = useCallback(() => {
    if (!mutations.busy) void loadTasks();
  }, [loadTasks, mutations]);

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
  const controllerRef = useRef<TaskMutationController | null>(null);
  const getController = useCallback(() => {
    controllerRef.current ??= createTaskMutationController({
      queue: mutations,
      api: supabaseTaskApi,
      ids: taskIds,
      journal,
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
  }, [journal, loadTasks, mutations, notifyProfileDataChanged, setTodaySnapshot, taskIds]);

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
      const action = options?.intent ?? (taskId ? "update" : "create");
      const run = () => {
        const controller = getController();
        const { settled } = taskId ? controller.update(taskId, values) : controller.create(values);
        void settled.then((result) => {
          if (result.ok) return;
          setState((current) => ({ ...current, error: result.error }));
          publishNotice(action, run);
        });
      };
      run();
      return Promise.resolve(OK);
    },
    [getController, publishNotice],
  );

  const toggleTask = useCallback(
    async (task: AppTask): Promise<MutationResult<void>> => {
      const result = await getController().toggle(task).settled;
      if (result.ok) return result;
      setState((current) => ({ ...current, error: result.error }));
      return { ok: false, error: taskFailureMessage(task.status === "done" ? "reopen" : "complete") };
    },
    [getController],
  );

  const removeTask = useCallback(
    async (taskId: string): Promise<MutationResult<void>> => {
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
    [getController],
  );

  const stopRecurrence = useCallback(
    async (task: AppTask): Promise<MutationResult<number>> => {
      const recurrenceId = task.recurrence?.id;
      if (!recurrenceId) return { ok: false, error: taskFailureMessage("stop-recurrence") };
      const result = await getController().stopRecurrence(recurrenceId, getTodayDateKey()).settled;
      if (result.ok) return result;
      setState((current) => ({ ...current, error: result.error }));
      return { ok: false, error: taskFailureMessage("stop-recurrence") };
    },
    [getController],
  );

  const updateRecurrence = useCallback(
    async (recurrenceId: string, values: TaskFormValues): Promise<MutationResult<void>> => {
      const result = await getController().updateRecurrence(recurrenceId, values).settled;
      if (result.ok) return result;
      setState((current) => ({ ...current, error: result.error }));
      return { ok: false, error: taskFailureMessage("update-recurrence") };
    },
    [getController],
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

    setState((current) => ({
      ...current,
      deletedTask: current.deletedTask === task ? null : current.deletedTask,
      error: "",
    }));
    const result = await getController().restore(task).settled;
    if (result.ok) return result;

    setState((current) => ({ ...current, error: result.error }));
    return { ok: false, error: taskFailureMessage("restore") };
  }, [getController, state.deletedTask]);

  const todayKey = getTodayDateKey();
  const coversToday = state.loadedRange !== null && rangeIncludes(state.loadedRange, todayKey);
  const snapshotCurrent = todaySnapshot !== null && rangeIncludes(todaySnapshot.range, todayKey);
  const todayRangeTasks = coversToday ? state.tasks : snapshotCurrent ? todaySnapshot.tasks : noTasks;
  const todayRangeStatus: DataStatus = coversToday
    ? state.dataStatus
    : snapshotCurrent
      ? todaySnapshot.status
      : "incomplete";

  // Bağlam değeri yalnız içeriği değişince yenilenir: profil/analitik güncellemesi görev tüketicilerini yeniden çizmez.
  return useMemo(
    () => ({
      ...state,
      todayRangeTasks,
      todayRangeStatus,
      reload: loadTasks,
      ensureRange,
      saveTask,
      toggleTask,
      deleteTask: removeTask,
      undoDeleteTask,
      dismissDeletedTask,
      dismissTaskNotice,
      stopRecurrence,
      updateRecurrence,
      loadRecurrence,
    }),
    [
      state,
      todayRangeTasks,
      todayRangeStatus,
      loadTasks,
      ensureRange,
      saveTask,
      toggleTask,
      removeTask,
      undoDeleteTask,
      dismissDeletedTask,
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

  // Yalnız en son isteğin sonucu yazılır (olay ve elle yeniden deneme üst üste binebilir).
  const loadProfile = useCallback(async () => {
    const requestId = ++latestRequest.current;
    const data = await fetchDashboardProfile(createClient());
    if (requestId === latestRequest.current) setProfile(data);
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
  });

  const latestRequest = useRef(0);

  const loadAnalytics = useCallback(async () => {
    const requestId = ++latestRequest.current;
    // Mevcut veri varken arka plan yenilemesi sayfayı loading kartına düşürmez.
    setState((current) => ({ ...current, loading: current.analytics === null, error: "" }));
    const result = await fetchTaskAnalytics(createClient());
    if (requestId !== latestRequest.current) return;

    if (result.status === "ready") {
      setState({ analytics: result.data, loading: false, dataStatus: "ready", error: "" });
      return;
    }

    setState({
      analytics: null,
      loading: false,
      dataStatus: result.status,
      error: getResultError(result),
    });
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

// Her sayfa ihtiyaç duyduğu aralığı bildirir; Plan'ın seçtiği aralık diğer sayfalarda kalmaz.
export function useDashboardTaskRange(range: TaskQueryRange) {
  const { ensureRange } = useDashboardTasks();
  const { from, to } = range;

  useEffect(() => {
    ensureRange({ from, to });
  }, [ensureRange, from, to]);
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
