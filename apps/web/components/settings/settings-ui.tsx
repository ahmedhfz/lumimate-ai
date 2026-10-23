import type { CSSProperties, ReactNode } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { LumiOrb, lumiOrbLarge } from "@/components/layout/LumiIsland";
import { SectionCaption } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import styles from "./settings.module.css";

// Ayarlar ekranının küçük ortak parçaları: başlıklı cam grup, satır oku, Lumi küresi.

type SettingsSectionProps = {
  id: string;
  title: string;
  /** lm-rise gecikmesi (ms); prototipteki sıralı giriş. */
  delay?: number;
  className?: string;
  /**
   * Cam kartın iç boşluğu ve düzeni. Varsayılan boşluk yok: yoğunluk sınıfları (p-d-*) tailwind-merge'de birleşmez,
   * çakışan iki sınıfın hangisinin kazanacağı belirsiz olur; her kullanım kendi boşluğunu verir.
   */
  cardClassName?: string;
  children: ReactNode;
};

/** Büyük harfli başlık (h2) + cam kart. P2: 24 px köşe; P3 (≥768): 26 px köşe. */
export function SettingsSection({ id, title, delay = 0, className, cardClassName, children }: SettingsSectionProps) {
  const rise: CSSProperties = { animationDelay: `${delay}ms` };
  return (
    <section aria-labelledby={id} className={cn("flex min-w-0 flex-col gap-d-8", className)}>
      <SectionCaption as="h2" id={id} className="lm-rise pl-[6px] md:pl-[8px]" style={rise}>
        {title}
      </SectionCaption>
      <div
        className={cn("glass-card lm-rise rounded-[24px] md:rounded-[26px]", cardClassName)}
        style={rise}
      >
        {children}
      </div>
    </section>
  );
}

export function RowChevron({ size = 16 }: { size?: number }) {
  return <SolarIcon name="alt-arrow-right" size={size} className={styles.chevron} />;
}

/**
 * Lumi küresi (dekoratif; kabuğun LumiOrb'u). Prototip: AI kartında 48 px büyük küre (16×8 parlama), tercih panelindeki
 * örnek cevapta 30 px parlamasız küre (ince gölge, 5 px taşma, 5 sn dönüş).
 */
export function SettingsOrb({ size, highlight = true, className }: { size: number; highlight?: boolean; className?: string }) {
  const glare = highlight
    ? { left: Math.round(size * 0.21), top: Math.round(size * 0.17), width: Math.round(size * 0.33), height: Math.round(size * 0.17) }
    : false;
  if (size >= 40) return <LumiOrb size={size} glare={glare} {...lumiOrbLarge} className={className} />;
  return (
    <LumiOrb
      size={size}
      glare={glare}
      bleed={5}
      spinSeconds={5}
      className={className}
      style={{ boxShadow: "0 6px 14px rgba(109, 74, 255, 0.4)" }}
    />
  );
}
