import { SolarIcon } from "@/components/icons/solar";
import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";

/**
 * Tekrarlayan görev satırındaki küçük tekrar işareti. Dekoratiftir (aria-hidden): anlamı satırın erişilebilir adı
 * taşır (`recurrenceA11yLabel`). Normal görevde hiçbir şey çizmez.
 */
export function RecurrenceMark({
  task,
  size = 14,
  className,
}: {
  task: Pick<AppTask, "recurrence">;
  size?: number;
  className?: string;
}) {
  if (!task.recurrence) return null;
  return <SolarIcon name="repeat" size={size} className={cn("flex-none text-lm-ink2", className)} />;
}
