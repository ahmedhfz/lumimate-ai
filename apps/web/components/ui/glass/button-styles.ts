import { cn } from "@/lib/utils";

// Buton görünüm sınıfları. Sunucu bileşenlerinde de kullanılabilir (ör. <Link className={buttonClassName(...)}>).

export type ButtonVariant = "primary" | "secondary" | "tint" | "ghost" | "danger";
export type ButtonSize = "md" | "lg";

export type ButtonStyleOptions = {
  variant?: ButtonVariant;
  /** md = 44px, lg = 52px. Varsayılan: primary/danger lg, diğerleri md. */
  size?: ButtonSize;
  fullWidth?: boolean;
};

const variantClass: Record<ButtonVariant, string> = {
  // Birincil: dolu mor, 52px, 18px köşe (prototip .lm-btn).
  primary: "lm-btn lm-hv",
  // İkincil: kontrol camı hap (prototip .lm-btn2.lgC). Cam kartın içinde "tint" kullanın.
  secondary: "lm-btn2 glass-control lm-hv",
  // Cam kart içindeki ikincil hap (prototip .lm-btn2.lgT).
  tint: "lm-btn2 glass-tint lm-hv",
  // Metin buton (prototip .lm-link).
  ghost: "lm-link",
  // Yıkıcı onay (prototip .lm-btn.lm-danger).
  danger: "lm-btn lm-danger lm-hv",
};

const sizeClass: Record<ButtonVariant, Record<ButtonSize, string>> = {
  primary: { lg: "", md: "h-[44px] rounded-[16px] px-[16px] text-[14px]" },
  danger: { lg: "", md: "h-[44px] rounded-[16px] px-[16px] text-[14px]" },
  secondary: { md: "", lg: "h-[52px] px-[20px] text-[15px] font-[650]" },
  tint: { md: "", lg: "h-[52px] px-[20px] text-[15px] font-[650]" },
  ghost: { md: "", lg: "" },
};

function defaultSize(variant: ButtonVariant): ButtonSize {
  return variant === "primary" || variant === "danger" ? "lg" : "md";
}

export function buttonClassName({ variant = "primary", size, fullWidth }: ButtonStyleOptions = {}) {
  return cn(variantClass[variant], sizeClass[variant][size ?? defaultSize(variant)], fullWidth && "w-full");
}
