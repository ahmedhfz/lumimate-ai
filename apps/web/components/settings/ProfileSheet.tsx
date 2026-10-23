"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { useUserMeta, type PersonalField } from "@/components/onboarding/OnboardingContext";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, formatInitials, Sheet, useToast } from "@/components/ui/glass";
import { PROFILE_CHANGED_EVENT } from "@/lib/events";
import { getTodayDateKey } from "@/lib/features/date/today-key";
import { SEX_LABELS } from "@/lib/features/nutrition/labels";
import { fetchNutritionDay } from "@/lib/features/nutrition/services/client";
import { getInitials } from "@/lib/features/profile/mappers";
import { updateProfileDisplayName } from "@/lib/features/profile/services/client";
import { birthPartsFromKey, formatBirthDate } from "@/lib/onboarding/birth-date";
import { createClient } from "@/lib/supabase/client";
import { useDashboardAnalytics, useDashboardProfile } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { displayNameMaxLength, normalizeDisplayName } from "./settings-data";

// Profil paneli: Ad Soyad (profiles.display_name), salt okunur e-posta, Kişisel bilgiler (Cinsiyet, Doğum günü →
// onboarding katmanında tek soruluk düzenleme). <1024 P2 "Profil", ≥1024 P3 "Profili düzenle".

type PersonalInfo = { sex: "female" | "male" | null; birthDate: string | null };

/** "1995-03-14" → "14 Mart 1995" (tanışmadaki doğum günü biçimi); geçersiz ay gösterilmez. */
function birthDateLabel(key: string | null): string | null {
  const parts = birthPartsFromKey(key);
  return parts && parts.m >= 1 && parts.m <= 12 ? formatBirthDate(parts) : null;
}

/**
 * Cinsiyet/doğum günü auth meta verisinden okunur (SPEC §8). Redesign öncesi hesaplarda bu bilgi yalnız beslenme
 * profilinde olabilir; meta eksikse beslenme profili yedek olarak okunur (yalnız okuma).
 */
function usePersonalInfo(): { info: PersonalInfo; loading: boolean } {
  const { meta, loading } = useUserMeta();
  const missing = !loading && (meta.sex === null || meta.birthDate === null);
  const [fallback, setFallback] = useState<PersonalInfo | null>(null);
  const [fallbackDone, setFallbackDone] = useState(false);

  useEffect(() => {
    if (!missing) return;
    let alive = true;
    void fetchNutritionDay(createClient(), getTodayDateKey())
      .then((result) => {
        if (!alive) return;
        const profile = result.status === "ready" ? result.data.profile : null;
        if (profile) setFallback({ sex: profile.sex === "female" || profile.sex === "male" ? profile.sex : null, birthDate: profile.birth_date });
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setFallbackDone(true);
      });
    return () => {
      alive = false;
    };
  }, [missing]);

  return {
    info: {
      sex: meta.sex ?? fallback?.sex ?? null,
      birthDate: meta.birthDate ?? fallback?.birthDate ?? null,
    },
    loading: loading || (missing && !fallbackDone),
  };
}

function PersonalRow({
  label,
  value,
  loading,
  divider,
  onClick,
}: {
  label: string;
  value: string | null;
  loading: boolean;
  divider?: boolean;
  onClick: () => void;
}) {
  const shown = loading ? "…" : (value ?? "Belirtilmedi");
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}: ${loading ? "yükleniyor" : shown}. Değiştir`}
      className={cn(
        "flex min-h-[52px] w-full items-center gap-[10px] border-0 bg-transparent p-0 text-left text-[var(--ink)] lg:min-h-[56px]",
        divider && "border-t border-solid border-[var(--track)]",
      )}
    >
      <span className="min-w-0 flex-1 text-[15px] font-[600] leading-[20px]">{label}</span>
      <span className="lm-mut whitespace-nowrap text-[14px] font-[600] leading-[20px]">{shown}</span>
      <SolarIcon name="alt-arrow-right" size={18} className="text-[var(--ink2)]" />
    </button>
  );
}

function ProfileSheetBody({ onClose, onEditPersonal }: { onClose: () => void; onEditPersonal: (field: PersonalField) => void }) {
  const profile = useDashboardProfile();
  const { analytics } = useDashboardAnalytics();
  const { showToast } = useToast();
  const { info, loading: personalLoading } = usePersonalInfo();
  const [draft, setDraft] = useState(profile?.displayName ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const nameId = useId();
  const errorId = `${nameId}-error`;

  const email = profile?.email ?? "";
  const name = normalizeDisplayName(draft);
  const streak = analytics?.streak.currentStreak ?? 0;
  const meta = profile ? [profile.rankName, streak > 0 ? `${streak} günlük seri` : null].filter(Boolean).join(" · ") : "";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (!name) {
      setError("Ad Soyad gerekli");
      return;
    }
    if (profile && name === profile.displayName) {
      onClose();
      return;
    }
    setSaving(true);
    setError("");
    const result = await updateProfileDisplayName(createClient(), name);
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    window.dispatchEvent(new Event(PROFILE_CHANGED_EVENT));
    onClose();
    showToast({ text: "Profil güncellendi", kind: "done" });
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <div className="flex items-center gap-[14px] lg:justify-center">
        <span
          aria-hidden="true"
          className="grid size-[64px] flex-none place-items-center rounded-full bg-[var(--pri)] text-[21px] font-[700] text-[var(--on-pri)] shadow-[0_12px_24px_-10px_rgba(109,74,255,0.8)] lg:mb-[6px] lg:size-[72px] lg:text-[24px] lg:shadow-[0_14px_28px_-12px_rgba(109,74,255,0.8),inset_0_1px_0_rgba(255,255,255,0.4)]"
        >
          {formatInitials(getInitials(name, email))}
        </span>
        <div className="min-w-0 flex-1 lg:hidden">
          <p className="m-0 truncate text-[17px] font-[650] leading-[22px]">{name || "Ad Soyad"}</p>
          {meta ? <p className="lm-sub mt-[2px] truncate">{meta}</p> : null}
        </div>
      </div>

      {/* Tek etiket: <1024 alanın üstünde büyük harfli başlık (P2), ≥1024 kutunun içinde küçük etiket (P3 .lm-flbl). */}
      <div className="relative mt-[16px] lg:mt-[10px]">
        <label
          htmlFor={nameId}
          className="lm-cap block lg:pointer-events-none lg:absolute lg:left-[17px] lg:top-[9px] lg:z-[1] lg:text-[12px] lg:normal-case lg:leading-[16px] lg:tracking-normal lg:text-[var(--ink2)]"
        >
          Ad Soyad
        </label>
        <div
          className={cn(
            "lm-field glass-tint mt-[8px] lg:mt-0 lg:h-[58px] lg:items-stretch lg:rounded-[16px] lg:pl-[16px]",
            error && "lm-bad",
          )}
        >
          <SolarIcon name="user-rounded" size={20} className="lg:hidden" />
          <input
            id={nameId}
            className="lm-in lg:pb-[6px] lg:pt-[24px]"
            type="text"
            autoComplete="name"
            placeholder="Ad Soyad"
            maxLength={displayNameMaxLength}
            value={draft}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              setDraft(event.target.value);
              if (error) setError("");
            }}
          />
        </div>
      </div>
      {error ? (
        <p id={errorId} role="alert" className="lm-err">
          {error}
        </p>
      ) : null}

      <p className="lm-cap mt-[14px] lg:hidden" aria-hidden="true">
        E-posta
      </p>
      {/* Uzun adres dar ekranda kırpılmaz, alan yükselir (salt okunur; tamamı görünmeli). */}
      <div className="lm-field glass-tint mt-[8px] h-auto min-h-[56px] py-[15px] lg:min-h-[58px] lg:flex-col lg:items-stretch lg:justify-center lg:gap-[2px] lg:rounded-[16px] lg:px-[16px] lg:py-[8px]">
        <SolarIcon name="letter" size={20} className="flex-none lg:hidden" />
        <span className="sr-only lg:not-sr-only lg:text-[12px] lg:font-[650] lg:leading-[16px] lg:text-[var(--ink2)]">E-posta</span>
        <span className="flex min-h-[26px] min-w-0 flex-1 items-center gap-[8px] lg:flex-none">
          <SolarIcon name="lock-keyhole" size={16} className="hidden flex-none text-[var(--ink2)] lg:block" />
          <span className="min-w-0 text-[16px] leading-[22px] text-[var(--ink)] [overflow-wrap:anywhere] lg:text-[var(--ink2)]">
            {email || "…"}
          </span>
        </span>
        <SolarIcon name="lock-keyhole-minimalistic" size={18} className="mr-[10px] flex-none lg:hidden" />
      </div>
      <p className="lm-mut mx-[4px] mt-[6px] text-[12px] font-[500] leading-[16px] lg:mt-[8px] lg:text-[13px] lg:leading-[18px]">
        E-posta adresin girişte kullanılır; buradan değiştirilemez.
      </p>

      <p className="lm-cap mt-[16px]">Kişisel bilgiler</p>
      <div className="glass-tint mt-[8px] rounded-[18px] pl-[16px] pr-[8px]">
        <PersonalRow
          label="Cinsiyet"
          value={info.sex ? SEX_LABELS[info.sex] : null}
          loading={personalLoading}
          onClick={() => onEditPersonal("sex")}
        />
        <PersonalRow
          label="Doğum günü"
          value={birthDateLabel(info.birthDate)}
          loading={personalLoading}
          divider
          onClick={() => onEditPersonal("birthDate")}
        />
      </div>

      <div className="mt-[18px] flex gap-[10px] lg:mt-[20px]">
        <Button variant="tint" size="lg" className="hidden flex-[1_1_auto] rounded-[18px] lg:inline-flex" onClick={onClose}>
          Vazgeç
        </Button>
        <Button type="submit" className="w-full flex-[2_1_auto] lg:w-auto" loading={saving} disabled={!name}>
          Kaydet
        </Button>
      </div>
    </form>
  );
}

export function ProfileSheet({
  open,
  onClose,
  onEditPersonal,
}: {
  open: boolean;
  onClose: () => void;
  onEditPersonal: (field: PersonalField) => void;
}) {
  // Her açılış kayıtlı adla başlar: kapanış animasyonu (≈600 ms) sürerken yeniden açılsa da vazgeçilen taslak kalmaz.
  const session = useOpenSession(open);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={
        <>
          <span className="lg:hidden">Profil</span>
          <span className="hidden lg:inline">Profili düzenle</span>
        </>
      }
    >
      <ProfileSheetBody key={session} onClose={onClose} onEditPersonal={onEditPersonal} />
    </Sheet>
  );
}
