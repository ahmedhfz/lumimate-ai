"use client";

import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import logoIcon from "@/components/icons/logo-icon-128.webp";
import { Avatar } from "@/components/ui/glass";
import { isPath, settingsHref } from "@/lib/navigation";
import { useDashboardAnalytics, useDashboardProfile } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { SideNav } from "./SideNav";
import styles from "./shell.module.css";

// Web kenar çubuğu (≥1024, P3 "KENAR ÇUBUĞU"): logo, gooey gezinme (5 hedef) ve profil satırı (Ayarlar; dişli).
// Lumi önerileri burada tekrarlanmaz: Bugün başlığındaki Lumi hapı ve İlerleme içgörüleri gösterir.
// Cam kural: kenar çubuğu glass-card, içindeki yüzeyler glass-tint (cam içinde cam yok).
export function Sidebar({ pathname, activeIndex, inert }: { pathname: string; activeIndex: number; inert?: boolean }) {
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
    <aside aria-label="Kenar menüsü" className={cn("glass-card lm-rise", styles.side)} inert={inert}>
      <div className="flex min-w-0 items-center gap-[10px] px-[6px] py-[2px]">
        <img
          src={logoIcon.src}
          alt=""
          width={38}
          height={38}
          className="h-[38px] w-[38px] flex-none object-contain"
          style={{ filter: "drop-shadow(0 6px 10px rgba(109, 74, 255, 0.35))" }}
        />
        <span className="text-lm-headline font-semibold">LumiMate</span>
      </div>

      <SideNav activeIndex={activeIndex} />

      <Link
        href={settingsHref}
        aria-label={`${name || "Profil"}${meta ? `, ${meta}` : ""} · Ayarlar`}
        aria-current={onSettings ? "page" : undefined}
        className={cn("lm-hv", styles.profile)}
      >
        <Avatar initials={profile?.initials ?? ""} size={44} />
        <span className="flex min-w-0 flex-1 flex-col">
          {/* Ad kenar çubuğunun genişliğini belirlemez (contain: inline-size; uzun ad tek satırda kesilir). */}
          <span className="truncate text-lm-body font-semibold [contain:inline-size]">{name}</span>
          {meta ? <span className="truncate text-lm-footnote font-medium text-[var(--ink2)]">{meta}</span> : null}
        </span>
        <SolarIcon name="settings" size={18} style={{ opacity: 0.7 }} />
      </Link>
    </aside>
  );
}
