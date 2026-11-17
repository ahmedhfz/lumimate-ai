// Ayarlar → AI → Bağlantılar → "Plan ve Bugün" (Google Takvim etkinliklerinin gösterileceği takvimler): saf model.
// Sunucu sözleşmesi:
// - POST /api/integrations/google-calendar/calendars → { enabled, status, calendars: [{ id, name, primary, shown }], selection }
// - PUT  /api/integrations/google-calendar/calendars { calendarIds: string[] | null } → { selection }
// `selection` null: varsayılan (yalnız birincil takvim). Boş dizi: hiçbir takvim gösterilmez.

export const MAX_SHOWN_CALENDARS = 10;

export type DisplayCalendarOption = { id: string; name: string; primary: boolean; shown: boolean };

export type CalendarDisplayList = {
  status: "active" | "not_connected" | "needs_reauth" | "disabled";
  calendars: DisplayCalendarOption[];
};

const statuses = new Set(["active", "not_connected", "needs_reauth"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** POST cevabını doğrular; beklenen biçimde değilse null (okuma hatası). Bozuk takvim satırı atılır. */
export function parseCalendarDisplayList(value: unknown): CalendarDisplayList | null {
  if (!isRecord(value) || typeof value.enabled !== "boolean") return null;
  if (!value.enabled) return { status: "disabled", calendars: [] };
  if (typeof value.status !== "string" || !statuses.has(value.status) || !Array.isArray(value.calendars)) return null;
  const calendars: DisplayCalendarOption[] = [];
  for (const item of value.calendars) {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id || typeof item.name !== "string") continue;
    calendars.push({ id: item.id, name: item.name || "Takvim", primary: item.primary === true, shown: item.shown === true });
  }
  return { status: value.status as CalendarDisplayList["status"], calendars };
}

/** Başlangıç seçimi: sunucunun "gösteriliyor" dediği takvimler. */
export function initialSelection(calendars: readonly DisplayCalendarOption[]): Set<string> {
  return new Set(calendars.filter((calendar) => calendar.shown).map((calendar) => calendar.id));
}

/**
 * Kaydedilecek seçim. Yalnız birincil takvim seçiliyse null (varsayılan) yazılır: birincil takvim her zaman doğru
 * takvime çözülür. Diğer durumlarda listedeki sırayla kimlikler; hiçbiri seçili değilse boş dizi.
 */
export function selectionToSave(calendars: readonly DisplayCalendarOption[], chosen: ReadonlySet<string>): string[] | null {
  const ids = calendars.filter((calendar) => chosen.has(calendar.id)).map((calendar) => calendar.id);
  const primary = calendars.find((calendar) => calendar.primary);
  if (primary && ids.length === 1 && ids[0] === primary.id) return null;
  return ids;
}

export function sameSelection(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

/** Seçim sayısının kısa notu (panelin altında). */
export function selectionNote(count: number): string {
  if (count === 0) return "Hiçbir takvim seçili değil: Plan ve Bugün'de etkinlik görünmez.";
  if (count >= MAX_SHOWN_CALENDARS) return `En fazla ${MAX_SHOWN_CALENDARS} takvim seçilebilir.`;
  return count === 1 ? "1 takvim seçili." : `${count} takvim seçili.`;
}
