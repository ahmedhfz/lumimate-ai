import type { ComponentProps } from "react";
import { GlassCard } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import styles from "./progress.module.css";

// İlerleme bölümü. Kart (glass-card, 24 px köşe) yalnız gerçekten gruplanan içerik içindir: grafik, içgörü listesi,
// hata notu. Özet öğeler (alev + seri, rank + XP) `bare` ile doğrudan zeminde durur; her şey kart olmasın.
type ProgressCardProps = Omit<ComponentProps<typeof GlassCard>, "padding" | "radius" | "material"> & {
  /** Kartsız bölüm: yüzey, kenar ve gölge yok; yalnız düzen. */
  bare?: boolean;
};

export function ProgressCard({ as: Tag = "section", bare = false, className, ...props }: ProgressCardProps) {
  if (bare) return <Tag className={cn(styles.bare, className)} {...props} />;
  return <GlassCard as={Tag} padding="none" radius={24} className={cn(styles.card, className)} {...props} />;
}
