"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import Link from "next/link";
import { buildSuggestions, type Suggestion } from "@/lib/dashboard-data";
import { useDashboardProfile, useDashboardTasks } from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import styles from "./shell.module.css";

// Lumi: kural tabanlı öneriler (buildSuggestions) için ortak parçalar. Mobil üst bardaki ada (P2), webde Bugün
// başlığındaki hap (P3 .lm-pill; Bugün sayfası kullanır) ve kenar çubuğundaki "Lumi önerisi" kartı buradan beslenir.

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
 * Lumi küresi: dönen konik gradyan + parlama (dekoratif). Varsayılanlar kabuğun 24 px küresidir (üst bar adası, kenar
 * çubuğu önerisi) ve boyuta oranlanır; prototipte ölçüleri farklı olan küreler glare / bleed / spinSeconds / style verir.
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
  const ready = todayRangeStatus === "ready";
  // Okuma hatası "yükleniyor" gibi gösterilmez; sayfadaki "Görevler yüklenemedi" notuyla çelişmesin.
  const failed = todayRangeStatus === "error";
  const suggestions = useMemo(() => (ready ? buildSuggestions(todayRangeTasks) : []), [ready, todayRangeTasks]);
  return { ready, failed, suggestions };
}

function SuggestionList({
  ready,
  failed,
  suggestions,
  compact,
}: {
  ready: boolean;
  failed: boolean;
  suggestions: Suggestion[];
  compact?: boolean;
}) {
  if (!ready) {
    return (
      <p className="m-0 text-[15px] font-medium leading-[22px]">
        {failed ? "Görevlerin okunamadığı için şu an önerim yok." : "Görevlerin yüklenince önerilerin burada görünecek."}
      </p>
    );
  }
  return (
    <ul className={cn("m-0 flex list-none flex-col p-0", compact ? "gap-[8px]" : "gap-[10px]")}>
      {suggestions.map((item) => (
        <li key={item.title} className="text-[15px] font-medium leading-[22px] whitespace-normal">
          <span className="font-[650]">{item.title}.</span> {item.description}
        </li>
      ))}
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

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggleRef.current?.focus();
    };
    const handlePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", handleKey);
    document.addEventListener("pointerdown", handlePointer);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("pointerdown", handlePointer);
    };
  }, [open]);

  const width = geo ? (open ? geo.openW : geo.closedW) : undefined;
  const height = open ? 44 + bodyH : 44;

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
      {/* Gövde hep açık genişlikte dizilir: yükseklik ölçümü genişlik geçişinden etkilenmez. */}
      <div
        ref={bodyRef}
        id={bodyId}
        className={styles.islandBody}
        style={{ width: geo ? geo.openW - 2 : undefined }}
        inert={!open}
      >
        <SuggestionList ready={ready} failed={failed} suggestions={suggestions} />
        <div className="mt-[12px] flex gap-[8px]">
          <Link
            href={assistantHref}
            className="lm-btn lm-hv"
            style={{ height: 44, borderRadius: 14, padding: "0 16px", fontSize: 14 }}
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

/** Kenar çubuğundaki "Lumi önerisi" kartı (P3 .lm-side-tip); cam kart içinde tint yüzey. */
export function LumiTipCard({ showAsk }: { showAsk: boolean }) {
  const { ready, failed, suggestions } = useLumiSuggestions();
  const tip = suggestions[0];
  return (
    <section
      aria-label="Lumi önerisi"
      className="glass-tint flex flex-col gap-[10px] rounded-[22px] p-[14px]"
      style={{ boxShadow: "inset 0 1px 0 var(--glass-hi)" }}
    >
      <div className="flex items-center gap-[8px]">
        <LumiOrb />
        <span className="text-[13px] font-[650]">Lumi önerisi</span>
      </div>
      <p className="m-0 text-[13px] font-medium leading-[19px]">
        {ready
          ? tip
            ? tip.description
            : "Bugün için yeni önerim yok; ritmini koru."
          : failed
            ? "Görevlerin okunamadığı için şu an önerim yok."
            : "Önerilerin hazırlanıyor…"}
      </p>
      {showAsk ? (
        <Link
          href={assistantHref}
          className="lm-hv inline-flex h-[44px] items-center gap-[6px] self-start rounded-[14px] px-[14px] text-[13px] font-[650] text-[var(--pri-text)]"
          style={{ background: "var(--pri-soft)" }}
        >
          Lumi&apos;ye sor
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24">
            <path
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.5"
              d="M6 18L18 6M18 15V6H9"
            />
          </svg>
        </Link>
      ) : null}
    </section>
  );
}
