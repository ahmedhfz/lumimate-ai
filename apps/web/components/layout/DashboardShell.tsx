import { DashboardDataProvider } from "@/components/layout/DashboardDataProvider";
import { Sidebar } from "@/components/layout/Sidebar";
import { SettingsApplier } from "@/components/layout/SettingsApplier";
import { Topbar } from "@/components/layout/Topbar";
import { OnboardingDraftSubmitter } from "@/components/onboarding/OnboardingDraftSubmitter";

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="dashboard-density min-h-screen overflow-x-hidden bg-canvas lg:flex lg:items-stretch">
      <SettingsApplier />
      <DashboardDataProvider>
        <OnboardingDraftSubmitter />
        <Sidebar />
        <div className="min-w-0 flex-1 px-2.5 pb-28 pt-3 sm:px-6 sm:pb-32 sm:pt-5 lg:ml-[252px] lg:px-5 lg:py-4 xl:px-7 xl:py-4 2xl:ml-[286px] 2xl:px-8 2xl:py-5">
          <div className="page-shell relative">
            <Topbar />
            {children}
          </div>
        </div>
      </DashboardDataProvider>
    </div>
  );
}
