import { parseDateKey } from "@/lib/features/date/today-key";

export function formatDateLabel(dateKey: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
  }).format(parseDateKey(dateKey));
}
