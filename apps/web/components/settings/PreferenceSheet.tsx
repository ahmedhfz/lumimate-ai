"use client";

import { useState } from "react";
import type { AiTone } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, Sheet, useToast } from "@/components/ui/glass";
import { AI_TONE_SAMPLES, CHOICES } from "@/lib/onboarding/intro-copy";
import { preferenceDef, preferenceOptionLabel, type PreferenceKey } from "./settings-data";
import { SettingsOrb } from "./settings-ui";
import type { usePreferences } from "./use-settings-data";
import styles from "./settings.module.css";

// AI tercihi paneli: tek soru, seçenekler (ton ve planlamada açıklamalı), tonda örnek cevap. Kaydet → PATCH /api/user-preferences.
// Soru, seçenek, açıklama ve örnek cevap metinleri sayfa tanıtımlarıyla ortak (lib/onboarding/intro-copy.ts).
// <1024 P2 (soru başlıkta, tek "Kaydet"), ≥1024 P3 (başlık etiket, soru altta, iki kolon seçenek, Vazgeç + Kaydet).

type PreferencesApi = ReturnType<typeof usePreferences>;

function PreferenceSheetBody({ prefKey, data, onClose }: { prefKey: PreferenceKey; data: PreferencesApi; onClose: () => void }) {
  const { showToast } = useToast();
  const def = preferenceDef(prefKey);
  const choice = CHOICES[prefKey];
  const current = data.preferences[prefKey];
  const [draft, setDraft] = useState<string>(current);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSave = async () => {
    if (saving) return;
    if (draft === current) {
      onClose();
      return;
    }
    setSaving(true);
    setError("");
    const result = await data.save({ ...data.preferences, [prefKey]: draft });
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onClose();
    showToast({ text: "AI tercihleri kaydedildi.", kind: "done" });
  };

  const tone = prefKey === "aiTone" ? (draft as AiTone) : null;

  return (
    <>
      <p className="lm-sub -mt-[8px] hidden text-[15px] lg:block">{choice.question}</p>
      <div
        role="group"
        aria-label={def.label}
        className="flex flex-col gap-[8px] lg:mt-[16px] lg:grid lg:grid-cols-2 lg:gap-[10px]"
      >
        {choice.options.map((option) => {
          const selected = option.value === draft;
          return (
            <button
              key={option.value}
              type="button"
              className={styles.opt}
              aria-pressed={selected}
              onClick={() => setDraft(option.value)}
            >
              <span className="min-w-0 flex-1">
                <span className={styles.optLabel}>{option.label}</span>
                {option.description ? <span className={styles.optDesc}>{option.description}</span> : null}
              </span>
              <span aria-hidden="true" className={styles.tick}>
                <SolarIcon name="check" variant="bold" size={15} />
              </span>
            </button>
          );
        })}
      </div>

      {tone ? (
        <div
          key={tone}
          className="glass-tint lm-rise mt-[12px] flex items-start gap-[12px] rounded-[18px_18px_18px_6px] px-[14px] py-[12px] lg:rounded-[18px]"
        >
          <SettingsOrb size={30} highlight={false} className="mt-[2px] hidden lg:block" />
          <span className="flex min-w-0 flex-1 flex-col gap-[4px] lg:gap-[3px]">
            <span className="lm-cap text-[11px]">
              Örnek cevap<span className="hidden lg:inline"> · {preferenceOptionLabel("aiTone", tone)}</span>
            </span>
            <span className="text-[14px] font-[500] leading-[20px] lg:text-[15px] lg:leading-[22px]">{AI_TONE_SAMPLES[tone]}</span>
          </span>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="lm-err">
          {error}
        </p>
      ) : null}

      <div className="mt-[16px] flex gap-[10px] lg:mt-[20px]">
        <Button
          variant="tint"
          size="lg"
          className="hidden flex-[1_1_auto] rounded-[18px] lg:inline-flex"
          onClick={onClose}
        >
          Vazgeç
        </Button>
        <Button className="w-full flex-[2_1_auto] lg:w-auto" loading={saving} onClick={() => void handleSave()}>
          Kaydet
        </Button>
      </div>
    </>
  );
}

export function PreferenceSheet({
  open,
  prefKey,
  data,
  onClose,
}: {
  open: boolean;
  prefKey: PreferenceKey;
  data: PreferencesApi;
  onClose: () => void;
}) {
  const def = preferenceDef(prefKey);
  // Her açılış kayıtlı değerle başlar: kapanış animasyonu (≈600 ms) sürerken yeniden açılsa da vazgeçilen seçim kalmaz.
  // Kapanışta anahtar değişmez; panel son içeriğiyle kapanır.
  const session = useOpenSession(open);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={
        <>
          <span className="lm-cap mb-[6px] block lg:hidden">{def.label}</span>
          <span className="lg:hidden">{CHOICES[prefKey].question}</span>
          <span className="hidden lg:inline">{def.label}</span>
        </>
      }
    >
      <PreferenceSheetBody key={`${session}:${prefKey}`} prefKey={prefKey} data={data} onClose={onClose} />
    </Sheet>
  );
}
