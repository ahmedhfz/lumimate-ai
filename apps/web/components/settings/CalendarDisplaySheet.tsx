"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, ErrorNotice, Sheet, useToast } from "@/components/ui/glass";
import { notifyCalendarChanged } from "@/lib/features/calendar/use-calendar-events";
import { cn } from "@/lib/utils";
import {
  initialSelection,
  MAX_SHOWN_CALENDARS,
  parseCalendarDisplayList,
  sameSelection,
  selectionNote,
  selectionToSave,
  type DisplayCalendarOption,
} from "./calendar-display-model";

// Ayarlar → AI → Bağlantılar → "Plan ve Bugün": Google Takvim etkinliklerinin gösterileceği takvimlerin seçimi.
// Panel açılınca takvim listesi Google'dan okunur (POST .../calendars); "Kaydet" seçimi yazar (PUT), Plan ve Bugün'ün
// etkinlik katmanına haber verir (önbellek bırakılır, yeniden okunur) ve paneli kapatır. Kutular CloseDaySheet'teki
// kare, nötr seçim kutularıdır.

const ENDPOINT = "/api/integrations/google-calendar/calendars";

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "inactive" }
  | { status: "ready"; calendars: DisplayCalendarOption[]; initial: Set<string> };

function DisplaySheetBody({ onClose }: { onClose: () => void }) {
  const { showToast } = useToast();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setState({ status: "loading" });
    try {
      const response = await fetch(ENDPOINT, { method: "POST", cache: "no-store" });
      const parsed = response.ok ? parseCalendarDisplayList(await response.json().catch(() => null)) : null;
      if (requestId !== requestRef.current) return;
      if (!parsed) throw new Error("calendar list");
      if (parsed.status !== "active") {
        setState({ status: "inactive" });
        return;
      }
      const initial = initialSelection(parsed.calendars);
      setChosen(new Set(initial));
      setState({ status: "ready", calendars: parsed.calendars, initial });
    } catch {
      if (requestId !== requestRef.current) return;
      setState({ status: "error" });
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  const toggle = (id: string) =>
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_SHOWN_CALENDARS) next.add(id);
      return next;
    });

  const save = async () => {
    if (state.status !== "ready" || saving) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(ENDPOINT, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ calendarIds: selectionToSave(state.calendars, chosen) }),
        cache: "no-store",
      });
      if (!response.ok) throw new Error("save");
    } catch {
      setSaving(false);
      setError("Seçim kaydedilemedi. Tekrar dene.");
      return;
    }
    setSaving(false);
    notifyCalendarChanged();
    onClose();
    showToast({ text: "Takvim seçimi kaydedildi", kind: "done" });
  };

  if (state.status === "loading") {
    return (
      <div role="status" className="flex flex-col gap-[8px]">
        <span className="sr-only">Takvimler yükleniyor…</span>
        {[0, 1, 2].map((index) => (
          <span key={index} aria-hidden="true" className="block h-[44px] rounded-[12px] bg-[var(--track)] motion-safe:animate-pulse" />
        ))}
      </div>
    );
  }
  if (state.status === "error") {
    return <ErrorNotice compact surface="none" title="Takvimler okunamadı." onRetry={() => void load()} />;
  }
  if (state.status === "inactive") {
    return <p className="lm-cap px-[4px]">Google Takvim bağlantısı etkin değil; önce bağlantıyı yenile.</p>;
  }

  const unchanged = sameSelection(chosen, state.initial);
  const full = chosen.size >= MAX_SHOWN_CALENDARS;
  return (
    <>
      {error ? (
        <p role="alert" className="lm-err mb-[10px]">
          {error}
        </p>
      ) : null}
      <ul className="m-0 list-none p-0">
        {state.calendars.map((calendar, index) => {
          const checked = chosen.has(calendar.id);
          const disabled = !checked && full;
          return (
            <li key={calendar.id} className={cn(index > 0 && "border-t border-[var(--line)]")}>
              <label
                className={cn(
                  "lm-hv -mx-[6px] flex min-h-[52px] cursor-pointer items-center gap-[12px] rounded-[12px] px-[6px] py-[8px] text-lm-ink",
                  disabled && "cursor-not-allowed opacity-50",
                )}
              >
                <input
                  type="checkbox"
                  className="peer sr-only"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggle(calendar.id)}
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-[24px] w-[24px] flex-none items-center justify-center rounded-[7px] border-[1.5px] transition-colors duration-200",
                    "peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--pri)]",
                    checked
                      ? "border-transparent bg-[var(--ink)] text-[var(--bg1)]"
                      : "border-[var(--ink3)] bg-transparent text-transparent",
                  )}
                >
                  <SolarIcon name="check" size={14} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-[1px]">
                  {/* Ad kesilmez: benzer başlayan uzun adlar ayırt edilsin (dokunmatikte tam adı görmenin başka yolu yok). */}
                  <span className="text-lm-body font-medium [overflow-wrap:anywhere]">{calendar.name}</span>
                  {calendar.primary ? <span className="lm-mut text-lm-footnote font-medium">Birincil takvim</span> : null}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <p className="lm-cap mt-[10px] px-[4px]" aria-live="polite">
        {selectionNote(chosen.size)}
      </p>
      <Button fullWidth className="mt-[14px]" loading={saving} disabled={unchanged} onClick={() => void save()}>
        Kaydet
      </Button>
    </>
  );
}

export function CalendarDisplaySheet({
  open,
  onClose,
  returnFocusFallbackRef,
}: {
  open: boolean;
  onClose: () => void;
  returnFocusFallbackRef?: RefObject<HTMLElement | null>;
}) {
  // Her açılış taze başlar: liste yeniden okunur, kaydedilmemiş seçim kalmaz.
  const session = useOpenSession(open);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Plan ve Bugün'deki takvimler"
      description="Seçtiğin takvimlerin etkinlikleri görevlerinin yanında salt okunur görünür; görev sayına girmez."
      returnFocusFallbackRef={returnFocusFallbackRef}
    >
      <DisplaySheetBody key={session} onClose={onClose} />
    </Sheet>
  );
}
