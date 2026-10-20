"use client";

import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { Loader2, Send } from "lucide-react";
import type { MutationResult } from "@lumimate/shared";
import { MAX_MEAL_TEXT_LENGTH } from "@/lib/ai/nutrition/limits";
import type { ConfirmedMealItem } from "@/lib/features/nutrition/services/client";
import { requestMealParse } from "@/lib/features/nutrition/services/parse";
import { cn } from "@/lib/utils";
import { MealConfirmDialog, type MealConfirmRequest } from "@/components/nutrition/MealConfirmDialog";
import { nutritionInputClassName, nutritionTouchTargetClassName } from "@/components/nutrition/form-styles";

type MealLogComposerProps = {
  onConfirm: (items: ConfirmedMealItem[], rawText: string) => Promise<MutationResult<{ libraryFailures: number }>>;
  className?: string;
};

/**
 * "Ne yedin?" girişi: metni (veya klavye diktesini) AI'a ayrıştırtır ve onay kartını açar.
 * AI kayıt yapmaz; kayıt onay kartındaki "Ekle" ile yapılır.
 */
export function MealLogComposer({ onConfirm, className }: MealLogComposerProps) {
  const inputId = useId();
  const statusId = useId();
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [confirmRequest, setConfirmRequest] = useState<MealConfirmRequest | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (!status) return;
    const timeout = window.setTimeout(() => setStatus(""), 4000);
    return () => window.clearTimeout(timeout);
  }, [status]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanText = text.trim();
    if (!cleanText || parsing) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setParsing(true);
    setError("");
    setStatus("");

    try {
      const result = await requestMealParse(cleanText, controller.signal);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setConfirmRequest({ rawText: cleanText, result: result.data });
    } catch {
      // İstek bileşen kapanırken iptal edildi.
    } finally {
      if (abortRef.current === controller) setParsing(false);
    }
  };

  // Dialog kapanınca odak giriş alanına döner.
  const closeDialog = () => {
    setConfirmRequest(null);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleSaved = (message: string) => {
    closeDialog();
    setText("");
    setStatus(message);
  };

  return (
    <div className={className}>
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <label htmlFor={inputId} className="sr-only">Ne yedin?</label>
        <input
          ref={inputRef}
          id={inputId}
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={MAX_MEAL_TEXT_LENGTH}
          enterKeyHint="send"
          autoComplete="off"
          // "Ne yedin?" label'dadır; kısa örnek 320px'te de kelime ortasından kesilmez.
          placeholder="Örn. 2 lahmacun, 1 ayran"
          aria-describedby={statusId}
          // disabled yerine readOnly: ayrıştırma sırasında odak alanda kalır.
          readOnly={parsing}
          aria-busy={parsing}
          className={cn(nutritionInputClassName, "h-12 rounded-[16px] text-[15px]", nutritionTouchTargetClassName)}
        />
        <button
          type="submit"
          disabled={parsing || !text.trim()}
          aria-label={parsing ? "Ayrıştırılıyor" : "Gönder"}
          className={cn(
            "grid h-12 w-12 shrink-0 place-items-center rounded-[16px] bg-primary-soft text-white shadow-button transition disabled:opacity-50 [@media(pointer:coarse)]:min-w-12",
            nutritionTouchTargetClassName,
          )}
        >
          {parsing ? <Loader2 size={20} className="animate-spin" /> : <Send size={20} />}
        </button>
      </form>
      <div id={statusId} aria-live="polite">
        {/* Buton spinner'ı ve aria-busy durumu zaten gösterir; metin yalnız duyurulur, kart büyüyüp akışı kaydırmaz. */}
        {parsing ? <p className="sr-only">Öğün ayrıştırılıyor…</p> : null}
        {error ? <p className="mt-2 text-sm font-semibold text-rose">{error}</p> : null}
        {status ? <p className="mt-2 text-sm font-semibold text-success">{status}</p> : null}
      </div>

      <MealConfirmDialog
        request={confirmRequest}
        onClose={closeDialog}
        onConfirm={onConfirm}
        onSaved={handleSaved}
      />
    </div>
  );
}
