"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Database, LogOut, Palette, Shield, UserRound } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { useDashboardProfile } from "@/lib/use-dashboard-data";

type SettingsTab = "profile" | "experience" | "privacy";
type AppearanceMode = "Aydınlık" | "Karanlık" | "Sistem";

type SettingsState = {
  appearanceMode: AppearanceMode;
  density: "Rahat" | "Dengeli" | "Kompakt";
  dailySummary: boolean;
  streakReminder: boolean;
  planReminder: boolean;
  reminderTime: string;
  aiTone: "Nazik" | "Net" | "Motive edici";
  suggestionFrequency: "Az" | "Dengeli" | "Sık";
  miniPlanSteps: number;
};

const settingsKey = "lumimate:settings";

const defaultSettings: SettingsState = {
  appearanceMode: "Aydınlık",
  density: "Dengeli",
  dailySummary: true,
  streakReminder: true,
  planReminder: true,
  reminderTime: "09:00",
  aiTone: "Nazik",
  suggestionFrequency: "Dengeli",
  miniPlanSteps: 3,
};

function normalizeAppearanceMode(value: unknown): AppearanceMode {
  if (value === "Karanlık" || value === "Sistem") return value;
  return "Aydınlık";
}

function normalizeSettings(value: unknown): SettingsState {
  const stored = typeof value === "object" && value !== null ? (value as Partial<SettingsState>) : {};

  return {
    ...defaultSettings,
    appearanceMode: normalizeAppearanceMode(stored.appearanceMode),
    density: stored.density ?? defaultSettings.density,
    dailySummary: stored.dailySummary ?? defaultSettings.dailySummary,
    streakReminder: stored.streakReminder ?? defaultSettings.streakReminder,
    planReminder: stored.planReminder ?? defaultSettings.planReminder,
    reminderTime: stored.reminderTime ?? defaultSettings.reminderTime,
    aiTone: stored.aiTone ?? defaultSettings.aiTone,
    suggestionFrequency: stored.suggestionFrequency ?? defaultSettings.suggestionFrequency,
    miniPlanSteps: stored.miniPlanSteps ?? defaultSettings.miniPlanSteps,
  };
}

const tabs = [
  { id: "profile", label: "Profil", icon: UserRound },
  { id: "experience", label: "Deneyim", icon: Palette },
  { id: "privacy", label: "Veri ve Gizlilik", icon: Shield },
] satisfies { id: SettingsTab; label: string; icon: typeof UserRound }[];

function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: T[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div>
      <p className="mb-2 text-sm font-semibold text-muted">{label}</p>
      <div className="grid gap-2 rounded-[20px] bg-lilac/70 p-2 sm:grid-cols-3">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onChange(option)}
            className={cn(
              "h-11 rounded-[14px] px-3 text-sm font-semibold transition",
              value === option ? "bg-[var(--surface-card)] text-primary shadow-soft" : "text-muted hover:bg-[var(--surface-card)] hover:text-primary",
            )}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const profile = useDashboardProfile();
  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
  const [lastAction, setLastAction] = useState("");
  const [settings, setSettings] = useState<SettingsState>(defaultSettings);
  const didLoadSettings = useRef(false);
  const didSkipInitialPersist = useRef(false);

  useEffect(() => {
    try {
      const storedSettings = window.localStorage.getItem(settingsKey);
      if (storedSettings !== null) {
        setSettings(normalizeSettings(JSON.parse(storedSettings)));
      }
    } catch {
      setSettings(defaultSettings);
    } finally {
      didLoadSettings.current = true;
    }
  }, []);

  useEffect(() => {
    if (!didLoadSettings.current) return;
    if (!didSkipInitialPersist.current) {
      didSkipInitialPersist.current = true;
      return;
    }

    try {
      window.localStorage.setItem(settingsKey, JSON.stringify(settings));
      window.dispatchEvent(new Event("lumimate:settings-changed"));
    } catch {
      // Ayarlar bu fazda DB'ye taşınmadığı için sadece tarayıcıda tutulur.
    }
  }, [settings]);

  const updateSettings = <K extends keyof SettingsState>(key: K, value: SettingsState[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const resetSettings = () => {
    window.localStorage.removeItem(settingsKey);
    setSettings(defaultSettings);
    window.dispatchEvent(new Event("lumimate:settings-changed"));
    setLastAction("Ayarlar varsayılana döndü.");
  };

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  };

  const activeTabLabel = tabs.find((tab) => tab.id === activeTab)?.label ?? "Ayarlar";
  const displayName = profile?.displayName ?? "Kullanıcı";
  const email = profile?.email || "Email bilgisi yükleniyor";
  const initials = profile?.initials ?? "K";
  const rankLabel = profile ? `Rank ${profile.currentRank}` : "Rank";

  return (
    <main className="space-y-5">
      <section>
        <h1 className="text-[34px] font-semibold leading-tight text-ink">Ayarlar</h1>
        <p className="mt-1.5 text-base font-normal text-muted">LumiMate deneyimini kişiselleştir.</p>
      </section>

      <section className="grid gap-5 xl:grid-cols-[270px_1fr]">
        <Card className="p-3" padding="none">
          <nav aria-label="Ayar kategorileri" className="theme-scrollbar flex gap-2 overflow-x-auto xl:block xl:space-y-2 xl:overflow-visible">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "flex h-11 min-w-fit items-center gap-3 rounded-[16px] px-4 text-sm font-semibold transition xl:w-full",
                    active ? "bg-lilac text-primary" : "text-muted hover:bg-lilac/70 hover:text-primary",
                  )}
                >
                  <Icon size={20} />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </Card>

        <Card className="p-5 xl:p-6" padding="none">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-semibold text-ink">{activeTabLabel}</h2>
              {lastAction ? <p className="mt-1 text-sm font-medium text-primary">{lastAction}</p> : null}
            </div>
          </div>

          {activeTab === "profile" ? (
            <div className="grid gap-4 lg:grid-cols-[1fr_220px]">
              <div className="rounded-[22px] border border-border bg-hero-lilac p-4 sm:p-5">
                <div className="flex items-center gap-3 sm:gap-4">
                  <span className="grid h-16 w-16 place-items-center rounded-full bg-primary-soft text-xl font-bold text-white shadow-button">
                    {initials}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xl font-bold text-ink">{displayName}</p>
                    <p className="truncate text-sm font-medium text-muted">{email}</p>
                    <span className="mt-2 inline-flex rounded-full bg-lilac px-3 py-1 text-xs font-bold text-primary">{rankLabel}</span>
                  </div>
                </div>
              </div>
              <Button variant="secondary" className="min-h-14 w-full text-muted sm:h-full sm:min-h-24 sm:flex-col" onClick={handleLogout}>
                <LogOut size={22} />
                Çıkış yap
              </Button>
            </div>
          ) : null}

          {activeTab === "experience" ? (
            <div className="space-y-5">
              <SegmentedControl label="Görünüm modu" options={["Aydınlık", "Karanlık", "Sistem"]} value={settings.appearanceMode} onChange={(value) => updateSettings("appearanceMode", value)} />
              <SegmentedControl label="Yoğunluk" options={["Rahat", "Dengeli", "Kompakt"]} value={settings.density} onChange={(value) => updateSettings("density", value)} />
            </div>
          ) : null}

          {activeTab === "privacy" ? (
            <div className="grid gap-3 md:grid-cols-2">
              <Button variant="secondary" className="h-11 justify-center" onClick={resetSettings}>
                Ayarları temizle
              </Button>
              <div className="rounded-[18px] border border-border bg-hero-lilac p-4 md:col-span-2">
                <div className="flex items-center gap-3 text-sm font-semibold text-muted">
                  <Database size={20} className="text-primary" />
                  Görev, plan, rapor ve rank verileri Supabase üzerinden tutulur. Ayarlar bu fazda bağımsız bırakıldı.
                </div>
              </div>
            </div>
          ) : null}
        </Card>
      </section>
    </main>
  );
}
