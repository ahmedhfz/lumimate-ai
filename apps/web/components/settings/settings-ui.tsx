import type { CSSProperties, ReactNode } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { LumiOrb } from "@/components/layout/LumiIsland";
import { SectionCaption } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import styles from "./settings.module.css";

// Ayarlar ekranının küçük ortak parçaları: başlıklı ayar grubu, satır oku, Lumi küresi.

type SettingsSectionProps = {
  id: string;
  title: string;
  /** lm-rise gecikmesi (ms); sıralı giriş. */
  delay?: number;
  className?: string;
  /** Grup kartına ek sınıf (ör. ilk boyamada geçişleri kapatan .settling). */
  cardClassName?: string;
  /** Grubun altındaki kısa açıklama (kartın dışında, bölüm başlığıyla aynı hizada). */
  footer?: ReactNode;
  children: ReactNode;
};

/**
 * Ayar grubu: sakin bölüm başlığı (h2, .lm-cap) + tek cam kart (20 px köşe). Satırlar kartın kenarına kadar uzanır ve
 * ince çizgiyle ayrılır (settings.module.css .row / .item); kartın kendi iç boşluğu yoktur.
 */
export function SettingsSection({ id, title, delay = 0, className, cardClassName, footer, children }: SettingsSectionProps) {
  const rise: CSSProperties = { animationDelay: `${delay}ms` };
  return (
    <section aria-labelledby={id} className={cn("flex min-w-0 flex-col gap-d-8", className)}>
      <SectionCaption as="h2" id={id} className="lm-rise pl-[4px]" style={rise}>
        {title}
      </SectionCaption>
      <div className={cn("glass-card lm-rise", styles.group, cardClassName)} style={rise}>
        {children}
      </div>
      {footer ? (
        <p className="lm-rise m-0 px-[4px] text-lm-footnote text-[var(--ink2)]" style={rise}>
          {footer}
        </p>
      ) : null}
    </section>
  );
}

export function RowChevron({ size = 15 }: { size?: number }) {
  return <SolarIcon name="alt-arrow-right" size={size} className={styles.chevron} />;
}

/**
 * Lumi küresi (dekoratif; kabuğun LumiOrb'u). Tercih panelindeki örnek cevapta 30 px küre (ince gölge, 5 px taşma,
 * 5 sn dönüş); highlight false iken parlamasız.
 */
export function SettingsOrb({ size, highlight = true, className }: { size: number; highlight?: boolean; className?: string }) {
  const glare = highlight
    ? { left: Math.round(size * 0.21), top: Math.round(size * 0.17), width: Math.round(size * 0.33), height: Math.round(size * 0.17) }
    : false;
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
