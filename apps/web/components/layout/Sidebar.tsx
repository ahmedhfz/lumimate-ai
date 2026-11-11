"use client";

import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import logoIcon from "@/components/icons/logo-icon-128.webp";
import { Avatar } from "@/components/ui/glass";
import { isPath, settingsHref } from "@/lib/navigation";
import { useDashboardAnalytics, useDashboardProfile } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { SideNav } from "./SideNav";
import { SearchButton } from "./Topbar";
import styles from "./shell.module.css";

// Web kenar rayı (≥1024): logo, "Ara" (komut paleti), gooey gezinme (5 hedef) ve dipte profil satırı (Ayarlar).
// Ray kart değildir; zeminle bütünleşir. Lumi önerileri burada tekrarlanmaz (Bugün başlığı ve İlerleme gösterir).
export function Sidebar({
  pathname,
  activeIndex,
  inert,
  onOpenSearch,
}: {
  pathname: string;
  activeIndex: number;
  inert?: boolean;
  onOpenSearch: () => void;
}) {
  const profile = useDashboardProfile();
  const { analytics } = useDashboardAnalytics();
  const onSettings = isPath(pathname, settingsHref);
  const name = profile?.displayName ?? "";
  const streak = analytics?.streak.currentStreak;
  // Seri yalnız başlamışsa yazılır; "0 gün seri" satırı kalabalıklaştırır (seri Bugün ve İlerleme'de görünür).
  const meta = [profile?.rankName, typeof streak === "number" && streak > 0 ? `${streak} gün seri` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <aside aria-label="Kenar menüsü" className={cn("lm-rise", styles.side)} inert={inert}>
      <div className="flex min-w-0 items-center gap-[10px] px-[10px]">
        <img src={logoIcon.src} alt="" width={30} height={30} className="h-[30px] w-[30px] flex-none object-contain" />
        <span className="text-lm-headline font-semibold">LumiMate</span>
      </div>

      <SearchButton onOpen={onOpenSearch} />

      <SideNav activeIndex={activeIndex} />

      <Link
        href={settingsHref}
        aria-label={`${name || "Profil"}${meta ? `, ${meta}` : ""} · Ayarlar`}
        aria-current={onSettings ? "page" : undefined}
        className={cn(styles.profile, styles.sideFoot)}
      >
        <Avatar initials={profile?.initials ?? ""} size={40} />
        <span className="flex min-w-0 flex-1 flex-col">
          {/* Ad kenar çubuğunun genişliğini belirlemez (contain: inline-size; uzun ad tek satırda kesilir). */}
          <span className="truncate text-lm-body font-semibold [contain:inline-size]">{name}</span>
          {meta ? <span className="truncate text-lm-footnote font-medium text-[var(--ink2)]">{meta}</span> : null}
        </span>
        <SolarIcon name="settings" size={18} style={{ opacity: 0.55 }} />
      </Link>
    </aside>
  );
}
