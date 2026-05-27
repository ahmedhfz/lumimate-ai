"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CalendarDays,
  ChevronRight,
  Flame,
  Lightbulb,
  Settings,
  Sun,
  BarChart3,
  LogOut,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { RankLadder } from "@/components/rank/RankLadder";
import { assets } from "@/lib/assets";
import { createClient } from "@/lib/supabase/client";
import { useDashboardProfile } from "@/lib/use-dashboard-data";

// Dashboard menüsü: sol sidebar ve mobil üst menü aynı listeyi kullanır.
const navItems = [
  { label: "Bugün", href: "/dashboard/today", icon: Sun },
  { label: "Plan", href: "/dashboard/plan", icon: CalendarDays },
  { label: "Streak", href: "/dashboard/streak", icon: Flame },
  { label: "Raporlar", href: "/dashboard/reports", icon: BarChart3 },
  { label: "Öneriler", href: "/dashboard/suggestions", icon: Lightbulb },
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

      {/* Mobil header: marka, rank ve yatay menü. */}
      <div className="sticky top-0 z-40 border-b border-border/80 bg-[var(--surface-card)] p-2 backdrop-blur-xl lg:hidden">
        <div className="mb-2 flex items-center justify-between gap-2">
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
        <NavList compact />
      </div>
    </>
  );
}
