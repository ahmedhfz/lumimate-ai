"use client";

import { memo, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { cn } from "@/lib/utils";
import styles from "./assistant.module.css";
import { formatThreadTime, threadLabel } from "./chat-format";
import type { ChatThread, ThreadDateGroup } from "./types";
import type { ThreadActionResult } from "./use-assistant-chat";

const TITLE_MAX_LENGTH = 80;

type ThreadListProps = {
  groups: ThreadDateGroup[];
  activeThreadId: string | null;
  /** Tarih grubu açık mı (varsayılan açık). Kenar listesi ve geçmiş paneli aynı durumu paylaşır. */
  expanded: Record<string, boolean>;
  onToggleGroup: (date: string) => void;
  onSelect: (thread: ChatThread) => void;
  disabled: boolean;
  /** Liste henüz okunmadıysa ya da okunamadıysa boş durum metni buna göre değişir. */
  status: "loading" | "error" | "ready";
  /** aside = web "Sohbetler" kartı (P3), sheet = "Sohbet geçmişi" paneli (P2 alttan panel / P3 diyalog). */
  variant: "aside" | "sheet";
  /** Etkin sohbetin satırında yeniden adlandır / sil. */
  onRename: (thread: ChatThread, title: string) => Promise<ThreadActionResult>;
  onDelete: (thread: ChatThread) => Promise<ThreadActionResult>;
  /** Yönetim kapalı (Lumi bu sohbette yanıtlıyor). */
  manageDisabled: boolean;
  /** Arama sonucu boşsa gösterilecek metin (verilmezse "Henüz sohbet yok."). */
  emptyText?: string;
};

type RowMode = "view" | "rename" | "confirmDelete";

/** Etkin satırın yönetimi: yeniden adlandırma alanı, silme onayı ve işlem hatası. */
function ManagedRow({
  thread,
  label,
  mode,
  setMode,
  onRename,
  onDelete,
  aside,
}: {
  thread: ChatThread;
  label: string;
  mode: Exclude<RowMode, "view">;
  setMode: (mode: RowMode) => void;
  onRename: ThreadListProps["onRename"];
  onDelete: ThreadListProps["onDelete"];
  aside: boolean;
}) {
  const [title, setTitle] = useState(label);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const errorId = useId();

  useEffect(() => {
    if (mode === "rename") {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else {
      cancelRef.current?.focus();
    }
  }, [mode]);

  const submitRename = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    const result = await onRename(thread, title);
    setSaving(false);
    if (result.ok) setMode("view");
    else setError(result.error);
  };

  const confirmDelete = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    const result = await onDelete(thread);
    setSaving(false);
    if (!result.ok) setError(result.error);
    // Başarıda satır listeden kalkar.
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      // Panel (Sheet) Esc ile kapanmasın: önce düzenleme kapanır.
      event.stopPropagation();
      setMode("view");
    }
  };

  const rowClass = cn(
    "flex min-h-[46px] w-full min-w-0 items-center gap-[4px] rounded-[14px] border border-[var(--glass-border)] bg-[var(--tint)] shadow-[inset_0_1px_0_var(--glass-hi)]",
    aside ? "pl-[12px] pr-[2px]" : "pl-[14px] pr-[2px]",
  );

  return (
    <div onKeyDown={onKeyDown}>
      {mode === "rename" ? (
        <form onSubmit={(event) => void submitRename(event)} className={rowClass} aria-label={`“${label}” sohbetini yeniden adlandır`}>
          <label className="sr-only" htmlFor={`${errorId}-input`}>
            Sohbet adı
          </label>
          <input
            ref={inputRef}
            id={`${errorId}-input`}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={TITLE_MAX_LENGTH}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            disabled={saving}
            autoComplete="off"
            enterKeyHint="done"
            className="lm-in h-[44px] min-w-0 flex-1 bg-transparent text-lm-body font-medium focus-visible:outline-none"
          />
          <button
            type="button"
            ref={cancelRef}
            aria-label="Vazgeç"
            onClick={() => setMode("view")}
            className="lm-ib lm-hv border-0 bg-transparent text-[var(--ink2)]"
          >
            <SolarIcon name="close" size={18} />
          </button>
          <button type="submit" aria-label="Adı kaydet" disabled={saving || !title.trim()} className="lm-ib lm-hv border-0 bg-transparent text-[var(--pri-text)]">
            {saving ? <span className="lm-spin" aria-hidden="true" /> : <SolarIcon name="check" size={19} />}
          </button>
        </form>
      ) : (
        // Soru metni kendi genişliğini ister (flex-auto): dar kenar kartında düğmeler kesilmiş metnin yanına sıkışmaz, alt
        // satıra sağa yaslı iner. Yıkıcı "Sil" yumuşak gül zeminli hap (36 px, vuruş alanı 44 px), "Vazgeç"ten 8 px uzakta.
        <div role="group" aria-label={`“${label}” sohbetini sil`} className={cn(rowClass, "flex-wrap")}>
          <span className="min-w-0 flex-auto truncate py-[10px] text-lm-footnote font-medium text-[var(--ink)]">Bu sohbet silinsin mi?</span>
          <span className="ml-auto flex flex-none items-center gap-[8px] pr-[3px]">
            <button ref={cancelRef} type="button" onClick={() => setMode("view")} className="lm-link min-h-[44px] px-[10px] text-lm-footnote text-[var(--ink2)]">
              Vazgeç
            </button>
            <button
              type="button"
              onClick={() => void confirmDelete()}
              disabled={saving}
              className={cn(
                styles.failureText,
                "relative inline-flex h-[36px] min-w-[56px] items-center justify-center rounded-full border-0 bg-[var(--rose-soft)] px-[14px] text-lm-footnote font-semibold",
                "after:absolute after:inset-x-0 after:-inset-y-[4px] after:content-[''] disabled:cursor-default disabled:opacity-60",
              )}
            >
              {saving ? "Siliniyor…" : "Sil"}
            </button>
          </span>
        </div>
      )}
      {error ? (
        <p id={errorId} role="alert" className="m-0 px-[12px] pt-[4px] text-lm-footnote font-medium text-[var(--rose-text)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ThreadRow({
  thread,
  active,
  onSelect,
  disabled,
  variant,
  onRename,
  onDelete,
  manageDisabled,
}: {
  thread: ChatThread;
  active: boolean;
  onSelect: (thread: ChatThread) => void;
  disabled: boolean;
  variant: ThreadListProps["variant"];
  onRename: ThreadListProps["onRename"];
  onDelete: ThreadListProps["onDelete"];
  manageDisabled: boolean;
}) {
  const [mode, setMode] = useState<RowMode>("view");
  const aside = variant === "aside";
  const label = threadLabel(thread);
  const time = formatThreadTime(thread.updatedAt || thread.createdAt);
  const renameRef = useRef<HTMLButtonElement>(null);
  const previousMode = useRef<RowMode>("view");

  // Düzenleme kapanınca odak satırın kalem düğmesine döner (silmede satır kalkar, odağı panel/kart yönetir).
  useEffect(() => {
    if (previousMode.current !== "view" && mode === "view") renameRef.current?.focus();
    previousMode.current = mode;
  }, [mode]);

  if (active && mode !== "view") {
    return <ManagedRow thread={thread} label={label} mode={mode} setMode={setMode} onRename={onRename} onDelete={onDelete} aside={aside} />;
  }

  return (
    <div className="relative flex min-w-0 items-center">
      <button
        type="button"
        onClick={() => onSelect(thread)}
        disabled={disabled}
        aria-current={active ? "true" : undefined}
        data-active={active ? "true" : undefined}
        {...(aside
          ? { "data-chat-thread-id": thread.id, "data-chat-thread-title": label }
          : { "data-chat-history-thread-id": thread.id })}
        title={time ? `${label} · ${time}` : label}
        className={cn(
          "relative flex w-full min-w-0 items-center gap-[10px] border text-left text-[var(--ink)] transition-colors duration-200 disabled:cursor-default",
          "[@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--tint)]",
          aside ? "min-h-[46px] rounded-[14px] px-[12px]" : "min-h-[52px] rounded-[16px] px-[14px] lg:min-h-[50px]",
          active
            ? cn(
                "border-[var(--glass-border)] bg-[var(--tint)] font-semibold text-[var(--pri-text)] shadow-[inset_0_1px_0_var(--glass-hi)]",
                // Etkin satırda sağda iki eylem düğmesi var: yazı onların altına girmesin. Ad iki satıra kadar sarar
                // (düğmeler yüzünden tek satırda kenar kartında ~15 karakterde kesiliyordu).
                "py-[6px] pr-[94px]",
              )
            : "border-transparent bg-transparent font-medium",
        )}
      >
        <span className={cn("min-w-0 flex-1 text-lm-body", active ? "line-clamp-2 [overflow-wrap:anywhere]" : "truncate")}>{label}</span>
        {!aside && time && !active ? <span className="lm-mut flex-none text-lm-footnote font-medium">{time}</span> : null}
      </button>
      {active ? (
        <div className="absolute right-[2px] top-1/2 flex -translate-y-1/2 items-center">
          <button
            ref={renameRef}
            type="button"
            aria-label={`“${label}” sohbetini yeniden adlandır`}
            disabled={manageDisabled}
            onClick={() => setMode("rename")}
            className="lm-ib lm-hv border-0 bg-transparent text-[var(--ink2)]"
          >
            <SolarIcon name="pen" size={17} />
          </button>
          <button
            type="button"
            aria-label={`“${label}” sohbetini sil`}
            disabled={manageDisabled}
            onClick={() => setMode("confirmDelete")}
            className="lm-ib lm-hv border-0 bg-transparent text-[var(--ink2)]"
          >
            <SolarIcon name="trash-bin-minimalistic" size={17} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function DateGroup({
  group,
  activeThreadId,
  expanded,
  onToggle,
  onSelect,
  disabled,
  variant,
  onRename,
  onDelete,
  manageDisabled,
}: {
  group: ThreadDateGroup;
  activeThreadId: string | null;
  expanded: boolean;
  onToggle: () => void;
  onSelect: (thread: ChatThread) => void;
  disabled: boolean;
  variant: ThreadListProps["variant"];
  onRename: ThreadListProps["onRename"];
  onDelete: ThreadListProps["onDelete"];
  manageDisabled: boolean;
}) {
  const listId = useId();
  const aside = variant === "aside";

  return (
    <div
      // E2E sözleşmesi (ai-chat.spec): grup kapsayıcısı ve ilk butonu (başlık) grubu açıp kapatır.
      {...(aside ? { "data-chat-date-group": group.date } : { "data-chat-history-date-group": group.date })}
      className="pt-[2px]"
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={listId}
        className={cn(
          "lm-cap relative flex h-[42px] w-full items-end justify-between gap-[8px] rounded-[10px] pb-[4px] text-left",
          "after:absolute after:inset-x-0 after:-top-[2px] after:bottom-0 after:content-['']",
          aside ? "px-[10px]" : "px-[4px]",
        )}
      >
        <span className="min-w-0 truncate">{group.label}</span>
        <SolarIcon
          name="alt-arrow-down"
          size={14}
          className={cn("mb-[1px] transition-transform duration-200", !expanded && "-rotate-90")}
        />
      </button>

      {expanded ? (
        <ul id={listId} className="m-0 mt-[2px] flex list-none flex-col gap-[2px] p-0">
          {group.threads.map((thread) => (
            <li key={thread.id}>
              <ThreadRow
                thread={thread}
                active={thread.id === activeThreadId}
                onSelect={onSelect}
                disabled={disabled}
                variant={variant}
                onRename={onRename}
                onDelete={onDelete}
                manageDisabled={manageDisabled}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// Tarih gruplu sohbet listesi (Bugün / Dün / 18 Ekim). Başlığa dokununca grup kapanır/açılır. Etkin sohbetin satırında
// yeniden adlandır ve sil. memo: yazma alanındaki tuş vuruşları kenar listesini ve paneli yeniden çizmesin.
export const ThreadList = memo(function ThreadList({
  groups,
  activeThreadId,
  expanded,
  onToggleGroup,
  onSelect,
  disabled,
  status,
  variant,
  onRename,
  onDelete,
  manageDisabled,
  emptyText,
}: ThreadListProps) {
  if (!groups.length) {
    return (
      <p className={cn("lm-mut m-0 text-lm-footnote", variant === "aside" ? "px-[10px] py-[12px]" : "py-[8px]")}>
        {status === "loading" ? "Yükleniyor…" : status === "error" ? "Sohbetler yüklenemedi." : (emptyText ?? "Henüz sohbet yok.")}
      </p>
    );
  }

  return (
    <div className="flex flex-col">
      {groups.map((group) => (
        <DateGroup
          key={group.date}
          group={group}
          activeThreadId={activeThreadId}
          expanded={expanded[group.date] ?? true}
          onToggle={() => onToggleGroup(group.date)}
          onSelect={onSelect}
          disabled={disabled}
          variant={variant}
          onRename={onRename}
          onDelete={onDelete}
          manageDisabled={manageDisabled}
        />
      ))}
    </div>
  );
});
