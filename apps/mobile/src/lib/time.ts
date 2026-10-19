export function formatDbTime(value: string | null, fallback: string) {
  if (!value) return fallback;
  const timeOnly = /^(\d{2}):(\d{2})/.exec(value);
  if (timeOnly) return `${timeOnly[1]}:${timeOnly[2]}`;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  }).format(date);
}
