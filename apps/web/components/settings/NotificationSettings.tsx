"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { ErrorNotice, Switch, useToast } from "@/components/ui/glass";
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
  mapPreferencesRow,
  preferencesToArgs,
  toClockTime,
  type NotificationPreferences,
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

const SAVE_DELAY_MS = 400;

const deviceHints: Record<PushDeviceState | "loading", string> = {
  loading: "Durum okunuyor…",
  unsupported: "Bu tarayıcı bildirimleri desteklemiyor.",
  "ios-install": "iPhone'da bildirim için önce Paylaş > Ana Ekrana Ekle ile uygulamayı kur.",
  unconfigured: "Bildirimler şu an kullanılamıyor.",
  denied: "Bildirim izni kapalı.",
  off: "Görev saati, seri uyarısı ve sabah özeti için.",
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

function QuietWarning({ show }: { show: boolean }) {
  return show ? <p className={local.warn}>Sessiz saatlere denk geliyor; bu bildirim gelmez.</p> : null;
}

export function NotificationSettings({ delay = 0 }: { delay?: number }) {
  const supabase = useMemo(() => createClient(), []);
  const { showToast } = useToast();
  const canWrite = useCanWriteOnline();
  const deviceId = useId();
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
    const { data, error } = await supabase.rpc("get_notification_preferences");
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
    void supabase.rpc("update_notification_preferences", preferencesToArgs(next)).then(({ data, error }) => {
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
      ? "Xiaomi/HyperOS'ta bildirim gecikirse: Ayarlar > Uygulamalar > Chrome'da Otomatik başlatma'yı aç, Pil tasarrufu'nu \"Kısıtlama yok\" yap."
      : undefined;

  return (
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
        preferences ? (
          <>
            <PreferenceSwitch
              label="Görev saati gelince"
              hint="Başlarken; Tamamla ve Yarına ertele düğmeleriyle."
              checked={preferences.taskReminders}
              disabled={!canWrite}
              onChange={(taskReminders) => updatePreferences({ taskReminders })}
            />
            <PreferenceSwitch
              label="Seri uyarısı"
              hint="O gün görev bitmediyse, seri bozulmadan önce."
              checked={preferences.streakWarning}
              disabled={!canWrite}
              onChange={(streakWarning) => updatePreferences({ streakWarning })}
            >
              {preferences.streakWarning ? (
                <>
                  <div className={local.timeRow}>
                    <span className={local.timeLabel}>Saat</span>
                    <TimeChip
                      label="Seri uyarısı saati"
                      value={preferences.streakWarningTime}
                      disabled={!canWrite}
                      onChange={(streakWarningTime) => updatePreferences({ streakWarningTime })}
                    />
                  </div>
                  <QuietWarning
                    show={
                      preferences.quietHours &&
                      isInQuietHours(preferences.streakWarningTime, preferences.quietStart, preferences.quietEnd)
                    }
                  />
                </>
              ) : null}
            </PreferenceSwitch>
            <PreferenceSwitch
              label="Sabah özeti"
              hint="Günün görev sayısı ve ilk iş."
              checked={preferences.dailySummary}
              disabled={!canWrite}
              onChange={(dailySummary) => updatePreferences({ dailySummary })}
            >
              {preferences.dailySummary ? (
                <>
                  <div className={local.timeRow}>
                    <span className={local.timeLabel}>Saat</span>
                    <TimeChip
                      label="Sabah özeti saati"
                      value={preferences.dailySummaryTime}
                      disabled={!canWrite}
                      onChange={(dailySummaryTime) => updatePreferences({ dailySummaryTime })}
                    />
                  </div>
                  <QuietWarning
                    show={
                      preferences.quietHours &&
                      isInQuietHours(preferences.dailySummaryTime, preferences.quietStart, preferences.quietEnd)
                    }
                  />
                </>
              ) : null}
            </PreferenceSwitch>
            <PreferenceSwitch
              label="Sessiz saatler"
              hint="Bu aralıkta bildirim gelmez."
              checked={preferences.quietHours}
              disabled={!canWrite}
              onChange={(quietHours) => updatePreferences({ quietHours })}
            >
              {preferences.quietHours ? (
                <div className={local.timeRow}>
                  <span className={local.timeLabel}>Aralık</span>
                  <span className={local.range}>
                    <TimeChip
                      label="Sessiz saatlerin başlangıcı"
                      value={preferences.quietStart}
                      disabled={!canWrite}
                      onChange={(quietStart) => updatePreferences({ quietStart })}
                    />
                    <span aria-hidden="true">–</span>
                    <TimeChip
                      label="Sessiz saatlerin bitişi"
                      value={preferences.quietEnd}
                      disabled={!canWrite}
                      onChange={(quietEnd) => updatePreferences({ quietEnd })}
                    />
                  </span>
                </div>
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
  );
}
