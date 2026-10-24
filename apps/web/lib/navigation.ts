import type { SolarIconName } from "@/components/icons/solar";

// Bilgi mimarisi (SPEC §2): 5 hedef. Ayarlar avatardan/profil satırından açılır; Gün Akışı Bugün'ün alt görünümüdür
// (nav'da Bugün aktif görünür). İkonlar Solar: pasifte Linear, aktif hapın içinde Bold Duotone.

export type DashboardNavKey = "today" | "plan" | "assistant" | "nutrition" | "progress";

// Nav ikonları Linear ve Bold Duotone stilleriyle üretilmiş olmalı (generate-solar-icons.mjs).
export type DashboardNavIcon = "sun" | "calendar" | "stars" | "chef-hat-minimalistic" | "graph-up";

export type DashboardNavItem = {
  key: DashboardNavKey;
  label: string;
  href: string;
  icon: DashboardNavIcon;
};

export const dashboardNavItems: readonly DashboardNavItem[] = [
  { key: "today", label: "Bugün", href: "/dashboard/today", icon: "sun" },
  { key: "plan", label: "Plan", href: "/dashboard/plan", icon: "calendar" },
  { key: "assistant", label: "Asistan", href: "/dashboard/companion", icon: "stars" },
  { key: "nutrition", label: "Beslenme", href: "/dashboard/nutrition", icon: "chef-hat-minimalistic" },
  { key: "progress", label: "İlerleme", href: "/dashboard/progress", icon: "graph-up" },
];

export const settingsHref = "/dashboard/settings";
export const dayFlowHref = "/dashboard/day-flow";

/** Rotanın nav'daki aktif hedefi; -1 = hiçbiri (Ayarlar ve diğer rotalar). Gün Akışı → Bugün. */
export function activeNavIndex(pathname: string | null): number {
  if (!pathname) return -1;
  if (pathname === dayFlowHref || pathname.startsWith(`${dayFlowHref}/`)) return 0;
  return dashboardNavItems.findIndex((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
}

export function isPath(pathname: string | null, href: string) {
  return pathname === href || Boolean(pathname?.startsWith(`${href}/`));
}

/** Komut paletindeki sayfa sonuçları (P3 sırası ve açıklamaları). */
export const dashboardPageResults: readonly { title: string; href: string; description: string; icon: SolarIconName }[] = [
  { title: "Bugün", href: "/dashboard/today", description: "Günlük görevler ve odak akışı", icon: "sun" },
  { title: "Gün Akışı", href: dayFlowHref, description: "Bugünün saat bazlı görev akışı", icon: "routing-2" },
  { title: "Plan", href: "/dashboard/plan", description: "Günlük ve haftalık plan", icon: "calendar" },
  { title: "Asistan", href: "/dashboard/companion", description: "Lumi ile sohbet ve öneriler", icon: "stars" },
  { title: "Beslenme", href: "/dashboard/nutrition", description: "Kalori, makro, su ve kilo takibi", icon: "chef-hat-minimalistic" },
  { title: "İlerleme", href: "/dashboard/progress", description: "Seri, XP ve haftalık rapor", icon: "graph-up" },
  { title: "Ayarlar", href: settingsHref, description: "Profil ve tercihler", icon: "settings" },
];
