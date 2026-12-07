// Ayarlar → AI → Bağlantılar: Google Takvim'e bağlı Google hesaplarının saf modeli (DOM'dan ve ağdan bağımsız, birim
// testli). Kullanıcı başına en çok 3 hesap; biri varsayılandır (Lumi, hesap söylenmezse oraya yazar).
// Sunucu sözleşmesi:
// - GET    /api/integrations/google-calendar → { enabled, accounts: [{ id, email, status, lastError, isDefault,
//          connectedAt, capabilities: { calendar, tasks }, calendarIds }], maxAccounts, maxDisplayCalendars, … }
//          (hesaplar en eski önce; varsayılan değişince sıra değişmez)
// - PATCH  /api/integrations/google-calendar { defaultAccountId } → GET ile aynı biçim; 404 { code: "account_not_found" }
// - DELETE /api/integrations/google-calendar?accountId=<id> → { accountId, revoked, revokeAttempted, deleted }
// - POST   /api/integrations/google-calendar/connect: gövdesiz = yeni hesap, { accountId } = o hesabı yeniden bağla
//          → { url } | 409 { code: "limit_reached" } | 404 { code: "account_not_found" } (kodsuz 404: özellik kapalı)
// - OAuth dönüşü /dashboard/settings?tab=ai&calendar=<sonuç>[&account=<id>]
// Metinler kullanıcıya görünür: kısa, sakin, teknik terimsiz.

export type CalendarAccountStatus = "active" | "needs_reauth";

export type CalendarAccount = {
  id: string;
  email: string;
  status: CalendarAccountStatus;
  /** Sunucunun sabit kodu (needs_reauth nedeni: invalid_grant, scope_missing, decrypt_failed) ya da null. */
  lastError: string | null;
  isDefault: boolean;
  /** Google Görevler izni verilmiş mi (kapsamdan; durumdan bağımsız). Eski bağlantılarda yok. */
  tasks: boolean;
};

export type CalendarConnection = {
  enabled: boolean;
  /** En eski önce. Hesap varsa tam olarak biri varsayılandır (parse bunu garanti eder). */
  accounts: CalendarAccount[];
  maxAccounts: number;
};

export const DEFAULT_MAX_ACCOUNTS = 3;

const accountStatuses: readonly CalendarAccountStatus[] = ["active", "needs_reauth"];

/** Özellik kapalı (ya da sunucuda yok): bölüm hiç gösterilmez. */
export const disabledCalendarConnection: CalendarConnection = {
  enabled: false,
  accounts: [],
  maxAccounts: DEFAULT_MAX_ACCOUNTS,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Tek varsayılan: işaretli ilk hesap, hiçbiri işaretli değilse en eski (sunucunun kuralıyla aynı). */
function withSingleDefault(accounts: CalendarAccount[], preferredId?: string): CalendarAccount[] {
  const chosen =
    accounts.find((account) => preferredId !== undefined && account.id === preferredId) ??
    accounts.find((account) => account.isDefault) ??
    accounts.at(0);
  if (!chosen) return accounts;
  return accounts.map((account) =>
    account.isDefault === (account.id === chosen.id) ? account : { ...account, isDefault: account.id === chosen.id },
  );
}

function parseAccount(value: unknown): CalendarAccount | null {
  if (!isRecord(value)) return null;
  const { id, email, status, lastError, isDefault, capabilities } = value;
  if (typeof id !== "string" || !id.trim()) return null;
  if (typeof status !== "string" || !accountStatuses.includes(status as CalendarAccountStatus)) return null;
  const trimmedEmail = typeof email === "string" ? email.trim() : "";
  return {
    id: id.trim(),
    email: trimmedEmail || "Google hesabı",
    status: status as CalendarAccountStatus,
    lastError: typeof lastError === "string" && lastError ? lastError : null,
    isDefault: isDefault === true,
    tasks: isRecord(capabilities) && capabilities.tasks === true,
  };
}

/**
 * GET (ve PATCH) cevabını doğrular. Beklenen biçimde değilse null (ekran okuma hatası gösterir; tahmin yazılmaz).
 * Özellik kapalıysa diğer alanlara bakılmaz. Bozuk hesap satırı (kimliksiz ya da tanınmayan durum) atılır; aynı
 * kimlik iki kez gelirse ilki kalır.
 */
export function parseCalendarConnection(value: unknown): CalendarConnection | null {
  if (!isRecord(value) || typeof value.enabled !== "boolean") return null;
  if (!value.enabled) return disabledCalendarConnection;
  if (!Array.isArray(value.accounts)) return null;
  const accounts: CalendarAccount[] = [];
  for (const item of value.accounts) {
    const account = parseAccount(item);
    if (account && !accounts.some((existing) => existing.id === account.id)) accounts.push(account);
  }
  const max = value.maxAccounts;
  return {
    enabled: true,
    accounts: withSingleDefault(accounts),
    maxAccounts: typeof max === "number" && Number.isInteger(max) && max >= 1 ? max : DEFAULT_MAX_ACCOUNTS,
  };
}

export function canAddAccount(connection: CalendarConnection): boolean {
  return connection.enabled && connection.accounts.length < connection.maxAccounts;
}

export function hasActiveAccount(connection: CalendarConnection): boolean {
  return connection.accounts.some((account) => account.status === "active");
}

export function findAccount(connection: CalendarConnection | null, accountId: string | null | undefined): CalendarAccount | null {
  if (!connection || !accountId) return null;
  const id = accountId.toLowerCase();
  return connection.accounts.find((account) => account.id.toLowerCase() === id) ?? null;
}

/**
 * Hesap kaldırıldıktan sonraki yerel durum (sunucu cevabı gelene kadar): varsayılan hesap kaldırıldıysa kalan en eski
 * hesap varsayılan olur (veritabanının kuralı).
 */
export function withoutAccount(connection: CalendarConnection, accountId: string): CalendarConnection {
  const remaining = connection.accounts.filter((account) => account.id !== accountId);
  const removedDefault = connection.accounts.some((account) => account.id === accountId && account.isDefault);
  const accounts = removedDefault ? remaining.map((account) => ({ ...account, isDefault: false })) : remaining;
  return { ...connection, accounts: withSingleDefault(accounts) };
}

/** Varsayılan hesap değişti (PATCH cevabı okunamadıysa yerel yedek). Listede yoksa durum değişmez. */
export function withDefaultAccount(connection: CalendarConnection, accountId: string): CalendarConnection {
  if (!connection.accounts.some((account) => account.id === accountId)) return connection;
  return { ...connection, accounts: withSingleDefault(connection.accounts, accountId) };
}

// --- Satır görünümleri ----------------------------------------------------------------------------------------

export const calendarServiceName = "Google Takvim";
export const tasksServiceName = "Google Görevler";

const introDetail = "Etkinliklerin Plan ve Bugün'de görünür; Lumi onayınla takvimine yazar.";

/** "Google Takvim" baş satırı: hizmetin adı, kısa açıklama; hesap yokken "Bağla" (bugünkü bağlanma deneyimi). */
export type CalendarHeadView = {
  detail: string;
  /** Ekran okuyucuya açıklamanın önünde okunan durum; görünür metin durumu söylüyorsa null. */
  srStatus: string | null;
  connect: { label: string; name: string } | null;
};

export function calendarHeadView(connection: CalendarConnection): CalendarHeadView {
  const count = connection.accounts.length;
  if (count === 0) {
    return { detail: introDetail, srStatus: "Bağlı değil", connect: { label: "Bağla", name: `Bağla: ${calendarServiceName}` } };
  }
  if (count === 1) return { detail: introDetail, srStatus: null, connect: null };
  return {
    detail: "Etkinliklerin Plan ve Bugün'de görünür; Lumi onayınla, hesap belirtmezsen varsayılan hesaba yazar.",
    srStatus: null,
    connect: null,
  };
}

/** needs_reauth nedeni (sunucunun sabit kodundan). Tanınmayan ya da boş kodda genel cümle. */
export function calendarReauthReason(lastError: string | null): string {
  if (lastError === "invalid_grant") return "Google'daki izin kaldırılmış ya da süresi dolmuş.";
  if (lastError === "scope_missing") return "Takvim izinlerinden biri eksik.";
  return "Bağlantının yenilenmesi gerekiyor.";
}

export type CalendarAccountAction = "reconnect" | "default" | "remove";

type ActionButtonView = { action: CalendarAccountAction; label: string; name: string };

export type CalendarAccountView = {
  /** Birden çok hesap varken varsayılan hesabın işareti; diğerlerinde null. */
  defaultNote: string | null;
  /** Yeniden bağlanmalı: uyarı tonunda kısa neden. Etkin hesapta null. */
  warn: { srStatus: string; text: string } | null;
  /** Etkin hesapta Google Görevler izni yoksa küçük, sakin not ve izin yolu; diğerlerinde null. */
  tasks: { text: string; label: string; name: string } | null;
  /** Satırın birincil düğmesi (tint). `danger`: kaldırma tek eylemse yazı yıkıcı tonda. */
  primary: ActionButtonView & { danger: boolean };
  /** İkincil, sakin metin düğme ("Kaldır") ya da null. */
  secondary: ActionButtonView | null;
};

function actionButton(action: CalendarAccountAction, email: string): ActionButtonView {
  const label = action === "reconnect" ? "Yeniden bağla" : action === "default" ? "Varsayılan yap" : "Kaldır";
  // Erişilebilir ad görünür etiketle başlar (sesle komut verenler görünür adı söyler), sonra hangi hesap olduğu.
  return { action, label, name: `${label}: ${email}` };
}

/**
 * Hesap satırı. Eylem kuralı: yeniden bağlanmalı → "Yeniden bağla" + ikincil "Kaldır"; birden çok hesapta varsayılan
 * olmayan etkin hesap → "Varsayılan yap" + ikincil "Kaldır"; tek eylem kaldıysa "Kaldır" birincil düğmede (yıkıcı yazı).
 * Birincil düğme aynı yerde kalır (yalnız etiketi değişir): varsayılan değişince odak kaybolmaz.
 */
export function calendarAccountView(account: CalendarAccount, accountCount: number): CalendarAccountView {
  const multiple = accountCount > 1;
  const defaultNote = multiple && account.isDefault ? "Varsayılan hesap" : null;
  if (account.status === "needs_reauth") {
    return {
      defaultNote,
      warn: { srStatus: "Yeniden bağlanmalı", text: calendarReauthReason(account.lastError) },
      tasks: null,
      primary: { ...actionButton("reconnect", account.email), danger: false },
      secondary: actionButton("remove", account.email),
    };
  }
  const tasks = account.tasks
    ? null
    : { text: `${tasksServiceName}'e erişim yok.`, label: "İzin ver", name: `İzin ver: ${tasksServiceName}, ${account.email}` };
  if (multiple && !account.isDefault) {
    return {
      defaultNote,
      warn: null,
      tasks,
      primary: { ...actionButton("default", account.email), danger: false },
      secondary: actionButton("remove", account.email),
    };
  }
  return { defaultNote, warn: null, tasks, primary: { ...actionButton("remove", account.email), danger: true }, secondary: null };
}

/** Hesap listesinin altı: "Hesap ekle" ya da sınır dolunca kısa not. Hiç hesap yokken null (baş satırda "Bağla"). */
export type CalendarAddView = { kind: "add"; label: string; name: string } | { kind: "full"; note: string } | null;

export function calendarAddView(connection: CalendarConnection): CalendarAddView {
  if (!connection.enabled || connection.accounts.length === 0) return null;
  if (canAddAccount(connection)) return { kind: "add", label: "Hesap ekle", name: `Hesap ekle: ${calendarServiceName}` };
  return { kind: "full", note: `En fazla ${connection.maxAccounts} Google hesabı bağlanabilir.` };
}

// --- Bağlanma paneli ------------------------------------------------------------------------------------------

/** Bağlanma paneli neyi açar: yeni hesap, yeniden bağlama (needs_reauth) ya da Google Görevler izni. */
export type CalendarConnectTarget = { mode: "add" } | { mode: "reconnect" | "tasks"; accountId: string; email: string };

export const addAccountTarget: CalendarConnectTarget = { mode: "add" };

export type ConnectSheetCopy = {
  title: string;
  /** Açıklamanın başındaki hesap e-postası (uzun adres satır kırabilsin diye ayrı); yoksa null. */
  email: string | null;
  description: string;
  stepsCaption: string;
  steps: string[];
};

const warningStep = "Google bu küçük uygulamayı incelemediği için bir uyarı gösterir. “Gelişmiş”e dokunup devam et.";
const stepWords = ["", "Bir", "İki", "Üç", "Dört"];

function stepsCaption(count: number): string {
  const word = (stepWords[count] ?? String(count)).toLocaleLowerCase("tr-TR");
  return `Google'da seni ${word} adım bekliyor`;
}

export function connectSheetCopy(target: CalendarConnectTarget, accountCount: number): ConnectSheetCopy {
  if (target.mode === "reconnect") {
    const steps = [
      "Google hesap sorarsa bu hesabı seç.",
      warningStep,
      "İzin ekranında iki takvim kutusunun da işaretli olduğundan emin ol. Görevler kutusu isteğe bağlı.",
    ];
    return {
      title: "Hesabı yeniden bağla",
      email: target.email,
      description: "için Google'dan yeniden izin istenir. Seçtiğin takvimler ve varsayılan hesap ayarı korunur.",
      stepsCaption: stepsCaption(steps.length),
      steps,
    };
  }
  if (target.mode === "tasks") {
    const steps = [
      "Google hesap sorarsa bu hesabı seç.",
      warningStep,
      "İzin ekranında görevler kutusunu da işaretle; iki takvim kutusu işaretli kalsın.",
    ];
    return {
      title: `${tasksServiceName}'e izin ver`,
      email: target.email,
      description:
        "hesabındaki görevleri Lumi görebilir; görev eklemek ya da tamamlamak için her seferinde onayını ister. Takvim bağlantın aynen kalır.",
      stepsCaption: stepsCaption(steps.length),
      steps,
    };
  }
  if (accountCount > 0) {
    const steps = [
      "Google'da eklemek istediğin hesabı seç.",
      warningStep,
      "İzin ekranında iki takvim kutusunun da işaretli olduğundan emin ol. Görevler kutusu isteğe bağlı.",
    ];
    return {
      title: "Başka bir Google hesabı ekle",
      email: null,
      description:
        "Bu hesabın etkinlikleri de Plan ve Bugün'de görünür ve Lumi onları görür. Ekleme, değiştirme ya da silme için Lumi her seferinde onayını ister.",
      stepsCaption: stepsCaption(steps.length),
      steps,
    };
  }
  const steps = [
    warningStep,
    "İzin ekranında iki takvim kutusunun da işaretli olduğundan emin ol. Görevler kutusu isteğe bağlı: işaretlersen Lumi Google Görevler'ini de görür.",
  ];
  return {
    title: "Google Takvim'i bağla",
    email: null,
    description:
      "Etkinliklerin Plan ve Bugün'de görevlerinin yanında görünür ve Lumi onları görür. Ekleme, değiştirme ya da silme için Lumi her seferinde onayını ister; kimseye davet ya da e-posta göndermez.",
    stepsCaption: stepsCaption(steps.length),
    steps,
  };
}

/**
 * Google'a gitmeden önce sekmenin oturum deposuna yazılan niyet: dönüşteki "Tekrar dene" aynı işi (aynı hesabı) yeniden
 * açsın. Hesap e-postası yazılmaz (yalnız kimlik ve tür).
 */
export const connectIntentStorageKey = "lumimate:calendar-connect-intent";

export type CalendarConnectIntent = { mode: CalendarConnectTarget["mode"]; accountId: string | null };

export function serializeConnectIntent(target: CalendarConnectTarget): string {
  const intent: CalendarConnectIntent = { mode: target.mode, accountId: target.mode === "add" ? null : target.accountId };
  return JSON.stringify(intent);
}

export function parseConnectIntent(raw: string | null): CalendarConnectIntent | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) return null;
    const { mode, accountId } = value;
    if (mode !== "add" && mode !== "reconnect" && mode !== "tasks") return null;
    if (mode === "add") return { mode, accountId: null };
    return typeof accountId === "string" && accountId ? { mode, accountId } : null;
  } catch {
    return null;
  }
}

/**
 * Dönüş toast'ındaki "Tekrar dene"nin açacağı iş. Niyetteki hesap hâlâ varsa onu yeniden bağlar (artık yeniden
 * bağlanmalıysa "reconnect"); yoksa yer varsa yeni hesap; sınır doluysa null (düğme yok). Liste okunamadıysa yeni hesap
 * (sunucu sınırı yine denetler).
 */
export function retryTargetFor(intent: CalendarConnectIntent | null, connection: CalendarConnection | null): CalendarConnectTarget | null {
  const account = intent?.accountId ? findAccount(connection, intent.accountId) : null;
  if (account) {
    const mode = account.status === "needs_reauth" || intent?.mode !== "tasks" ? "reconnect" : "tasks";
    return { mode, accountId: account.id, email: account.email };
  }
  if (!connection || canAddAccount(connection)) return addAccountTarget;
  return null;
}

// --- OAuth dönüşü ----------------------------------------------------------------------------------------------

export type CalendarReturnOutcome = "connected" | "limit_reached" | "denied" | "scope_missing" | "account_mismatch" | "error";

const returnOutcomes: readonly CalendarReturnOutcome[] = [
  "connected",
  "limit_reached",
  "denied",
  "scope_missing",
  "account_mismatch",
  "error",
];

export const calendarReturnParam = "calendar";
export const calendarReturnAccountParam = "account";

export type CalendarReturn = {
  outcome: CalendarReturnOutcome | null;
  /** `connected` dönüşünde eklenen ya da yenilenen hesabın kimliği; diğer sonuçlarda null. */
  accountId: string | null;
  cleanedSearch: string;
};

/**
 * `?calendar=` dönüş parametresini okur. Parametre yoksa null (URL'ye dokunulmaz). Varsa sonucu (tanınmayan değer: null,
 * toast yok), `connected`'da hesap kimliğini ve `calendar` ile `account` parametreleri çıkarılmış sorgu dizesini döner;
 * diğer parametreler (ör. `tab=ai`) korunur.
 */
export function readCalendarReturn(search: string): CalendarReturn | null {
  const params = new URLSearchParams(search);
  if (!params.has(calendarReturnParam)) return null;
  const value = params.get(calendarReturnParam);
  const account = params.get(calendarReturnAccountParam)?.trim() ?? "";
  params.delete(calendarReturnParam);
  params.delete(calendarReturnAccountParam);
  const rest = params.toString();
  const outcome = returnOutcomes.find((candidate) => candidate === value) ?? null;
  return { outcome, accountId: outcome === "connected" && account ? account : null, cleanedSearch: rest ? `?${rest}` : "" };
}

/** Toast türü (glass ToastKind'in alt kümesi). */
export type CalendarToastKind = "done" | "info" | "error";

export type CalendarToast = {
  text: string;
  kind: CalendarToastKind;
  /** "Tekrar dene" düğmesi: bağlanma panelini yeniden açar (hedef retryTargetFor ile seçilir). */
  retry: boolean;
};

/**
 * Dönüş sonucu → tek toast. `account`: `connected`'da eklenen/yenilenen hesap (liste okunduysa): e-postası söylenir;
 * Google Görevler izni verilmediyse sakin bir ek cümle. `maxAccounts`: sınır metni.
 */
export function calendarReturnToast(
  outcome: CalendarReturnOutcome,
  context: { account?: CalendarAccount | null; maxAccounts?: number } = {},
): CalendarToast {
  switch (outcome) {
    case "connected": {
      const account = context.account;
      if (!account) return { text: "Google Takvim bağlandı", kind: "done", retry: false };
      const tasksNote = account.status === "active" && !account.tasks ? ` ${tasksServiceName} izni verilmedi.` : "";
      return { text: `${account.email} bağlandı.${tasksNote}`, kind: "done", retry: false };
    }
    case "limit_reached":
      return {
        text: `En fazla ${context.maxAccounts ?? DEFAULT_MAX_ACCOUNTS} Google hesabı bağlanabilir. Önce birini kaldır.`,
        kind: "error",
        retry: false,
      };
    case "denied":
      return { text: "Bağlantı iptal edildi", kind: "info", retry: false };
    case "scope_missing":
      return { text: "Google Takvim bağlanmadı. İki takvim izni de işaretli olmalı.", kind: "error", retry: true };
    case "account_mismatch":
      return {
        text: "Bağlantı kurulmadı. Google'dan farklı bir LumiMate hesabıyla dönüldü.",
        kind: "error",
        retry: false,
      };
    default:
      return { text: "Google Takvim bağlanamadı", kind: "error", retry: true };
  }
}

// --- Kaldırma ve varsayılan --------------------------------------------------------------------------------------

export type RemoveSheetCopy = { title: string; email: string; description: string };

/**
 * Kaldırma onayı: hangi hesabın kaldırılacağını söyler. Varsayılan hesap kaldırılıyorsa yerine geçecek hesabı da
 * (kalan en eski) söyler.
 */
export function removeSheetCopy(account: CalendarAccount, accounts: readonly CalendarAccount[]): RemoveSheetCopy {
  const next = account.isDefault ? accounts.find((candidate) => candidate.id !== account.id) : undefined;
  const base =
    "hesabının takvimini Lumi artık göremez ve yazamaz; etkinlikleri Plan ve Bugün'den kalkar. Google'daki etkinliklerin silinmez.";
  return {
    // Soru eki "mı?" dar telefonda (360 px) başlığın ikinci satırına tek başına düşmesin: önündeki boşluk bölünmez.
    title: "Google hesabı kaldırılsın\u00a0mı?",
    email: account.email,
    description: next ? `${base} Varsayılan hesap ${next.email} olur.` : base,
  };
}

/**
 * DELETE cevabından: Google'daki izin kaldırılmaya çalışıldı ama kaldırılamadı mı (kullanıcıya not gerekir). İptal
 * edilecek anahtar yoksa (`revokeAttempted: false`; ör. "yeniden bağlanmalı" durumunda anahtar zaten silinmiş) Google
 * tarafında yapılacak bir şey yoktur, not gösterilmez. Beklenmeyen cevapta not gösterilir (fazladan not, eksik değil).
 */
export function revokeFailedFromResponse(value: unknown): boolean {
  const data = isRecord(value) ? value : {};
  if (data.revoked === true) return false;
  return data.revokeAttempted !== false;
}

/**
 * Hesap kaldırılınca gösterilen toast (hesabın e-postasıyla). Google'daki izin kaldırılamadıysa (`revokeFailed`) toast
 * bunu da söyler (ekran okuyucu duyurur); ayrıntı ve izinler sayfasının bağlantısı bölümdeki kalıcı nottadır.
 */
export function calendarRemoveToast(email: string, revokeFailed: boolean): CalendarToast {
  return revokeFailed
    ? { text: `${email} kaldırıldı. Google'daki izni de ayrıca kaldır.`, kind: "info", retry: false }
    : { text: `${email} kaldırıldı`, kind: "done", retry: false };
}

/** Kalıcı not: Google'daki izni kaldırılamayan hesap. */
export function revokeNoteText(email: string): string {
  return `${email} için Google'daki izin kaldırılamadı. LumiMate erişimini o hesabın izinler sayfasından ayrıca kaldır.`;
}

export function defaultChangedToast(email: string): CalendarToast {
  return { text: `Varsayılan hesap: ${email}`, kind: "done", retry: false };
}

/**
 * Bağlanma adresi yalnız aynı kökene ya da Google'ın hesap sunucusuna (https) gidebilir; başka bir yere
 * (javascript:, http, başka alan adı) gidilmez.
 */
export function isSafeConnectUrl(url: string, origin: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, origin);
    // javascript:/data: adreslerinin kökeni "null"dır; aynı kökenle eşleşmez.
    if (parsed.origin === origin) return true;
    return parsed.protocol === "https:" && parsed.hostname === "accounts.google.com";
  } catch {
    return false;
  }
}

/** Google hesabındaki üçüncü taraf erişimleri sayfası (izin sunucuda kaldırılamadığında). */
export const googlePermissionsUrl = "https://myaccount.google.com/permissions";
