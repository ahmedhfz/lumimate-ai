import { cn } from "@/lib/utils";

type ProgressProps = {
  value: number;
  className?: string;
  trackClassName?: string;
  barClassName?: string;
};

// Progress bar: gelen değeri 0-100 aralığına sıkıştırıp genişlik olarak basar.
export function Progress({
  value,
  className,
  trackClassName,
  barClassName,
}: ProgressProps) {
  const width = Math.max(0, Math.min(100, value));

  return (
    <div
      className={cn(
        "h-2 overflow-hidden rounded-full bg-[var(--progress-ring-track)]",
        trackClassName,
        className,
      )}
    >
      <div
        className={cn(
          "h-full rounded-full bg-primary-soft transition-all duration-700",
          barClassName,
        )}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}
