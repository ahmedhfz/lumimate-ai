import { BarChart3 } from "lucide-react";
import { calculateTaskCompletionSummary } from "@/lib/features/tasks/calculations";
import type { AppTask } from "@/lib/features/tasks/types";
import { Card } from "@/components/ui/Card";

export function PlanSummary({ tasks }: { tasks: AppTask[] }) {
  const { completedCount, completionRate, totalCount } = calculateTaskCompletionSummary(tasks);

  return (
    <section className="grid grid-cols-3 gap-3">
      {[
        ["Toplam görev", String(totalCount)],
        ["Tamamlanan", String(completedCount)],
        ["Tamamlama", `%${completionRate}`],
      ].map((item) => (
        <Card key={item[0]} className="p-4" padding="none">
          <div className="flex items-center gap-3">
            <span className="hidden h-10 w-10 place-items-center rounded-2xl bg-lilac text-primary sm:grid">
              <BarChart3 size={20} />
            </span>
            <div>
              <p className="text-xs font-medium text-[#77718E]">{item[0]}</p>
              <strong className="mt-1 block text-xl font-semibold text-primary">{item[1]}</strong>
            </div>
          </div>
        </Card>
      ))}
    </section>
  );
}
