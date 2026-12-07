import { AppWorkerSync } from "@/components/layout/AppWorkerSync";
import { DashboardDataProvider } from "@/components/layout/DashboardDataProvider";
import { SettingsApplier } from "@/components/layout/SettingsApplier";
import { ShellLayout } from "@/components/layout/ShellLayout";
import { OnboardingDraftSubmitter } from "@/components/onboarding/OnboardingDraftSubmitter";
import { OnboardingRoot } from "@/components/onboarding/OnboardingRoot";
import { AppBackground } from "@/components/ui/glass";
import { CalendarEventsProvider } from "@/lib/features/calendar/use-calendar-events";
import { OfflineProvider } from "@/lib/offline/use-offline";
import { cn } from "@/lib/utils";
import styles from "./shell.module.css";

// Dashboard kabuğu (Liquid Glass): tema ayarları, aurora arka plan, veri sağlayıcı ve gezinme kabuğu.
// Her sayfa kabuğun içinde tek <main> render eder; yan boşluk, mobil bar payları ve web'de 1200 px genişlik kabuktan gelir.
// Çevrimdışı veri katmanı (lib/offline) oturumdaki kullanıcıyla kurulur; kullanıcı değişirse yeniden kurulur (key).
export function DashboardShell({ userId, children }: { userId: string; children: React.ReactNode }) {
  return (
    <div className={cn("lm-root", styles.root)}>
      <SettingsApplier />
      <AppWorkerSync userId={userId} />
      <AppBackground />
      <OfflineProvider key={userId} userId={userId}>
        <DashboardDataProvider>
          {/* Google Takvim etkinlikleri (Plan, Bugün): görev verisinden bağımsız, salt okunur katman. */}
          <CalendarEventsProvider>
            <OnboardingDraftSubmitter />
            {/* OnboardingApiProvider (useOnboarding) + tanışma/tanıtım durumu; katman ShellLayout içindeki IntroHost'ta. */}
            <OnboardingRoot>
              <ShellLayout>{children}</ShellLayout>
            </OnboardingRoot>
          </CalendarEventsProvider>
        </DashboardDataProvider>
      </OfflineProvider>
    </div>
  );
}
