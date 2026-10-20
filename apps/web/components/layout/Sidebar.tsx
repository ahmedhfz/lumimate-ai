"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronRight, LogOut, Settings } from "lucide-react";
import { dashboardFloatingNavItems as floatingNavItems, dashboardNavItems as navItems } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { RankLadder } from "@/components/rank/RankLadder";
import { assets } from "@/lib/assets";
import { createClient } from "@/lib/supabase/client";
import { useDashboardProfile } from "@/lib/use-dashboard-data";
import {
  floatingNavItemVariants,
  floatingNavPanelVariants,
  liftHover,
  modalBackdropVariants,
  motionTransitions,
  tapScale,
} from "@/lib/motion-presets";

// 7 sayfadan aktif olmayan 6'sı iki iç içe yay halinde dizilir; etiketler nowrap olduğundan konumlar 320–844px'te çakışmayacak şekilde ölçülür.
const floatingNavSlots = [
  { position: "left-[6%] top-[28px] w-[86px]" },
  { position: "left-[calc(50%-43px)] top-0 w-[86px]" },
  { position: "right-[6%] top-[28px] w-[86px]" },
  { position: "left-0 top-[150px] w-[86px]" },
  { position: "left-[calc(50%-43px)] top-[124px] w-[86px]" },
  { position: "right-0 top-[150px] w-[86px]" },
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
        alt="LumiMate AI"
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
  const matchedItem = floatingNavItems.find((item) => item.href === pathname);
  const activeItem = matchedItem ?? floatingNavItems[2];
  const inactiveItems = floatingNavItems.filter((item) => item.key !== activeItem.key);
  const ActiveIcon = activeItem.icon;
  const triggerClassName =
    "floating-nav-active flex h-14 w-[164px] select-none items-center justify-center gap-2.5 rounded-full text-[17px] font-semibold leading-6 transition-colors duration-300";
  const triggerContent = (
    <>
      <span className="grid h-6 w-6 place-items-center">
        <ActiveIcon size={24} strokeWidth={1.75} />
      </span>
      <span>{activeItem.label}</span>
      <span className="ml-1 h-[9px] w-[9px] rounded-full bg-[#9b87f5]" />
    </>
  );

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
      {/* Scrim transformlu kapsayıcının dışında kalır; aksi halde fixed konumu kapsayıcıya göre hesaplanır. */}
      <AnimatePresence>
        {open && matchedItem ? (
          <motion.div
            key="floating-nav-scrim"
            aria-hidden="true"
            className="fixed inset-0 z-[45] bg-[#17133A]/20 lg:hidden"
            variants={modalBackdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
          />
        ) : null}
      </AnimatePresence>

      <div
        ref={containerRef}
        className="fixed bottom-7 left-1/2 z-50 flex -translate-x-1/2 flex-col-reverse items-center lg:hidden"
      >
        {matchedItem ? (
          <motion.button
            type="button"
            onClick={() => setOpen((current) => !current)}
            aria-expanded={open}
            aria-label={`${activeItem.label} menüsünü ${open ? "kapat" : "aç"}`}
            className={triggerClassName}
            whileHover={liftHover}
            whileTap={{ scale: 0.96 }}
            transition={motionTransitions.hover}
          >
            {triggerContent}
          </motion.button>
        ) : (
          // Listede olmayan route'ta (Ayarlar) tetikleyici menü açmaz, doğrudan Bugün'e gider.
          <Link href="/dashboard/today" aria-label="Bugün sayfasına git" className={triggerClassName}>
            {triggerContent}
          </Link>
        )}

        <AnimatePresence>
          {open && matchedItem ? (
            <motion.div
              key="floating-nav-menu"
              className="pointer-events-none relative mb-4 h-[250px] w-[calc(100vw-16px)] max-w-[380px] origin-bottom"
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
                    // whileTap aksi halde sarmalayıcıyı tab sırasına ekler; odak doğrudan linke gitsin.
                    tabIndex={-1}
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
                      className="flex select-none flex-col items-center gap-1.5"
                    >
                      <span className="floating-nav-icon grid h-16 w-16 place-items-center rounded-full transition">
                        <Icon size={25} strokeWidth={1.75} />
                      </span>
                      {/* text-[15px] mobil yoğunluk kuralında 12px'e iner; aynı ölçü rem ile verilir. */}
                      <span className="floating-nav-label whitespace-nowrap rounded-full px-2 py-0.5 text-center text-[0.9375rem] font-semibold leading-6 sm:px-2.5 sm:text-[17px]">
                        {item.label}
                      </span>
                    </Link>
                  </motion.div>
                );
              })}
            </motion.div>
          ) : null}
        </AnimatePresence>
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
        {/* Çıkış'ın sığmadığı (<762px; lg içerik ~756, 2xl ~762px) kısa yükseklikte yalnız bu orta bölüm kayar; Ayarlar/profil/Çıkış görünür kalır. */}
        <div className="theme-scrollbar -mx-4 px-4 [@media(max-height:761px)]:min-h-0 [@media(max-height:761px)]:overflow-y-auto [@media(max-height:761px)]:pb-3">
          <div className="mt-6">
            <NavList />
          </div>
          <div className="mt-5">
            <RankLadder />
          </div>
        </div>
        <div className="mt-auto space-y-3 [@media(max-height:761px)]:border-t [@media(max-height:761px)]:border-border/80 [@media(max-height:761px)]:pt-3">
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

      {/* Mobil header: marka, Ayarlar/profil girişi ve çıkış; sayfa geçişi floating nav ile yapılır. */}
      <div className="sticky top-0 z-40 border-b border-border/80 bg-[var(--surface-card)] p-2 backdrop-blur-xl lg:hidden [@media(max-height:500px)]:static">
        <div className="flex items-center justify-between gap-2">
          <Brand compact />
          <div className="flex items-center gap-2">
            <Link
              href="/dashboard/settings"
              aria-label={`Ayarlar ve profil, ${rankLabel}`}
              className={cn(
                "inline-flex h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-full px-1 transition hover:bg-lilac min-[360px]:pr-3",
                settingsActive && "bg-lilac",
              )}
            >
              <span className="grid h-8 w-8 place-items-center rounded-full bg-primary-soft text-[13px] font-semibold text-white">
                {initials}
              </span>
              <span className="hidden text-[12px] font-bold text-primary min-[360px]:inline">{rankLabel}</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Çıkış yap"
              className="group grid h-[44px] w-[44px] shrink-0 place-items-center"
            >
              <span className="grid h-8 w-8 place-items-center rounded-full border border-border bg-[var(--surface-card)] text-muted shadow-soft transition group-hover:border-primary/30 group-hover:bg-lilac group-hover:text-primary">
                <LogOut size={15} />
              </span>
            </button>
          </div>
        </div>
      </div>
      <MobileFloatingNav />
    </>
  );
}
