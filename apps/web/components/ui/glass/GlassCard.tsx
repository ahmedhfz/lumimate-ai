import type { CSSProperties, HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type GlassMaterial = "card" | "control" | "tint";

type GlassCardProps = HTMLAttributes<HTMLElement> & {
  /** Semantik eleman. Başlıklı içerik bölümü için "section" + aria-label/aria-labelledby. */
  as?: "div" | "section" | "article" | "aside" | "li" | "header" | "footer";
  /** card = buzlu içerik camı (varsayılan), control = kontrol camı, tint = cam içindeki iç yüzey. */
  material?: GlassMaterial;
  /** Yoğunluğa göre ölçeklenen iç boşluk: sm 12/16, md 16, lg 20 (px × --dS). */
  padding?: "none" | "sm" | "md" | "lg";
  /** Köşe yarıçapı (px). Prototip kartları çoğunlukla 30, ayar grupları 24. */
  radius?: number;
  /** Masaüstünde hover kalkışı (tıklanabilir kartlar). */
  interactive?: boolean;
};

const materialClass: Record<GlassMaterial, string> = {
  card: "glass-card",
  control: "glass-control",
  tint: "glass-tint",
};

const paddingClass = {
  none: "",
  sm: "py-d-12 px-d-16",
  md: "p-d-16",
  lg: "p-d-20",
};

// Cam yüzey. Kural: cam içinde cam yok; bir glass-card içindeki iç yüzeyler material="tint" olur.
export function GlassCard({
  as: Tag = "div",
  material = "card",
  padding = "lg",
  radius = 30,
  interactive = false,
  className,
  style,
  ...props
}: GlassCardProps) {
  const mergedStyle: CSSProperties = { borderRadius: radius, ...style };

  return (
    <Tag
      className={cn(materialClass[material], paddingClass[padding], interactive && "lm-hv", className)}
      style={mergedStyle}
      {...props}
    />
  );
}
