"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { Button, TextField } from "@/components/ui/glass";
import type { LabelParseResult } from "@/lib/ai/nutrition/label-parser";
import { MAX_MEAL_TEXT_LENGTH } from "@/lib/ai/nutrition/limits";
import { formatNumber } from "@/lib/features/nutrition/labels";
import { parseDraftNumber } from "@/lib/features/nutrition/meal-draft";
import { clampLabelAmount, formatMacroLine, labelToDraftSource, type LabelAmountPlan } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import { HoldStepButton } from "./HoldStepButton";
import type { PreparedLabelImage } from "./label-image";
import { STEP_ACTIONS_CLASS } from "./meal-visuals";
import { useSpeechCapture } from "./use-voice-input";
import styles from "./nutrition.module.css";

// Öğün ekleme panelinin giriş adımları: Yaz, Sesle söyle, Etiket fotoğrafı (+ miktar), ayrıştırılıyor.

export function StepError({ children }: { children: string }) {
  return (
    <p className="lm-err" role="alert">
      {children}
    </p>
  );
}

type TypeStepProps = { text: string; error: string; onChange: (text: string) => void; onSubmit: () => void };

// Yaz (P2 "Yazarak ekle"): serbest metin, Lumi porsiyonları ve kaloriyi çıkarır. Enter gönderir, Shift+Enter satır.
export function TypeStep({ text, error, onChange, onSubmit }: TypeStepProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();

  useEffect(() => {
    const area = inputRef.current;
    if (!area) return;
    area.focus({ preventScroll: true });
    area.setSelectionRange(area.value.length, area.value.length);
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (text.trim()) onSubmit();
  };

  return (
    <div>
      <label className={cn("glass-tint", styles.noteBox)}>
        <span className="sr-only">Ne yedin?</span>
        <textarea
          ref={inputRef}
          rows={3}
          value={text}
          maxLength={MAX_MEAL_TEXT_LENGTH}
          enterKeyHint="send"
          autoComplete="off"
          placeholder="Örn. öğlen 1 kase mercimek çorbası, 2 dilim ekmek"
          aria-describedby={hintId}
          aria-invalid={error ? true : undefined}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
        />
      </label>
      <p id={hintId} className="lm-sub mx-1 mt-[10px]">
        Serbest yaz; Lumi porsiyonları ve kaloriyi çıkarır.
      </p>
      {error ? <StepError>{error}</StepError> : null}
      <Button fullWidth className="mt-[14px]" onClick={onSubmit} disabled={!text.trim()}>
        Lumi ayrıştırsın
      </Button>
    </div>
  );
}

type VoiceStepProps = {
  onTitle: (title: string) => void;
  onParse: (text: string) => void;
  onEditText: (text: string) => void;
};

// Sesle söyle (P2 "Dinliyorum…/Anladım"): adıma girince dinlemeye başlar; metin canlı yazılır, sessizlikte biter.
export function VoiceStep({ onTitle, onParse, onEditText }: VoiceStepProps) {
  const speech = useSpeechCapture();
  const { start, finish } = speech;
  const listening = speech.status === "listening";
  const done = speech.status === "done";

  useEffect(() => {
    start();
  }, [start]);

  useEffect(() => {
    onTitle(done ? "Anladım" : listening ? "Dinliyorum…" : speech.status === "error" ? "Sesle söyle" : "Dinliyorum…");
  }, [done, listening, onTitle, speech.status]);

  return (
    <div className="flex flex-col items-center gap-[14px]">
      <span className={styles.micWrap}>
        {listening ? (
          <>
            <span aria-hidden="true" className={styles.micRipple} />
            <span aria-hidden="true" className={styles.micRipple} />
          </>
        ) : null}
        <span aria-hidden="true" className={styles.micCore}>
          <SolarIcon name="microphone" variant="bold" size={30} />
        </span>
      </span>
      <span aria-hidden="true" className={cn(styles.voiceBars, !listening && styles.voiceIdle)} style={{ opacity: listening ? 1 : 0.25 }}>
        {Array.from({ length: 7 }, (_, index) => (
          <span key={index} />
        ))}
      </span>
      <p role="status" className="min-h-11 text-center text-[16px] font-[550] leading-[22px]">
        {speech.transcript || (listening ? "Konuşmaya başla…" : "")}
      </p>
      {speech.status === "error" ? <StepError>{speech.error}</StepError> : null}
      {done ? (
        <>
          <Button fullWidth onClick={() => onParse(speech.transcript)}>
            Lumi ayrıştırsın
          </Button>
          <Button variant="ghost" onClick={() => onEditText(speech.transcript)}>
            Metni düzenle
          </Button>
        </>
      ) : speech.status === "error" ? (
        <div className={cn(STEP_ACTIONS_CLASS, "w-full")}>
          <Button variant="tint" className="h-[52px] flex-1 rounded-[18px] font-[650]" onClick={() => onEditText(speech.transcript)}>
            Yazarak ekle
          </Button>
          <Button className="flex-1" onClick={start}>
            Tekrar dinle
          </Button>
        </div>
      ) : (
        <Button fullWidth onClick={finish} disabled={!listening || !speech.transcript}>
          {speech.transcript ? "Bitirdim" : "Dinleniyor…"}
        </Button>
      )}
    </div>
  );
}

type PhotoStepProps = {
  image: PreparedLabelImage | null;
  preparing: boolean;
  error: string;
  onFile: (file: File) => void;
  onRead: () => void;
};

// Etiket fotoğrafı: paketli ürünün besin değerleri tablosu. Kamera ya da galeri (tarayıcının dosya seçicisi);
// görsel tarayıcıda küçültülüp yalnız ayrıştırma isteğinde gönderilir.
export function PhotoStep({ image, preparing, error, onFile, onRead }: PhotoStepProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onFile(file);
  };

  return (
    <div>
      <div className={styles.frame}>
        {image ? (
          <img src={image.previewUrl} alt="Seçilen etiket fotoğrafı" className="h-full w-full object-cover" />
        ) : (
          <>
            <span aria-hidden="true" className={styles.frameCorner} />
            <span aria-hidden="true" className={styles.frameCorner} />
            <span aria-hidden="true" className={styles.frameCorner} />
            <span aria-hidden="true" className={styles.frameCorner} />
            <span aria-hidden="true" className={styles.labelSketch}>
              {Array.from({ length: 7 }, (_, index) => (
                <span key={index} />
              ))}
            </span>
          </>
        )}
      </div>
      <p className="lm-sub mx-1 mt-3 text-center">
        {image ? "Besin değerleri tablosu net görünüyorsa Lumi okusun." : "Ürünün besin değerleri tablosunu çek ya da galeriden seç."}
      </p>
      {error ? <StepError>{error}</StepError> : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={handleChange}
      />
      {image ? (
        <div className={cn(STEP_ACTIONS_CLASS, "mt-4")}>
          <Button
            variant="tint"
            className="h-[52px] flex-1 rounded-[18px] font-[650]"
            onClick={() => inputRef.current?.click()}
            disabled={preparing}
          >
            Başka fotoğraf
          </Button>
          <Button className="flex-[1.3]" onClick={onRead} disabled={preparing}>
            Lumi okusun
          </Button>
        </div>
      ) : (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            className={styles.shutter}
            aria-label="Fotoğraf çek ya da seç"
            aria-busy={preparing || undefined}
            disabled={preparing}
            onClick={() => inputRef.current?.click()}
          >
            {preparing ? <span aria-hidden="true" className="lm-spin" /> : <SolarIcon name="camera" variant="bold" size={28} />}
          </button>
        </div>
      )}
    </div>
  );
}

type LabelAmountStepProps = {
  label: LabelParseResult;
  plan: LabelAmountPlan;
  amountText: string;
  onAmountText: (text: string) => void;
  onContinue: () => void;
};

const unitLabel = { g: "g", ml: "ml", porsiyon: "porsiyon" } as const;

// Etiketten sonra "Ne kadar yedin?": 100 g/ml ya da porsiyon değerlerinden yenen miktar; kalori canlı hesaplanır.
export function LabelAmountStep({ label, plan, amountText, onAmountText, onContinue }: LabelAmountStepProps) {
  const parsed = parseDraftNumber(amountText);
  const valid = parsed !== null && !Number.isNaN(parsed) && parsed >= plan.min && parsed <= plan.max;
  const amount = valid ? (parsed as number) : plan.defaultAmount;
  const preview = labelToDraftSource(label, plan, amount, "snack");
  const per = plan.mode === "grams" ? label.per_100 : label.per_serving;
  const perLabel = plan.mode === "grams" ? `100 ${plan.unit}` : "1 porsiyon";
  const unit = unitLabel[plan.unit];

  const step = (direction: 1 | -1) => {
    const base = valid ? (parsed as number) : plan.defaultAmount;
    const next = clampLabelAmount(plan, Math.round((base + direction * plan.step) / plan.step) * plan.step);
    onAmountText(String(next).replace(".", ","));
  };

  return (
    <div>
      <div className="glass-tint rounded-[22px] p-[14px]">
        <p className="text-[16px] font-[650] leading-[22px] [overflow-wrap:anywhere]">{preview.name}</p>
        <p className="lm-sub">{`${perLabel}: ${per.kcal === null ? "—" : formatNumber(per.kcal)} kcal`}</p>
        {/* Etiket satırı 24 px: ± butonları alanla aynı hizada, hata metni alanın altına uzar. */}
        <div className="mt-3 flex items-start gap-2 [&>button]:mt-[26px]">
          <HoldStepButton variant="tint" label={`${plan.step} ${unit} azalt`} onStep={() => step(-1)} disabled={amount <= plan.min}>
            <SolarIcon name="minus" size={20} />
          </HoldStepButton>
          <TextField
            label={`Yenen miktar (${unit})`}
            showLabel
            inputMode="decimal"
            value={amountText}
            onChange={(event) => onAmountText(event.target.value)}
            error={valid ? null : `Miktar ${formatNumber(plan.min)} ile ${formatNumber(plan.max)} ${unit} arasında olmalı.`}
            trailing={<span className="pr-2 text-[14px] font-semibold text-lm-ink2">{unit}</span>}
            className="min-w-0 flex-1"
            fieldClassName="h-12 rounded-[14px] pl-3"
          />
          <HoldStepButton variant="tint" label={`${plan.step} ${unit} artır`} onStep={() => step(1)} disabled={amount >= plan.max}>
            <SolarIcon name="add" size={20} />
          </HoldStepButton>
        </div>
        {plan.mode === "grams" && label.serving_grams ? (
          <button
            type="button"
            className={cn("lm-chip glass-tint lm-hv mt-3 text-[13px]", styles.servingChip)}
            onClick={() => onAmountText(String(label.serving_grams).replace(".", ","))}
          >
            {`1 porsiyon (${formatNumber(label.serving_grams)} ${unit})`}
          </button>
        ) : null}
        <p className="mt-3 text-[15px] font-[650]" aria-live="polite">
          {`${formatNumber(preview.kcal)} kcal`}
          <span className="lm-mut text-[13px] font-medium">{` · ${formatMacroLine(preview.protein_g, preview.carbs_g, preview.fat_g)}`}</span>
        </p>
      </div>
      {label.notes ? <LumiNote text={label.notes} /> : null}
      <Button fullWidth className="mt-4" onClick={onContinue} disabled={!valid}>
        Devam
      </Button>
    </div>
  );
}

export function LumiNote({ text }: { text: string }) {
  return (
    <p className="glass-tint mt-3 flex gap-2 rounded-[16px] p-3 text-[14px] leading-5">
      <SolarIcon name="info-circle" size={18} className="mt-px text-lm-pri-text" />
      <span>
        <span className="font-[650]">Lumi notu: </span>
        {text}
      </span>
    </p>
  );
}

// Ayrıştırılıyor (P2 isParsing): iki parıltı satırı.
export function ParsingStep({ label }: { label: string }) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 6000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-[10px] pt-[2px]">
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className={cn(styles.shimmer, "h-14")} />
      <span aria-hidden="true" className={cn(styles.shimmer, "h-14")} style={{ animationDelay: "120ms" }} />
      {slow ? <p className="lm-sub mx-1">Biraz uzun sürüyor, birkaç saniye daha…</p> : null}
    </div>
  );
}
