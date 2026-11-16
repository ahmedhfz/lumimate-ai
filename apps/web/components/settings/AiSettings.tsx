"use client";

import { SolarIcon } from "@/components/icons/solar";
import { useEntryReady } from "@/components/progress/use-entry-ready";
import { Button, ErrorNotice, LiquidTube, useRetry } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { ConnectionsSection } from "./ConnectionsSection";
import { preferenceDefs, preferenceOptionLabel, type PreferenceKey } from "./settings-data";
import { RowChevron, SettingsSection } from "./settings-ui";
import { aiUsageValue, useAiUsage } from "./use-ai-usage";
import type { CalendarConnectionApi } from "./use-calendar-connection";
import type { CalendarFeedApi } from "./use-calendar-feed";
import type { PersonalApiKeysApi } from "./use-personal-api-keys";
import type { useMemories, usePreferences } from "./use-settings-data";
import type { WeatherLocationApi } from "./use-weather-location";
import styles from "./settings.module.css";

// Ayarlar → AI: AI ve Bellek (günlük AI hakkı yatay cam tüpte, kayıtlı bilgiler), Bağlantılar (Google Takvim, takvim
// adresi, hava durumu şehri ve ana ekran kısayolları; ConnectionsSection), AI tercihleri (6 satır → seçenek paneli). Her genişlikte tek kolon; satırlar kartın
// kenarına uzanır, ince çizgiyle ayrılır. Prototipteki "Lumi'yi kişiselleştir" giriş kartı yalnız başlık ve açıklama
// taşıdığı için kaldırıldı (sekme ve sayfa başlığı aynı şeyi söyler).
// "Belleği kullan" anahtarı backend'de olmadığı için yok (SPEC §8); bunun yerine Lumi'nin ne zaman kaydettiği tek
// cümleyle grubun altında yazılır (panelde tekrar edilmez).

const visibleChipCount = 6;

type AiSettingsProps = {
  memories: ReturnType<typeof useMemories>;
  preferences: ReturnType<typeof usePreferences>;
  /** Google Takvim bağlantısı ("Bağlantılar" bölümü; özellik kapalıysa takvim satırı gizli). */
  calendar: CalendarConnectionApi;
  /** Takvim adresi: görevlerin gizli iCalendar beslemesi ("Bağlantılar" bölümü). */
  calendarFeed: CalendarFeedApi;
  /** Hava durumu şehri ("Bağlantılar" bölümü). */
  weather: WeatherLocationApi;
  /** Ana ekran kısayollarının kişisel API anahtarları ("Bağlantılar" bölümü). */
  personalApi: PersonalApiKeysApi;
  /** focusAdd: boş durumdaki "Bilgi ekle" (panel ekleme alanına odaklı açılır). */
  onOpenMemory: (focusAdd?: boolean) => void;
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
      className={cn(styles.item, "py-[10px]")}
    />
  );
}

function MemoryOverview({ memories, onOpenMemory }: Pick<AiSettingsProps, "memories" | "onOpenMemory">) {
  const { status, memories: items, loadError, reload } = memories;
  const { retrying, retry } = useRetry(reload);
  const ready = status === "ready";
  const hidden = Math.max(0, items.length - visibleChipCount);

  return (
    <>
      <button
        type="button"
        className={styles.row}
        aria-haspopup="dialog"
        aria-label={ready ? `Kayıtlı bilgiler: ${items.length} kayıt. Yönet` : "Kayıtlı bilgiler. Yönet"}
        onClick={() => onOpenMemory()}
      >
        <span className={styles.rowLabel}>Kayıtlı bilgiler</span>
        {ready ? (
          <span className={styles.rowValue} aria-hidden="true">
            {items.length}
          </span>
        ) : null}
        <RowChevron />
      </button>

      {status === "error" || (retrying && status === "loading") ? (
        <InlineError message={loadError || "Kayıtlı bilgiler yüklenemedi."} retrying={retrying} onRetry={retry} />
      ) : null}

      {status === "loading" && !retrying ? (
        <p className="lm-mut m-0 hidden px-[16px] pb-[14px] pt-[2px] text-lm-footnote font-medium md:block" aria-live="polite">
          Kayıtlı bilgiler yükleniyor…
        </p>
      ) : null}

      {/* Boş durum (≥768): satırdaki 0 sayısı durumu söyler; yalnız panele giden ekleme butonu. */}
      {ready && items.length === 0 ? (
        <div className="hidden flex-col items-start px-[16px] pb-[14px] pt-[2px] md:flex">
          <Button variant="tint" aria-haspopup="dialog" onClick={() => onOpenMemory(true)}>
            <SolarIcon name="add" size={18} />
            Bilgi ekle
          </Button>
        </div>
      ) : null}

      {ready && items.length > 0 ? (
        <ul aria-label="Kayıtlı bilgilerden örnekler" className="m-0 hidden list-none flex-wrap gap-[8px] px-[16px] pb-[14px] pt-[2px] md:flex">
          {items.slice(0, visibleChipCount).map((memory) => (
            <li key={memory.id} className="min-w-0 max-w-full">
              <span className={cn("glass-tint", styles.memChip)}>{memory.content}</span>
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

export function AiSettings({
  memories,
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
      <SettingsSection
        id="settings-ai-memory"
        title="AI ve Bellek"
        delay={60}
        footer="Lumi belleğine yalnız sen “Bunu hatırla” dediğinde yeni bilgi ekler."
      >
        <UsageRow />
        <MemoryOverview memories={memories} onOpenMemory={onOpenMemory} />
      </SettingsSection>

      <ConnectionsSection calendar={calendar} calendarFeed={calendarFeed} weather={weather} personalApi={personalApi} delay={80} />

      <SettingsSection id="settings-ai-preferences" title="AI tercihleri" delay={100}>
        <PreferenceRows preferences={preferences} onOpenPreference={onOpenPreference} />
      </SettingsSection>
    </div>
  );
}
