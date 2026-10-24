"use client";

import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SolarIcon, type SolarIconName } from "@/components/icons/solar";
import { longDateLabel, relativeDayLabel } from "@/components/tasks/task-visuals";
import { lockPageScroll, unlockPageScroll } from "@/components/ui/glass/scroll-lock";
import { dashboardPageResults } from "@/lib/navigation";
import { getTodayDateKey, sortTasksByTime, type AppTask } from "@/lib/task-data";
import { useDashboardTasks } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import styles from "./shell.module.css";

// Komut paleti (P3 "KOMUT PALETİ"): sayfalar ve görevler, filtre, ↑/↓ seçim, Enter açar, Esc kapatır.
// Erişilebilirlik: combobox + listbox deseni (odak arama alanında kalır, seçili satır aria-activedescendant ile okunur).
// Görev seçimi Plan'da görev detayını açar: /dashboard/plan?task=&date=.

type PaletteItem = {
  id: string;
  kind: "page" | "task";
  label: string;
  sub: string;
  icon: SolarIconName;
  href: string;
};

/** "Bugün" / "Yarın" / "Dün", diğer günler "22 Ekim Perşembe" (P3 biçimi; görev panelleriyle aynı yardımcılar). */
function dayLabel(dateKey: string, todayKey: string) {
  return relativeDayLabel(dateKey, todayKey) ?? longDateLabel(dateKey, todayKey);
}

function taskTime(task: AppTask) {
  return task.endTime && task.endTime !== task.startTime ? `${task.startTime}–${task.endTime}` : task.startTime;
}

function normalize(value: string) {
  return value.toLocaleLowerCase("tr-TR");
}

type CommandPaletteProps = {
  open: boolean;
  onClose: () => void;
};

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const router = useRouter();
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

  const { pages, taskItems } = useMemo(() => {
    const q = normalize(query.trim());
    const todayKey = getTodayDateKey();
    const pageItems: PaletteItem[] = dashboardPageResults
      .filter((page) => !q || normalize(`${page.title} ${page.description}`).includes(q))
      .map((page) => ({
        id: `page-${page.href}`,
        kind: "page",
        label: page.title,
        sub: page.description,
        icon: page.icon,
        href: page.href,
      }));
    // Sorgu yoksa bugünün açık görevleri (4); sorguyla yüklenmiş bütün görevlerde arama (6).
    // "Bugün" listesi aktif aralıktan değil bugünü içeren listeden gelir (todayRangeTasks; Plan başka bir aydayken de
    // doğru); o liste hazır değilse gösterilmez. Arama havuzu: aktif aralık + bugünün listesi (tekrarsız).
    // Sıralama: bugün, sonra yaklaşan günler (yakından uzağa), en son geçmiş günler (yakından uzağa).
    const rank = (dateKey: string) => (dateKey === todayKey ? 0 : dateKey > todayKey ? 1 : 2);
    const byDay = (a: AppTask, b: AppTask) => {
      const byRank = rank(a.dueDate) - rank(b.dueDate);
      if (byRank !== 0) return byRank;
      return rank(a.dueDate) === 2 && a.dueDate !== b.dueDate ? b.dueDate.localeCompare(a.dueDate) : 0;
    };
    let matched: AppTask[];
    if (q) {
      const seen = new Set(tasks.map((task) => task.id));
      const pool = todayRangeTasks === tasks ? tasks : [...tasks, ...todayRangeTasks.filter((task) => !seen.has(task.id))];
      matched = sortTasksByTime(pool)
        .sort(byDay)
        .filter((task) => normalize(`${task.title} ${task.description} ${task.category}`).includes(q));
    } else {
      matched =
        todayRangeStatus === "ready"
          ? sortTasksByTime(todayRangeTasks.filter((task) => task.dueDate === todayKey && task.status !== "done"))
          : [];
    }
    const items: PaletteItem[] = matched.slice(0, q ? 6 : 4).map((task) => ({
      id: `task-${task.id}`,
      kind: "task",
      label: task.title,
      sub: `${dayLabel(task.dueDate, todayKey)} · ${taskTime(task)} · ${task.category}${task.status === "done" ? " · tamamlandı" : ""}`,
      icon: "checklist-minimalistic",
      href: `/dashboard/plan?task=${encodeURIComponent(task.id)}&date=${encodeURIComponent(task.dueDate)}`,
    }));
    return { pages: pageItems, taskItems: items };
  }, [query, tasks, todayRangeTasks, todayRangeStatus]);

  const flat = useMemo(() => [...pages, ...taskItems], [pages, taskItems]);
  const active = flat.length ? Math.min(selected, flat.length - 1) : -1;
  const optionId = (index: number) => `${baseId}-opt-${index}`;

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    router.push(item.href);
  };

  // Klavye: ↑/↓ seçim, Enter açar (IME birleştirmesi sürerken değil), Esc kapatır, Tab paletin dışına çıkmaz.
  // Odak nerede olursa olsun (arama alanı, BODY) palet açıkken document seviyesinde işlenir.
  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    const input = inputRef.current;
    const count = flat.length;
    if (event.key === "Escape") {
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

  // Odak: açılınca arama alanı; kapanınca açan kontrol. Sayfa kaydırması kilitli.
  // visibility:hidden öğe odak almaz ve focus() sessizce başarısız olur; görünürlük geçişi bir kare gecikirse
  // (bkz. globals.css "Hareketi azalt") odak birkaç kare yeniden denenir.
  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    lockPageScroll(baseId);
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
  const resultStatus = !open || !trimmedQuery ? "" : flat.length ? `${flat.length} sonuç` : "Sonuç bulunamadı.";
  const groups = [
    { key: "pages", label: "Sayfalar", items: pages, offset: 0 },
    { key: "tasks", label: "Görevler", items: taskItems, offset: pages.length },
  ].filter((group) => group.items.length > 0);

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
          <span className="sr-only">Sayfa ya da görev ara</span>
          <input
            ref={inputRef}
            className={styles.paletteInput}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? optionId(active) : undefined}
            placeholder="Sayfa ya da görev ara…"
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
          {groups.map((group) => (
            <li key={group.key} role="presentation">
              <p id={`${baseId}-${group.key}`} className={cn("lm-cap", styles.paletteGroupLabel)} aria-hidden="true">
                {group.label}
              </p>
              <ul role="group" aria-labelledby={`${baseId}-${group.key}`} className="m-0 list-none p-0">
                {group.items.map((item, j) => {
                  const index = group.offset + j;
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
                        <span className="truncate text-[15px] font-[650] leading-[20px]">{item.label}</span>
                        <span className="truncate text-[12px] font-medium leading-[17px] text-[var(--ink2)]">{item.sub}</span>
                      </span>
                      <span className="lm-kbd" aria-hidden="true" style={{ opacity: isActive ? 1 : 0 }}>
                        ↵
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
        {flat.length === 0 ? (
          <p className="lm-sub m-0 px-[20px] pb-[18px] pt-[4px]" aria-hidden="true">
            Sonuç bulunamadı.
          </p>
        ) : null}
        <div className={styles.paletteFoot} aria-hidden="true">
          <span>
            <span className="lm-kbd">↑</span>
            <span className="lm-kbd">↓</span>
            seç
          </span>
          <span>
            <span className="lm-kbd">↵</span>
            aç
          </span>
          <span>
            <span className="lm-kbd">esc</span>
            kapat
          </span>
        </div>
      </section>
    </>
  );
}
