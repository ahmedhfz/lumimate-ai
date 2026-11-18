"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useOnboarding, type PersonalField } from "@/components/onboarding/OnboardingContext";
import { readAppSettings, resetAppSettings, writeAppSettings } from "@/components/layout/SettingsApplier";
import { SegmentedControl, useLmReducedMotion, useToast } from "@/components/ui/glass";
import { AiSettings } from "./AiSettings";
import { GeneralSettings } from "./GeneralSettings";
import { LogoutSheet } from "./LogoutSheet";
import { MemorySheet } from "./MemorySheet";
import { PreferenceSheet } from "./PreferenceSheet";
import { ProfileSheet } from "./ProfileSheet";
import { aiTabQueryValue, normalizeSettingsTab, type PreferenceKey, type SettingsTab } from "./settings-data";
import { useCalendarConnection } from "./use-calendar-connection";
import { useCalendarFeed } from "./use-calendar-feed";
import { useMemoryDocument } from "./use-memory-document";
import { usePersonalApiKeys } from "./use-personal-api-keys";
import { usePreferences } from "./use-settings-data";
import { useWeatherLocation } from "./use-weather-location";

// Ayarlar ekranı: Genel | AI sekmeleri (URL ?tab=), paneller (profil, Lumi'nin belleği, AI tercihi, çıkış).
// `?open=memory` (sohbetteki "Bellek güncellendi · Yönet", İlerleme ve Asistan'daki "Belleği yönet") AI sekmesinde bellek
// panelini bir kez açar; parametre adresten silinir.
// Düzen: her genişlikte tek kolon; geniş ekranda içerik en fazla 720 px (ayar satırları uzayıp dağılmasın).
// Paneller Sheet'in kırılımında (<1024 alttan, ≥1024 diyalog).

type OpenSheet = "profile" | "memory" | "preference" | "logout" | null;

const tabOptions = [
  { value: "general", label: "Genel" },
  { value: "ai", label: "AI" },
] as const satisfies readonly { value: SettingsTab; label: string }[];

export function SettingsScreen() {
  const searchParams = useSearchParams();
  const tab = normalizeSettingsTab(searchParams.get("tab"));
  const { showToast } = useToast();
  const { resetIntros, openPersonalEdit, active: introActive } = useOnboarding();
  const reduceMotion = useLmReducedMotion();
  const [sheet, setSheet] = useState<OpenSheet>(null);
  // Panel kapanırken (≈600 ms) içerik aynı tercihle kalsın diye anahtar kapanışta sıfırlanmaz.
  const [prefKey, setPrefKey] = useState<PreferenceKey>("aiTone");
  const [replayPending, setReplayPending] = useState(false);
  const personalTimer = useRef<number | undefined>(undefined);
  const profileCardRef = useRef<HTMLButtonElement>(null);
  // Kişisel bilgi düzenleme katmanı: "pending" (açılması bekleniyor) → "open" → kapanınca odak profil kartına döner
  // (panel kapandığı için katmanın kendi dönüş hedefi kalmıyor; odak body'ye düşmesin).
  const personalPhase = useRef<"pending" | "open" | null>(null);

  useEffect(() => {
    if (introActive && personalPhase.current === "pending") {
      personalPhase.current = "open";
    } else if (!introActive && personalPhase.current === "open") {
      personalPhase.current = null;
      profileCardRef.current?.focus();
    }
  }, [introActive]);

  // AI verisi yalnız AI sekmesi ilk açıldığında yüklenir.
  const memory = useMemoryDocument(tab === "ai");
  const openParam = searchParams.get("open");

  // "Yönet" bağlantıları bellek panelini açar (bir kez; parametre adresten silinir, geri tuşu paneli yeniden açmaz).
  useEffect(() => {
    if (tab !== "ai" || openParam !== "memory") return;
    setSheet("memory");
    const url = new URL(window.location.href);
    url.searchParams.delete("open");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [tab, openParam]);
  const preferences = usePreferences(tab === "ai");
  const calendar = useCalendarConnection(tab === "ai");
  const calendarFeed = useCalendarFeed(tab === "ai");
  const weather = useWeatherLocation(tab === "ai");
  const personalApi = usePersonalApiKeys(tab === "ai");

  useEffect(() => () => window.clearTimeout(personalTimer.current), []);

  // Sekme URL'de tutulur (yenileme ve geri tuşu aynı sekmeyi açar). Next, history.replaceState'i useSearchParams ile eşler;
  // sunucuya istek gitmez. AI değeri sohbetteki "Yönet" bağlantısıyla aynı.
  const changeTab = useCallback((next: SettingsTab) => {
    const url = new URL(window.location.href);
    if (next === "ai") url.searchParams.set("tab", aiTabQueryValue);
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const closeSheet = useCallback(() => setSheet(null), []);

  const handleResetSettings = () => {
    const previous = readAppSettings();
    resetAppSettings();
    showToast({
      text: "Görünüm ayarları varsayılana döndü",
      kind: "info",
      onUndo: () => writeAppSettings(previous),
    });
  };

  const handleReplayIntros = async () => {
    if (replayPending) return;
    setReplayPending(true);
    try {
      await resetIntros();
      showToast({ text: "Tanıtımlar her sayfada yeniden gösterilecek", kind: "info" });
    } catch {
      showToast({ text: "Tanıtımlar sıfırlanamadı. Tekrar dene.", kind: "info" });
    } finally {
      setReplayPending(false);
    }
  };

  // Profil panelinden Cinsiyet / Doğum günü: panel kapanır, tek soruluk tam ekran adım açılır (prototip openBodyEdit).
  const handleEditPersonal = (field: PersonalField) => {
    setSheet(null);
    window.clearTimeout(personalTimer.current);
    personalPhase.current = "pending";
    personalTimer.current = window.setTimeout(() => openPersonalEdit(field), reduceMotion ? 0 : 240);
  };

  return (
    // <1024: son satırlar (Çıkış yap) sayfa sonundayken toast'ın altında kalmasın. Toast alt nav'ın üstünde (98 px +
    // güvenli alan) ve ≈56–66 px yüksek; kabuğun alt payı 132 px. Ek 56 px ile en alttaki satır toast'ın üstüne çıkar.
    // Ortam ışığı main'in tam genişliğine yayılır (720 px'lik kolonda sağ kenarda kesiliyordu); içerik kolonu içeridedir.
    <main aria-labelledby="settings-title" data-mood="settings" className="lm-ambient w-full min-w-0 max-lg:pb-[56px]">
      <div className="flex min-w-0 max-w-[720px] flex-col">
        <header className="lm-rise flex flex-wrap items-end justify-between gap-x-[20px] gap-y-[12px]">
          <h1 id="settings-title" className="lm-h1 min-w-0">
            Ayarlar
          </h1>
          <SegmentedControl<SettingsTab>
            label="Ayar bölümü"
            surface="glass"
            options={tabOptions}
            value={tab}
            onChange={changeTab}
            className="w-[156px] flex-none md:w-[176px]"
          />
        </header>

        {/* Sekme değişince içerik yeniden bağlanır; giriş animasyonu prototipteki gibi yeniden oynar. */}
        <div key={tab} className="min-w-0">
          {tab === "general" ? (
            <GeneralSettings
              onOpenProfile={() => setSheet("profile")}
              profileCardRef={profileCardRef}
              onOpenLogout={() => setSheet("logout")}
              onResetSettings={handleResetSettings}
              onReplayIntros={() => void handleReplayIntros()}
              replayPending={replayPending}
            />
          ) : (
            <AiSettings
              memory={memory}
              preferences={preferences}
              calendar={calendar}
              calendarFeed={calendarFeed}
              weather={weather}
              personalApi={personalApi}
              onOpenMemory={() => setSheet("memory")}
              onOpenPreference={(key) => {
                setPrefKey(key);
                setSheet("preference");
              }}
            />
          )}
        </div>
      </div>

      <ProfileSheet open={sheet === "profile"} onClose={closeSheet} onEditPersonal={handleEditPersonal} />
      <MemorySheet open={sheet === "memory"} onClose={closeSheet} data={memory} />
      <PreferenceSheet open={sheet === "preference"} prefKey={prefKey} data={preferences} onClose={closeSheet} />
      <LogoutSheet open={sheet === "logout"} onClose={closeSheet} />
    </main>
  );
}
