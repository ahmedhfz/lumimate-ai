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
  // Birincil: dolu mor, 50px, 15px köşe (.lm-btn).
  primary: "lm-btn lm-hv",
  // İkincil: kontrol camı, 44px, 14px köşe (.lm-btn2). Cam kartın içinde "tint" kullanın.
  secondary: "lm-btn2 glass-control lm-hv",
  // Cam kart içindeki ikincil hap (prototip .lm-btn2.lgT).
  tint: "lm-btn2 glass-tint lm-hv",
  // Metin buton (prototip .lm-link).
  ghost: "lm-link",
  // Yıkıcı onay (prototip .lm-btn.lm-danger).
  danger: "lm-btn lm-danger lm-hv",
};

// Boyut yalnız yükseklik ve dolguyu değiştirir; yazı her boyutta aynıdır (lm-btn 15/600, lm-btn2 15/500).
const sizeClass: Record<ButtonVariant, Record<ButtonSize, string>> = {
  primary: { lg: "", md: "h-[44px] rounded-[14px] px-[16px]" },
  danger: { lg: "", md: "h-[44px] rounded-[14px] px-[16px]" },
  secondary: { md: "", lg: "h-[50px] rounded-[15px] px-[20px]" },
  tint: { md: "", lg: "h-[50px] rounded-[15px] px-[20px]" },
  ghost: { md: "", lg: "" },
};

function defaultSize(variant: ButtonVariant): ButtonSize {
  return variant === "primary" || variant === "danger" ? "lg" : "md";
}

export function buttonClassName({ variant = "primary", size, fullWidth }: ButtonStyleOptions = {}) {
  return cn(variantClass[variant], sizeClass[variant][size ?? defaultSize(variant)], fullWidth && "w-full");
}
