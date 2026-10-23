"use client";

import { memo, useId } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { cn } from "@/lib/utils";
import { formatThreadTime, threadLabel } from "./chat-format";
import type { ChatThread, ThreadDateGroup } from "./types";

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
};

function DateGroup({
  group,
  activeThreadId,
  expanded,
  onToggle,
  onSelect,
  disabled,
  variant,
}: {
  group: ThreadDateGroup;
  activeThreadId: string | null;
  expanded: boolean;
  onToggle: () => void;
  onSelect: (thread: ChatThread) => void;
  disabled: boolean;
  variant: ThreadListProps["variant"];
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
          {group.threads.map((thread) => {
            const label = threadLabel(thread);
            const active = thread.id === activeThreadId;
            const time = formatThreadTime(thread.updatedAt || thread.createdAt);

            return (
              <li key={thread.id}>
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
                    aside
                      ? "min-h-[46px] rounded-[14px] px-[12px] text-[14px]"
                      : "min-h-[52px] rounded-[16px] px-[14px] text-[15px] leading-[20px] lg:min-h-[50px]",
                    active
                      ? "border-[var(--glass-border)] bg-[var(--tint)] font-[650] text-[var(--pri-text)] shadow-[inset_0_1px_0_var(--glass-hi)]"
                      : cn("border-transparent bg-transparent", aside ? "font-[550]" : "font-semibold"),
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {!aside && time ? (
                    <span className="lm-mut flex-none text-[12px] font-semibold leading-[16px]">{time}</span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

// Tarih gruplu sohbet listesi (Bugün / Dün / 18 Ekim). Başlığa dokununca grup kapanır/açılır. memo: yazma alanındaki
// tuş vuruşları kenar listesini ve paneli yeniden çizmesin (ekran kararlı callback'ler verir).
export const ThreadList = memo(function ThreadList({
  groups,
  activeThreadId,
  expanded,
  onToggleGroup,
  onSelect,
  disabled,
  status,
  variant,
}: ThreadListProps) {
  if (!groups.length) {
    return (
      <p className={cn("lm-mut m-0 text-[14px] font-medium leading-[20px]", variant === "aside" ? "px-[10px] py-[12px]" : "py-[8px]")}>
        {status === "loading"
          ? "Sohbetler yükleniyor…"
          : status === "error"
            ? "Sohbetler yüklenemedi."
            : "Henüz sohbet yok. İlk mesajını yazdığında burada görünür."}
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
        />
      ))}
    </div>
  );
});
