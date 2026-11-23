import type { Metadata } from "next";
import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import { SettingsApplier } from "@/components/layout/SettingsApplier";
import { AppBackground } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import styles from "./not-found.module.css";

// Eşleşmeyen her adres (oturumlu ya da oturumsuz, /dashboard altı dahil) bu sayfayı alır (HTTP 404). Kabuk yoktur;
// tek çıkış "LumiMate'e dön": ana rota oturum varsa Bugün'e, yoksa girişe yönlendirir (app/page.tsx). Ana ekrana eklenmiş
// uygulamada (PWA) geri hareketi dışındaki tek yoldur.
// Tema: cihazdaki görünüm ayarı SettingsApplier ile uygulanır. /dashboard altında ilk boyamadan önce de uygulanır
// (app/layout.tsx ön-boyama betiği); diğer adreslerde koyu tema hidrasyonla gelir.

export const metadata: Metadata = {
  title: "Sayfa bulunamadı",
};

export default function NotFound() {
  return (
    <div className={cn("lm-root", styles.root)}>
      <SettingsApplier />
      <AppBackground />
      <main className={styles.main} aria-labelledby="bulunamadi-baslik">
        <span aria-hidden="true" className={cn("animate-lm-rise", styles.mark)}>
          <SolarIcon name="routing-2" size={30} />
        </span>
        <h1 id="bulunamadi-baslik" className={styles.title}>
          Sayfa bulunamadı
        </h1>
        <p className={styles.text}>Aradığın sayfa taşınmış ya da hiç olmamış olabilir.</p>
        <Link href="/" className={cn("lm-btn lm-hv", styles.action)}>
          LumiMate&apos;e dön
        </Link>
      </main>
    </div>
  );
}
