"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { Chip, ErrorNotice, Switch, useToast } from "@/components/ui/glass";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import {
  currentPushEndpoint,
  disablePushOnThisDevice,
  enablePushOnThisDevice,
  isAndroid,
  readPushDeviceState,
  type PushDeviceState,
} from "@/lib/push/client";
import {
  isInQuietHours,
  MEAL_DEFAULT_TIMES,
  MEAL_LABELS,
  mapPreferencesRow,
  normalizeWaterTimes,
  preferencesToArgs,
  TASK_LEAD_OPTIONS,
  TASK_REPEAT_LIMIT,
  TASK_REPEAT_OPTIONS,
  taskLeadLabel,
  toClockTime,
  WATER_TIMES_LIMIT,
  type NotificationPreferences,
  type ReminderMeal,
  type TaskLeadMinutes,
  type TaskRepeatMinutes,
} from "@/lib/push/preferences";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { SettingsSection } from "./settings-ui";
import local from "./notifications.module.css";
import styles from "./settings.module.css";

// Ayarlar > Genel > Bildirimler. Ana anahtar bu cihazın aboneliğidir (izin isteğini tetikler); tür anahtarları,
// saatler ve sessiz saatler hesaba kayıtlıdır ve bütün cihazlara uygulanır. Durumlar: tarayıcı desteklemiyor, iOS'ta
// önce kurulum gerekir, bildirimler kullanılamıyor (yapılandırma/kapatma yolu), izin reddedilmiş, bu cihazda kapalı,
// açık. Tercihler iyimser yazılır; kaydedilemezse geri alınır. Çevrimdışıyken (ya da oturum yenilenmeliyken) anahtarlar,
// saatler ve deneme bildirimi devre dışıdır ve "İnternet gerekli" notu görünür (kaydetmeyi deneyip hata vermez).
//
// Bu cihazda açıkken türler üç grupta: Görevler (zaman, bitene kadar), Gün (sabah, akşam, haftalık), Beslenme (su,
// öğün). Ayrıntılar (saatler, aralık) yalnız anahtar açıkken görünür. Yeni türlerin hepsi varsayılan kapalıdır.

const SAVE_DELAY_MS = 400;

/** Su saatleri için seçenekler (iki saatte bir); kayıtlı başka saat varsa o da gösterilir. */
const WATER_TIME_OPTIONS = ["07:00", "09:00", "11:00", "13:00", "15:00", "17:00", "19:00", "21:00"] as const;
const REMINDER_MEALS: readonly ReminderMeal[] = ["breakfast", "lunch", "dinner"];

const deviceHints: Record<PushDeviceState | "loading", string> = {
  loading: "Durum okunuyor…",
  unsupported: "Bu tarayıcı bildirimleri desteklemiyor.",
  "ios-install": "iPhone'da bildirim için önce Paylaş > Ana Ekrana Ekle ile uygulamayı kur.",
  unconfigured: "Bildirimler şu an kullanılamıyor.",
  denied: "Bildirim izni kapalı.",
  off: "Görev, gün ve beslenme hatırlatmaları için.",
  on: "Bu cihaz hatırlatma alıyor.",
};

function TimeChip({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (next: string) => void;
}) {
  return (
    <label className={cn("glass-tint lm-num", local.timeChip)} data-disabled={disabled || undefined}>
      <span aria-hidden="true">{value}</span>
      <input
        type="time"
        step={60}
        aria-label={label}
        value={value}
        disabled={disabled}
        className={local.timeInput}
        onChange={(event) => {
          const next = toClockTime(event.target.value);
          if (next && next !== value) onChange(next);
        }}
        onClick={(event) => {
          // Masaüstü Chromium tıklamada seçiciyi açmaz; destekleyen tarayıcılarda açık çağrılır.
          try {
            event.currentTarget.showPicker?.();
          } catch {
            /* seçici açılamazsa alan klavyeyle düzenlenebilir kalır */
          }
        }}
      />
    </label>
  );
}

/** Saat çipiyle aynı görünümde seçim: görünen değer üstte, saydam yerel seçici (Android'de sistem listesi) altta. */
function OptionChip<T extends number>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  disabled?: boolean;
  onChange: (next: T) => void;
}) {
  const shown = options.find((option) => option.value === value)?.label ?? String(value);
  return (
    <label className={cn("glass-tint", local.timeChip, local.optionChip)} data-disabled={disabled || undefined}>
      <span aria-hidden="true">{shown}</span>
      <SolarIcon name="alt-arrow-down" size={14} className={local.optionChevron} />
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        className={local.timeInput}
        onChange={(event) => {
          const next = options.find((option) => String(option.value) === event.target.value);
          if (next && next.value !== value) onChange(next.value);
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function PreferenceSwitch({
  label,
  hint,
  checked,
  disabled,
  onChange,
  children,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn(styles.item, local.pref)}>
      <div className={local.prefHead}>
        <span className={local.prefText}>
          <span id={`${id}-label`} className={local.prefLabel}>
            {label}
          </span>
          <span id={`${id}-hint`} className={local.prefHint}>
            {hint}
          </span>
        </span>
        <Switch
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-hint`}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onChange}
        />
      </div>
      {children}
    </div>
  );
}

function SettingRow({ label, first, children }: { label: string; first?: boolean; children: ReactNode }) {
  return (
    <div className={cn(local.timeRow, first && local.timeRowFirst)}>
      <span className={local.timeLabel}>{label}</span>
      {children}
    </div>
  );
}

function QuietWarning({ show, text = "Sessiz saatlere denk geliyor; bu bildirim gelmez." }: { show: boolean; text?: string }) {
  return show ? <p className={local.warn}>{text}</p> : null;
}

const leadOptions = TASK_LEAD_OPTIONS.map((value) => ({ value, label: taskLeadLabel(value) }));
const repeatOptions = TASK_REPEAT_OPTIONS.map((value) => ({ value, label: `${value} dk` }));

export function NotificationSettings({ delay = 0 }: { delay?: number }) {
  const supabase = useMemo(() => createClient(), []);
  const { showToast } = useToast();
  const canWrite = useCanWriteOnline();
  const deviceId = useId();
  const waterLabelId = useId();
  const [device, setDevice] = useState<PushDeviceState | "loading">("loading");
  const [android, setAndroid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [preferencesError, setPreferencesError] = useState(false);
  const [testing, setTesting] = useState(false);
  const saved = useRef<NotificationPreferences | null>(null);
  const pending = useRef<NotificationPreferences | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const saveSeq = useRef(0);

  useEffect(() => {
    let alive = true;
    setAndroid(isAndroid());
    readPushDeviceState()
      .then((state) => {
        if (alive) setDevice(state);
      })
      .catch(() => {
        if (alive) setDevice("off");
      });
    return () => {
      alive = false;
    };
  }, []);

  const loadPreferences = useCallback(async () => {
    setPreferencesError(false);
    const { data, error } = await supabase.rpc("get_notification_settings");
    const mapped = error ? null : mapPreferencesRow(data?.[0]);
    if (!mapped) {
      setPreferencesError(true);
      return;
    }
    saved.current = mapped;
    setPreferences(mapped);
  }, [supabase]);

  useEffect(() => {
    if (device === "on" && !preferences) void loadPreferences();
  }, [device, preferences, loadPreferences]);

  const flushSave = useCallback(() => {
    window.clearTimeout(saveTimer.current);
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    const seq = (saveSeq.current += 1);
    void supabase.rpc("save_notification_settings", preferencesToArgs(next)).then(({ data, error }) => {
      if (seq !== saveSeq.current) return;
      if (error) {
        setPreferences(saved.current);
        showToast({ text: "Bildirim ayarı kaydedilemedi. Tekrar dene.", kind: "error" });
        return;
      }
      const stored = mapPreferencesRow(data?.[0]) ?? next;
      saved.current = stored;
      setPreferences(stored);
    });
  }, [showToast, supabase]);

  // Sayfadan çıkarken bekleyen değişiklik kaybolmasın.
  useEffect(() => () => flushSave(), [flushSave]);

  const updatePreferences = (patch: Partial<NotificationPreferences>) => {
    if (!preferences) return;
    const next = { ...preferences, ...patch };
    setPreferences(next);
    pending.current = next;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(flushSave, SAVE_DELAY_MS);
  };

  const toggleDevice = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      if (next) {
        // İzin isteği tıklamanın içinde ilk iştir (enablePushOnThisDevice); reddedilirse uygulama yeniden soramaz.
        const result = await enablePushOnThisDevice(supabase);
        if (result === "on") {
          setDevice("on");
          showToast({ text: "Bildirimler bu cihazda açık", kind: "done", short: true });
        } else if (result === "denied") {
          setDevice("denied");
        } else if (result === "unavailable") {
          setDevice(await readPushDeviceState());
        }
      } else {
        await disablePushOnThisDevice(supabase);
        setDevice("off");
      }
    } catch {
      showToast({
        text: next ? "Bildirimler açılamadı. Tekrar dene." : "Bildirimler kapatılamadı. Tekrar dene.",
        kind: "error",
      });
      setDevice(await readPushDeviceState().catch(() => "off" as const));
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    if (testing) return;
    setTesting(true);
    try {
      flushSave();
      const endpoint = await currentPushEndpoint();
      if (!endpoint) {
        setDevice(await readPushDeviceState());
        showToast({ text: "Bu cihazda abonelik yok. Bildirimleri kapatıp yeniden aç.", kind: "error" });
        return;
      }
      const response = await fetch("/api/push/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });
      const body: unknown = await response.json().catch(() => null);
      const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
      if (response.ok) {
        showToast({
          text: record.sent ? "Deneme bildirimi gönderildi" : "Deneme bildirimi sıraya alındı",
          kind: "done",
          short: true,
        });
      } else {
        showToast({
          text: typeof record.error === "string" ? record.error : "Deneme bildirimi gönderilemedi.",
          kind: "error",
        });
      }
    } catch {
      showToast({ text: "Deneme bildirimi gönderilemedi. Bağlantını kontrol et.", kind: "error" });
    } finally {
      setTesting(false);
    }
  };

  const canToggle = device === "on" || device === "off";
  const footer =
    android && canToggle
      ? "Xiaomi/HyperOS'ta bildirim gecikirse: Ayarlar > Uygulamalar > Chrome'da Otomatik başlatma'yı aç, Pil tasarrufu'nu \"Kısıtlama yok\" yap. Bildirimler sunucudan gelir; telefon pil tasarrufundayken birkaç dakika gecikebilir."
      : undefined;
  const prefs = device === "on" ? preferences : null;
  const quiet = (time: string) => Boolean(prefs?.quietHours && isInQuietHours(time, prefs.quietStart, prefs.quietEnd));

  const setWaterTime = (time: string, on: boolean) => {
    if (!prefs) return;
    const current = normalizeWaterTimes(prefs.waterReminderTimes);
    const next = on ? normalizeWaterTimes([...current, time]) : current.filter((item) => item !== time);
    if (next.length === 0 || next.length > WATER_TIMES_LIMIT) return;
    updatePreferences({ waterReminderTimes: next });
  };

  const setMealTime = (meal: ReminderMeal, time: string | null) => {
    if (!prefs) return;
    updatePreferences({ mealTimes: { ...prefs.mealTimes, [meal]: time } });
  };

  const waterChoices = prefs ? normalizeWaterTimes([...WATER_TIME_OPTIONS, ...prefs.waterReminderTimes]) : [];
  const eveningOn = Boolean(prefs && (prefs.streakWarning || prefs.dayClose));

  return (
    <>
      <SettingsSection id="settings-notifications" title="Bildirimler" delay={delay} footer={footer}>
        <div className={cn(styles.item, local.pref)}>
          <div className={local.prefHead}>
            <span className={local.prefText}>
              <span id={`${deviceId}-label`} className={local.prefLabel}>
                Bu cihazda bildirimler
              </span>
              <span id={`${deviceId}-hint`} className={local.prefHint} aria-live="polite">
                {deviceHints[device]}
              </span>
            </span>
            <Switch
              aria-labelledby={`${deviceId}-label`}
              aria-describedby={`${deviceId}-hint`}
              checked={device === "on"}
              disabled={!canToggle || !canWrite}
              aria-busy={busy || undefined}
              onCheckedChange={(next) => void toggleDevice(next)}
            />
          </div>
          {canToggle && !canWrite ? <OnlineRequiredNote className={local.offlineNote} /> : null}
        </div>

        {device === "denied" ? (
          <div className={cn(styles.item, local.help)}>
            <p>Tarayıcı izni kapalıyken uygulama yeniden soramaz. Açmak için:</p>
            <ol>
              <li>Kurulu uygulamada: simgeye basılı tut, Uygulama bilgisi &gt; Bildirimler&apos;i aç.</li>
              <li>Tarayıcıda: adres çubuğundaki site ayarları &gt; Bildirimler &gt; İzin ver.</li>
              <li>Sonra bu sayfayı yenile ve anahtarı aç.</li>
            </ol>
          </div>
        ) : null}

        {device === "on" ? (
          prefs ? (
            <>
              <PreferenceSwitch
                label="Sessiz saatler"
                hint="Bu aralıkta hiçbir bildirim gelmez."
                checked={prefs.quietHours}
                disabled={!canWrite}
                onChange={(quietHours) => updatePreferences({ quietHours })}
              >
                {prefs.quietHours ? (
                  <SettingRow label="Aralık">
                    <span className={local.range}>
                      <TimeChip
                        label="Sessiz saatlerin başlangıcı"
                        value={prefs.quietStart}
                        disabled={!canWrite}
                        onChange={(quietStart) => updatePreferences({ quietStart })}
                      />
                      <span aria-hidden="true">–</span>
                      <TimeChip
                        label="Sessiz saatlerin bitişi"
                        value={prefs.quietEnd}
                        disabled={!canWrite}
                        onChange={(quietEnd) => updatePreferences({ quietEnd })}
                      />
                    </span>
                  </SettingRow>
                ) : null}
              </PreferenceSwitch>
              <button
                type="button"
                className={styles.row}
                onClick={() => void sendTest()}
                disabled={testing || !canWrite}
                aria-busy={testing || undefined}
              >
                <SolarIcon name="letter" size={20} className={styles.rowIcon} />
                <span className={styles.rowLabel}>{testing ? "Gönderiliyor…" : "Deneme bildirimi gönder"}</span>
              </button>
            </>
          ) : preferencesError ? (
            <div className={cn(styles.item, "py-[12px]")}>
              <ErrorNotice
                compact
                surface="none"
                title="Bildirim ayarları yüklenemedi."
                onRetry={() => void loadPreferences()}
                className={styles.inlineError}
              />
            </div>
          ) : (
            <div className={cn(styles.item, local.placeholder)} aria-hidden="true">
              <span className={local.placeholderLine} style={{ width: "55%" }} />
              <span className={local.placeholderLine} style={{ width: "35%" }} />
            </div>
          )
        ) : null}
      </SettingsSection>

      {prefs ? (
        <>
          <SettingsSection id="settings-notifications-tasks" title="Görevler" delay={delay + 20}>
            <PreferenceSwitch
              label="Görev bildirimi"
              hint="Tamamla ve Yarına ertele düğmeleriyle. Göreve özel zaman görev formunda seçilir."
              checked={prefs.taskReminders}
              disabled={!canWrite}
              onChange={(taskReminders) => updatePreferences({ taskReminders })}
            >
              {prefs.taskReminders ? (
                <SettingRow label="Zaman">
                  <OptionChip<TaskLeadMinutes>
                    label="Görev bildiriminin zamanı"
                    value={prefs.taskLeadMinutes}
                    options={leadOptions}
                    disabled={!canWrite}
                    onChange={(taskLeadMinutes) => updatePreferences({ taskLeadMinutes })}
                  />
                </SettingRow>
              ) : null}
            </PreferenceSwitch>
            {prefs.taskReminders ? (
              <PreferenceSwitch
                label="Bitene kadar hatırlat"
                hint={`Görev başladıktan sonra açık kaldıkça her ${prefs.taskRepeatMinutes} dk, en çok ${TASK_REPEAT_LIMIT} kez. Aynı bildirim güncellenir.`}
                checked={prefs.taskRepeat}
                disabled={!canWrite}
                onChange={(taskRepeat) => updatePreferences({ taskRepeat })}
              >
                {prefs.taskRepeat ? (
                  <SettingRow label="Aralık">
                    <OptionChip<TaskRepeatMinutes>
                      label="Yeniden hatırlatma aralığı"
                      value={prefs.taskRepeatMinutes}
                      options={repeatOptions}
                      disabled={!canWrite}
                      onChange={(taskRepeatMinutes) => updatePreferences({ taskRepeatMinutes })}
                    />
                  </SettingRow>
                ) : null}
              </PreferenceSwitch>
            ) : null}
          </SettingsSection>

          <SettingsSection id="settings-notifications-day" title="Gün" delay={delay + 40}>
            <PreferenceSwitch
              label="Sabah özeti"
              hint="Günün görev sayısı ve ilk iş."
              checked={prefs.dailySummary}
              disabled={!canWrite}
              onChange={(dailySummary) => updatePreferences({ dailySummary })}
            >
              {prefs.dailySummary ? (
                <>
                  <SettingRow label="Saat">
                    <TimeChip
                      label="Sabah özeti saati"
                      value={prefs.dailySummaryTime}
                      disabled={!canWrite}
                      onChange={(dailySummaryTime) => updatePreferences({ dailySummaryTime })}
                    />
                  </SettingRow>
                  <QuietWarning show={quiet(prefs.dailySummaryTime)} />
                </>
              ) : null}
            </PreferenceSwitch>
            <PreferenceSwitch
              label="Seri uyarısı"
              hint="O gün görev bitmediyse, seri bozulmadan önce."
              checked={prefs.streakWarning}
              disabled={!canWrite}
              onChange={(streakWarning) => updatePreferences({ streakWarning })}
            />
            <PreferenceSwitch
              label="Günü kapat"
              hint="Bugünden açık görev kaldıysa; bitir ya da yarına taşı."
              checked={prefs.dayClose}
              disabled={!canWrite}
              onChange={(dayClose) => updatePreferences({ dayClose })}
            />
            {eveningOn ? (
              <div className={cn(styles.item, local.pref)}>
                <SettingRow label="Akşam saati" first>
                  <TimeChip
                    label="Akşam bildiriminin saati"
                    value={prefs.streakWarningTime}
                    disabled={!canWrite}
                    onChange={(streakWarningTime) => updatePreferences({ streakWarningTime })}
                  />
                </SettingRow>
                <p className={local.note}>
                  {prefs.streakWarning && prefs.dayClose
                    ? "Aynı akşam tek bildirim gelir: açık görev varsa Günü kapat (seriyi de anar), yoksa seri uyarısı."
                    : "Seri uyarısı ve Günü kapat bu saati paylaşır."}
                </p>
                <QuietWarning show={quiet(prefs.streakWarningTime)} />
              </div>
            ) : null}
            <PreferenceSwitch
              label="Haftalık değerlendirme"
              hint="Pazar akşamı, haftana bir bakış."
              checked={prefs.weeklyReview}
              disabled={!canWrite}
              onChange={(weeklyReview) => updatePreferences({ weeklyReview })}
            >
              {prefs.weeklyReview ? (
                <>
                  <SettingRow label="Pazar">
                    <TimeChip
                      label="Haftalık değerlendirme saati (pazar)"
                      value={prefs.weeklyReviewTime}
                      disabled={!canWrite}
                      onChange={(weeklyReviewTime) => updatePreferences({ weeklyReviewTime })}
                    />
                  </SettingRow>
                  <QuietWarning show={quiet(prefs.weeklyReviewTime)} />
                </>
              ) : null}
            </PreferenceSwitch>
          </SettingsSection>

          <SettingsSection id="settings-notifications-nutrition" title="Beslenme" delay={delay + 60}>
            <PreferenceSwitch
              label="Su hatırlatması"
              hint="Seçtiğin saatlerde, günlük hedefin gerisindeysen. İçtiysen +250 ml ile ekle."
              checked={prefs.waterReminder}
              disabled={!canWrite}
              onChange={(waterReminder) => updatePreferences({ waterReminder })}
            >
              {prefs.waterReminder ? (
                <>
                  <p id={waterLabelId} className={cn(local.timeLabel, local.subLabel)}>
                    Saatler (en çok {WATER_TIMES_LIMIT})
                  </p>
                  <div role="group" aria-labelledby={waterLabelId} className={local.chipGrid}>
                    {waterChoices.map((time) => {
                      const selected = prefs.waterReminderTimes.includes(time);
                      const locked =
                        (selected && prefs.waterReminderTimes.length === 1) ||
                        (!selected && prefs.waterReminderTimes.length >= WATER_TIMES_LIMIT);
                      return (
                        <Chip
                          key={time}
                          selected={selected}
                          disabled={!canWrite || locked}
                          aria-label={`Su hatırlatması ${time}`}
                          className={cn("lm-num", local.gridChip)}
                          onClick={() => setWaterTime(time, !selected)}
                        >
                          {time}
                        </Chip>
                      );
                    })}
                  </div>
                  <QuietWarning
                    show={prefs.waterReminderTimes.some(quiet)}
                    text="Seçili saatlerden biri sessiz saatlere denk geliyor; o saatte bildirim gelmez."
                  />
                </>
              ) : null}
            </PreferenceSwitch>
            <PreferenceSwitch
              label="Öğün hatırlatması"
              hint="Seçtiğin öğün o saatte henüz girilmediyse. Girdiysen gelmez."
              checked={prefs.mealReminder}
              disabled={!canWrite}
              onChange={(mealReminder) => updatePreferences({ mealReminder })}
            >
              {prefs.mealReminder ? (
                <div className={local.mealList}>
                  {REMINDER_MEALS.map((meal) => (
                    <MealRow
                      key={meal}
                      meal={meal}
                      time={prefs.mealTimes[meal]}
                      disabled={!canWrite}
                      quiet={quiet}
                      onChange={(time) => setMealTime(meal, time)}
                    />
                  ))}
                </div>
              ) : null}
            </PreferenceSwitch>
          </SettingsSection>
        </>
      ) : null}
    </>
  );
}

function MealRow({
  meal,
  time,
  disabled,
  quiet,
  onChange,
}: {
  meal: ReminderMeal;
  time: string | null;
  disabled: boolean;
  quiet: (time: string) => boolean;
  onChange: (time: string | null) => void;
}) {
  const id = useId();
  return (
    <div>
      <div className={local.mealRow}>
        <span id={id} className={local.mealLabel}>
          {MEAL_LABELS[meal]}
        </span>
        {time ? (
          <TimeChip label={`${MEAL_LABELS[meal]} hatırlatması saati`} value={time} disabled={disabled} onChange={onChange} />
        ) : (
          <span className={local.mealOff}>Kapalı</span>
        )}
        <Switch
          aria-labelledby={id}
          checked={time !== null}
          disabled={disabled}
          onCheckedChange={(on) => onChange(on ? MEAL_DEFAULT_TIMES[meal] : null)}
        />
      </div>
      {time ? <QuietWarning show={quiet(time)} /> : null}
    </div>
  );
}
