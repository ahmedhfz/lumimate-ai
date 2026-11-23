"use client";

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { useLmReducedMotion } from "@/components/ui/glass";
import { PendingMark, pendingA11yLabel } from "@/components/offline/PendingMark";
import { RecurrenceMark } from "@/components/tasks/RecurrenceMark";
import { taskHex } from "@/components/tasks/task-visuals";
import { recurrenceA11yLabel } from "@/lib/features/tasks/recurrence";
import type { AppTask } from "@/lib/features/tasks/types";
import { usePendingTaskIds } from "@/lib/offline/use-offline";
import { cn } from "@/lib/utils";
import { etaLabel, focusMetaLabel, type FocusPhase } from "./today-model";
import styles from "./today.module.css";

const HOLD_MS = 850;
/** Erken bırakınca "Biraz daha basılı tut" ipucunun süresi. */
const NUDGE_MS = 1500;

// P2/P3 fxMap: tamamlanınca içerik sola bulanıklaşarak çıkar, sıradaki sağdan gelir.
const phaseStyle: Record<FocusPhase, CSSProperties> = {
  idle: {
    opacity: 1,
    transform: "none",
    filter: "none",
    transition: "opacity 480ms ease, transform 620ms var(--ease-premium), filter 480ms ease",
  },
  success: { opacity: 1, transform: "none", filter: "none", transition: "none" },
  out: {
    opacity: 0,
    transform: "translateX(-28px)",
    filter: "blur(8px)",
    transition: "opacity 280ms ease, transform 300ms ease-in, filter 280ms ease",
  },
  in: { opacity: 0, transform: "translateX(28px)", filter: "blur(8px)", transition: "none" },
};

/** Kartın tek başlık stili (görev adı ya da durum): sayfa başlığının bir basamak altında. */
const titleClass = "m-0 text-lm-title2 font-semibold";

const sparkColors = ["#6D4AFF", "#4E8DF7", "#F06AA6", "#F6A23A", "#37C978", "#8670FF", "#6D4AFF", "#4E8DF7"];

type FocusCardProps = {
  /** Gösterilen odak görevi (tamamlama animasyonu sürerken kilitli görev). */
  task: AppTask | null;
  phase: FocusPhase;
  /** Kıvılcımlar dağıldı mı (P2 burst). */
  burst: boolean;
  loading: boolean;
  /** Görev listesi okunamadı: "görev yok" yerine dürüst bir yüklenemedi durumu (yeniden deneme sayfadaki uyarıda). */
  error?: boolean;
  taskCount: number;
  /** Süresi geçmiş açık görev sayısı ("Kaçırılanlar · N" hapı; 0 iken hap yok). */
  missedCount: number;
  /**
   * "Kaçırılanlar" hapı gösterilsin mi (varsayılan evet). Akşam "Günü kapat" girişi varken ya da gün kapatıldıysa
   * gizlenir: aynı görevleri taşıyan iki giriş yan yana durmaz. Kart durumu (ör. "Sırada görev yok") değişmez.
   */
  showMissedPill?: boolean;
  nowMinutes: number | null;
  onComplete: (task: AppTask) => void;
  /** Başlığa dokununca görev detayı. */
  onOpenTask: (task: AppTask) => void;
  /** "Yarına ertele" (ikincil). */
  onPostpone: (task: AppTask) => void;
  /** Erteleme sürüyor (düğme meşgul). */
  postponing: boolean;
  /** "Kaçırılanlar" hapı: listeyi açar (tek tek açma ya da toplu "Yarına taşı"). */
  onOpenMissed: () => void;
  onAddTask: () => void;
};

/**
 * "Sıradaki" odak kartı (P2 mobil / P3 web): başlık (dokununca detay), altında saat aralığı · kategori · öncelik ve kalan
 * süre hapı, "Tamamlamak için basılı tut" butonu, altında "Yarına ertele" ve varsa "Kaçırılanlar · N" hapı. Odak şu an
 * süren ya da en yakın gelecek görevdir (pickFocusTask); süresi geçenler hapta toplanır. Basılı tutma 850 ms; erken
 * bırakınca kısa sarsıntı ve "Biraz daha basılı tut"; klavyede Enter/Boşluk doğrudan tamamlar.
 * Açık görev kalmadıysa "Bugünü tamamladın", yalnız kaçırılanlar kaldıysa "Sırada görev yok" + hap, hiç görev yoksa
 * ilk görevi ekleme çağrısı (başlık + buton, açıklama yok).
 */
export function FocusCard({
  task,
  phase,
  burst,
  loading,
  error = false,
  taskCount,
  missedCount,
  showMissedPill = true,
  nowMinutes,
  onComplete,
  onOpenTask,
  onPostpone,
  postponing,
  onOpenMissed,
  onAddTask,
}: FocusCardProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const endHeadingRef = useRef<HTMLHeadingElement>(null);
  // Odak kartın içindeyken son görev tamamlanırsa basılı tut butonu DOM'dan kalkar ve odak body'ye düşer.
  // Odak kart içinde son kez görüldüyse yeni görünümün başlığına taşınır (klavye/ekran okuyucu yerini kaybetmez).
  const focusInside = useRef(false);
  const view = loading
    ? "loading"
    : error
      ? "error"
      : task
        ? "task"
        : missedCount > 0
          ? "missed"
          : taskCount > 0
            ? "done"
            : "empty";

  useEffect(() => {
    if (view !== "done" && view !== "empty" && view !== "missed") return;
    const active = document.activeElement;
    if (focusInside.current && (!active || active === document.body)) endHeadingRef.current?.focus();
  }, [view]);

  // Işık imleci izler (P2 moveLight); her karede state yerine CSS değişkeni yazılır.
  const moveLight = useCallback((event: PointerEvent<HTMLElement>) => {
    const element = sectionRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    element.style.setProperty("--lx", `${Math.round(event.clientX - rect.left)}px`);
    element.style.setProperty("--ly", `${Math.round(event.clientY - rect.top)}px`);
  }, []);

  return (
    <section
      ref={sectionRef}
      aria-label="Sıradaki görev"
      onPointerMove={moveLight}
      onFocus={() => {
        focusInside.current = true;
      }}
      onBlur={(event) => {
        // Odak bilerek başka bir öğeye geçtiyse unutulur; öğe kaldırıldığı için body'ye düşen odak (relatedTarget null) hariç.
        const next = event.relatedTarget;
        if (next && !event.currentTarget.contains(next)) focusInside.current = false;
      }}
      className={cn(
        "glass-card lm-rise relative overflow-hidden rounded-[24px] p-d-20",
        "md:p-[calc(24px*var(--dS))]",
      )}
      style={{ animationDelay: "180ms", "--lx": "70px", "--ly": "30px" } as CSSProperties}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit]"
        style={{ background: "radial-gradient(260px circle at var(--lx) var(--ly), var(--light) 0%, transparent 62%)" }}
      />
      {loading ? (
        <FocusSkeleton />
      ) : error ? (
        // Hata ve "Tekrar dene" sayfanın üstündeki uyarıda (aynı cümle iki kez yazılmaz); kart yerini durağan, soluk
        // bir taslakla korur. Ekran okuyucu kartta da durumu duyar.
        <FocusSkeleton still label="Görevler yüklenemedi" />
      ) : task ? (
        <FocusTask
          task={task}
          phase={phase}
          burst={burst}
          nowMinutes={nowMinutes}
          onComplete={onComplete}
          onOpenTask={onOpenTask}
          onPostpone={onPostpone}
          postponing={postponing}
          missed={missedCount > 0 && showMissedPill ? <MissedPill count={missedCount} onOpen={onOpenMissed} /> : null}
        />
      ) : missedCount > 0 ? (
        // Açık görevlerin hepsinin saati geçti: odak yok; kaçırılanlar hapı ve yeni görev.
        <div className="lm-rise relative flex flex-col">
          <h2 ref={endHeadingRef} tabIndex={-1} className={cn(titleClass, "outline-none")}>
            Sırada görev yok
          </h2>
          <div className="mt-[16px] flex flex-wrap items-center gap-[10px] md:mt-[18px]">
            {showMissedPill ? <MissedPill count={missedCount} onOpen={onOpenMissed} /> : null}
            <button type="button" className="lm-btn2 glass-tint lm-hv" onClick={onAddTask}>
              Görev ekle
            </button>
          </div>
        </div>
      ) : taskCount > 0 ? (
        <div className="lm-rise relative flex flex-col">
          <h2 ref={endHeadingRef} tabIndex={-1} className={cn(titleClass, "outline-none")}>
            Bugünü tamamladın
          </h2>
          <button
            type="button"
            className="lm-btn2 glass-tint lm-hv mt-[16px] h-[48px] md:mt-[18px] md:self-start md:px-5"
            onClick={onAddTask}
          >
            Görev ekle
          </button>
        </div>
      ) : (
        <div className="lm-rise relative flex flex-col">
          <h2 ref={endHeadingRef} tabIndex={-1} className={cn(titleClass, "outline-none")}>
            Bugün için görev yok
          </h2>
          <button
            type="button"
            className="lm-btn lm-hv mt-[16px] md:mt-[18px] md:self-start"
            onClick={onAddTask}
          >
            Görev ekle
          </button>
        </div>
      )}
    </section>
  );
}

/** Yükleniyor (nabız atar) ya da `still`: veri yok, kart yerini durağan ve daha soluk taslakla korur (hata durumu). */
function FocusSkeleton({ still = false, label = "Görevler yükleniyor…" }: { still?: boolean; label?: string }) {
  const bar = cn("bg-lm-track", still ? "opacity-60" : "motion-safe:animate-pulse");
  return (
    <div role={still ? undefined : "status"} className="relative">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="flex flex-col gap-[12px]">
        <span className={cn("h-[24px] w-[72%] rounded-full", bar)} />
        <span className={cn("h-[14px] w-[46%] rounded-full", bar)} />
        <span className={cn("mt-[4px] h-[54px] w-full rounded-[16px]", bar)} />
      </div>
    </div>
  );
}

/**
 * "Kaçırılanlar · N": süresi geçmiş açık görevler; dokununca liste (tek tek açma ya da toplu "Yarına taşı"). Yanındaki
 * ikincil düğmeyle ("Yarına ertele", "Görev ekle") aynı yükseklikte (44 px).
 */
function MissedPill({ count, onOpen }: { count: number; onOpen: () => void }) {
  return (
    <button
      type="button"
      className={cn("lm-chip lm-hv h-[44px] gap-[6px] border-0 bg-lm-warn-soft pl-[14px] pr-[12px]", styles.warnInk)}
      aria-haspopup="dialog"
      aria-label={`Kaçırılanlar: ${count} görev. Listeyi aç`}
      onClick={onOpen}
    >
      <SolarIcon name="history" size={16} />
      Kaçırılanlar · {count}
      <SolarIcon name="alt-arrow-right" size={14} />
    </button>
  );
}

function FocusTask({
  task,
  phase,
  burst,
  nowMinutes,
  onComplete,
  onOpenTask,
  onPostpone,
  postponing,
  missed,
}: {
  task: AppTask;
  phase: FocusPhase;
  burst: boolean;
  nowMinutes: number | null;
  onComplete: (task: AppTask) => void;
  onOpenTask: (task: AppTask) => void;
  onPostpone: (task: AppTask) => void;
  postponing: boolean;
  /** "Kaçırılanlar · N" hapı (yoksa null). */
  missed: ReactNode;
}) {
  const reduceMotion = useLmReducedMotion();
  const [holding, setHolding] = useState(false);
  // Erken bırakma ipucu: "Biraz daha basılı tut" (1,5 sn) ve kısa sarsıntı (hareket azaltmada yok). Sayaç her erken
  // bırakışta artar; sarsıntı sınıfı iki eş keyframe arasında değişir ki art arda bırakışta yeniden oynasın.
  const [nudge, setNudge] = useState(0);
  const [nudgeVisible, setNudgeVisible] = useState(false);
  const holdTimer = useRef<number | null>(null);
  const nudgeTimer = useRef<number | null>(null);
  // Enter'ın click'i keydown'da üretilir: tuş basılı tutulunca işletim sisteminin otomatik tekrarı her keydown'da yeni
  // bir click (detail=0) doğurur ve animasyon bitince sıradaki görev de tamamlanırdı. Tuş bırakılana kadar tek basış.
  const enterHeld = useRef(false);
  const hintId = useId();
  const success = phase === "success";
  const busy = phase !== "idle";

  const clearHold = useCallback(() => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
    holdTimer.current = null;
  }, []);

  const clearNudge = useCallback(() => {
    if (nudgeTimer.current !== null) window.clearTimeout(nudgeTimer.current);
    nudgeTimer.current = null;
  }, []);

  useEffect(
    () => () => {
      clearHold();
      clearNudge();
    },
    [clearHold, clearNudge],
  );

  const holdStart = (event: PointerEvent<HTMLButtonElement>) => {
    if (busy || event.button > 0) return;
    clearNudge();
    setNudgeVisible(false);
    setHolding(true);
    clearHold();
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = null;
      setHolding(false);
      onComplete(task);
    }, HOLD_MS);
  };

  // Parmak kayması ya da sayfa kaydırması (pointerleave / pointercancel): sessizce vazgeçilir, dolgu geri sarar.
  const holdCancel = () => {
    if (!holding) return;
    clearHold();
    setHolding(false);
  };

  // Süre dolmadan bırakıldı: dolgu yavaşça geri sarar, kısa titreşim ve ipucu (kısa dokunuş sessiz kalmaz).
  const holdRelease = () => {
    if (!holding) return;
    const early = holdTimer.current !== null;
    clearHold();
    setHolding(false);
    if (!early) return;
    navigator.vibrate?.(10);
    setNudge((value) => value + 1);
    setNudgeVisible(true);
    clearNudge();
    nudgeTimer.current = window.setTimeout(() => {
      nudgeTimer.current = null;
      setNudgeVisible(false);
    }, NUDGE_MS);
  };

  const nudging = nudgeVisible && !holding && !success;
  const label = success
    ? `Tamamlandı · +${task.xpReward} XP`
    : holding
      ? "Bırakma…"
      : nudging
        ? "Biraz daha basılı tut"
        : "Tamamlamak için basılı tut";
  const eta = nowMinutes === null ? null : etaLabel(task, nowMinutes);
  // Çevrimdışı eklenen görev gönderilene kadar "bekliyor" işareti taşır.
  const pending = usePendingTaskIds().has(task.id);

  return (
    <>
      <div className="relative" style={phaseStyle[phase]}>
        {/* Üst satır: kartın ne olduğu ("Sıradaki") ve kalan süre. */}
        <div className="mb-[10px] flex min-h-[24px] items-center justify-between gap-[10px]">
          <p className="m-0 inline-flex items-center gap-[8px] text-lm-footnote font-medium text-lm-ink2">
            <span aria-hidden="true" className="h-[8px] w-[8px] rounded-full" style={{ background: taskHex(task) }} />
            Sıradaki
          </p>
          {eta ? (
            <span className="flex-none rounded-full bg-lm-pri-soft px-[10px] py-[3px] text-lm-caption font-medium text-lm-pri-text">
              {eta}
            </span>
          ) : null}
        </div>
        <h2 className={cn(titleClass, "break-words")}>
          {/* Başlık görev detayını açar (listelerdeki satır gibi). Dikey dolgu ve eşit eksi pay: görünüm aynı kalır,
              tek satırlık kısa başlıkta da dokunma alanı 44 px olur. */}
          <button
            type="button"
            className="lm-hv -mx-[4px] -my-[7px] rounded-[10px] px-[4px] py-[7px] text-left [font:inherit] [overflow-wrap:anywhere]"
            aria-haspopup="dialog"
            aria-label={`${task.title}${recurrenceA11yLabel(task)}${pendingA11yLabel(pending)}. Ayrıntıları aç`}
            disabled={busy}
            onClick={() => onOpenTask(task)}
          >
            {task.title}
          </button>
        </h2>
        <p className="m-0 mt-[6px] flex min-w-0 items-center gap-[6px] text-lm-body text-lm-ink2">
          <RecurrenceMark task={task} size={16} />
          <span className="min-w-0">{focusMetaLabel(task)}</span>
          <PendingMark pending={pending} />
        </p>
      </div>
      <div className="relative mt-[18px]">
        {success ? (
          <>
            <span
              aria-hidden="true"
              className="absolute right-[18px] top-[-10px] z-[2] text-lm-body font-semibold text-[var(--pri-text)]"
              style={{ animation: "lmFloat 1200ms var(--ease-premium) both" }}
            >
              +{task.xpReward} XP
            </span>
            {sparkColors.map((color, index) => {
              const angle = (-160 + index * (140 / 7)) * (Math.PI / 180);
              const radius = 60 + (index % 3) * 18;
              const delay = (index % 4) * 25;
              return (
                <span
                  key={index}
                  aria-hidden="true"
                  className="absolute left-1/2 top-[28px] z-[2] h-[7px] w-[7px] rounded-full"
                  style={{
                    background: color,
                    transform: burst
                      ? `translate(${Math.round(Math.cos(angle) * radius)}px, ${Math.round(Math.sin(angle) * radius)}px) scale(0.4)`
                      : "translate(0, 0) scale(1)",
                    opacity: burst ? 0 : 1,
                    transition: `transform 900ms ${delay}ms var(--ease-premium), opacity 900ms ${delay}ms ease`,
                  }}
                />
              );
            })}
          </>
        ) : null}
        <button
          type="button"
          className={cn(
            styles.holdButton,
            "h-[54px] rounded-[16px]",
            nudging && !reduceMotion && (nudge % 2 === 0 ? styles.holdNudgeA : styles.holdNudgeB),
          )}
          style={{ background: success ? "#17133A" : "#6D4AFF", transform: holding ? "scale(0.97)" : undefined }}
          aria-label={`${task.title}: tamamlamak için basılı tut`}
          aria-describedby={hintId}
          aria-disabled={busy || undefined}
          onPointerDown={holdStart}
          onPointerUp={holdRelease}
          onPointerLeave={holdCancel}
          onPointerCancel={holdCancel}
          onContextMenu={(event) => event.preventDefault()}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            if (event.repeat || enterHeld.current) {
              event.preventDefault();
              return;
            }
            enterHeld.current = true;
          }}
          onKeyUp={(event) => {
            if (event.key === "Enter") enterHeld.current = false;
          }}
          onBlur={() => {
            enterHeld.current = false;
          }}
          onClick={(event) => {
            // Klavye (Enter/Boşluk) tıklaması detail=0 gelir: basılı tutma yerine doğrudan tamamlar.
            if (event.detail === 0 && !busy) onComplete(task);
          }}
        >
          <span
            aria-hidden="true"
            className="absolute bottom-0 left-0 top-0"
            style={{
              width: holding || success ? "100%" : "0%",
              background: "rgba(255, 255, 255, 0.24)",
              // Bırakınca dolgu bulunduğu yerden yavaşça geri sarar.
              transition: holding ? `width ${HOLD_MS}ms linear` : success ? "none" : "width 560ms var(--ease-premium)",
            }}
          />
          <span aria-hidden="true" className="relative inline-flex items-center justify-center gap-[8px]">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ width: success ? 20 : 0, transition: "width 300ms var(--ease-premium)" }}
            >
              <path
                d="M20 6 9 17l-5-5"
                style={{
                  strokeDasharray: 24,
                  strokeDashoffset: success ? 0 : 24,
                  transition: "stroke-dashoffset 450ms 120ms var(--ease-premium)",
                }}
              />
            </svg>
            {label}
          </span>
        </button>
        <span id={hintId} className="sr-only">
          Klavyede Enter ya da Boşluk ile hemen tamamlanır.
        </span>
      </div>
      <div className="relative mt-[12px] flex flex-wrap items-center justify-between gap-[8px]" style={phaseStyle[phase]}>
        <button
          type="button"
          className="lm-btn2 glass-tint lm-hv gap-[6px] pl-[14px] pr-[16px]"
          aria-label={`${task.title}: yarına ertele`}
          aria-busy={postponing || undefined}
          disabled={busy || postponing}
          onClick={() => onPostpone(task)}
        >
          <SolarIcon name="calendar" size={16} />
          {postponing ? "Erteleniyor…" : "Yarına ertele"}
        </button>
        {missed}
      </div>
    </>
  );
}
