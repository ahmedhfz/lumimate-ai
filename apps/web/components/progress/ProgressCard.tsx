import type { ComponentProps } from "react";
import { GlassCard } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import styles from "./progress.module.css";

// İlerleme kartı: glass-card + ekranın iç boşluğu ve köşesi (P2 30 px, ≥1024 P3 32 px). GlassCard köşeyi satır içi
// stil olarak yazdığı için CSS'teki duyarlı değer ancak değişkenle uygulanır (--progress-card-radius, .card'da).
const radiusStyle = { borderRadius: "var(--progress-card-radius)" };

type ProgressCardProps = Omit<ComponentProps<typeof GlassCard>, "padding" | "radius" | "material">;

export function ProgressCard({ as = "section", className, style, ...props }: ProgressCardProps) {
  return (
    <GlassCard as={as} padding="none" className={cn(styles.card, className)} style={{ ...radiusStyle, ...style }} {...props} />
  );
}
