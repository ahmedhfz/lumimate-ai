"use client";

import { SolarIcon } from "@/components/icons/solar";
import { Button, ErrorNotice, useRetry } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { preferenceDefs, preferenceOptionLabel, type PreferenceKey } from "./settings-data";
import { RowChevron, SettingsOrb, SettingsSection } from "./settings-ui";
import type { useMemories, usePreferences } from "./use-settings-data";
import styles from "./settings.module.css";

// Ayarlar → AI: "Lumi'yi kişiselleştir" girişi, AI ve Bellek (kayıtlı bilgiler), AI tercihleri (6 satır → seçenek paneli).
// "Belleği kullan" anahtarı backend'de olmadığı için yok (SPEC §8); bunun yerine Lumi'nin ne zaman kaydettiği yazılır.

const visibleChipCount = 6;

type AiSettingsProps = {
  memories: ReturnType<typeof useMemories>;
  preferences: ReturnType<typeof usePreferences>;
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
      className="py-[8px] md:px-[10px]"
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
        data-size="lg"
        aria-haspopup="dialog"
        aria-label={ready ? `Kayıtlı bilgiler: ${items.length} kayıt. Yönet` : "Kayıtlı bilgiler. Yönet"}
        onClick={() => onOpenMemory()}
      >
        <span className={styles.rowLabel}>Kayıtlı bilgiler</span>
        <span className="lm-mut text-[14px] font-[500]" aria-hidden="true">
          {ready ? items.length : "–"}
        </span>
        <RowChevron />
      </button>

      {status === "error" || (retrying && status === "loading") ? (
        <InlineError message={loadError || "Kayıtlı bilgiler yüklenemedi."} retrying={retrying} onRetry={retry} />
      ) : null}

      {status === "loading" && !retrying ? (
        <p className="lm-mut m-0 hidden pb-[14px] pt-[2px] text-[13px] font-[500] md:block md:px-[10px]" aria-live="polite">
          Kayıtlı bilgiler yükleniyor…
        </p>
      ) : null}

      {/* Boş durum (≥768; kart tercihler kartıyla aynı boyda uzar): kısa açıklama + panele giden ekleme butonu. */}
      {ready && items.length === 0 ? (
        <div className="hidden flex-col items-start gap-[10px] pb-[14px] pt-[2px] md:flex md:px-[10px]">
          <p className="lm-mut m-0 text-[13px] font-[500] leading-[18px]">Henüz kayıtlı bilgi yok.</p>
          <Button variant="tint" aria-haspopup="dialog" onClick={() => onOpenMemory(true)}>
            <SolarIcon name="add" size={18} />
            Bilgi ekle
          </Button>
        </div>
      ) : null}

      {ready && items.length > 0 ? (
        <ul aria-label="Kayıtlı bilgilerden örnekler" className="m-0 hidden list-none flex-wrap gap-[8px] p-0 pb-[14px] pt-[2px] md:flex md:px-[10px]">
          {items.slice(0, visibleChipCount).map((memory) => (
            <li key={memory.id} className="min-w-0 max-w-full">
              <span className={cn("glass-tint", styles.memChip)}>{memory.content}</span>
            </li>
          ))}
          {hidden > 0 ? (
            <li className="lm-mut flex items-center px-[4px] text-[13px] font-[600]">+{hidden} daha</li>
          ) : null}
        </ul>
      ) : null}

      <p className="m-0 mb-[14px] mt-auto text-[13px] font-[500] leading-[18px] text-[var(--ink2)] md:mx-[10px]">
        Lumi sohbette yalnız sen “Bunu hatırla” dediğinde yeni bilgi kaydeder; buradan da ekleyip silebilirsin.
      </p>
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

export function AiSettings({ memories, preferences, onOpenMemory, onOpenPreference }: AiSettingsProps) {
  return (
    <>
      <section
        aria-labelledby="settings-lumi-title"
        className="glass-card lm-rise mt-d-22 flex items-center gap-[14px] rounded-[26px] px-d-18 py-d-16 md:mt-d-20 md:gap-[16px] md:rounded-[30px] md:px-d-22 md:py-d-18"
        style={{ animationDelay: "60ms" }}
      >
        <SettingsOrb size={48} />
        <div className="min-w-0 flex-1">
          <h2 id="settings-lumi-title" className="m-0 text-[17px] font-[650] leading-[22px] tracking-[-0.01em]">
            Lumi&apos;yi kişiselleştir
          </h2>
          <p className="lm-sub mt-[2px] md:mt-[3px] md:leading-[20px]">
            Nasıl konuşacağını, ne kadar proaktif olacağını ve neyi hatırlayacağını buradan değiştir.
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 md:mt-d-20 md:grid-cols-2 md:gap-x-d-20">
        <SettingsSection
          id="settings-ai-memory"
          title="AI ve Bellek"
          delay={100}
          className="mt-d-22 md:mt-0"
          cardClassName="flex flex-1 flex-col px-d-16 py-d-4 md:px-d-8"
        >
          <MemoryOverview memories={memories} onOpenMemory={onOpenMemory} />
        </SettingsSection>

        <SettingsSection
          id="settings-ai-preferences"
          title="AI tercihleri"
          delay={120}
          className="mt-d-22 md:mt-0"
          cardClassName="flex-1 px-d-16 py-d-4 md:px-d-8"
        >
          <PreferenceRows preferences={preferences} onOpenPreference={onOpenPreference} />
        </SettingsSection>
      </div>
    </>
  );
}
