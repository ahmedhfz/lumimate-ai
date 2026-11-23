"use client";

import { useId, useState } from "react";
import { useEntryReady } from "@/components/progress/use-entry-ready";
import { ErrorNotice, LiquidTube, Switch, useRetry, useToast } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { ConnectionsSection } from "./ConnectionsSection";
import { preferenceDefs, preferenceOptionLabel, type PreferenceKey } from "./settings-data";
import { RowChevron, SettingsSection } from "./settings-ui";
import { aiUsageValue, useAiUsage } from "./use-ai-usage";
import type { CalendarConnectionApi } from "./use-calendar-connection";
import type { CalendarFeedApi } from "./use-calendar-feed";
import type { MemoryDocumentApi } from "./use-memory-document";
import type { PersonalApiKeysApi } from "./use-personal-api-keys";
import type { usePreferences } from "./use-settings-data";
import type { WeatherLocationApi } from "./use-weather-location";
import styles from "./settings.module.css";
import local from "./notifications.module.css";

// Ayarlar → AI: AI ve Bellek (günlük AI hakkı yatay cam tüpte, "Lumi belleği kullansın" anahtarı, Lumi'nin belleği),
// Bağlantılar (Google Takvim, takvim adresi, hava durumu şehri ve ana ekran kısayolları; ConnectionsSection), AI
// tercihleri (6 satır → seçenek paneli). Her genişlikte tek kolon; satırlar kartın kenarına uzanır, ince çizgiyle
// ayrılır. Lumi'nin belleğe ne zaman yazdığı tek cümleyle grubun altında yazılır.

const visibleChipCount = 6;

type AiSettingsProps = {
  memory: MemoryDocumentApi;
  preferences: ReturnType<typeof usePreferences>;
  /** Google Takvim bağlantısı ("Bağlantılar" bölümü; özellik kapalıysa takvim satırı gizli). */
  calendar: CalendarConnectionApi;
  /** Takvim adresi: görevlerin gizli iCalendar beslemesi ("Bağlantılar" bölümü). */
  calendarFeed: CalendarFeedApi;
  /** Hava durumu şehri ("Bağlantılar" bölümü). */
  weather: WeatherLocationApi;
  /** Ana ekran kısayollarının kişisel API anahtarları ("Bağlantılar" bölümü). */
  personalApi: PersonalApiKeysApi;
  onOpenMemory: () => void;
  onOpenPreference: (key: PreferenceKey) => void;
};

// Satır düzeyi okuma hatası (ortak kompakt not, ayar kartının içinde yüzeysiz). Yeniden denerken veri katmanı durumu
// "loading"e çeker; not ve odaktaki düğme sonuç gelene kadar yerinde kalır (metin son hatadan ya da varsayılandan).
function InlineError({ message, retrying, onRetry }: { message: string; retrying: boolean; onRetry: () => void }) {
  return (
    <ErrorNotice
      compact
      surface="none"
      title={message}
      onRetry={onRetry}
      retrying={retrying}
      className={cn(styles.item, styles.inlineError, "py-[12px]")}
    />
  );
}

/**
 * "Lumi belleği kullansın": kapalıyken bellek modele gitmez, Lumi yazmaz (açık "Bunu hatırla" komutu da yazmaz);
 * notlar silinmez. İyimser değildir: anahtar sunucu onaylayınca döner, istek sürerken aria-busy.
 */
function MemorySwitch({ memory }: { memory: MemoryDocumentApi }) {
  const id = useId();
  const { showToast } = useToast();
  const [pending, setPending] = useState(false);
  const ready = memory.status === "ready" && memory.memory !== null;
  const checked = memory.memory?.enabled ?? true;

  const toggle = async (next: boolean) => {
    if (pending || !ready) return;
    setPending(true);
    const result = await memory.setEnabled(next);
    setPending(false);
    showToast(result.ok ? { text: next ? "Bellek açıldı" : "Bellek kapatıldı", kind: "info" } : { text: result.error, kind: "info" });
  };

  return (
    <div className={cn(styles.item, local.pref)}>
      <div className={local.prefHead}>
        <span className={local.prefText}>
          <span id={`${id}-label`} className={local.prefLabel}>
            Lumi belleği kullansın
          </span>
          <span id={`${id}-hint`} className={local.prefHint}>
            {checked
              ? "Sohbette öğrendiklerini sormadan not alır, her değişikliği sohbette gösterir."
              : "Kapalı: notlar kullanılmaz ve yeni not alınmaz; silinmez."}
          </span>
        </span>
        <Switch
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-hint`}
          aria-busy={pending || undefined}
          checked={checked}
          disabled={!ready}
          onCheckedChange={(next) => void toggle(next)}
        />
      </div>
    </div>
  );
}

function MemoryOverview({ memory, onOpenMemory }: Pick<AiSettingsProps, "memory" | "onOpenMemory">) {
  const { status, memory: view, loadError, reload } = memory;
  const { retrying, retry } = useRetry(reload);
  const ready = status === "ready" && view !== null;
  const lines = ready ? view.sections.flatMap((section) => section.lines) : [];
  const hidden = Math.max(0, lines.length - visibleChipCount);
  const value = !ready ? null : !view.enabled ? "Kapalı" : lines.length > 0 ? `${lines.length} not` : "Boş";

  return (
    <>
      <button
        type="button"
        className={styles.row}
        aria-haspopup="dialog"
        aria-label={value ? `Lumi'nin belleği: ${value}. Göster ve düzenle` : "Lumi'nin belleği. Göster ve düzenle"}
        onClick={onOpenMemory}
      >
        <span className={styles.rowLabel}>Lumi&apos;nin belleği</span>
        {value ? (
          <span className={styles.rowValue} aria-hidden="true">
            {value}
          </span>
        ) : null}
        <RowChevron />
      </button>

      {status === "error" || (retrying && status === "loading") ? (
        <InlineError message={loadError || "Bellek yüklenemedi."} retrying={retrying} onRetry={retry} />
      ) : null}

      {status === "loading" && !retrying ? (
        <p className="lm-mut m-0 hidden px-[16px] pb-[14px] pt-[2px] text-lm-footnote font-medium md:block" aria-live="polite">
          Bellek yükleniyor…
        </p>
      ) : null}

      {ready && view.enabled && lines.length > 0 ? (
        <ul aria-label="Bellekten örnekler" className="m-0 hidden list-none flex-wrap gap-[8px] px-[16px] pb-[14px] pt-[2px] md:flex">
          {lines.slice(0, visibleChipCount).map((line, index) => (
            <li key={index} className="min-w-0 max-w-full">
              <span className={cn("glass-tint", styles.memChip)}>{line}</span>
            </li>
          ))}
          {hidden > 0 ? (
            <li className="lm-mut flex items-center px-[4px] text-lm-footnote font-medium">+{hidden} daha</li>
          ) : null}
        </ul>
      ) : null}
    </>
  );
}

function PreferenceRows({ preferences, onOpenPreference }: Pick<AiSettingsProps, "preferences" | "onOpenPreference">) {
  const { status, preferences: values, loadError, reload } = preferences;
  const { retrying, retry } = useRetry(reload);

  if (status === "error" || (retrying && status === "loading")) {
    return <InlineError message={loadError || "AI tercihleri yüklenemedi."} retrying={retrying} onRetry={retry} />;
  }

  return (
    <>
      {preferenceDefs.map((def) => {
        const value = status === "ready" ? preferenceOptionLabel(def.key, values[def.key]) : null;
        return (
          <button
            key={def.key}
            type="button"
            className={styles.row}
            aria-haspopup="dialog"
            aria-label={value ? `${def.label}: ${value}. Değiştir` : `${def.label}: yükleniyor`}
            disabled={!value}
            onClick={() => onOpenPreference(def.key)}
          >
            <span className="flex-[1_0_auto] whitespace-nowrap">{def.label}</span>
            {value ? (
              <span className={styles.rowValue}>{value}</span>
            ) : (
              <span aria-hidden="true" className="h-[10px] w-[72px] flex-none rounded-full bg-[var(--track)]" />
            )}
            <RowChevron />
          </button>
        );
      })}
    </>
  );
}

// Günlük AI hakkı: salt okunur. Etiket + değer ve altında yatay cam tüp: içindeki sıvı kalan haktır (süs; değeri metin
// söyler). Hak beşte bire inince sıvı uyarı tonuna döner (Asistan'daki göstergeyle aynı eşik), bitince tüp boş kalır.
// Hak okunamazsa (ör. sunucu tarafı henüz hazır değil) hiç gösterilmez.
function UsageRow() {
  const usage = useAiUsage();
  const ready = useEntryReady();
  if (!usage) return null;
  const percent = Math.min(100, Math.max(0, Math.round((usage.remaining / usage.limit) * 100)));
  const low = usage.remaining <= Math.max(1, Math.floor(usage.limit / 5));
  return (
    <div className={cn(styles.item, styles.usage)}>
      <div className={styles.usageHead}>
        <span className={styles.rowLabel}>Günlük AI hakkı</span>
        <span className={styles.rowValue} data-tone={usage.remaining > 0 ? undefined : "out"}>
          {aiUsageValue(usage)}
        </span>
      </div>
      <LiquidTube
        orientation="horizontal"
        value={ready ? percent : 0}
        tone={low ? "warn" : "pri"}
        shine
        className={styles.usageTube}
      />
    </div>
  );
}

/** "AI ve Bellek" grubu: günlük AI hakkı, bellek anahtarı ve Lumi'nin belleği satırı (altında ne zaman yazıldığı). */
export function AiMemoryGroup({ memory, onOpenMemory }: Pick<AiSettingsProps, "memory" | "onOpenMemory">) {
  return (
    <SettingsSection
      id="settings-ai-memory"
      title="AI ve Bellek"
      delay={60}
      footer="Lumi belleğe bir şey eklediğinde sohbette “Bellek güncellendi” kartı çıkar; oradan geri alabilir, buradan düzeltebilirsin."
    >
      <UsageRow />
      <MemorySwitch memory={memory} />
      <MemoryOverview memory={memory} onOpenMemory={onOpenMemory} />
    </SettingsSection>
  );
}

export function AiSettings({
  memory,
  preferences,
  calendar,
  calendarFeed,
  weather,
  personalApi,
  onOpenMemory,
  onOpenPreference,
}: AiSettingsProps) {
  return (
    <div className="mt-d-22 flex min-w-0 flex-col gap-d-20">
      <AiMemoryGroup memory={memory} onOpenMemory={onOpenMemory} />

      <ConnectionsSection calendar={calendar} calendarFeed={calendarFeed} weather={weather} personalApi={personalApi} delay={80} />

      <SettingsSection id="settings-ai-preferences" title="AI tercihleri" delay={100}>
        <PreferenceRows preferences={preferences} onOpenPreference={onOpenPreference} />
      </SettingsSection>
    </div>
  );
}
