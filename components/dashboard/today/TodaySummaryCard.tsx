import type { CSSProperties } from "react";
import { Activity, BarChart3, Flame, ListTodo } from "lucide-react";
import { Card } from "@/components/ui/Card";

type TodaySummaryCardProps = {
  completionRate: number;
  completedCount: number;
  remainingCount: number;
  totalTasks: number;
  tempo: string;
  progressStyle: CSSProperties;
};

export function TodaySummaryCard({
  completionRate,
  completedCount,
  remainingCount,
  totalTasks,
  tempo,
  progressStyle,
}: TodaySummaryCardProps) {
  return (
    <Card className="p-5" padding="none">
      <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
        <BarChart3 size={21} className="text-primary" /> Günün Özeti
      </h2>
      <p className="mt-1 text-sm font-medium text-[#6B6684]">Tamamladıkça XP, rank ve streak güncellenir.</p>
      <div className="mt-4 overflow-hidden rounded-[18px] border border-border bg-white">
        <div className="grid grid-cols-2">
          <div className="grid place-items-center border-r border-border p-4 text-center">
            <p className="text-xs font-medium text-[#77718E]">Tamamlanma</p>
            <div
              className="summary-progress-ring summary-progress-ring-live mt-3 grid h-28 w-28 place-items-center rounded-full lg:h-24 lg:w-24 2xl:h-28 2xl:w-28"
              style={progressStyle}
            >
              <div className="grid h-[82px] w-[82px] place-items-center rounded-full bg-white text-3xl font-semibold text-ink lg:h-[72px] lg:w-[72px] lg:text-2xl 2xl:h-[82px] 2xl:w-[82px] 2xl:text-3xl">
                %{completionRate}
              </div>
            </div>
          </div>
          <div className="grid place-items-center p-4 text-center">
            <Flame size={25} className="text-primary" fill="currentColor" />
            <strong className="mt-2 block text-2xl font-semibold text-primary transition-colors duration-500">{completedCount} görev</strong>
            <p className="mt-1 text-xs font-medium text-[#4F4A68]">bugün tamamlandı</p>
          </div>
        </div>
        <div className="grid grid-cols-2 border-t border-border bg-lilac/45">
          <div className="flex items-center gap-3 border-r border-border p-3">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-primary">
              <Activity size={20} />
            </span>
            <div>
              <strong className="text-sm font-semibold text-ink transition-colors duration-500">{completedCount}/{totalTasks || 0}</strong>
              <p className="text-xs font-medium text-[#4F4A68]">görev tamamlandı</p>
            </div>
          </div>
          <div className="flex items-center gap-3 p-3">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-primary">
              <ListTodo size={20} />
            </span>
            <div>
              <strong className="text-sm font-semibold text-ink">Kalan</strong>
              <p className="text-xs font-medium text-[#4F4A68] transition-colors duration-500">{remainingCount} görev</p>
            </div>
          </div>
        </div>
        <div className="border-t border-border bg-hero-lilac px-4 py-3 text-center text-sm font-semibold text-[#4F4A68]">
          Bugünkü tempo: <span className="text-primary">{tempo}</span>
        </div>
      </div>
    </Card>
  );
}
