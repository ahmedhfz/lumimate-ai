import {
  BarChart3,
  CalendarCheck,
  CalendarDays,
  Clock3,
  ClipboardList,
  Flame,
  Lightbulb,
  Sun,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";

export const dashboardNavItems = [
  { label: "Bugün", href: "/dashboard/today", icon: Sun },
  { label: "Gün Akışı", href: "/dashboard/day-flow", icon: Clock3 },
  { label: "Plan", href: "/dashboard/plan", icon: CalendarDays },
  { label: "Streak", href: "/dashboard/streak", icon: Flame },
  { label: "Raporlar", href: "/dashboard/reports", icon: BarChart3 },
  { label: "Öneriler", href: "/dashboard/suggestions", icon: Lightbulb },
  { label: "Beslenme", href: "/dashboard/nutrition", icon: UtensilsCrossed },
] satisfies { label: string; href: string; icon: LucideIcon }[];

export type FloatingNavKey = "streak" | "reports" | "today" | "day-flow" | "plan" | "suggestions" | "nutrition";

export const dashboardFloatingNavItems = [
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
    key: "day-flow",
    label: "Gün Akışı",
    href: "/dashboard/day-flow",
    icon: Clock3,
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
  {
    key: "nutrition",
    label: "Beslenme",
    href: "/dashboard/nutrition",
    icon: UtensilsCrossed,
  },
] satisfies {
  key: FloatingNavKey;
  label: string;
  href: string;
  icon: LucideIcon;
}[];

export const dashboardPageResults = [
  { title: "Bugün", href: "/dashboard/today", description: "Günlük görevler ve odak akışı" },
  { title: "Gün Akışı", href: "/dashboard/day-flow", description: "Bugünün saat bazlı görev akışı" },
  { title: "Plan", href: "/dashboard/plan", description: "Günlük ve haftalık plan" },
  { title: "Streak", href: "/dashboard/streak", description: "Seri, XP ve ödüller" },
  { title: "Raporlar", href: "/dashboard/reports", description: "Haftalık performans" },
  { title: "Öneriler", href: "/dashboard/suggestions", description: "Akıllı yönlendirmeler" },
  { title: "Beslenme", href: "/dashboard/nutrition", description: "Kalori, makro, su ve kilo takibi" },
  { title: "Ayarlar", href: "/dashboard/settings", description: "Profil ve tercihler" },
] satisfies { title: string; href: string; description: string }[];
