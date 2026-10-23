"use client";

import { useEffect, useId, useState, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { useAppSettings, writeAppSettings, type AppearanceMode, type DensityMode } from "@/components/layout/SettingsApplier";
import { Button, formatInitials, SegmentedControl, Switch } from "@/components/ui/glass";
import { useDashboardAnalytics, useDashboardProfile } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { RowChevron, SettingsSection } from "./settings-ui";
import styles from "./settings.module.css";

// Ayarlar → Genel: profil kartı, Deneyim (görünüm, yoğunluk, şeffaflık, hareket), Veri ve Gizlilik, Çıkış.
// <768 P2: "Ayarları temizle" ve "Tanıtımları yeniden göster" Deneyim kartının içinde; ≥768 P3: sağ kolonda
// "Veri ve Gizlilik" grubunda. "Verilerimi indir" ve "Hesabı sil" backend'i olmadığı için gösterilmez (SPEC §8).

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

function ProfileCard({ onOpen, cardRef }: { onOpen: () => void; cardRef: RefObject<HTMLButtonElement | null> }) {
  const profile = useDashboardProfile();
  const { analytics } = useDashboardAnalytics();
  const streak = analytics?.streak.currentStreak ?? 0;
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
      className="glass-card lm-rise lm-press lm-hv mt-d-22 flex w-full items-center gap-d-14 rounded-[28px] pb-d-18 pl-d-18 pr-d-14 pt-d-18 text-left text-[var(--ink)] md:mt-0 md:gap-[16px] md:rounded-[30px] md:p-d-20"
      style={{ animationDelay: "60ms" }}
    >
      <span
        aria-hidden="true"
        className="grid size-[56px] flex-none place-items-center rounded-full bg-[var(--pri)] text-[18px] font-[700] text-[var(--on-pri)] shadow-[0_12px_24px_-10px_rgba(109,74,255,0.8)] md:size-[64px] md:text-[20px] md:shadow-[0_12px_24px_-10px_rgba(109,74,255,0.8),inset_0_1px_0_rgba(255,255,255,0.4)]"
      >
        {profile ? formatInitials(profile.initials) : <SolarIcon name="user-rounded" size={22} />}
      </span>
      <span className="block min-w-0 flex-1">
        {profile ? (
          <>
            <span className="block truncate text-[17px] font-[650] leading-[22px] md:text-[19px] md:leading-[24px] md:tracking-[-0.01em]">
              {profile.displayName}
            </span>
            {meta ? <span className="lm-sub mt-[2px] block">{meta}</span> : null}
          </>
        ) : (
          <>
            <span className="block h-[14px] w-[60%] rounded-full bg-[var(--track)]" />
            <span className="mt-[10px] block h-[10px] w-[40%] rounded-full bg-[var(--track)]" />
          </>
        )}
      </span>
      {profile ? (
        <span className="glass-tint hidden flex-none rounded-full px-[12px] py-[6px] text-[13px] font-[650] min-[1101px]:inline-flex">
          {profile.totalXp.toLocaleString("tr-TR")} XP
        </span>
      ) : null}
      <RowChevron size={18} />
    </button>
  );
}

function SwitchRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex min-h-[48px] items-center gap-[12px] border-t border-[var(--track)] md:min-h-[52px]">
      <span id={id} className="flex-1 text-[15px] font-[600]">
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
    <div className="grid grid-cols-1 md:mt-d-20 md:grid-cols-2 md:items-start md:gap-x-d-20">
      <div className="flex min-w-0 flex-col">
        <ProfileCard onOpen={onOpenProfile} cardRef={profileCardRef} />

        <SettingsSection
          id="settings-experience"
          title="Deneyim"
          delay={140}
          className="mt-d-22 md:mt-[22px]"
          cardClassName={cn(
            "flex flex-col gap-d-12 px-d-16 py-d-12 md:gap-[12px] md:px-d-18 md:py-d-16",
            !settled && styles.settling,
          )}
        >
          <span className="text-[15px] font-[600]">Görünüm</span>
          <SegmentedControl<AppearanceMode>
            label="Görünüm"
            options={appearanceOptions}
            value={settings.appearanceMode}
            onChange={(appearanceMode) => writeAppSettings({ appearanceMode })}
          />
          <span className="border-t border-[var(--track)] pt-[12px] text-[15px] font-[600] md:mt-[4px] md:border-t-0 md:pt-0">
            Yoğunluk
          </span>
          <SegmentedControl<DensityMode>
            label="Yoğunluk"
            options={densityOptions}
            value={settings.density}
            onChange={(density) => writeAppSettings({ density })}
          />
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
          {/* P2: bu iki eylem Deneyim kartında; ≥768'de sağdaki "Veri ve Gizlilik" grubunda. */}
          <div className="flex flex-col gap-d-12 md:hidden">
            <button type="button" className={styles.row} data-size="sm" data-divider="true" onClick={onResetSettings}>
              <SolarIcon name="refresh" size={20} color="var(--pri-text)" />
              <span className={styles.rowLabel}>Ayarları temizle</span>
            </button>
            <button
              type="button"
              className={styles.row}
              data-size="sm"
              data-divider="true"
              onClick={onReplayIntros}
              disabled={replayPending}
              aria-busy={replayPending || undefined}
            >
              <SolarIcon name="restart" size={20} color="var(--pri-text)" />
              <span className={styles.rowLabel}>Tanıtımları yeniden göster</span>
            </button>
          </div>
        </SettingsSection>
      </div>

      <div className="flex min-w-0 flex-col">
        <SettingsSection
          id="settings-data"
          title="Veri ve Gizlilik"
          delay={140}
          className="hidden md:flex"
          cardClassName="px-d-8 py-d-4"
        >
          <button type="button" className={styles.row} onClick={onResetSettings}>
            <span className={styles.tile} aria-hidden="true">
              <SolarIcon name="restart" size={18} />
            </span>
            <span className={styles.rowLabel}>
              <span>Ayarları temizle</span>
              <span className={styles.rowSub}>Görünüm ayarları varsayılana döner</span>
            </span>
          </button>
          <button
            type="button"
            className={styles.row}
            onClick={onReplayIntros}
            disabled={replayPending}
            aria-busy={replayPending || undefined}
          >
            <span className={styles.tile} aria-hidden="true">
              <SolarIcon name="stars" size={18} />
            </span>
            <span className={styles.rowLabel}>
              <span>Tanıtımları yeniden göster</span>
              <span className={styles.rowSub}>Her sayfadaki 1–3 soru yeniden sorulur</span>
            </span>
          </button>
        </SettingsSection>

        <Button
          variant="secondary"
          size="lg"
          fullWidth
          aria-haspopup="dialog"
          className="lm-rise mt-d-18 md:mt-[20px]"
          style={{ animationDelay: "220ms" }}
          onClick={onOpenLogout}
        >
          <SolarIcon name="logout-2" size={20} />
          Çıkış yap
        </Button>
      </div>
    </div>
  );
}
