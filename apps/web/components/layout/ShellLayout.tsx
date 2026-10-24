"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { IntroHost } from "@/components/onboarding/IntroHost";
import { useOnboarding } from "@/components/onboarding/OnboardingContext";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { ToastProvider } from "@/components/ui/glass";
import { activeNavIndex, isPath } from "@/lib/navigation";
import { getTodayDateKey, type TaskFormValues } from "@/lib/task-data";
import { useDashboardTasks } from "@/lib/use-dashboard-data";
import { CommandPalette } from "./CommandPalette";
import { MobileNav } from "./MobileNav";
import { ShellActionsContext, ShellDockContext, type ShellAddAction } from "./shell-actions";
import { Sidebar } from "./Sidebar";
import { MobileTopBar, SearchButton } from "./Topbar";
import styles from "./shell.module.css";

// Kabuğun istemci tarafı: mobil üst bar + gooey alt nav (<1024), web kenar çubuğu + "Ara ⌘K" (≥1024),
// komut paleti (⌘K / Ctrl+K her genişlikte), "+" görev ekleme paneli, genel toast ve onboarding katmanı.
// Onboarding katmanı açıkken (useOnboarding().active) mobil bar ve nav gizlenir, toast alta (24 px) iner.

const taskAddRoutes = ["/dashboard/today", "/dashboard/day-flow", "/dashboard/plan"];

// "+" ile görev ekleme (bugün tarihli). Başarı toast'ını TaskFormModal kendisi gösterir; kabuk ayrıca göstermez.
function ShellTaskForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { saveTask } = useDashboardTasks();
  const todayKey = getTodayDateKey();

  const handleSubmit = async (values: TaskFormValues) => {
    const result = await saveTask(values);
    if (!result.ok) throw new Error(result.error);
    onClose();
  };

  return <TaskFormModal open={open} mode="create" defaultDate={todayKey} onClose={onClose} onSubmit={handleSubmit} />;
}

export function ShellLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const { active: introActive } = useOnboarding();
  const activeIndex = activeNavIndex(pathname);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [taskFormOpen, setTaskFormOpen] = useState(false);
  const [registeredAdd, setRegisteredAdd] = useState<ShellAddAction | null>(null);
  const actionsValue = useMemo(() => ({ setAddAction: setRegisteredAdd }), []);
  const [dock, setDock] = useState<HTMLDivElement | null>(null);

  // Rota değişince palet kapanır (önceki rotayı state'te tutup render sırasında eşitlemek).
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setPaletteOpen(false);
  }

  // ⌘K / Ctrl+K: yalnız komut paleti için tek global kısayol; panel ya da onboarding açıkken çalışmaz.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing) return;
      if (event.key.toLowerCase() !== "k") return;
      if (introActive || document.documentElement.dataset.sheetOpen) return;
      event.preventDefault();
      setPaletteOpen((value) => !value);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [introActive]);

  const defaultAdd = useMemo<ShellAddAction | null>(
    () =>
      taskAddRoutes.some((route) => isPath(pathname, route))
        ? { label: "Görev ekle", run: () => setTaskFormOpen(true) }
        : null,
    [pathname],
  );
  const addAction = registeredAdd ?? defaultAdd;

  return (
    <ShellActionsContext.Provider value={actionsValue}>
      <ShellDockContext.Provider value={dock}>
        <ToastProvider mobileBottomOffset={introActive ? 24 : 98}>
          {introActive ? null : (
            <div className={styles.mobileOnly}>
              <span aria-hidden="true" className={styles.fadeTop} />
              <MobileTopBar pathname={pathname} addAction={addAction} />
            </div>
          )}
          <div className={styles.frame}>
            <Sidebar pathname={pathname} activeIndex={activeIndex} inert={introActive} />
            <div className={styles.content}>
              <div className={styles.top}>
                <SearchButton onOpen={() => setPaletteOpen(true)} />
              </div>
              <div className={styles.page}>{children}</div>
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
          <ShellTaskForm open={taskFormOpen} onClose={() => setTaskFormOpen(false)} />
          <IntroHost />
        </ToastProvider>
      </ShellDockContext.Provider>
    </ShellActionsContext.Provider>
  );
}
