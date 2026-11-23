"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import Link from "next/link";
import { useIstanbulNowMinutes, usePostponeTasks } from "@/components/dashboard/today/today-hooks";
import { useOptionalToast } from "@/components/tasks/task-toast";
import { Chip } from "@/components/ui/glass";
import { watchCloseRequest } from "@/components/ui/glass/close-request";
import { buildSuggestions, type Suggestion, type SuggestionAction } from "@/lib/dashboard-data";
import { categoryDefaultColor } from "@/lib/features/tasks/constants";
import { taskFailureToastText } from "@/lib/features/tasks/feedback";
import type { AppTask } from "@/lib/features/tasks/types";
import { useDashboardProfile, useDashboardTasks } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { useShellCommands } from "./shell-commands";
import styles from "./shell.module.css";

// Lumi: kural tabanlı öneriler (buildSuggestions) için ortak parçalar. Mobil üst bardaki ada (P2) ve webde Bugün
// başlığındaki hap (P3 .lm-pill; Bugün sayfası kullanır) buradan beslenir. Öneri veriyi kendisi değiştirmez: her
// önerinin varsa tek dokunuşluk eylemi (Yarına taşı, Sıradakine git, 10 dk yürüyüş ekle) kullanıcı dokununca çalışır;
// veriyi değiştiren eylem "Geri al"lı toast gösterir.

export const assistantHref = "/dashboard/companion";

/** Küredeki beyaz parlamanın kutusu (px, kürenin sol üstüne göre). */
export type LumiOrbGlare = { left: number; top: number; width: number; height: number };

type LumiOrbProps = {
  size?: number;
  /** Parlama kutusu; false = parlama yok. Verilmezse boyuta oranlı (24 px'te 5, 4, 9×6). */
  glare?: LumiOrbGlare | false;
  /** Dönen gradyanın küre dışına taşma payı (px). Verilmezse boyuta oranlı (24 px'te 4). */
  bleed?: number;
  /** Bir tam dönüş süresi (sn). */
  spinSeconds?: number;
  className?: string;
  /** Kök stilin üstüne yazılır (ör. büyük kürelerin gölgesi: boxShadow). */
  style?: CSSProperties;
};

/**
 * Prototipteki büyük başlık küreleri (P2 Asistan 44 / Ayarlar AI 48, P3 Asistan 52): derin gölge + üst iç parlama,
 * 8 px taşma, 6 sn dönüş. Parlama kutusu her boyutta prototipten verilir (glare).
 */
export const lumiOrbLarge = {
  bleed: 8,
  spinSeconds: 6,
  style: { boxShadow: "0 10px 24px rgba(109, 74, 255, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.6)" },
} satisfies Partial<LumiOrbProps>;

/**
 * Lumi küresi: dönen konik gradyan + parlama (dekoratif). Varsayılanlar kabuğun 24 px küresidir (üst bar adası, Bugün
 * başlığındaki hap) ve boyuta oranlanır; prototipte ölçüleri farklı olan küreler glare / bleed / spinSeconds / style verir.
 */
export function LumiOrb({ size = 24, glare, bleed, spinSeconds = 5, className, style }: LumiOrbProps) {
  const scale = size / 24;
  const glareBox = glare === undefined ? { left: 5 * scale, top: 4 * scale, width: 9 * scale, height: 6 * scale } : glare;
  return (
    <span
      aria-hidden="true"
      className={cn("relative flex-none overflow-hidden rounded-full", className)}
      style={{ width: size, height: size, boxShadow: "0 4px 10px rgba(109, 74, 255, 0.4)", ...style }}
    >
      {/* Dönüş globals.css .lm-orb-spin'de: dokunmatik cihazda durur (sürekli kare, sabit cam katmanlarını her karede
          yeniden bulanıklaştırır). */}
      <span
        className="lm-orb-spin absolute"
        style={{
          inset: -(bleed ?? 4 * scale),
          background: "conic-gradient(from 0deg, #6D4AFF, #4E8DF7, #F06AA6, #6D4AFF)",
          ["--lm-orb-spin" as string]: `${spinSeconds}s`,
        }}
      />
      {glareBox ? (
        <span className="absolute rounded-full" style={{ ...glareBox, background: "rgba(255, 255, 255, 0.75)" }} />
      ) : null}
    </span>
  );
}

/** Europe/Istanbul saatine göre selam: 05–11 Günaydın, 12–17 İyi günler, diğer saatler İyi akşamlar. */
export function getDayGreeting(date: Date = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Europe/Istanbul" }).format(date),
  );
  if (hour >= 5 && hour < 12) return "Günaydın";
  if (hour >= 12 && hour < 18) return "İyi günler";
  return "İyi akşamlar";
}

// Selam saat dilimi sınırlarında (05/12/18) değişir: dakikada bir ve sekme yeniden görünür olunca kontrol edilir
// (değer aynıysa yeniden render olmaz).
function subscribeGreeting(onChange: () => void) {
  const timer = window.setInterval(onChange, 60_000);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onChange);
  };
}

const getGreetingServerSnapshot = () => null;

/**
 * Güncel selam; sunucuda ve hidrasyon karesinde null. Sunucu render'ı ile hidrasyon bir saat sınırının iki yanına
 * düşse de metin/öznitelik uyuşmazlığı olmaz; sayfa açık kaldıkça selam kendiliğinden güncellenir.
 */
export function useDayGreeting(): string | null {
  return useSyncExternalStore(subscribeGreeting, getDayGreeting, getGreetingServerSnapshot);
}

export function firstNameOf(displayName: string | null | undefined) {
  return displayName?.trim().split(/\s+/)[0] ?? "";
}

/**
 * Bugünün görevleri hazırsa öneriler; yüklenirken ya da hata varsa ready=false (yanıltıcı öneri gösterilmez).
 * Kaynak, aktif aralıktan bağımsız olarak bugünü içeren listedir (todayRangeTasks): Plan başka bir haftaya/aya
 * geçse ve kendi aralığı olmayan bir sayfaya (Beslenme, İlerleme…) gidilse de öneriler bugünü doğru anlatır.
 */
export function useLumiSuggestions(): { ready: boolean; failed: boolean; suggestions: Suggestion[] } {
  const { todayRangeTasks, todayRangeStatus } = useDashboardTasks();
  const nowMinutes = useIstanbulNowMinutes();
  const ready = todayRangeStatus === "ready";
  // Okuma hatası "yükleniyor" gibi gösterilmez; sayfadaki "Görevler yüklenemedi" notuyla çelişmesin.
  const failed = todayRangeStatus === "error";
  const suggestions = useMemo(
    () => (ready ? buildSuggestions(todayRangeTasks, { nowMinutes }) : []),
    [ready, todayRangeTasks, nowMinutes],
  );
  return { ready, failed, suggestions };
}

/**
 * Öneri eylemini çalıştırır. Yarına taşı: görev detayındaki ertelemeyle aynı yol ve "Geri al"lı toast. Sıradakine git:
 * görevin detayı bulunulan sayfada açılır (veri değişmez). 10 dk yürüyüş ekle: bugüne görev ekler; "Geri al" eklenen
 * görevi kaldırır. Sonuç: eylem başarılı mı.
 */
function useSuggestionActionRunner() {
  const { tasks, todayRangeTasks, saveTask, deleteTask, dismissDeletedTask } = useDashboardTasks();
  const postpone = usePostponeTasks(saveTask);
  const commands = useShellCommands();
  const toast = useOptionalToast();
  // Geri alma anında eklenen görevi bulmak için güncel liste (yazma bitince liste yeniden okunur).
  const latestTasks = useRef<AppTask[]>([]);
  useEffect(() => {
    latestTasks.current = tasks === todayRangeTasks ? tasks : [...tasks, ...todayRangeTasks];
  }, [tasks, todayRangeTasks]);

  return useCallback(
    async (action: SuggestionAction): Promise<boolean> => {
      if (action.kind === "open-next") {
        commands?.openTask(action.task.id);
        return true;
      }
      if (action.kind === "postpone") return (await postpone([action.task])) > 0;

      const addBreak = async (): Promise<boolean> => {
        const before = new Set(latestTasks.current.map((task) => task.id));
        const values = {
          title: action.title,
          description: "",
          category: "Sağlık",
          color: categoryDefaultColor["Sağlık"] ?? "green",
          priority: "low" as const,
          dueDate: action.dueDate,
          startTime: action.startTime,
          endTime: action.endTime,
        };
        // Ekleme iyimser: sunucu hatasını veri katmanı "Görev eklenemedi · Tekrar dene" olarak duyurur; burada yalnız yerel
        // doğrulama hatası (ok: false) gelir.
        const result = await saveTask(values);
        if (!result.ok) {
          toast?.showToast({ text: taskFailureToastText("create"), kind: "error", onRetry: () => void addBreak() });
          return false;
        }
        toast?.showToast({
          text: `Yürüyüş eklendi · ${action.startTime}`,
          kind: "done",
          onUndo: () => {
            const created = latestTasks.current.find(
              (task) =>
                !before.has(task.id) &&
                task.title === values.title &&
                task.dueDate === values.dueDate &&
                task.startTime === values.startTime,
            );
            if (!created) {
              toast?.showToast({ text: taskFailureToastText("delete"), kind: "error" });
              return;
            }
            // Eklemeyi geri almak bir silme değildir: "Görev silindi · Geri al" ikinci kez sorulmaz. Silme iyimserdir ve
            // geri alınabilir silmeyi eşzamanlı yazar; aynı tıklamada temizlenir (iki güncelleme tek render'da birleşir).
            const remove = () => {
              const removal = deleteTask(created.id);
              dismissDeletedTask();
              void removal.then((removed) => {
                if (!removed.ok) toast?.showToast({ text: taskFailureToastText("delete"), kind: "error", onRetry: remove });
              });
            };
            remove();
          },
        });
        return true;
      };
      return addBreak();
    },
    [commands, deleteTask, dismissDeletedTask, postpone, saveTask, toast],
  );
}

function SuggestionList({
  ready,
  failed,
  suggestions,
  compact,
  busyId,
  onAction,
}: {
  ready: boolean;
  failed: boolean;
  suggestions: Suggestion[];
  compact?: boolean;
  /** Eylemi süren öneri (düğme meşgul). */
  busyId?: Suggestion["id"] | null;
  /** Verilirse eylemli öneriler düğmesiyle çizilir. */
  onAction?: (suggestion: Suggestion, action: SuggestionAction) => void;
}) {
  if (!ready) {
    return (
      <p className="m-0 text-lm-body">
        {failed ? "Görevlerin okunamadığı için şu an önerim yok." : "Önerilerin hazırlanıyor…"}
      </p>
    );
  }
  return (
    <ul className={cn("m-0 flex list-none flex-col p-0", compact ? "gap-[8px]" : "gap-[12px]")}>
      {suggestions.map((item) => {
        const action = item.action;
        // Görevi değiştiren ya da açan eylemde hedef görev düğmede yazar (kullanıcı neye dokunduğunu bilir).
        const target = action && action.kind !== "add-break" ? action.task.title : null;
        const busy = busyId === item.id;
        return (
          <li key={item.title} className="text-lm-body whitespace-normal">
            <span className="font-semibold">{item.title}.</span> {item.description}
            {action && onAction ? (
              <Chip
                className="mt-[8px] flex max-w-full justify-start text-[var(--pri-text)]"
                aria-label={target ? `${action.label}: ${target}` : action.label}
                aria-busy={busy || undefined}
                disabled={Boolean(busyId)}
                onClick={() => onAction(item, action)}
              >
                <span className="truncate">
                  {busy ? "Bir saniye…" : target ? `${action.label} · ${target}` : action.label}
                </span>
              </Chip>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

type LumiIslandProps = {
  /** bar: mobil üst bar ortası (sabit konum). header: web sayfa başlığında sağa yaslı hap (P3 Bugün). */
  variant: "bar" | "header";
  /** Kapalı başlık: bar varyantında Bugün'de selam, diğer sayfalarda "Lumi". */
  greeting?: boolean;
  /** Yol değişince ada kapanır. */
  resetKey?: string;
  /** bar: soldaki kontrolün genişliği (avatar 44; Gün Akışı'nda "‹ Bugün" daha geniş). Sığmazsa ada sağa kayar. */
  leftControlWidth?: number;
  /** Açık/kapalı bildirimi (ör. üst bar, ada açıkken altında kalan kontrolleri etkisiz yapar). */
  onOpenChange?: (open: boolean) => void;
  className?: string;
};

const OPEN_W = { bar: 358, header: 404 };
const CONTROL_GAP = 12; // bar: avatar/geri ve + ile en az 12 px boşluk

// Lumi önerisi adası: kapalıyken "Selam/Lumi · N öneri" hapı, dokununca genişleyip önerileri gösterir
// ("Lumi'ye sor" → Asistan, "Kapat"). Esc ve dışarı dokunma kapatır, odak tetikleyiciye döner.
export function LumiIsland({
  variant,
  greeting = false,
  resetKey,
  leftControlWidth = 44,
  onOpenChange,
  className,
}: LumiIslandProps) {
  const profile = useDashboardProfile();
  const { ready, failed, suggestions } = useLumiSuggestions();
  const runAction = useSuggestionActionRunner();
  const [busyId, setBusyId] = useState<Suggestion["id"] | null>(null);
  const [open, setOpen] = useState(false);
  // level: 0 tam selam, 1 yalnız selam, 2 "Lumi", 3 ipucusuz "Lumi" (dar ekranda ipucu düşer, aria-label'da kalır).
  const [geo, setGeo] = useState<{ closedW: number; openW: number; level: number; shift: number } | null>(null);
  const [bodyH, setBodyH] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const bodyId = useId();

  const name = firstNameOf(profile?.displayName);
  const hello = useDayGreeting();
  const fullTitle = greeting && hello ? (name ? `${hello}, ${name}` : hello) : "Lumi";
  // Dar ekranda sırayla: tam selam → yalnız selam → "Lumi" → ipucusuz "Lumi" (kırpılmış metin yerine).
  const shortTitle = greeting && hello && name ? hello : "Lumi";
  const tinyTitle = "Lumi";
  const title = !open && geo ? [fullTitle, shortTitle, tinyTitle, tinyTitle][geo.level] : fullTitle;
  const hint = ready ? `${suggestions.length} öneri` : "";
  const showHint = Boolean(hint) && (open || !geo || geo.level < 3);

  // Rota değişince kapan (önceki değeri state'te tutup render sırasında eşitlemek, effect'ten setState'e tercih edilir).
  const [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setOpen(false);
  }

  // Kapalı genişlik = 10 + küre 24 + 10 + başlık + ≥14 + ipucu + 14 (+ 2 kenar; ipucu öğesi 4 px sol dolgu taşır,
  // flex aralığı 10). Bar varyantında yan kontrollere çarpmaz; sığan ilk başlık seçilir. "Lumi" ipucuyla da sığmazsa
  // ipucu düşer (ör. 320 px'te Gün Akışı'nın "‹ Bugün" kontrolü yanında); o da sığmazsa başlık kırpılır.
  useLayoutEffect(() => {
    const measure = () => {
      const box = measureRef.current;
      if (!box) return;
      const [fullEl, shortEl, tinyEl, hintEl, gutterEl] = Array.from(box.children) as HTMLElement[];
      const viewport = document.documentElement.clientWidth;
      // Kabuğun yan boşluğu (--lm-gutter; yatay telefonda güvenli alan payı dahil).
      const gutter = gutterEl?.getBoundingClientRect().width || (viewport >= 640 ? 24 : 16);
      // Kesirli genişlik + 1 px pay: yuvarlanan offsetWidth başlığı alt piksel farkla kırpabiliyordu ("Lu…").
      const width = (el: HTMLElement) => el.getBoundingClientRect().width;
      const base = 10 + 24 + 10 + 14 + 2 + 1;
      const hintW = hint ? 10 + width(hintEl) : 0;
      const max =
        variant === "bar"
          ? viewport - 2 * gutter - leftControlWidth - 44 - 2 * CONTROL_GAP
          : Number.POSITIVE_INFINITY;
      const candidates = [fullEl, shortEl, tinyEl].map((el) => base + hintW + width(el));
      if (hint) candidates.push(base + width(tinyEl));
      const fitting = candidates.findIndex((value) => value <= max);
      const level = fitting >= 0 ? fitting : candidates.length - 1;
      const rounded = Math.ceil(Math.min(max, candidates[level]));
      const openW = variant === "bar" ? Math.min(OPEN_W.bar, viewport - 2 * gutter) : OPEN_W.header;
      // Ortalanmış ada soldaki kontrole çarpacaksa (dar ekranda "‹ Bugün") gerektiği kadar sağa kayar.
      const shift =
        variant === "bar" ? Math.max(0, Math.ceil(gutter + leftControlWidth + CONTROL_GAP - (viewport / 2 - rounded / 2))) : 0;
      setGeo((prev) =>
        prev && prev.closedW === rounded && prev.openW === openW && prev.level === level && prev.shift === shift
          ? prev
          : { closedW: rounded, openW, level, shift },
      );
    };
    measure();
    window.addEventListener("resize", measure);
    let alive = true;
    document.fonts?.ready.then(() => {
      if (alive) measure();
    });
    return () => {
      alive = false;
      window.removeEventListener("resize", measure);
    };
  }, [fullTitle, shortTitle, tinyTitle, hint, variant, leftControlWidth]);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const update = () => setBodyH(body.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(body);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  // Esc, Android geri hareketi (close-request.ts) ve dışarı dokunma kapatır; Esc ve geride odak ada düğmesine döner.
  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      toggleRef.current?.focus();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // preventDefault: Esc kapatma isteği (CloseWatcher) olarak ikinci kez işlenmez.
      event.preventDefault();
      close();
    };
    const handlePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", handleKey);
    document.addEventListener("pointerdown", handlePointer);
    const releaseCloseRequest = watchCloseRequest(close);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("pointerdown", handlePointer);
      releaseCloseRequest();
    };
  }, [open]);

  const width = geo ? (open ? geo.openW : geo.closedW) : undefined;
  const height = open ? 44 + bodyH : 44;

  // Eylem: kullanıcı dokununca çalışır. Sıradakine git ada kapanınca görev detayını açar; değiştiren eylem bitene kadar
  // düğme meşgul kalır, sonra ada kapanır ve sonuç toast'la bildirilir (odak ada düğmesine döner).
  const handleAction = async (suggestion: Suggestion, action: SuggestionAction) => {
    if (busyId) return;
    if (action.kind === "open-next") {
      setOpen(false);
      void runAction(action);
      return;
    }
    setBusyId(suggestion.id);
    await runAction(action);
    setBusyId(null);
    setOpen(false);
    toggleRef.current?.focus();
  };

  const island = (
    <div
      ref={rootRef}
      data-open={open ? "true" : "false"}
      className={cn(
        "glass-control",
        variant === "bar" ? ["lm-glass-chrome", styles.island] : styles.islandHeader,
        variant === "bar" && className,
      )}
      style={{ width: width ?? "max-content", height, marginLeft: geo && !open ? geo.shift : 0 }}
    >
      <span ref={measureRef} aria-hidden="true" className={styles.islandMeasure}>
        <span className={styles.islandTitle}>{fullTitle}</span>
        <span className={styles.islandTitle}>{shortTitle}</span>
        <span className={styles.islandTitle}>{tinyTitle}</span>
        <span className={styles.islandHint}>{hint}</span>
        <span className={styles.islandGutterProbe} />
      </span>
      <button
        ref={toggleRef}
        type="button"
        className={styles.islandToggle}
        aria-label={`${title}${hint ? `, ${hint}` : ""}`}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
      >
        <LumiOrb />
        <span className={styles.islandTitle}>{title}</span>
        {showHint ? (
          <span className={styles.islandHint} style={{ opacity: open ? 0 : 1 }}>
            {hint}
          </span>
        ) : null}
      </button>
      {/* Gövde hep açık genişlikte dizilir: yükseklik ölçümü genişlik geçişinden etkilenmez. Kökün kenarlığı iç gölgedir
          (shell.module.css), iç kutu açık genişliğin tamamıdır. */}
      <div
        ref={bodyRef}
        id={bodyId}
        className={styles.islandBody}
        style={{ width: geo ? geo.openW : undefined }}
        inert={!open}
      >
        <SuggestionList
          ready={ready}
          failed={failed}
          suggestions={suggestions}
          busyId={busyId}
          onAction={handleAction}
        />
        <div className="mt-[12px] flex gap-[8px]">
          <Link
            href={assistantHref}
            className="lm-btn lm-hv"
            style={{ height: 44, borderRadius: 14, padding: "0 16px" }}
            onClick={() => setOpen(false)}
          >
            Lumi&apos;ye sor
          </Link>
          <button
            type="button"
            className="lm-btn2 glass-tint lm-hv"
            style={{ height: 44, borderRadius: 14 }}
            onClick={() => {
              setOpen(false);
              toggleRef.current?.focus();
            }}
          >
            Kapat
          </button>
        </div>
      </div>
    </div>
  );

  if (variant === "bar") return island;
  // Web başlığında yer tutucu kapalı hap kadar yer kaplar; açılınca hap sola doğru büyür (≥1024 için tasarlandı).
  return (
    <div className={cn(styles.islandHeaderWrap, className)} style={geo ? { width: geo.closedW } : undefined}>
      {island}
    </div>
  );
}
