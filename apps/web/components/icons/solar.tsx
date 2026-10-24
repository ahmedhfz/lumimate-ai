import type { CSSProperties } from "react";
import { solarIconData } from "./solar-data";

// Solar ikon seti (Iconify, 24x24, currentColor). Stil kuralı (SPEC §1):
// linear = varsayılan, duotone = aktif/vurgu (Bold Duotone), bold = dolu renkli yüzey üstü.
// İkonlar dekoratiftir (aria-hidden); anlamı her zaman butonun aria-label'ı ya da yanındaki metin taşır.

type SolarIconSet = typeof solarIconData;

export type SolarIconName = keyof SolarIconSet;
export type SolarIconVariant = "linear" | "bold" | "duotone";
/** Belirli bir ikonda bulunan stiller (ör. "record" yalnız bold). */
export type SolarIconVariantOf<N extends SolarIconName> = Extract<keyof SolarIconSet[N], SolarIconVariant>;

export type SolarIconProps<N extends SolarIconName = SolarIconName> = {
  name: N;
  /** Varsayılan: ikonun linear stili; linear yoksa ilk mevcut stil. */
  variant?: SolarIconVariantOf<N>;
  /** Piksel ya da CSS uzunluğu. Varsayılan 20. */
  size?: number | string;
  /** İkon rengi (CSS rengi ya da var(--pri-text)). Verilmezse metin rengini (currentColor) izler. */
  color?: string;
  className?: string;
  style?: CSSProperties;
};

const fallbackOrder: SolarIconVariant[] = ["linear", "duotone", "bold"];

export function getSolarIconBody(name: SolarIconName, variant?: SolarIconVariant): string {
  const icon = solarIconData[name] as Partial<Record<SolarIconVariant, string>>;
  if (variant && icon[variant]) return icon[variant] as string;
  for (const candidate of fallbackOrder) {
    if (icon[candidate]) return icon[candidate] as string;
  }
  return "";
}

export function SolarIcon<N extends SolarIconName>({
  name,
  variant,
  size = 20,
  color,
  className,
  style,
}: SolarIconProps<N>) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={{ flex: "none", ...(color ? { color } : null), ...style }}
      // Gövde, depodaki üretilmiş Solar verisidir (kullanıcı girdisi değil).
      dangerouslySetInnerHTML={{ __html: getSolarIconBody(name, variant as SolarIconVariant | undefined) }}
    />
  );
}
