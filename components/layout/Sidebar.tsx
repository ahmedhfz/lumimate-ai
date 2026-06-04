"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  CalendarCheck,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Flame,
  Lightbulb,
  LogOut,
  Settings,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { RankLadder } from "@/components/rank/RankLadder";
import { assets } from "@/lib/assets";
import { createClient } from "@/lib/supabase/client";
import { useDashboardProfile } from "@/lib/use-dashboard-data";
import {
  floatingNavItemVariants,
  floatingNavPanelVariants,
  liftHover,
  motionTransitions,
  tapScale,
} from "@/lib/motion-presets";

// Desktop sidebar menüsü; mobilde sayfa geçişleri floating nav üzerinden yapılır.
const navItems = [
  { label: "Bugün", href: "/dashboard/today", icon: Sun },
  { label: "Plan", href: "/dashboard/plan", icon: CalendarDays },
  { label: "Streak", href: "/dashboard/streak", icon: Flame },
  { label: "Raporlar", href: "/dashboard/reports", icon: BarChart3 },
  { label: "Öneriler", href: "/dashboard/suggestions", icon: Lightbulb },
];

type FloatingNavKey = "streak" | "reports" | "today" | "plan" | "suggestions";

const floatingNavItems = [
  {
    key: "streak",
    label: "Streak",
    href: "/dashboard/streak",
    icon: Flame,
  },
  {
    key: "reports",
    label: "Raporlar",
    href: "/dashboard/reports",
    icon: BarChart3,
  },
  {
    key: "today",
    label: "Bugün",
    href: "/dashboard/today",
    icon: CalendarCheck,
  },
  {
    key: "plan",
    label: "Plan",
    href: "/dashboard/plan",
    icon: ClipboardList,
  },
  {
    key: "suggestions",
    label: "Öneriler",
    href: "/dashboard/suggestions",
    icon: Lightbulb,
  },
] satisfies {
  key: FloatingNavKey;
  label: string;
  href: string;
  icon: LucideIcon;
}[];

const floatingNavSlots = [
  { position: "left-0 top-[82px] w-[86px]" },
  { position: "left-[23%] top-[8px] w-[86px]" },
  { position: "right-[23%] top-[8px] w-[86px]" },
  { position: "right-0 top-[82px] w-[86px]" },
];

// Marka alanı: logoya tıklanınca bugünün dashboarduna gider.
function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/dashboard/today"
      className={cn(
        "brand-lockup inline-flex w-fit items-center rounded-[18px] border border-[var(--brand-lockup-border)] shadow-soft backdrop-blur-md transition hover:border-primary/35",
        compact ? "px-2.5 py-1.5" : "px-3 py-2",
      )}
    >
      <img
        src={assets.logoFull}
        alt="LumiMate"
        className={cn(
          "w-auto object-contain",
          compact ? "h-8 max-w-[132px]" : "h-12 max-w-[188px]",
        )}
      />
    </Link>
  );
}

function MobileFloatingNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeItem =
    floatingNavItems.find((item) => item.href === pathname) ?? floatingNavItems[2];
  const inactiveItems = floatingNavItems.filter((item) => item.key !== activeItem.key);
  const ActiveIcon = activeItem.icon;

  useEffect(() => {
    if (!open) return;

    // Menü açıkken dış tıklama ve Escape ile kapanır; mobilde ekranda takılı kalmasını engeller.
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={containerRef}
        className="fixed bottom-7 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center lg:hidden"
      >
        <AnimatePresence>
          {open ? (
            <motion.div
              key="floating-nav-menu"
              className="pointer-events-none relative mb-4 h-[190px] w-[calc(100vw-16px)] max-w-[360px] origin-bottom"
              variants={floatingNavPanelVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              {inactiveItems.map((item, index) => {
                const Icon = item.icon;
                const slot = floatingNavSlots[index];

                return (
                  <motion.div
                    key={item.href}
                    custom={index}
                    className={cn(
                      "floating-nav-item pointer-events-auto absolute flex origin-bottom flex-col items-center gap-1.5",
                      slot.position,
                    )}
                    variants={floatingNavItemVariants}
                    initial="hidden"
                    animate="visible"
                    exit="exit"
                    whileHover={liftHover}
                    whileTap={tapScale}
                    transition={motionTransitions.hover}
                  >
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      className="flex flex-col items-center gap-1.5"
                    >
                      <span className="floating-nav-icon grid h-16 w-16 place-items-center rounded-full transition">
                        <Icon size={25} strokeWidth={1.75} />
                      </span>
                      <span className="floating-nav-label rounded-full px-2.5 py-0.5 text-center text-[17px] font-semibold leading-6">
                        {item.label}
                      </span>
                    </Link>
                  </motion.div>
                );
              })}
            </motion.div>
          ) : null}
        </AnimatePresence>

        <motion.button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          aria-label={`${activeItem.label} menüsünü ${open ? "kapat" : "aç"}`}
          className="floating-nav-active flex h-14 w-[164px] items-center justify-center gap-2.5 rounded-full text-[17px] font-semibold leading-6 transition-colors duration-300"
          whileHover={liftHover}
          whileTap={{ scale: 0.96 }}
          transition={motionTransitions.hover}
        >
          <motion.span
            className="grid h-6 w-6 place-items-center"
            animate={{ rotate: open ? 45 : 0 }}
            transition={motionTransitions.hover}
          >
            <ActiveIcon size={24} strokeWidth={1.75} />
          </motion.span>
          <span>{activeItem.label}</span>
          <span className="ml-1 h-[9px] w-[9px] rounded-full bg-[#9b87f5]" />
        </motion.button>
      </div>
    </MotionConfig>
  );
}

// Navigasyon listesi: aktif route'u vurgular, mobilde yatay çalışır.
function NavList({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname();

  return (
    <nav
      className={cn(
        compact ? "theme-scrollbar -mx-1 flex items-center gap-1 overflow-x-auto px-1 pb-0.5" : "space-y-2",
      )}
      aria-label="Ana menü"
    >
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.href;

        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "group flex items-center gap-3 rounded-2xl font-medium text-muted transition duration-200",
              compact
                ? "min-w-fit snap-start gap-1.5 rounded-xl px-2.5 py-2 text-[11px]"
                : "h-10 px-3.5 text-sm",
              active
                ? "bg-lilac text-primary"
                : "hover:bg-lilac/70 hover:text-primary",
            )}
          >
            <Icon
              size={compact ? 16 : 21}
              strokeWidth={active ? 2.35 : 2}
              className={cn(active ? "text-primary" : "text-muted")}
            />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function Sidebar() {
  const router = useRouter();
  const pathname = usePathname();
  const profile = useDashboardProfile();
  const settingsActive = pathname === "/dashboard/settings";
  const displayName = profile?.displayName ?? "Kullanıcı";
  const initials = profile?.initials ?? "K";
  const rankLabel = profile ? `Rank ${profile.currentRank}` : "Rank";

  // Çıkış aksiyonu: Supabase oturumunu kapatır ve login ekranına döner.
  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  };

  return (
    <>
      {/* Desktop sidebar: ana navigasyon, rank özeti ve kullanıcı alanı. */}
      <aside className="theme-scrollbar fixed inset-y-0 left-0 z-30 hidden w-[252px] shrink-0 flex-col overflow-y-auto border-r border-border/80 bg-[var(--surface-card)] px-4 py-5 backdrop-blur-xl lg:flex 2xl:w-[286px]">
        <Brand />
        <div className="mt-6">
          <NavList />
        </div>
        <div className="mt-5">
          <RankLadder />
        </div>
        <div className="mt-auto space-y-3">
          <Link
            href="/dashboard/settings"
            className={cn(
              "flex h-10 items-center gap-3 rounded-2xl px-3.5 text-sm font-medium transition hover:bg-lilac hover:text-primary",
              settingsActive ? "bg-lilac text-primary" : "text-muted",
            )}
          >
            <Settings
              size={22}
              strokeWidth={settingsActive ? 2.35 : 2}
              className={cn(settingsActive ? "text-primary" : "text-muted")}
            />
            Ayarlar
          </Link>
          <div className="border-t border-border/80 pt-3">
            <button
              type="button"
              onClick={() => router.push("/dashboard/settings")}
              className="flex w-full items-center gap-3 rounded-2xl p-2 text-left transition hover:bg-lilac"
            >
              <span className="grid h-10 w-10 place-items-center rounded-full bg-primary-soft text-base font-semibold text-white shadow-button">
                {initials}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink">{displayName}</span>
                <span className="flex items-center gap-1 text-xs font-medium text-primary">
                  {rankLabel}
                </span>
              </span>
              <ChevronRight size={21} className="text-muted" />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-2xl border border-border bg-[var(--surface-card)] text-sm font-semibold text-muted transition hover:border-primary/30 hover:bg-lilac hover:text-primary"
            >
              <LogOut size={18} />
              Çıkış yap
            </button>
          </div>
        </div>
      </aside>

      {/* Mobil header: marka ve hızlı oturum aksiyonları; sayfa geçişi floating nav ile yapılır. */}
      <div className="sticky top-0 z-40 border-b border-border/80 bg-[var(--surface-card)] p-2 backdrop-blur-xl lg:hidden">
        <div className="flex items-center justify-between gap-2">
          <Brand compact />
          <div className="flex items-center gap-2">
            <span className="shrink-0 rounded-full bg-lilac px-2 py-0.5 text-[11px] font-bold text-primary">
              {rankLabel}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Çıkış yap"
              className="grid h-7 w-7 place-items-center rounded-full border border-border bg-[var(--surface-card)] text-muted shadow-soft transition hover:border-primary/30 hover:bg-lilac hover:text-primary"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </div>
      <MobileFloatingNav />
    </>
  );
}
