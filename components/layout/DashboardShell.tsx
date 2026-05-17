import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";

// Dashboard ana iskeleti: sidebar, üst bar ve sayfa içeriği hizalaması.
export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="dashboard-density min-h-screen overflow-x-hidden bg-[#FBFAFF] lg:flex lg:items-stretch">
      <Sidebar />
      <div className="min-w-0 flex-1 px-4 py-5 sm:px-6 sm:py-6 lg:ml-[252px] lg:px-5 lg:py-5 xl:px-7 xl:py-6 2xl:ml-[286px] 2xl:px-8 2xl:py-8">
        <div className="page-shell relative">
          <Topbar />
          {children}
        </div>
      </div>
    </div>
  );
}
