"use client";

import { useEffect, useId, useState, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { useAppSettings, writeAppSettings, type AppearanceMode, type DensityMode } from "@/components/layout/SettingsApplier";
import { buildRankView } from "@/components/progress/progress-model";
import { useEntryReady } from "@/components/progress/use-entry-ready";
import { Avatar, Button, LiquidTube, SegmentedControl, Switch } from "@/components/ui/glass";
import { useDashboardAnalytics, useDashboardProfile } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { NotificationSettings } from "./NotificationSettings";
import { RowChevron, SettingsSection } from "./settings-ui";
import styles from "./settings.module.css";

// Ayarlar → Genel: profil satırı (kartsız, zeminde; rank ilerlemesi ince cam tüpte), Deneyim grubu (görünüm, yoğunluk, şeffaflık, hareket ve iki
// görünüm eylemi), Bildirimler (NotificationSettings) ve en sonda sakin "Çıkış yap". Her genişlikte aynı tek kolon. "Görünümü varsayılana döndür" yalnız bu
// cihazdaki görünüm ayarlarını sıfırlar (hesap verisine dokunmaz). "Verilerimi indir" ve "Hesabı sil" backend'i
// olmadığı için gösterilmez (SPEC §8).

const appearanceOptions = [
  { value: "Aydınlık", label: "Aydınlık" },
  { value: "Karanlık", label: "Karanlık" },
  { value: "Sistem", label: "Sistem" },
] as const satisfies readonly { value: AppearanceMode; label: string }[];

const densityOptions = [
  { value: "Rahat", label: "Rahat" },
  { value: "Dengeli", label: "Dengeli" },
  { value: "Kompakt", label: "Kompakt" },
] as const satisfies readonly { value: DensityMode; label: string }[];

type GeneralSettingsProps = {
  onOpenProfile: () => void;
  /** Profil kartı (kişisel bilgi düzenleme katmanı kapanınca odak buraya döner). */
  profileCardRef: RefObject<HTMLButtonElement | null>;
  onOpenLogout: () => void;
  onResetSettings: () => void;
  onReplayIntros: () => void;
  replayPending: boolean;
};

// Profil satırı: kart değil, doğrudan zeminde duran dokunulabilir satır (avatar, ad, rank · seri, ok). Altındaki ince cam
// tüp rank aralığındaki XP'yi gösterir (İlerleme'deki XP tüpünün küçüğü; süs, değer yanındaki metinde).
function ProfileCard({ onOpen, cardRef }: { onOpen: () => void; cardRef: RefObject<HTMLButtonElement | null> }) {
  const profile = useDashboardProfile();
  const { analytics } = useDashboardAnalytics();
  const ready = useEntryReady();
  const streak = analytics?.streak.currentStreak ?? 0;
  // profile.incomplete: XP ve rank okunamadı (varsayılan değerler); tüp ve XP gösterilmez.
  const rank = profile && !profile.incomplete ? buildRankView(profile) : null;
  const meta = profile ? [profile.rankName, streak > 0 ? `${streak} günlük seri` : null].filter(Boolean).join(" · ") : "";

  return (
    <button
      ref={cardRef}
      type="button"
      onClick={onOpen}
      disabled={!profile}
      aria-haspopup="dialog"
      aria-label={profile ? `${profile.displayName}, ${profile.email} · profili düzenle` : "Profil yükleniyor"}
      aria-busy={!profile || undefined}
      className={cn("lm-rise lm-press", styles.profile)}
      style={{ animationDelay: "60ms" }}
    >
      {profile ? (
        <Avatar initials={profile.initials} size={56} />
      ) : (
        <span
          aria-hidden="true"
          className="grid size-[56px] flex-none place-items-center rounded-full bg-[var(--track)] text-[var(--ink2)]"
        >
          <SolarIcon name="user-rounded" size={22} />
        </span>
      )}
      <span className="block min-w-0 flex-1">
        {profile ? (
          <>
            <span className="block truncate text-lm-headline font-semibold">
              {profile.displayName}
            </span>
            {meta ? <span className="lm-sub mt-[2px] block">{meta}</span> : null}
            {rank ? (
              <span className={styles.profileXp}>
                <LiquidTube
                  orientation="horizontal"
                  value={ready ? rank.percent : 0}
                  tone="pri"
                  className={styles.profileTube}
                />
                <span className="lm-num flex-none text-lm-caption text-[var(--ink2)]">
                  {profile.totalXp.toLocaleString("tr-TR")} XP
                </span>
              </span>
            ) : null}
          </>
        ) : (
          // İskelet yüklenmiş satırla aynı boyda (ad 22, meta 2+21, rank tüpü 8+16 px): veri gelince altı kaymaz.
          <>
            <span className="flex h-[22px] items-center">
              <span className="block h-[14px] w-[60%] rounded-full bg-[var(--track)]" />
            </span>
            <span className="mt-[2px] flex h-[21px] items-center">
              <span className="block h-[10px] w-[40%] rounded-full bg-[var(--track)]" />
            </span>
            <span className="mt-[8px] flex h-[16px] items-center">
              <span className="block h-[8px] w-full max-w-[220px] rounded-full bg-[var(--track)]" />
            </span>
          </>
        )}
      </span>
      <RowChevron size={18} />
    </button>
  );
}

function SwitchRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  const id = useId();
  return (
    <div className={cn(styles.item, styles.switchRow)}>
      <span id={id} className="flex-1 text-lm-body font-medium">
        {label}
      </span>
      <Switch aria-labelledby={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

export function GeneralSettings({
  onOpenProfile,
  profileCardRef,
  onOpenLogout,
  onResetSettings,
  onReplayIntros,
  replayPending,
}: GeneralSettingsProps) {
  const settings = useAppSettings();
  // İlk boyamada sunucu anlık görüntüsünden (varsayılanlar) kayıtlı ayara geçerken thumb/anahtar kaymasın.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => setSettled(true));
    });
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, []);

  return (
    <div className="mt-d-16 flex min-w-0 flex-col gap-d-20">
      <ProfileCard onOpen={onOpenProfile} cardRef={profileCardRef} />

      <SettingsSection id="settings-experience" title="Deneyim" delay={120} cardClassName={cn(!settled && styles.settling)}>
        <div className={cn(styles.item, styles.setting)}>
          <span className={styles.settingLabel}>Görünüm</span>
          <SegmentedControl<AppearanceMode>
            label="Görünüm"
            options={appearanceOptions}
            value={settings.appearanceMode}
            onChange={(appearanceMode) => writeAppSettings({ appearanceMode })}
            className={styles.settingControl}
          />
        </div>
        <div className={cn(styles.item, styles.setting)}>
          <span className={styles.settingLabel}>Yoğunluk</span>
          <SegmentedControl<DensityMode>
            label="Yoğunluk"
            options={densityOptions}
            value={settings.density}
            onChange={(density) => writeAppSettings({ density })}
            className={styles.settingControl}
          />
        </div>
        <SwitchRow
          label="Şeffaflığı azalt"
          checked={settings.reduceTransparency}
          onChange={(reduceTransparency) => writeAppSettings({ reduceTransparency })}
        />
        <SwitchRow
          label="Hareketi azalt"
          checked={settings.reduceMotion}
          onChange={(reduceMotion) => writeAppSettings({ reduceMotion })}
        />
        <button type="button" className={styles.row} onClick={onResetSettings}>
          <SolarIcon name="refresh" size={20} className={styles.rowIcon} />
          <span className={styles.rowLabel}>Görünümü varsayılana döndür</span>
        </button>
        <button
          type="button"
          className={styles.row}
          onClick={onReplayIntros}
          disabled={replayPending}
          aria-busy={replayPending || undefined}
        >
          <SolarIcon name="restart" size={20} className={styles.rowIcon} />
          <span className={styles.rowLabel}>Tanıtımları yeniden göster</span>
        </button>
      </SettingsSection>

      <NotificationSettings delay={160} />

      {/* Çıkış: listenin sonunda sakin ikincil düğme; yıkıcı ton yalnız yazıda. */}
      <Button
        variant="secondary"
        aria-haspopup="dialog"
        className="lm-rise self-start text-[var(--rose-text)]"
        style={{ animationDelay: "200ms" }}
        onClick={onOpenLogout}
      >
        <SolarIcon name="logout-2" size={20} />
        Çıkış yap
      </Button>
    </div>
  );
}
