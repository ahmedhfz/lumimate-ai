"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useUndoDeleteWithToast } from "@/components/dashboard/today/today-hooks";
import { OfflineStrip } from "@/components/offline/OfflineStrip";
import { IntroHost } from "@/components/onboarding/IntroHost";
import { useOnboarding } from "@/components/onboarding/OnboardingContext";
import { TaskDetailSheet } from "@/components/tasks/TaskDetailSheet";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { TaskUndoToast } from "@/components/tasks/TaskUndoToast";
import { ToastProvider } from "@/components/ui/glass";
import { activeNavIndex, isPath } from "@/lib/navigation";
import { clearQuickAddFromUrl, readQuickAdd } from "@/lib/quick-entry";
import { getTodayDateKey, type TaskFormValues } from "@/lib/task-data";
import { useDashboardTasks } from "@/lib/use-dashboard-data";
import { CommandPalette } from "./CommandPalette";
import { MobileNav } from "./MobileNav";
import { ShellActionsContext, ShellDockContext, type ShellAddAction } from "./shell-actions";
import { ShellCommandsContext, type ShellCommands } from "./shell-commands";
import { GO_SEQUENCE_MS, goShortcutTarget, isTypingTarget, readShortcutsEnabled, shortcutLetter } from "./shortcuts";
import { ShortcutsSheet } from "./ShortcutsSheet";
import { Sidebar } from "./Sidebar";
import { MobileTopBar } from "./Topbar";
import { useKeyboardOpenFlag } from "./use-keyboard-open";
import styles from "./shell.module.css";

// Kabuğun istemci tarafı: mobil üst bar + gooey alt nav (<1024), web kenar rayı (içinde "Ara ⌘K"; ≥1024),
// komut paleti (⌘K / Ctrl+K her genişlikte), "+" görev ekleme paneli, kabuğun görev detayı (palet ve Lumi önerisi
// görevi bulunulan sayfada açar), klavye kısayolları (N, G + harf, ?), genel toast ve onboarding katmanı.
// Onboarding katmanı açıkken (useOnboarding().active) mobil bar ve nav gizlenir, toast alta (24 px) iner.
// Hızlı giriş (ana ekran kısayolu ve paylaş menüsü, lib/quick-entry.ts): ?add=task[&title=…] görev panelini açar.

const taskAddRoutes = ["/dashboard/today", "/dashboard/day-flow", "/dashboard/plan"];
const nutritionHref = "/dashboard/nutrition";
const mealAddLabel = "Öğün ekle";
const taskAddLabel = "Görev ekle";
/** Başka sayfaya gidip açılacak ekleme eylemi (ör. paletten "Öğün ekle") en fazla bu kadar beklenir. */
const PENDING_ADD_MS = 8000;

// "+" ile görev ekleme (bugün tarihli; paletten gelirse başlıklı). Başarı toast'ını TaskFormModal kendisi gösterir.
function ShellTaskForm({ open, initialTitle, onClose }: { open: boolean; initialTitle: string; onClose: () => void }) {
  const { saveTask } = useDashboardTasks();
  const todayKey = getTodayDateKey();

  const handleSubmit = async (values: TaskFormValues) => {
    const result = await saveTask(values);
    if (!result.ok) throw new Error(result.error);
    onClose();
  };

  return (
    <TaskFormModal
      open={open}
      mode="create"
      defaultDate={todayKey}
      initialTitle={initialTitle}
      onClose={onClose}
      onSubmit={handleSubmit}
    />
  );
}

// Kabuğun görev detayı: komut paletinden ya da Lumi önerisinden seçilen görev, sayfa değişmeden açılır. Silme "Geri al"ı
// her sayfada duyurulur (TaskUndoToast aynı silmeyi bir kez gösterir; sayfanın kendi köprüsüyle çakışmaz).
function ShellTaskDetail({ taskId, onClose }: { taskId: string | null; onClose: () => void }) {
  const {
    tasks,
    todayRangeTasks,
    dataStatus,
    toggleTask,
    saveTask,
    deleteTask,
    deletedTask,
    undoDeleteTask,
    dismissDeletedTask,
  } = useDashboardTasks();
  const undoDelete = useUndoDeleteWithToast(undoDeleteTask);
  const task = taskId
    ? (tasks.find((item) => item.id === taskId) ?? todayRangeTasks.find((item) => item.id === taskId) ?? null)
    : null;

  // Görev listeden kalktıysa (silindi, başka güne taşındı) kimlik bırakılır: geri gelince panel kendiliğinden açılmasın.
  useEffect(() => {
    if (taskId && !task && dataStatus === "ready") onClose();
  }, [taskId, task, dataStatus, onClose]);

  return (
    <>
      <TaskDetailSheet
        open={task !== null}
        task={task}
        onClose={onClose}
        onToggle={toggleTask}
        onSave={saveTask}
        onDelete={deleteTask}
      />
      <TaskUndoToast task={deletedTask} onUndo={undoDelete} onDismiss={dismissDeletedTask} />
    </>
  );
}

export function ShellLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const router = useRouter();
  const { active: introActive } = useOnboarding();
  const activeIndex = activeNavIndex(pathname);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [taskForm, setTaskForm] = useState<{ open: boolean; title: string }>({ open: false, title: "" });
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [registeredAdd, setRegisteredAdd] = useState<ShellAddAction | null>(null);
  const [pendingAdd, setPendingAdd] = useState<{ label: string; href: string; at: number } | null>(null);
  const actionsValue = useMemo(() => ({ setAddAction: setRegisteredAdd }), []);
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  const goPendingAt = useRef(0);
  const handledQuickAdd = useRef<string | null>(null);
  // Yazılım klavyesi açıkken html[data-keyboard-open]: alt menü gizlenir, alt katman klavyeye iner (shell.module.css).
  useKeyboardOpenFlag();

  // Rota değişince palet kapanır (önceki rotayı state'te tutup render sırasında eşitlemek).
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setPaletteOpen(false);
  }

  const defaultAdd = useMemo<ShellAddAction | null>(
    () =>
      taskAddRoutes.some((route) => isPath(pathname, route))
        ? { label: taskAddLabel, run: () => setTaskForm({ open: true, title: "" }) }
        : null,
    [pathname],
  );
  const addAction = registeredAdd ?? defaultAdd;

  const commands = useMemo<ShellCommands>(
    () => ({
      openTask: (taskId) => setDetailTaskId(taskId),
      createTask: (title) => {
        const trimmed = title?.trim() ?? "";
        // Başlıksız: sayfanın kendi görev ekleme eylemi (Plan ve Gün Akışı seçili güne ekler); yoksa bugün tarihli panel.
        if (!trimmed && registeredAdd?.label === taskAddLabel) {
          registeredAdd.run();
          return;
        }
        setTaskForm({ open: true, title: trimmed });
      },
      addMeal: () => {
        if (registeredAdd?.label === mealAddLabel) {
          registeredAdd.run();
          return;
        }
        // Beslenme açılınca kendi "Öğün ekle" eylemini kaydeder; kayıt gelince bir kez çalıştırılır.
        setPendingAdd({ label: mealAddLabel, href: nutritionHref, at: Date.now() });
        router.push(nutritionHref);
      },
      showShortcuts: () => setShortcutsOpen(true),
    }),
    [registeredAdd, router],
  );

  // Bekleyen ekleme: hedef sayfa eylemini kaydedince çalışır; başka sayfaya gidilir ya da süre dolarsa düşer.
  useEffect(() => {
    if (!pendingAdd) return;
    if (Date.now() - pendingAdd.at > PENDING_ADD_MS) {
      setPendingAdd(null);
      return;
    }
    if (!isPath(pathname, pendingAdd.href)) return;
    if (registeredAdd?.label !== pendingAdd.label) return;
    setPendingAdd(null);
    registeredAdd.run();
  }, [pendingAdd, registeredAdd, pathname]);

  // Hızlı giriş (?add=task[&title=…], kısayol ya da paylaşım): görev paneli (bugün tarihli) bir kez başlıkla açılır ve
  // parametreler adresten silinir; yenileme ve geri tuşu paneli yeniden açmaz. Öğün eklemeyi Beslenme kendisi açar
  // (?add=meal).
  useEffect(() => {
    const entry = readQuickAdd(searchParams);
    if (entry?.kind !== "task") {
      handledQuickAdd.current = null;
      return;
    }
    const key = searchParams.toString();
    if (handledQuickAdd.current === key) return;
    handledQuickAdd.current = key;
    setTaskForm({ open: true, title: entry.title });
    clearQuickAddFromUrl();
  }, [searchParams]);

  const closeDetail = useCallback(() => setDetailTaskId(null), []);

  // ⌘K / Ctrl+K: komut paleti (panel ya da onboarding açıkken çalışmaz).
  // Tek harf kısayolları (N, G + T/P/A/B/İ, ?): odak yazı alanındayken ya da bir panel, palet veya onboarding açıkken
  // çalışmaz; değiştirici tuşla (Ctrl, ⌘, Alt) basılanlar yok sayılır.
  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.isComposing) return;
    const modalOpen =
      introActive || paletteOpen || shortcutsOpen || Boolean(document.documentElement.dataset.sheetOpen);

    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
      if (introActive || document.documentElement.dataset.sheetOpen) return;
      event.preventDefault();
      goPendingAt.current = 0;
      setPaletteOpen((value) => !value);
      return;
    }

    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || event.defaultPrevented) {
      goPendingAt.current = 0;
      return;
    }
    if (
      modalOpen ||
      !readShortcutsEnabled() ||
      isTypingTarget(event.target) ||
      isTypingTarget(document.activeElement)
    ) {
      goPendingAt.current = 0;
      return;
    }

    const letter = shortcutLetter(event.key);
    const now = performance.now();
    if (goPendingAt.current && now - goPendingAt.current <= GO_SEQUENCE_MS) {
      goPendingAt.current = 0;
      const target = goShortcutTarget(event.key);
      if (!target) return;
      event.preventDefault();
      if (!isPath(pathname, target)) router.push(target);
      return;
    }
    goPendingAt.current = 0;

    if (letter === "g") {
      goPendingAt.current = now;
      return;
    }
    if (letter === "n") {
      event.preventDefault();
      commands.createTask();
      return;
    }
    if (event.key === "?") {
      event.preventDefault();
      setShortcutsOpen(true);
    }
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleKeyDown(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  return (
    <ShellActionsContext.Provider value={actionsValue}>
      <ShellCommandsContext.Provider value={commands}>
        <ShellDockContext.Provider value={dock}>
          <ToastProvider mobileBottomOffset={introActive ? 24 : 98}>
            {introActive ? null : (
              <div className={styles.mobileOnly}>
                <span aria-hidden="true" className={styles.fadeTop} />
                <MobileTopBar pathname={pathname} addAction={addAction} />
                {/* Çevrimdışı şeridi, telefon: barın hemen altında sabit; yüksekliği kabuğun üst payına girer. */}
                <OfflineStrip placement="chrome" />
              </div>
            )}
            <div className={styles.frame}>
              <Sidebar
                pathname={pathname}
                activeIndex={activeIndex}
                inert={introActive}
                onOpenSearch={() => setPaletteOpen(true)}
              />
              <div className={styles.content}>
                <div className={styles.page}>
                  {/* Çevrimdışı şeridi, web (≥1024): içeriğin başında yapışkan. Yalnız söylenecek bir şey varken görünür. */}
                  <OfflineStrip placement="page" />
                  {children}
                </div>
              </div>
            </div>
            {/* Sayfanın sabit alt katmanı (ShellBottomDock): içerikten sonra, nav'dan önce (Tab sırası). */}
            <div ref={setDock} className={styles.dock} />
            {introActive ? null : (
              <div className={styles.mobileOnly}>
                <span aria-hidden="true" className={styles.fadeBottom} />
                <MobileNav activeIndex={activeIndex} />
              </div>
            )}
            <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
            <ShellTaskForm
              open={taskForm.open}
              initialTitle={taskForm.title}
              onClose={() => setTaskForm((current) => ({ ...current, open: false }))}
            />
            <ShellTaskDetail taskId={detailTaskId} onClose={closeDetail} />
            <ShortcutsSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
            <IntroHost />
          </ToastProvider>
        </ShellDockContext.Provider>
      </ShellCommandsContext.Provider>
    </ShellActionsContext.Provider>
  );
}
