"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Brain, Database, LogOut, Palette, Plus, Shield, Trash2, UserRound } from "lucide-react";
import {
  onboardingLabels,
  aiToneOptions,
  mainStruggleOptions,
  motivationDriverOptions,
  planningStyleOptions,
  proactivityLevelOptions,
  supportStyleOptions,
  type OnboardingAnswers,
} from "@lumimate/shared";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import type { UserMemoryType } from "@/lib/ai/memory-builder";
import { defaultUserPreferences, type UserPreferencePayload } from "@/lib/onboarding/preferences";
import { PROFILE_CHANGED_EVENT } from "@/lib/events";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { useDashboardProfile } from "@/lib/use-dashboard-data";

type SettingsTab = "profile" | "ai-memory" | "experience" | "privacy";
type AppearanceMode = "Aydınlık" | "Karanlık" | "Sistem";

type MemoryRow = {
  id: string;
  type: UserMemoryType;
  content: string;
  importance: number;
  source: string;
  updatedAt: string | null;
};

type SettingsState = {
  appearanceMode: AppearanceMode;
  density: "Rahat" | "Dengeli" | "Kompakt";
  dailySummary: boolean;
  streakReminder: boolean;
  planReminder: boolean;
  reminderTime: string;
};

const settingsKey = "lumimate:settings";

const defaultSettings: SettingsState = {
  appearanceMode: "Aydınlık",
  density: "Dengeli",
  dailySummary: true,
  streakReminder: true,
  planReminder: true,
  reminderTime: "09:00",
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
  };
}

const tabs = [
  { id: "profile", label: "Profil", icon: UserRound },
  { id: "ai-memory", label: "AI ve Bellek", icon: Brain },
  { id: "experience", label: "Deneyim", icon: Palette },
  { id: "privacy", label: "Veri ve Gizlilik", icon: Shield },
] satisfies { id: SettingsTab; label: string; icon: typeof UserRound }[];

const memoryTypeOptions = [
  { value: "communication_style", label: "İletişim tarzı" },
  { value: "preference", label: "Tercih" },
  { value: "constraint", label: "Kısıt" },
  { value: "behavior_pattern", label: "Davranış" },
  { value: "long_term_goal", label: "Uzun vadeli hedef" },
] satisfies { value: UserMemoryType; label: string }[];

type PreferenceFieldKey = keyof UserPreferencePayload;

const preferenceFields = [
  { key: "aiTone", label: "AI tonu", options: aiToneOptions },
  { key: "supportStyle", label: "Destek bicimi", options: supportStyleOptions },
  { key: "planningStyle", label: "Planlama", options: planningStyleOptions },
  { key: "motivationDriver", label: "Motivasyon", options: motivationDriverOptions },
  { key: "proactivityLevel", label: "Proaktiflik", options: proactivityLevelOptions },
  { key: "mainStruggle", label: "Ana zorlanma", options: mainStruggleOptions },
] satisfies { key: PreferenceFieldKey; label: string; options: readonly string[] }[];

function normalizeSettingsTab(value: string | null): SettingsTab {
  return value === "ai-memory" || value === "experience" || value === "privacy" ? value : "profile";
}

function getMemoryTypeLabel(type: UserMemoryType) {
  return memoryTypeOptions.find((option) => option.value === type)?.label ?? "Memory";
}

function getPreferenceOptionLabel(key: PreferenceFieldKey, option: string) {
  switch (key) {
    case "aiTone":
      return onboardingLabels.aiTone[option as OnboardingAnswers["aiTone"]];
    case "supportStyle":
      return onboardingLabels.supportStyle[option as OnboardingAnswers["supportStyle"]];
    case "planningStyle":
      return onboardingLabels.planningStyle[option as OnboardingAnswers["planningStyle"]];
    case "motivationDriver":
      return onboardingLabels.motivationDriver[option as OnboardingAnswers["motivationDriver"]];
    case "proactivityLevel":
      return onboardingLabels.proactivityLevel[option as OnboardingAnswers["proactivityLevel"]];
    case "mainStruggle":
      return onboardingLabels.mainStruggle[option as OnboardingAnswers["mainStruggle"]];
  }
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
      <p className="mb-2 text-sm font-semibold text-muted">{label}</p>
      <div className="grid grid-cols-3 gap-2 rounded-[20px] bg-lilac/70 p-2">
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

function AIPreferencesPanel({ onAction }: { onAction: (message: string) => void }) {
  const [preferences, setPreferences] = useState<UserPreferencePayload>(defaultUserPreferences);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadPreferences = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/user-preferences");
      const data = (await response.json().catch(() => ({}))) as {
        preferences?: UserPreferencePayload | null;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(data.error || "AI tercihleri yuklenemedi.");
      }

      setPreferences(data.preferences ?? defaultUserPreferences);
    } catch (preferenceError) {
      setError(preferenceError instanceof Error ? preferenceError.message : "AI tercihleri yuklenemedi.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPreferences();
  }, [loadPreferences]);

  const updatePreference = (key: PreferenceFieldKey, value: string) => {
    setPreferences((current) => ({ ...current, [key]: value }));
  };

  const savePreferences = async () => {
    if (saving) return;

    setSaving(true);
    setError("");

    try {
      const response = await fetch("/api/user-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        preferences?: UserPreferencePayload;
        error?: string;
      };

      if (!response.ok || !data.preferences) {
        throw new Error(data.error || "AI tercihleri kaydedilemedi.");
      }

      setPreferences(data.preferences);
      window.dispatchEvent(new Event(PROFILE_CHANGED_EVENT));
      onAction("AI tercihleri kaydedildi.");
    } catch (preferenceError) {
      setError(preferenceError instanceof Error ? preferenceError.message : "AI tercihleri kaydedilemedi.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-[22px] border border-border bg-hero-lilac p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-semibold text-ink">AI tercihleri</h3>
          <p className="mt-1 text-sm font-medium text-muted">
            Onboarding cevaplari burada DB preference olarak tutulur; explicit bellek kayitlarindan ayridir.
          </p>
        </div>
        <Button className="h-10 shrink-0 max-lg:min-h-11" onClick={savePreferences} disabled={loading || saving}>
          {saving ? "Kaydediliyor" : "Kaydet"}
        </Button>
      </div>

      {error ? (
        <p className="mt-3 rounded-[14px] bg-pink-50 px-3 py-2 text-sm font-semibold text-rose">{error}</p>
      ) : null}

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {preferenceFields.map((field) => (
          <label key={field.key} className="grid gap-2 text-sm font-semibold text-muted">
            {field.label}
            <select
              value={preferences[field.key]}
              onChange={(event) => updatePreference(field.key, event.target.value)}
              disabled={loading}
              className="h-11 rounded-[14px] border border-border bg-white px-3 text-sm font-semibold text-ink outline-none focus:border-primary/40 disabled:opacity-60"
            >
              {field.options.map((option) => (
                <option key={option} value={option}>
                  {getPreferenceOptionLabel(field.key, option)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </section>
  );
}

function AIMemorySettingsPanel({ onAction }: { onAction: (message: string) => void }) {
  const [memories, setMemories] = useState<MemoryRow[]>([]);
  const [draft, setDraft] = useState("");
  const [memoryType, setMemoryType] = useState<UserMemoryType>("communication_style");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadMemories = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/ai/memories");
      const data = (await response.json().catch(() => ({}))) as { memories?: MemoryRow[]; error?: string };

      if (!response.ok) {
        throw new Error(data.error || "Bellek kayıtları yüklenemedi.");
      }

      setMemories(data.memories ?? []);
    } catch (memoryError) {
      setError(memoryError instanceof Error ? memoryError.message : "Bellek kayıtları yüklenemedi.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMemories();
  }, [loadMemories]);

  const addMemory = async () => {
    const content = draft.trim();
    if (!content || saving) return;

    setSaving(true);
    setError("");

    try {
      const response = await fetch("/api/ai/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, type: memoryType }),
      });
      const data = (await response.json().catch(() => ({}))) as { memory?: MemoryRow; error?: string };

      if (!response.ok || !data.memory) {
        throw new Error(data.error || "Bellek kaydedilemedi.");
      }

      setMemories((currentMemories) => {
        const withoutDuplicate = currentMemories.filter((memory) => memory.id !== data.memory?.id);
        return [data.memory as MemoryRow, ...withoutDuplicate];
      });
      setDraft("");
      onAction("Bellek güncellendi.");
    } catch (memoryError) {
      setError(memoryError instanceof Error ? memoryError.message : "Bellek kaydedilemedi.");
    } finally {
      setSaving(false);
    }
  };

  const deleteMemory = async (memoryId: string) => {
    if (deletingId) return;

    setDeletingId(memoryId);
    setError("");

    try {
      const response = await fetch(`/api/ai/memories?id=${encodeURIComponent(memoryId)}`, { method: "DELETE" });
      const data = (await response.json().catch(() => ({}))) as { error?: string };

      if (!response.ok) {
        throw new Error(data.error || "Bellek silinemedi.");
      }

      setMemories((currentMemories) => currentMemories.filter((memory) => memory.id !== memoryId));
      onAction("Bellek kaydı kaldırıldı.");
    } catch (memoryError) {
      setError(memoryError instanceof Error ? memoryError.message : "Bellek silinemedi.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <AIPreferencesPanel onAction={onAction} />

      <section className="rounded-[22px] border border-border bg-hero-lilac p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-primary shadow-soft">
            <Brain size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-semibold text-ink">AI kişiselleştirme</h3>
            <p className="mt-1 text-sm font-medium text-muted">
              LumiMate AI&apos;ın cevap stilini veya kalıcı tercihlerini kısa bir not olarak belleğe ekle.
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_220px]">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value.slice(0, 300))}
            placeholder="Örn. Kısa ve direkt cevap ver. Yoğun günlerde tek kritik göreve odaklanmamı hatırlat."
            className="min-h-28 resize-none rounded-[18px] border border-border bg-white px-4 py-3 text-sm font-medium leading-6 text-ink outline-none transition placeholder:text-[#98A0B9] focus:border-primary/40"
          />
          <div className="grid gap-3">
            <label className="grid gap-2 text-sm font-semibold text-muted">
              Bellek türü
              <select
                value={memoryType}
                onChange={(event) => setMemoryType(event.target.value as UserMemoryType)}
                className="h-11 rounded-[14px] border border-border bg-white px-3 text-sm font-semibold text-ink outline-none focus:border-primary/40"
              >
                {memoryTypeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <Button
              className="h-11 justify-center"
              onClick={addMemory}
              disabled={saving || !draft.trim()}
            >
              <Plus size={18} />
              Belleğe ekle
            </Button>
            <p className="text-right text-xs font-semibold text-muted">{draft.trim().length}/300</p>
          </div>
        </div>
      </section>

      <section className="rounded-[22px] border border-border bg-[var(--surface-card)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-semibold text-ink">Bellek kayıtları</h3>
            <p className="mt-1 text-sm font-medium text-muted">Aktif kayıtlar sonraki AI cevaplarında kişiselleştirme sinyali olarak kullanılır.</p>
          </div>
          <Button variant="secondary" className="h-10 shrink-0 max-lg:min-h-11" onClick={loadMemories} disabled={loading}>
            Yenile
          </Button>
        </div>

        {error ? (
          <p className="mt-3 rounded-[14px] bg-pink-50 px-3 py-2 text-sm font-semibold text-rose">{error}</p>
        ) : null}

        <div className="mt-4 grid grid-cols-1 gap-3">
          {loading ? (
            <p className="rounded-[16px] bg-lilac/60 px-4 py-3 text-sm font-semibold text-muted">Bellek kayıtları yükleniyor...</p>
          ) : null}

          {!loading && memories.length === 0 ? (
            <p className="rounded-[16px] bg-lilac/60 px-4 py-3 text-sm font-semibold text-muted">Henüz aktif bellek kaydı yok.</p>
          ) : null}

          {memories.map((memory) => (
            <div key={memory.id} className="flex gap-3 rounded-[18px] border border-border bg-white p-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-lilac px-2.5 py-1 text-xs font-bold text-primary">
                    {getMemoryTypeLabel(memory.type)}
                  </span>
                  <span className="text-xs font-semibold text-muted">Önem {memory.importance}</span>
                </div>
                <p className="mt-2 text-sm font-semibold leading-6 text-ink [overflow-wrap:anywhere]">{memory.content}</p>
              </div>
              <button
                type="button"
                onClick={() => deleteMemory(memory.id)}
                disabled={deletingId === memory.id}
                aria-label="Bellek kaydını sil"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#7780A0] transition max-lg:size-11 hover:bg-pink-50 hover:text-rose disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 size={18} />
              </button>
            </div>
          ))}
        </div>
      </section>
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
  const tabNavRef = useRef<HTMLElement>(null);
  const activeTabButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setActiveTab(normalizeSettingsTab(new URLSearchParams(window.location.search).get("tab")));
  }, []);

  // Dar ekranda yatay kayan sekme listesinde aktif sekmeyi ortalar; yalnız nav kaydırılır, sayfa kaymaz.
  useEffect(() => {
    const nav = tabNavRef.current;
    const button = activeTabButtonRef.current;
    if (!nav || !button || nav.scrollWidth <= nav.clientWidth) return;

    const navRect = nav.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    nav.scrollTo({
      left: nav.scrollLeft + (buttonRect.left - navRect.left) - (nav.clientWidth - buttonRect.width) / 2,
      behavior: "auto",
    });
  }, [activeTab]);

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
        <p className="mt-1.5 text-base font-normal text-muted">LumiMate AI deneyimini kişiselleştir.</p>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[270px_minmax(0,1fr)]">
        <Card className="p-3 xl:self-start" padding="none">
          <nav
            ref={tabNavRef}
            aria-label="Ayar kategorileri"
            className="theme-scrollbar flex gap-2 overflow-x-auto xl:block xl:space-y-2 xl:overflow-visible"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;

              return (
                <button
                  key={tab.id}
                  ref={active ? activeTabButtonRef : undefined}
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
              <Button variant="secondary" className="min-h-14 w-full text-muted lg:h-full lg:min-h-24 lg:flex-col" onClick={handleLogout}>
                <LogOut size={22} />
                Çıkış yap
              </Button>
            </div>
          ) : null}

          {activeTab === "ai-memory" ? (
            <AIMemorySettingsPanel onAction={setLastAction} />
          ) : null}

          {activeTab === "experience" ? (
            <div className="space-y-5">
              <SegmentedControl label="Görünüm modu" options={["Aydınlık", "Karanlık", "Sistem"]} value={settings.appearanceMode} onChange={(value) => updateSettings("appearanceMode", value)} />
              <SegmentedControl label="Yoğunluk" options={["Rahat", "Dengeli", "Kompakt"]} value={settings.density} onChange={(value) => updateSettings("density", value)} />
            </div>
          ) : null}

          {activeTab === "privacy" ? (
            <div className="grid gap-3">
              <Button variant="secondary" className="h-11 justify-center md:w-fit md:px-6" onClick={resetSettings}>
                Ayarları temizle
              </Button>
              <div className="rounded-[18px] border border-border bg-hero-lilac p-4">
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
