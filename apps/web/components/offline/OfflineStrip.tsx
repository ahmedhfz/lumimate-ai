"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SolarIcon, type SolarIconName } from "@/components/icons/solar";
import { relativeDayLabel, shortDateLabel } from "@/components/tasks/task-visuals";
import { Button, Sheet } from "@/components/ui/glass";
import { loginHref } from "@/lib/auth-redirect";
import { getTodayDateKey } from "@/lib/features/date/today-key";
import { lastUpdatedLabel } from "@/lib/offline/messages";
import type { OutboxRecord } from "@/lib/offline/outbox";
import { useDataAge, useOfflineRuntime, useOnline, useOutboxSnapshot } from "@/lib/offline/use-offline";
import { useOptionalDashboardTasks } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import styles from "./offline.module.css";

// Kabuğun çevrimdışı şeridi: telefonda üst barın hemen altında sabit, webde içeriğin başında yapışkan sakin bir hap
// (bkz. OfflineStrip placement). Yalnız söylenecek bir şey varken görünür:
// - oturum yenilenmeli (kuyruk donuk; kayıtlar cihazda) → "Giriş yap",
// - çevrimdışı ("Çevrimdışı · değişiklikler kaydedilecek" ya da "· 3 değişiklik bekliyor") ve son güncelleme saati,
// - gönderilemeyen değişiklikler → "Göster" (Tekrar dene / Vazgeç listesi),
// - sunucuya ulaşılamıyor, yeniden denenecek → "Şimdi dene",
// - bekleyenler bir saniyeden uzun süredir gönderiliyor,
// - çevrimiçi ama ekrandaki veri tazelenemedi → "Son güncelleme 14:32".
// Durum sunucu çiziminde ve hidrasyon karesinde boştur (şerit çizilmez).

/** Durum bir süre sürdüyse true (anlık gönderimde şerit yanıp sönmesin). */
function useLasting(active: boolean, delayMs: number) {
  const [lasting, setLasting] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setLasting(true), delayMs);
    return () => {
      window.clearTimeout(timer);
      setLasting(false);
    };
  }, [active, delayMs]);
  return active && lasting;
}

type StripAction = { label: string; run: () => void };
type StripState = { icon: SolarIconName; tone: "warn" | "neutral"; title: string; detail: string | null; action: StripAction | null };

function changes(count: number) {
  return `${count} değişiklik`;
}

/** Şeridin telefondaki yüksekliği (+ bar ile arasındaki 8 px): kabuğun üst payına eklenir (shell.module.css). */
const CHROME_HEIGHT_VAR = "--lm-offline-h";
const CHROME_GAP = 8;

/**
 * placement="chrome": <1024 kabuğun üst bar katmanında, barın hemen altında sabit (ShellLayout'un mobil kabuğu). Görünürken
 * kendi yüksekliğini html'e `--lm-offline-h` olarak yazar; kabuk üst payını (`--lm-top-chrome`), solma bandını ve
 * scroll-padding'i buna göre uzatır. Böylece şerit ile bar arasında içerik bandı kalmaz ve sayfaların kendi yapışık
 * başlıkları (Asistan) şeridin altında durur.
 * placement="page": ≥1024 içeriğin başında, kaydırınca 16 px'te yapışkan hap; <1024'te gizli.
 * İki yer aynı durumu gösterir, her genişlikte yalnız biri görünür.
 */
export function OfflineStrip({ placement }: { placement: "chrome" | "page" }) {
  const runtime = useOfflineRuntime();
  const online = useOnline();
  const snapshot = useOutboxSnapshot();
  const age = useDataAge();
  const [listOpen, setListOpen] = useState(false);
  const pendingCount = snapshot.pending.length;
  const failedCount = snapshot.failed.length;
  const sending = useLasting(online && snapshot.gate === "open" && pendingCount > 0, 1200);

  const openList: StripAction = { label: "Göster", run: () => setListOpen(true) };
  const lastUpdated = age.syncedAt !== null ? lastUpdatedLabel(age.syncedAt) : null;
  const failedNote = failedCount > 0 ? `${changes(failedCount)} gönderilemedi` : null;

  let state: StripState | null = null;
  if (snapshot.gate === "auth") {
    state = {
      icon: "lock-keyhole-minimalistic",
      tone: "warn",
      title: pendingCount > 0 ? `Oturumun yenilenmeli · ${changes(pendingCount)} bekliyor` : "Oturumun yenilenmeli",
      detail: pendingCount > 0 ? "Değişikliklerin bu cihazda duruyor" : null,
      action: {
        label: "Giriş yap",
        run: () => window.location.assign(loginHref(`${window.location.pathname}${window.location.search}`)),
      },
    };
  } else if (!online) {
    state = {
      icon: "history",
      tone: "warn",
      title: pendingCount > 0 ? `Çevrimdışı · ${changes(pendingCount)} bekliyor` : "Çevrimdışı · değişiklikler kaydedilecek",
      detail: [lastUpdated, failedNote].filter(Boolean).join(" · ") || null,
      action: pendingCount > 0 || failedCount > 0 ? openList : null,
    };
  } else if (failedCount > 0) {
    state = { icon: "danger-triangle", tone: "warn", title: `${changes(failedCount)} gönderilemedi`, detail: null, action: openList };
  } else if (snapshot.gate === "retrying") {
    state = {
      icon: "refresh",
      tone: "neutral",
      title: `Sunucuya ulaşılamadı · ${changes(pendingCount)} bekliyor`,
      detail: "Birazdan yeniden denenecek",
      action: runtime ? { label: "Şimdi dene", run: () => runtime.gate.wake() } : null,
    };
  } else if (sending) {
    state = { icon: "refresh", tone: "neutral", title: `${changes(pendingCount)} gönderiliyor`, detail: null, action: null };
  } else if (age.stale && lastUpdated) {
    state = { icon: "history", tone: "neutral", title: lastUpdated, detail: null, action: null };
  }

  // Telefon: şeridin yüksekliği kabuğun üst payına girer (boyama öncesi; içerik şeridin altından başlar).
  const slotRef = useRef<HTMLDivElement>(null);
  const shown = state !== null;
  useLayoutEffect(() => {
    if (placement !== "chrome" || !shown) return;
    const slot = slotRef.current;
    if (!slot) return;
    const root = document.documentElement;
    const update = () => {
      // ≥1024'te mobil kabuk display:none: yükseklik 0, pay eklenmez.
      const height = slot.offsetHeight;
      if (height > 0) root.style.setProperty(CHROME_HEIGHT_VAR, `${height + CHROME_GAP}px`);
      else root.style.removeProperty(CHROME_HEIGHT_VAR);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(slot);
    return () => {
      observer.disconnect();
      root.style.removeProperty(CHROME_HEIGHT_VAR);
    };
  }, [placement, shown]);

  return (
    <>
      {state ? (
        <div ref={slotRef} className={placement === "chrome" ? styles.chromeSlot : styles.pageSlot}>
          <div role="status" data-offline-strip="" className={cn("glass-control lm-glass-chrome", styles.strip)}>
            <span aria-hidden="true" className={cn(styles.icon, state.tone === "warn" && styles.iconWarn)}>
              <SolarIcon name={state.icon} size={16} />
            </span>
            <span className={styles.text}>
              <span className={styles.title}>{state.title}</span>
              {state.detail ? <span className={styles.detail}>{state.detail}</span> : null}
            </span>
            {state.action ? (
              <button type="button" className={styles.action} onClick={state.action.run}>
                {state.action.label}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      <PendingChangesSheet open={listOpen} onClose={() => setListOpen(false)} />
    </>
  );
}

/** Kaydın kullanıcıya anlatımı: ne (başlık) ve hangi değişiklik. */
function describe(record: OutboxRecord, findTitle: (id: string) => string | null, todayKey: string) {
  const op = record.op;
  const day = (key: string) => relativeDayLabel(key, todayKey) ?? shortDateLabel(key, todayKey);
  switch (op.kind) {
    case "task.create":
      return { title: op.values.title, detail: "Görev ekleme" };
    case "task.complete":
      return { title: findTitle(op.taskId) ?? "Görev", detail: op.completed ? "Tamamlama" : "Yeniden açma" };
    case "water.add":
      return { title: `${op.amountMl} ml su`, detail: `Su ekleme · ${day(op.day)}` };
    case "water.remove":
      return { title: `${op.amountMl} ml su`, detail: `Su geri alma · ${day(op.day)}` };
  }
}

/**
 * Bekleyen ve gönderilemeyen değişikliklerin listesi. Gönderilemeyen (sunucunun reddettiği) değişiklik cihazda kalır;
 * "Tekrar dene" yeniden kuyruğa koyar, "Vazgeç" siler. Bekleyenler bağlantı gelince kendiliğinden gider.
 */
function PendingChangesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const runtime = useOfflineRuntime();
  const snapshot = useOutboxSnapshot();
  const tasks = useOptionalDashboardTasks();
  const todayKey = getTodayDateKey();
  const findTitle = (id: string) =>
    tasks?.tasks.find((task) => task.id === id)?.title ?? tasks?.todayRangeTasks.find((task) => task.id === id)?.title ?? null;

  // Liste boşalınca panel kapanır.
  const empty = snapshot.pending.length === 0 && snapshot.failed.length === 0;
  useEffect(() => {
    if (open && empty) onClose();
  }, [open, empty, onClose]);

  return (
    <Sheet open={open} onClose={onClose} title="Değişiklikler">
      {snapshot.failed.length > 0 ? (
        <section aria-labelledby="offline-failed-title" className="flex flex-col gap-[8px]">
          <h3 id="offline-failed-title" className="lm-cap">
            Gönderilemedi
          </h3>
          <ul className="glass-tint m-0 flex list-none flex-col rounded-[18px] p-0">
            {snapshot.failed.map((record, index) => {
              const { title, detail } = describe(record, findTitle, todayKey);
              return (
                <li key={record.id} className={cn("flex flex-col gap-[10px] px-[14px] py-[12px]", index > 0 && "border-t border-lm-line")}>
                  <div className="min-w-0">
                    <p className="m-0 truncate text-lm-body font-semibold">{title}</p>
                    <p className="lm-mut m-0 text-lm-footnote font-medium">
                      {detail}
                      {record.error ? ` · ${record.error}` : ""}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-[8px]">
                    <Button variant="tint" onClick={() => runtime?.outbox.discard(record.id)}>
                      Vazgeç
                    </Button>
                    <Button variant="tint" className="text-lm-pri-text" onClick={() => runtime?.outbox.retry(record.id)}>
                      Tekrar dene
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {snapshot.pending.length > 0 ? (
        <section aria-labelledby="offline-pending-title" className={cn("flex flex-col gap-[8px]", snapshot.failed.length > 0 && "mt-[16px]")}>
          <h3 id="offline-pending-title" className="lm-cap">
            Bekliyor
          </h3>
          <ul className="glass-tint m-0 flex list-none flex-col rounded-[18px] p-0">
            {snapshot.pending.map((record, index) => {
              const { title, detail } = describe(record, findTitle, todayKey);
              return (
                <li key={record.id} className={cn("flex min-h-[52px] items-center gap-[10px] px-[14px] py-[8px]", index > 0 && "border-t border-lm-line")}>
                  <SolarIcon name="clock-circle" size={16} className="flex-none text-lm-ink2" />
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-lm-body font-medium">{title}</p>
                    <p className="lm-mut m-0 text-lm-footnote font-medium">{detail}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="lm-sub m-0 mt-[4px]">Bağlantı gelince sırayla gönderilir.</p>
        </section>
      ) : null}
    </Sheet>
  );
}
