"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import { formatInitials, IconButton } from "@/components/ui/glass";
import { dayFlowHref, isPath, settingsHref } from "@/lib/navigation";
import { useDashboardProfile } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { assistantHref, LumiIsland } from "./LumiIsland";
import type { ShellAddAction } from "./shell-actions";
import styles from "./shell.module.css";

// Mobil üst bar (<1024, P2 "ÜST BAR"): solda avatar (Ayarlar; Gün Akışı'nda "‹ Bugün"), ortada Lumi adası
// (Bugün'de selam; Asistan ve Ayarlar'da yok), sağda "+" (sayfanın ekleme eylemi). Hepsi sabit; içerik altından kayar.
export function MobileTopBar({ pathname, addAction }: { pathname: string; addAction: ShellAddAction | null }) {
  const profile = useDashboardProfile();
  const [islandOpen, setIslandOpen] = useState(false);
  const leftRef = useRef<HTMLDivElement>(null);
  const [leftWidth, setLeftWidth] = useState(44);
  const onDayFlow = isPath(pathname, dayFlowHref);
  const onSettings = isPath(pathname, settingsHref);
  const showIsland = !onSettings && !isPath(pathname, assistantHref);

  // Soldaki kontrolün genişliği ("‹ Bugün" avatardan geniş): ada buna göre sığar/kayar.
  useLayoutEffect(() => {
    const left = leftRef.current;
    if (!left) return;
    const update = () => {
      if (left.offsetWidth > 0) setLeftWidth(left.offsetWidth);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(left);
    return () => observer.disconnect();
  }, []);

  return (
    <header aria-label="Üst bar">
      <div ref={leftRef} className={cn("lm-glass-chrome", styles.barLeft)} inert={islandOpen}>
        {onDayFlow ? (
          <Link href="/dashboard/today" aria-label="Bugün'e dön" className={cn("lm-btn2 glass-control lm-hv", styles.backLink)}>
            <SolarIcon name="alt-arrow-left" size={19} />
            Bugün
          </Link>
        ) : (
          <Link
            href={settingsHref}
            aria-label="Profil ve ayarlar"
            aria-current={onSettings ? "page" : undefined}
            className={cn("lm-ib lm-hv", !onSettings && "glass-control", styles.avatarLink)}
          >
            {profile?.initials ? (
              <span aria-hidden="true">{formatInitials(profile.initials)}</span>
            ) : (
              <SolarIcon name="user-rounded" size={19} />
            )}
          </Link>
        )}
      </div>
      {showIsland ? (
        <LumiIsland
          variant="bar"
          greeting={isPath(pathname, "/dashboard/today")}
          resetKey={pathname}
          leftControlWidth={leftWidth}
          onOpenChange={setIslandOpen}
        />
      ) : null}
      {addAction ? (
        <div className={cn("lm-glass-chrome", styles.barRight)} inert={islandOpen}>
          <IconButton label={addAction.label} className="text-[var(--pri-text)]" onClick={addAction.run}>
            <SolarIcon name="add" size={19} />
          </IconButton>
        </div>
      ) : null}
    </header>
  );
}

const noopSubscribe = () => () => {};

function isApplePlatform() {
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || "";
  return /mac|iphone|ipad|ipod/i.test(platform) || /Mac OS X/.test(navigator.userAgent);
}

// Platform yalnız istemcide bilinir: sunucuda ve hidrasyon karesinde null (rozet çizilmez; yanlış platformun kısayolu
// hidrasyon gecikince görünmesin).
const getPlatformServerSnapshot = () => null;

/** Web (≥1024) sağ üst "Ara ⌘K" (P3 .lm-search): komut paletini açar. Kısayol Apple'da ⌘K, diğerlerinde Ctrl K. */
export function SearchButton({ onOpen }: { onOpen: () => void }) {
  const apple = useSyncExternalStore<boolean | null>(noopSubscribe, isApplePlatform, getPlatformServerSnapshot);
  return (
    <button
      type="button"
      className={cn("glass-control lm-hv", styles.search)}
      aria-haspopup="dialog"
      aria-keyshortcuts="Control+K Meta+K"
      onClick={onOpen}
    >
      <SolarIcon name="magnifier" size={18} />
      <span className={styles.searchLabel}>Ara</span>
      {apple === null ? null : (
        <span className="lm-kbd" aria-hidden="true">
          {apple ? "⌘K" : "Ctrl K"}
        </span>
      )}
    </button>
  );
}
