"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, ErrorNotice, Sheet, useToast } from "@/components/ui/glass";
import { notifyCalendarChanged } from "@/lib/features/calendar/use-calendar-events";
import { cn } from "@/lib/utils";
import {
  accountGroupNote,
  displaySaveFailure,
  initialChoices,
  isSelectionFull,
  mergeChoices,
  parseCalendarDisplayList,
  sameChoices,
  selectionNote,
  selectionsToSave,
  toggleChoice,
  totalChosen,
  type DisplayAccount,
  type DisplayChoices,
} from "./calendar-display-model";
import { EmailText } from "./EmailText";

// Ayarlar → AI → Bağlantılar → "Plan ve Bugün": Google Takvim etkinliklerinin gösterileceği takvimlerin seçimi. Bütün
// Google hesaplarının takvimleri hesap başlıklarıyla gruplanır (tek hesapta başlık yalnız ekran okuyucuya). Seçim bütün
// hesaplarda toplam en çok 10: dolunca seçilmemiş kutular soluk ve kapalı. Yeniden bağlanması gereken ya da listesi
// okunamayan hesabın grubu açıklamalıdır ve seçilemez (kayıtlı seçimi korunur ve toplama girer); okunamayan hesap için
// "Tekrar dene" listeyi kaydedilmemiş seçimi koruyarak yeniden okur. Panel açılınca liste Google'dan okunur (POST
// .../calendars); "Kaydet" bütün hesapların seçimini tek istekle yazar (PUT), Plan ve Bugün'ün etkinlik katmanına haber
// verir (önbellek bırakılır, yeniden okunur) ve paneli kapatır. Kutular CloseDaySheet'teki kare, nötr seçim kutularıdır.

const ENDPOINT = "/api/integrations/google-calendar/calendars";

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "disabled" }
  | { status: "ready"; maxTotal: number; accounts: DisplayAccount[]; initial: DisplayChoices };

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

function CalendarCheckbox({
  name,
  primary,
  checked,
  disabled,
  onToggle,
}: {
  name: string;
  primary: boolean;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <label
      className={cn(
        "lm-hv -mx-[6px] flex min-h-[52px] cursor-pointer items-center gap-[12px] rounded-[12px] px-[6px] py-[8px] text-lm-ink",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={onToggle} />
      <span
        aria-hidden="true"
        className={cn(
          "flex h-[24px] w-[24px] flex-none items-center justify-center rounded-[7px] border-[1.5px] transition-colors duration-200",
          "peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--pri)]",
          checked ? "border-transparent bg-[var(--ink)] text-[var(--bg1)]" : "border-[var(--ink3)] bg-transparent text-transparent",
        )}
      >
        <SolarIcon name="check" size={14} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[1px]">
        {/* Ad kesilmez: benzer başlayan uzun adlar ayırt edilsin (dokunmatikte tam adı görmenin başka yolu yok). */}
        <span className="text-lm-body font-medium [overflow-wrap:anywhere]">
          {/* Birincil takvimin adı hesabın e-postasıdır: okunur yerden kırılsın. */}
          <EmailText text={name} />
        </span>
        {primary ? <span className="lm-mut text-lm-footnote font-medium">Birincil takvim</span> : null}
      </span>
    </label>
  );
}

function AccountGroup({
  account,
  showHeading,
  first,
  choices,
  full,
  reloading,
  onToggle,
  onRetry,
}: {
  account: DisplayAccount;
  showHeading: boolean;
  first: boolean;
  choices: DisplayChoices;
  full: boolean;
  reloading: boolean;
  onToggle: (accountId: string, calendarId: string) => void;
  onRetry: () => void;
}) {
  const note = accountGroupNote(account);
  const chosen = choices.get(account.id);
  return (
    // fieldset + legend: ekran okuyucu her kutuyu hangi hesabın takvimi olduğuyla okur.
    <fieldset className={cn("m-0 min-w-0 border-0 p-0", !first && "mt-[18px]")}>
      <legend
        className={cn(
          showHeading ? "mb-[2px] w-full px-[4px] text-lm-footnote font-semibold text-[var(--ink2)] [overflow-wrap:anywhere]" : "sr-only",
        )}
      >
        <EmailText text={account.email} />
      </legend>
      {account.state === "ready" && account.calendars.length > 0 ? (
        <ul className="m-0 list-none p-0">
          {account.calendars.map((calendar, index) => {
            const checked = chosen?.has(calendar.id) ?? false;
            return (
              <li key={calendar.id} className={cn(index > 0 && "border-t border-[var(--line)]")}>
                <CalendarCheckbox
                  name={calendar.name}
                  primary={calendar.primary}
                  checked={checked}
                  disabled={!checked && full}
                  onToggle={() => onToggle(account.id, calendar.id)}
                />
              </li>
            );
          })}
        </ul>
      ) : null}
      {note ? (
        <div className="mt-[4px] flex flex-wrap items-center gap-x-[12px] px-[4px]">
          <p className={cn("lm-cap min-w-0 flex-1 basis-[200px] py-[4px]", account.state !== "ready" && "flex items-start gap-[6px]")}>
            {account.state === "needs_reauth" ? (
              <SolarIcon name="danger-triangle" size={16} className="mt-[1px] flex-none text-[var(--warn-text)]" />
            ) : account.state === "unavailable" ? (
              <SolarIcon name="info-circle" size={16} className="mt-[1px] flex-none" />
            ) : null}
            <span className="min-w-0">{note}</span>
          </p>
          {account.state === "unavailable" ? (
            <Button variant="ghost" className="-ml-[6px]" loading={reloading} onClick={onRetry}>
              Tekrar dene
            </Button>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}

function DisplaySheetBody({ onClose }: { onClose: () => void }) {
  const { showToast } = useToast();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [chosen, setChosen] = useState<DisplayChoices>(new Map());
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [error, setError] = useState("");
  const requestRef = useRef(0);
  const savingRef = useRef(false);
  // Yeniden okumada kaydedilmemiş seçimi korumak için güncel durum (kapanış değeri eski kalmasın).
  const stateRef = useRef(state);
  const chosenRef = useRef(chosen);

  useEffect(() => {
    stateRef.current = state;
    chosenRef.current = chosen;
  });

  /** Listeyi okur. `keepChoices`: ekran iskelete dönmez, kaydedilmemiş seçim korunur; okunamazsa liste olduğu gibi kalır. */
  const load = useCallback(async (keepChoices = false): Promise<boolean> => {
    const requestId = ++requestRef.current;
    if (!keepChoices) setState({ status: "loading" });
    try {
      const response = await fetch(ENDPOINT, { method: "POST", cache: "no-store" });
      const parsed = response.ok ? parseCalendarDisplayList(await readJson(response)) : null;
      if (requestId !== requestRef.current) return false;
      if (!parsed) throw new Error("calendar list");
      if (parsed.status === "disabled") {
        setState({ status: "disabled" });
        return true;
      }
      const previous = stateRef.current;
      const initial = initialChoices(parsed.accounts);
      setChosen(
        keepChoices && previous.status === "ready" ? mergeChoices(previous.accounts, chosenRef.current, parsed.accounts) : initial,
      );
      setState({ status: "ready", maxTotal: parsed.maxTotal, accounts: parsed.accounts, initial });
      return true;
    } catch {
      if (requestId !== requestRef.current) return false;
      if (!keepChoices) setState({ status: "error" });
      return false;
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  const retryAccounts = async () => {
    if (reloading) return;
    setReloading(true);
    setError("");
    const ok = await load(true);
    setReloading(false);
    if (!ok) setError("Takvimler okunamadı. Tekrar dene.");
  };

  const toggle = (accountId: string, calendarId: string) => {
    if (state.status !== "ready") return;
    setChosen((current) => toggleChoice(state.accounts, current, accountId, calendarId, state.maxTotal));
  };

  const save = async () => {
    if (state.status !== "ready" || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selections: selectionsToSave(state.accounts, chosen) }),
        cache: "no-store",
      });
    } catch {
      savingRef.current = false;
      setSaving(false);
      setError("Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.");
      return;
    }
    if (!response.ok) {
      const failure = displaySaveFailure(response.status, await readJson(response), state.maxTotal);
      // Sınır ya da artık olmayan hesap: liste yeniden okunur, seçim korunur; kullanıcı düzeltip yeniden kaydeder.
      if (failure.reload) await load(true);
      savingRef.current = false;
      setSaving(false);
      setError(failure.message);
      return;
    }
    savingRef.current = false;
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
  if (state.status === "disabled") {
    return <p className="lm-cap px-[4px]">Google Takvim şu an kullanılamıyor.</p>;
  }
  if (state.accounts.length === 0) {
    return <p className="lm-cap px-[4px]">Bağlı Google hesabı yok.</p>;
  }

  const { accounts, maxTotal } = state;
  const multiple = accounts.length > 1;
  const editable = accounts.some((account) => account.state === "ready");
  const unchanged = sameChoices(chosen, state.initial);
  const full = isSelectionFull(accounts, chosen, maxTotal);
  return (
    <>
      {error ? (
        <p role="alert" className="lm-err mb-[10px]">
          {error}
        </p>
      ) : null}
      {accounts.map((account, index) => (
        <AccountGroup
          key={account.id}
          account={account}
          showHeading={multiple}
          first={index === 0}
          choices={chosen}
          full={full}
          reloading={reloading}
          onToggle={toggle}
          onRetry={() => void retryAccounts()}
        />
      ))}
      {editable ? (
        <>
          <p className="lm-cap mt-[10px] px-[4px]" aria-live="polite">
            {selectionNote(totalChosen(accounts, chosen), maxTotal, multiple)}
          </p>
          <Button fullWidth className="mt-[14px]" loading={saving} disabled={unchanged} onClick={() => void save()}>
            Kaydet
          </Button>
        </>
      ) : null}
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
