"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Bot,
  Database,
  LogOut,
  Palette,
  Shield,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

type SettingsTab = "profile" | "experience" | "notifications" | "ai" | "privacy";

type SettingsState = {
  appearanceMode: "Lila Soft" | "Sade" | "Sistem";
  density: "Rahat" | "Dengeli" | "Kompakt";
  reduceMotion: boolean;
  dailySummary: boolean;
  streakReminder: boolean;
  planReminder: boolean;
  reminderTime: string;
  aiTone: "Nazik" | "Net" | "Motive edici";
  suggestionFrequency: "Az" | "Dengeli" | "Sık";
  miniPlanSteps: number;
};

const settingsKey = "noramate-ai:settings";
const companionMessagesKey = "gorev-takip:companion:messages";

const dashboardDemoKeys = [
  "gorev-takip:companion:selected-mood",
  "gorev-takip:companion:draft",
  "gorev-takip:companion:checked-plan",
  "gorev-takip:companion:messages",
  "gorev-takip:plan:view-mode",
  "gorev-takip:plan:active-block",
  "gorev-takip:plan:suggestion",
  "gorev-takip:suggestions:review-started",
  "gorev-takip:suggestions:open-reason",
  "gorev-takip:suggestions:applied",
  "gorev-takip:today:selected-mood",
  "gorev-takip:today:message",
  "gorev-takip:today:completed-tasks",
  "gorev-takip:today:breathing-started",
  "gorev-takip:today:modal-open",
  "gorev-takip:today:editing-task",
  "gorev-takip:plan:modal-open",
  "gorev-takip:plan:editing-task",
  "gorev-takip:topbar-search",
  "gorev-takip:tasks",
];

const defaultSettings: SettingsState = {
  appearanceMode: "Lila Soft",
  density: "Dengeli",
  reduceMotion: false,
  dailySummary: true,
  streakReminder: true,
  planReminder: true,
  reminderTime: "09:00",
  aiTone: "Nazik",
  suggestionFrequency: "Dengeli",
  miniPlanSteps: 3,
};

const tabs = [
  { id: "profile", label: "Profil", icon: UserRound },
  { id: "experience", label: "Deneyim", icon: Palette },
  { id: "notifications", label: "Bildirimler", icon: Bell },
  { id: "ai", label: "AI Tercihleri", icon: Bot },
  { id: "privacy", label: "Veri ve Gizlilik", icon: Shield },
] satisfies { id: SettingsTab; label: string; icon: typeof UserRound }[];

type PendingAction = "chat" | "demo" | "settings" | null;

function Toggle({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-[18px] border border-border bg-white px-4 py-3 text-left transition hover:border-primary/30 hover:bg-lilac/50"
    >
      <span className="text-sm font-semibold text-ink">{label}</span>
      <span
        className={cn(
          "flex h-7 w-12 items-center rounded-full p-1 transition",
          checked ? "bg-primary-soft" : "bg-[#E9E3F5]",
        )}
      >
        <span
          className={cn(
            "h-5 w-5 rounded-full bg-white shadow-soft transition",
            checked && "translate-x-5",
          )}
        />
      </span>
    </button>
  );
}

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
      <p className="mb-2 text-sm font-semibold text-[#53607C]">{label}</p>
      <div className="grid gap-2 rounded-[20px] bg-lilac/70 p-2 sm:grid-cols-3">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onChange(option)}
            className={cn(
              "h-11 rounded-[14px] px-3 text-sm font-semibold transition",
              value === option
                ? "bg-white text-primary shadow-soft"
                : "text-[#53607C] hover:bg-white/60 hover:text-primary",
            )}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

function DangerButton({
  action,
  activeAction,
  children,
  onConfirm,
  onArm,
}: {
  action: PendingAction;
  activeAction: PendingAction;
  children: React.ReactNode;
  onConfirm: () => void;
  onArm: (action: PendingAction) => void;
}) {
  const armed = activeAction === action;

  return (
    <button
      type="button"
      onClick={() => (armed ? onConfirm() : onArm(action))}
      className={cn(
        "flex h-11 items-center justify-center rounded-[14px] border px-4 text-sm font-semibold transition",
        armed
          ? "border-primary/30 bg-lilac text-primary"
          : "border-border bg-white text-[#53607C] hover:border-primary/30 hover:bg-lilac/60 hover:text-primary",
      )}
    >
      {armed ? "Onayla" : children}
    </button>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [lastAction, setLastAction] = useState("");
  const [settings, setSettings] = useState<SettingsState>(defaultSettings);
  const didLoadSettings = useRef(false);
  const didSkipInitialPersist = useRef(false);
  const skipNextPersist = useRef(false);

  useEffect(() => {
    try {
      const storedSettings = window.localStorage.getItem(settingsKey);

      if (storedSettings !== null) {
        setSettings(JSON.parse(storedSettings) as SettingsState);
      }
    } catch {
      setSettings(defaultSettings);
    } finally {
      didLoadSettings.current = true;
    }
  }, []);

  useEffect(() => {
    if (!didLoadSettings.current) {
      return;
    }

    if (!didSkipInitialPersist.current) {
      didSkipInitialPersist.current = true;
      return;
    }

    if (skipNextPersist.current) {
      skipNextPersist.current = false;
      return;
    }

    try {
      window.localStorage.setItem(settingsKey, JSON.stringify(settings));
      window.dispatchEvent(new Event("gorev-takip:settings-changed"));
    } catch {
      // Demo ayarları local state ile çalışmaya devam eder.
    }
  }, [settings]);

  const updateSettings = <K extends keyof SettingsState>(
    key: K,
    value: SettingsState[K],
  ) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const armAction = (action: PendingAction) => {
    setPendingAction(action);
    setLastAction("Tekrar tıklayarak onayla.");
  };

  const clearChatHistory = () => {
    window.localStorage.removeItem(companionMessagesKey);
    setPendingAction(null);
    setLastAction("Sohbet geçmişi temizlendi.");
  };

  const resetDemoData = () => {
    dashboardDemoKeys.forEach((key) => window.localStorage.removeItem(key));
    setPendingAction(null);
    setLastAction("Demo verileri sıfırlandı.");
  };

  const resetSettings = () => {
    skipNextPersist.current = true;
    window.localStorage.removeItem(settingsKey);
    setSettings(defaultSettings);
    window.dispatchEvent(new Event("gorev-takip:settings-changed"));
    setPendingAction(null);
    setLastAction("Ayarlar varsayılana döndü.");
  };

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  };

  const activeTabLabel = tabs.find((tab) => tab.id === activeTab)?.label ?? "Ayarlar";

  return (
    <main className="space-y-5">
      <section>
        <h1 className="text-[34px] font-semibold leading-tight text-ink">Ayarlar</h1>
        <p className="mt-1.5 text-base font-normal text-[#4F4A68]">
          NoraMate AI deneyimini kişiselleştir.
        </p>
      </section>

      <section className="grid gap-5 xl:grid-cols-[270px_1fr]">
        <Card className="p-3" padding="none">
          <nav
            aria-label="Ayar kategorileri"
            className="theme-scrollbar flex gap-2 overflow-x-auto xl:block xl:space-y-2 xl:overflow-visible"
          >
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
                    active
                      ? "bg-lilac text-primary"
                      : "text-[#53607C] hover:bg-lilac/70 hover:text-primary",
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
              {lastAction ? (
                <p className="mt-1 text-sm font-medium text-primary">{lastAction}</p>
              ) : null}
            </div>
          </div>

          {activeTab === "profile" ? (
            <div className="grid gap-4 lg:grid-cols-[1fr_220px]">
              <div className="rounded-[22px] border border-border bg-hero-lilac p-4 sm:p-5">
                <div className="flex items-center gap-3 sm:gap-4">
                  <span className="grid h-16 w-16 place-items-center rounded-full bg-primary-soft text-xl font-bold text-white shadow-button">
                    A
                  </span>
                  <div className="min-w-0">
                    <p className="text-xl font-bold text-ink">Ahmed</p>
                    <p className="truncate text-sm font-medium text-[#53607C]">ahmed@example.com</p>
                    <span className="mt-2 inline-flex rounded-full bg-lilac px-3 py-1 text-xs font-bold text-primary">
                      Pro Plan
                    </span>
                  </div>
                </div>
              </div>
              <Button
                variant="secondary"
                className="min-h-14 w-full text-[#53607C] sm:h-full sm:min-h-24 sm:flex-col"
                onClick={handleLogout}
              >
                <LogOut size={22} />
                Çıkış yap
              </Button>
            </div>
          ) : null}

          {activeTab === "experience" ? (
            <div className="space-y-5">
              <SegmentedControl
                label="Görünüm modu"
                options={["Lila Soft", "Sade", "Sistem"]}
                value={settings.appearanceMode}
                onChange={(value) => updateSettings("appearanceMode", value)}
              />
              <SegmentedControl
                label="Yoğunluk"
                options={["Rahat", "Dengeli", "Kompakt"]}
                value={settings.density}
                onChange={(value) => updateSettings("density", value)}
              />
              <Toggle
                checked={settings.reduceMotion}
                label="Animasyonları azalt"
                onChange={(value) => updateSettings("reduceMotion", value)}
              />
            </div>
          ) : null}

          {activeTab === "notifications" ? (
            <div className="space-y-3">
              <Toggle
                checked={settings.dailySummary}
                label="Günlük özet"
                onChange={(value) => updateSettings("dailySummary", value)}
              />
              <Toggle
                checked={settings.streakReminder}
                label="Streak hatırlatma"
                onChange={(value) => updateSettings("streakReminder", value)}
              />
              <Toggle
                checked={settings.planReminder}
                label="Plan zamanı hatırlatma"
                onChange={(value) => updateSettings("planReminder", value)}
              />
              <label className="block rounded-[18px] border border-border bg-white px-4 py-3">
                <span className="text-sm font-semibold text-[#53607C]">Hatırlatma saati</span>
                <input
                  type="time"
                  value={settings.reminderTime}
                  onChange={(event) => updateSettings("reminderTime", event.target.value)}
                  className="mt-2 h-11 w-full rounded-[14px] border border-border bg-lilac/40 px-3 text-sm font-semibold text-ink outline-none focus:border-primary/40"
                />
              </label>
            </div>
          ) : null}

          {activeTab === "ai" ? (
            <div className="space-y-5">
              <SegmentedControl
                label="AI tonu"
                options={["Nazik", "Net", "Motive edici"]}
                value={settings.aiTone}
                onChange={(value) => updateSettings("aiTone", value)}
              />
              <SegmentedControl
                label="Öneri sıklığı"
                options={["Az", "Dengeli", "Sık"]}
                value={settings.suggestionFrequency}
                onChange={(value) => updateSettings("suggestionFrequency", value)}
              />
              <label className="block rounded-[18px] border border-border bg-white px-4 py-3">
                <span className="flex items-center gap-2 text-sm font-semibold text-[#53607C]">
                  <SlidersHorizontal size={18} className="text-primary" />
                  Mini plan adımı
                </span>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={settings.miniPlanSteps}
                  onChange={(event) =>
                    updateSettings(
                      "miniPlanSteps",
                      Math.min(5, Math.max(1, Number(event.target.value) || 1)),
                    )
                  }
                  className="mt-2 h-11 w-full rounded-[14px] border border-border bg-lilac/40 px-3 text-sm font-semibold text-ink outline-none focus:border-primary/40"
                />
              </label>
            </div>
          ) : null}

          {activeTab === "privacy" ? (
            <div className="grid gap-3 md:grid-cols-3">
              <DangerButton
                action="chat"
                activeAction={pendingAction}
                onArm={armAction}
                onConfirm={clearChatHistory}
              >
                Sohbet geçmişini temizle
              </DangerButton>
              <DangerButton
                action="demo"
                activeAction={pendingAction}
                onArm={armAction}
                onConfirm={resetDemoData}
              >
                Demo verileri sıfırla
              </DangerButton>
              <DangerButton
                action="settings"
                activeAction={pendingAction}
                onArm={armAction}
                onConfirm={resetSettings}
              >
                Ayarları temizle
              </DangerButton>
              <div className="rounded-[18px] border border-border bg-hero-lilac p-4 md:col-span-3">
                <div className="flex items-center gap-3 text-sm font-semibold text-[#53607C]">
                  <Database size={20} className="text-primary" />
                  Veriler bu demo sürümde yalnızca tarayıcıda tutulur.
                </div>
              </div>
            </div>
          ) : null}
        </Card>
      </section>
    </main>
  );
}
