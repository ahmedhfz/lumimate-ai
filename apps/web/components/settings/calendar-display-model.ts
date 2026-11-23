// Ayarlar → AI → Bağlantılar → "Plan ve Bugün" (Google Takvim etkinliklerinin gösterileceği takvimler): saf model.
// Bütün Google hesaplarının takvimleri hesap başlıklarıyla gruplanır; seçim bütün hesaplarda TOPLAM en çok 10.
// Sunucu sözleşmesi:
// - POST /api/integrations/google-calendar/calendars → { enabled, maxDisplayCalendars, accounts: [{ id, email, status,
//        isDefault, calendars: [{ id, name, primary, shown }], selection, error }] }
//        Hesabın `selection`'ı null: varsayılan (yalnız birincil takvim). Boş dizi: hiçbir takvim gösterilmez.
//        needs_reauth hesap `calendars: []` ile gelir; `error` dolu hesabın listesi okunamadı (diğerleri sürer).
// - PUT  /api/integrations/google-calendar/calendars { selections: [{ accountId, calendarIds: string[] | null }] }
//        → 200 { selections } | 409 { code: "display_limit" } | 404 { code: "account_not_found" } | 400 biçim.
//        Listede olmayan hesapların seçimi değişmez ve toplama girer.

export const MAX_SHOWN_CALENDARS = 10;

export type DisplayCalendarOption = { id: string; name: string; primary: boolean; shown: boolean };

/** ready: takvimleri seçilebilir; needs_reauth: hesap yeniden bağlanmalı; unavailable: listesi şu an okunamadı. */
export type DisplayAccountState = "ready" | "needs_reauth" | "unavailable";

export type DisplayAccount = {
  id: string;
  email: string;
  isDefault: boolean;
  state: DisplayAccountState;
  calendars: DisplayCalendarOption[];
  /** Sunucudaki kayıtlı seçim (seçilemeyen hesabın toplama giren payı buradan sayılır). */
  selection: string[] | null;
};

export type CalendarDisplayList =
  | { status: "disabled" }
  | { status: "ready"; maxTotal: number; accounts: DisplayAccount[] };

/** Hesap kimliği → seçili takvim kimlikleri (yalnız seçilebilir hesaplar). */
export type DisplayChoices = ReadonlyMap<string, ReadonlySet<string>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseCalendars(value: unknown): DisplayCalendarOption[] {
  if (!Array.isArray(value)) return [];
  const calendars: DisplayCalendarOption[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id || typeof item.name !== "string") continue;
    if (calendars.some((calendar) => calendar.id === item.id)) continue;
    calendars.push({ id: item.id, name: item.name || "Takvim", primary: item.primary === true, shown: item.shown === true });
  }
  return calendars;
}

function parseSelection(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

function parseAccount(value: unknown): DisplayAccount | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id) return null;
  if (value.status !== "active" && value.status !== "needs_reauth") return null;
  const email = typeof value.email === "string" && value.email.trim() ? value.email.trim() : "Google hesabı";
  const state: DisplayAccountState =
    value.status === "needs_reauth" ? "needs_reauth" : value.error === null || value.error === undefined ? "ready" : "unavailable";
  return {
    id: value.id,
    email,
    isDefault: value.isDefault === true,
    state,
    calendars: state === "ready" ? parseCalendars(value.calendars) : [],
    selection: parseSelection(value.selection),
  };
}

/** POST cevabını doğrular; beklenen biçimde değilse null (okuma hatası). Bozuk hesap ya da takvim satırı atılır. */
export function parseCalendarDisplayList(value: unknown): CalendarDisplayList | null {
  if (!isRecord(value) || typeof value.enabled !== "boolean") return null;
  if (!value.enabled) return { status: "disabled" };
  if (!Array.isArray(value.accounts)) return null;
  const accounts: DisplayAccount[] = [];
  for (const item of value.accounts) {
    const account = parseAccount(item);
    if (account && !accounts.some((existing) => existing.id === account.id)) accounts.push(account);
  }
  const max = value.maxDisplayCalendars;
  return {
    status: "ready",
    maxTotal: typeof max === "number" && Number.isInteger(max) && max >= 1 ? max : MAX_SHOWN_CALENDARS,
    accounts,
  };
}

/** Kayıtlı seçimin toplamdaki payı (veritabanının sayımı): null = birincil takvim (1), [] = 0, dizi = uzunluğu. */
export function displaySelectionCount(selection: readonly string[] | null): number {
  return selection === null ? 1 : selection.length;
}

/** Başlangıç seçimi: seçilebilir her hesapta sunucunun "gösteriliyor" dediği takvimler. */
export function initialChoices(accounts: readonly DisplayAccount[]): Map<string, Set<string>> {
  const choices = new Map<string, Set<string>>();
  for (const account of accounts) {
    if (account.state !== "ready") continue;
    choices.set(account.id, new Set(account.calendars.filter((calendar) => calendar.shown).map((calendar) => calendar.id)));
  }
  return choices;
}

/** Seçilemeyen hesapların (yeniden bağlanmalı ya da okunamadı) kayıtlı seçimleri: değişmez ama toplama girer. */
export function lockedSelectionCount(accounts: readonly DisplayAccount[]): number {
  return accounts.reduce((sum, account) => (account.state === "ready" ? sum : sum + displaySelectionCount(account.selection)), 0);
}

/** Toplam seçim: seçilebilir hesaplarda işaretli olanlar (listede olan takvimler) + seçilemeyenlerin kayıtlı payı. */
export function totalChosen(accounts: readonly DisplayAccount[], choices: DisplayChoices): number {
  let total = lockedSelectionCount(accounts);
  for (const account of accounts) {
    if (account.state !== "ready") continue;
    const chosen = choices.get(account.id);
    if (chosen) total += account.calendars.filter((calendar) => chosen.has(calendar.id)).length;
  }
  return total;
}

export function isSelectionFull(accounts: readonly DisplayAccount[], choices: DisplayChoices, maxTotal: number): boolean {
  return totalChosen(accounts, choices) >= maxTotal;
}

/**
 * Bir takvimin işaretini çevirir. Kaldırmak her zaman olur; eklemek yalnız toplam sınırın altındaysa (doluysa seçim
 * aynen döner). Seçilemeyen hesapta ya da listede olmayan takvimde hiçbir şey değişmez.
 */
export function toggleChoice(
  accounts: readonly DisplayAccount[],
  choices: DisplayChoices,
  accountId: string,
  calendarId: string,
  maxTotal: number,
): DisplayChoices {
  const account = accounts.find((candidate) => candidate.id === accountId);
  if (!account || account.state !== "ready" || !account.calendars.some((calendar) => calendar.id === calendarId)) return choices;
  const current = choices.get(accountId) ?? new Set<string>();
  const next = new Set(current);
  if (next.has(calendarId)) next.delete(calendarId);
  else if (totalChosen(accounts, choices) < maxTotal) next.add(calendarId);
  else return choices;
  const result = new Map(choices);
  result.set(accountId, next);
  return result;
}

/**
 * Bir hesabın kaydedilecek seçimi. Yalnız birincil takvim seçiliyse null (varsayılan) yazılır: birincil takvim her zaman
 * doğru takvime çözülür. Diğer durumlarda listedeki sırayla kimlikler; hiçbiri seçili değilse boş dizi.
 */
export function selectionToSave(calendars: readonly DisplayCalendarOption[], chosen: ReadonlySet<string>): string[] | null {
  const ids = calendars.filter((calendar) => chosen.has(calendar.id)).map((calendar) => calendar.id);
  const primary = calendars.find((calendar) => calendar.primary);
  if (primary && ids.length === 1 && ids[0] === primary.id) return null;
  return ids;
}

export type DisplaySelectionPayload = { accountId: string; calendarIds: string[] | null };

/**
 * Tek PUT'un gövdesi: seçilebilir bütün hesapların seçimi birlikte (bir hesaptan diğerine takvim taşırken ara toplam
 * 10'u aşmasın; sunucu yalnız sonucu denetler). Seçilemeyen hesaplar gönderilmez, kayıtlı seçimleri korunur.
 */
export function selectionsToSave(accounts: readonly DisplayAccount[], choices: DisplayChoices): DisplaySelectionPayload[] {
  return accounts
    .filter((account) => account.state === "ready")
    .map((account) => ({ accountId: account.id, calendarIds: selectionToSave(account.calendars, choices.get(account.id) ?? new Set()) }));
}

export function sameSelection(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

export function sameChoices(a: DisplayChoices, b: DisplayChoices): boolean {
  const empty = new Set<string>();
  const ids = new Set([...a.keys(), ...b.keys()]);
  for (const id of ids) if (!sameSelection(a.get(id) ?? empty, b.get(id) ?? empty)) return false;
  return true;
}

/**
 * Liste yeniden okununca (okunamayan hesap için "Tekrar dene", ya da kaydetme reddedilince) kaydedilmemiş seçim
 * kaybolmasın: önceden de seçilebilir olan hesapların seçimi korunur (yeni listede olmayan takvimler düşer); yeni
 * seçilebilir olan hesaplar sunucunun seçimiyle başlar.
 */
export function mergeChoices(
  previousAccounts: readonly DisplayAccount[],
  previousChoices: DisplayChoices,
  nextAccounts: readonly DisplayAccount[],
): Map<string, Set<string>> {
  const merged = initialChoices(nextAccounts);
  for (const account of nextAccounts) {
    if (account.state !== "ready") continue;
    const before = previousAccounts.find((candidate) => candidate.id === account.id);
    const chosen = previousChoices.get(account.id);
    if (!before || before.state !== "ready" || !chosen) continue;
    const listed = new Set(account.calendars.map((calendar) => calendar.id));
    merged.set(account.id, new Set([...chosen].filter((id) => listed.has(id))));
  }
  return merged;
}

/** Seçim sayısının kısa notu (panelin altında). Birden çok hesapta sınırın toplam olduğu söylenir. */
export function selectionNote(count: number, maxTotal: number = MAX_SHOWN_CALENDARS, multipleAccounts = false): string {
  if (count === 0) return "Hiçbir takvim seçili değil: Plan ve Bugün'de etkinlik görünmez.";
  if (count >= maxTotal) {
    return multipleAccounts
      ? `Bütün hesaplarda toplam en fazla ${maxTotal} takvim seçilebilir.`
      : `En fazla ${maxTotal} takvim seçilebilir.`;
  }
  return count === 1 ? "1 takvim seçili." : `${count} takvim seçili.`;
}

/** Seçilemeyen hesabın grubundaki açıklama; kayıtlı seçimi toplama giriyorsa bunu da söyler. */
export function accountGroupNote(account: DisplayAccount): string | null {
  if (account.state === "ready") return account.calendars.length ? null : "Bu hesapta gösterilebilecek takvim yok.";
  const count = displaySelectionCount(account.selection);
  const kept = count > 0 ? ` Önceki seçimi (${count} takvim) korunur.` : "";
  return account.state === "needs_reauth"
    ? `Bu hesap yeniden bağlanana kadar takvimleri seçilemez.${kept}`
    : `Bu hesabın takvimleri şu an okunamadı.${kept}`;
}

export type DisplaySaveFailure = { message: string; reload: boolean };

/**
 * Kaydetme reddedildi: kullanıcıya kısa metin ve listenin yeniden okunup okunmayacağı. Sınır (409) ya da artık olmayan
 * hesap (404 account_not_found) başka bir yerde değişen duruma işaret eder: liste yeniden okunur, seçim korunur.
 */
export function displaySaveFailure(status: number, body: unknown, maxTotal: number = MAX_SHOWN_CALENDARS): DisplaySaveFailure {
  const code = isRecord(body) && typeof body.code === "string" ? body.code : null;
  if (status === 409 && code === "display_limit") {
    return { message: `Seçim ${maxTotal} takvimi aşıyor. Birkaç takvimi kaldırıp tekrar kaydet.`, reload: true };
  }
  if (status === 404 && code === "account_not_found") {
    return { message: "Hesaplardan biri artık bağlı değil; liste yenilendi. Seçimini kontrol edip tekrar kaydet.", reload: true };
  }
  if (status === 404) return { message: "Google Takvim şu an kullanılamıyor.", reload: false };
  return { message: "Seçim kaydedilemedi. Tekrar dene.", reload: false };
}
