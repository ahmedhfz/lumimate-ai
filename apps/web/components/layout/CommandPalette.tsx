"use client";

import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SolarIcon } from "@/components/icons/solar";
import { watchCloseRequest } from "@/components/ui/glass/close-request";
import { lockPageScroll, unlockPageScroll } from "@/components/ui/glass/scroll-lock";
import { getTodayDateKey } from "@/lib/task-data";
import { useDashboardTasks } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { buildPaletteGroups, type PaletteItem } from "./command-palette-model";
import { useShellCommands } from "./shell-commands";
import styles from "./shell.module.css";

// Komut paleti (P3 "KOMUT PALETİ"): eylemler, sayfalar ve görevler; filtre, ↑/↓ seçim, Enter çalıştırır, Esc kapatır.
// Sonuç modeli ve sıralama command-palette-model.ts'te (başlık eşleşmesi açıklama eşleşmesinin önünde; sorguyla her
// zaman "+ Görev ekle: “…”"). Kısayol ipucu satırdadır (seçili satırda ↵), arama alanında esc; ayrı ipucu şeridi yok.
// Erişilebilirlik: combobox + listbox deseni (odak arama alanında kalır, seçili satır aria-activedescendant ile okunur).
// Görev seçimi detayı bulunulan sayfada açar (kabuğun paneli); görev ekleme ve öğün ekleme kabuğun komutlarıdır.

type CommandPaletteProps = {
  open: boolean;
  onClose: () => void;
};

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const router = useRouter();
  const commands = useShellCommands();
  const { tasks, todayRangeTasks, todayRangeStatus } = useDashboardTasks();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;

  // Açılışta sorgu ve seçim sıfırlanır (önceki açılışın değerleri state'te kalmasın).
  const [seenOpen, setSeenOpen] = useState(open);
  if (seenOpen !== open) {
    setSeenOpen(open);
    if (open) {
      setQuery("");
      setSelected(0);
    }
  }

  const groups = useMemo(
    () =>
      buildPaletteGroups({
        query,
        tasks,
        todayRangeTasks,
        todayReady: todayRangeStatus === "ready",
        todayKey: getTodayDateKey(),
      }),
    [query, tasks, todayRangeTasks, todayRangeStatus],
  );

  const flat = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const active = flat.length ? Math.min(selected, flat.length - 1) : -1;
  const optionId = (index: number) => `${baseId}-opt-${index}`;

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    const { command } = item;
    if (command.type === "href") router.push(command.href);
    else if (command.type === "task") commands?.openTask(command.taskId);
    else if (command.type === "create-task") commands?.createTask(command.title);
    else if (command.type === "add-meal") commands?.addMeal();
    else commands?.showShortcuts();
  };

  // Klavye: ↑/↓ seçim, Enter açar (IME birleştirmesi sürerken değil), Esc kapatır, Tab paletin dışına çıkmaz.
  // Odak nerede olursa olsun (arama alanı, BODY) palet açıkken document seviyesinde işlenir.
  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    const input = inputRef.current;
    const count = flat.length;
    if (event.key === "Escape") {
      // preventDefault: Esc kapatma isteği (CloseWatcher) olarak ikinci kez işlenmez.
      event.preventDefault();
      onClose();
    } else if (event.key === "Tab") {
      event.preventDefault();
      input?.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (count) setSelected(event.key === "ArrowDown" ? (active + 1) % count : (active - 1 + count) % count);
      if (document.activeElement !== input) input?.focus({ preventScroll: true });
    } else if (event.key === "Enter" && (event.target === input || event.target === document.body)) {
      event.preventDefault();
      if (!event.isComposing) run(flat[active]);
    }
  });

  // Android geri hareketi paleti kapatır (close-request.ts); Esc yukarıdaki dinleyicide.
  const handleCloseRequest = useEffectEvent(() => onClose());

  // Odak: açılınca arama alanı; kapanınca açan kontrol. Sayfa kaydırması kilitli.
  // visibility:hidden öğe odak almaz ve focus() sessizce başarısız olur; görünürlük geçişi bir kare gecikirse
  // (bkz. globals.css "Hareketi azalt") odak birkaç kare yeniden denenir.
  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    lockPageScroll(baseId);
    const releaseCloseRequest = watchCloseRequest(() => handleCloseRequest());
    let frame = 0;
    let attempts = 0;
    const focusInput = () => {
      const input = inputRef.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      if (document.activeElement !== input && attempts++ < 10) frame = window.requestAnimationFrame(focusInput);
    };
    frame = window.requestAnimationFrame(focusInput);
    const onKeyDown = (event: KeyboardEvent) => handleKey(event);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      releaseCloseRequest();
      unlockPageScroll(baseId);
      const target = returnFocusRef.current;
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
  }, [open, baseId]);

  // Seçili satır görünür kalsın (ok tuşlarıyla listede gezinirken).
  useEffect(() => {
    if (!open || active < 0) return;
    document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
    // optionId baseId'den türetilir; yalnız seçim değişince kaydır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, open]);

  const state = open ? "open" : "closed";
  const trimmedQuery = query.trim();
  // Ekran okuyucu duyurusu: hep DOM'da duran canlı bölge (sonradan eklenen role="status" çoğu zaman okunmaz).
  // Sorguyla her zaman en az bir sonuç ("+ Görev ekle: “…”") vardır.
  const resultStatus = !open || !trimmedQuery ? "" : `${flat.length} sonuç`;
  const offsets = groups.map((_, index) => groups.slice(0, index).reduce((sum, group) => sum + group.items.length, 0));

  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className={cn("lm-scrim", styles.paletteScrim)}
        data-state={state}
        style={{ pointerEvents: open ? "auto" : "none" }}
        onClick={onClose}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Komut paleti"
        data-state={state}
        className={cn("glass-card lm-glass-live lm-root", styles.palette)}
        inert={!open}
        onMouseDown={(event) => {
          // Odak arama alanında kalır: paletin odaklanamayan yerine (alt şerit, grup başlığı, satır) tıklamak
          // odağı BODY'ye düşürmesin. Tıklama (click) yine çalışır.
          if (event.target !== inputRef.current) event.preventDefault();
        }}
      >
        <label className={styles.paletteInputRow}>
          <SolarIcon name="magnifier" size={20} />
          <span className="sr-only">Sayfa, görev ya da eylem ara</span>
          <input
            ref={inputRef}
            className={styles.paletteInput}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? optionId(active) : undefined}
            placeholder="Ara ya da görev ekle…"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
            }}
          />
          <span className="lm-kbd" aria-hidden="true">
            esc
          </span>
        </label>
        <ul id={listId} role="listbox" aria-label="Sonuçlar" className={styles.paletteResults}>
          {groups.map((group, groupIndex) => (
            <li key={group.key} role="presentation">
              <p id={`${baseId}-${group.key}`} className={cn("lm-cap", styles.paletteGroupLabel)} aria-hidden="true">
                {group.label}
              </p>
              <ul role="group" aria-labelledby={`${baseId}-${group.key}`} className="m-0 list-none p-0">
                {group.items.map((item, j) => {
                  const index = offsets[groupIndex] + j;
                  const isActive = index === active;
                  return (
                    <li
                      key={item.id}
                      id={optionId(index)}
                      role="option"
                      aria-selected={isActive}
                      className={styles.paletteItem}
                      onPointerMove={() => {
                        if (selected !== index) setSelected(index);
                      }}
                      onClick={() => run(item)}
                    >
                      <span className={styles.paletteIcon} aria-hidden="true">
                        <SolarIcon name={item.icon} size={18} />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-px">
                        <span className="truncate text-lm-body font-medium">{item.label}</span>
                        <span className="truncate text-lm-footnote font-medium text-[var(--ink2)]">{item.sub}</span>
                      </span>
                      {/* Seçili satırda ↵; diğerlerinde varsa kısayol ipucu (N, G T, ?). */}
                      <span
                        className="lm-kbd"
                        aria-hidden="true"
                        style={{ opacity: isActive ? 1 : item.hint ? 0.7 : 0 }}
                      >
                        {isActive || !item.hint ? "↵" : item.hint}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
        <p className="sr-only" role="status" aria-live="polite">
          {resultStatus}
        </p>
      </section>
    </>
  );
}
