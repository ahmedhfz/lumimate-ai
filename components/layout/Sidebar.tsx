"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bot,
  CalendarDays,
  ChevronRight,
  Flame,
  Lightbulb,
  Settings,
  Sun,
  BarChart3,
  Crown,
  LogOut,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { RankLadder } from "@/components/rank/RankLadder";
import { assets } from "@/lib/assets";
import { createClient } from "@/lib/supabase/client";

// Dashboard menüsü: sol sidebar ve mobil üst menü aynı listeyi kullanır.
const navItems = [
  { label: "Bugün", href: "/dashboard/today", icon: Sun },
  { label: "Gün Arkadaşım", href: "/dashboard/companion", icon: Bot },
  { label: "Plan", href: "/dashboard/plan", icon: CalendarDays },
  { label: "Streak", href: "/dashboard/streak", icon: Flame },
  { label: "Raporlar", href: "/dashboard/reports", icon: BarChart3 },
  { label: "Öneriler", href: "/dashboard/suggestions", icon: Lightbulb },
];

// Marka alanı: logoya tıklanınca bugünün dashboarduna gider.
function Brand() {
  return (
    <Link href="/dashboard/today" className="flex items-center">
      <img
        src={assets.logoFull}
        alt="NoraMate AI"
        className="h-14 w-auto max-w-[196px] object-contain"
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
        compact ? "flex items-center gap-1 overflow-x-auto p-1" : "space-y-2",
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
              "group flex items-center gap-3 rounded-2xl font-medium text-[#53607C] transition duration-200",
              compact
                ? "min-w-fit px-4 py-3 text-sm"
                : "h-10 px-3.5 text-sm",
              active
                ? "bg-lilac text-primary"
                : "hover:bg-lilac/70 hover:text-primary",
            )}
          >
            <Icon
              size={compact ? 19 : 21}
              strokeWidth={active ? 2.35 : 2}
              className={cn(active ? "text-primary" : "text-[#687492]")}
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
  const settingsActive = pathname === "/dashboard/settings";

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
      <aside className="theme-scrollbar fixed inset-y-0 left-0 z-30 hidden w-[252px] shrink-0 flex-col overflow-y-auto border-r border-border/80 bg-white/78 px-4 py-5 backdrop-blur-xl lg:flex 2xl:w-[286px]">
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
              settingsActive ? "bg-lilac text-primary" : "text-[#53607C]",
            )}
          >
            <Settings
              size={22}
              strokeWidth={settingsActive ? 2.35 : 2}
              className={cn(settingsActive ? "text-primary" : "text-[#687492]")}
            />
            Ayarlar
          </Link>
          <div className="border-t border-border/80 pt-3">
            <button className="flex w-full items-center gap-3 rounded-2xl p-2 text-left transition hover:bg-lilac">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-primary-soft text-base font-semibold text-white shadow-button">
                A
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">Ahmed</span>
                <span className="flex items-center gap-1 text-xs font-medium text-primary">
                  Pro Plan <Crown size={15} fill="#F6A23A" className="text-warning" />
                </span>
              </span>
              <ChevronRight size={21} className="text-[#74809C]" />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-2xl border border-border bg-white text-sm font-semibold text-[#53607C] transition hover:border-primary/30 hover:bg-lilac hover:text-primary"
            >
              <LogOut size={18} />
              Çıkış yap
            </button>
          </div>
        </div>
      </aside>

      {/* Mobil header: marka, rank ve yatay menü. */}
      <div className="sticky top-0 z-40 border-b border-border/80 bg-white/90 p-3 backdrop-blur-xl lg:hidden">
        <div className="mb-3 flex items-center justify-between">
          <Brand />
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-lilac px-3 py-1 text-sm font-bold text-primary">
              Rank 1
            </span>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Çıkış yap"
              className="grid h-9 w-9 place-items-center rounded-full border border-border bg-white text-[#53607C] shadow-soft transition hover:border-primary/30 hover:bg-lilac hover:text-primary"
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
        <NavList compact />
      </div>
    </>
  );
}
