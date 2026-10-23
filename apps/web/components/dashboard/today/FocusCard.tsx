"use client";

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";
import { etaLabel, focusMetaLabel, timeRangeLabel, type FocusPhase } from "./today-model";
import styles from "./today.module.css";

const HOLD_MS = 850;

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
  doneCount: number;
  taskCount: number;
  nowMinutes: number | null;
  onComplete: (task: AppTask) => void;
  onAddTask: () => void;
};

/**
 * "Sıradaki" odak kartı (P2 mobil / P3 web): saat aralığı, kalan süre, başlık, kategori · süre · öncelik ve
 * "Tamamlamak için basılı tut" butonu. Basılı tutma 850 ms; klavyede Enter/Boşluk doğrudan tamamlar.
 * Görev kalmadıysa "Bugünü tamamladın", hiç görev yoksa ilk görevi ekleme çağrısı.
 */
export function FocusCard({
  task,
  phase,
  burst,
  loading,
  error = false,
  doneCount,
  taskCount,
  nowMinutes,
  onComplete,
  onAddTask,
}: FocusCardProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const endHeadingRef = useRef<HTMLHeadingElement>(null);
  // Odak kartın içindeyken son görev tamamlanırsa basılı tut butonu DOM'dan kalkar ve odak body'ye düşer.
  // Odak kart içinde son kez görüldüyse yeni görünümün başlığına taşınır (klavye/ekran okuyucu yerini kaybetmez).
  const focusInside = useRef(false);
  const view = loading ? "loading" : error ? "error" : task ? "task" : taskCount > 0 ? "done" : "empty";

  useEffect(() => {
    if (view !== "done" && view !== "empty") return;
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
        "glass-card lm-rise relative overflow-hidden rounded-[30px] p-d-20",
        "md:rounded-[32px] md:p-[calc(26px*var(--dS))]",
        // Görev yok / yüklenemedi: altında "Sonra" listesi olmadığı için ≥768'de kolonu ("Günün ilerlemesi" kartının
        // boyu) doldurur, içerik dikeyde ortalanır; yanında boş bir delik kalmaz.
        (view === "empty" || view === "error") && "md:flex md:flex-1 md:flex-col md:justify-center",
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
        <div className="relative flex flex-col gap-d-6">
          <p className="lm-cap">Sıradaki</p>
          <h2 className="m-0 text-[23px] font-[650] leading-7 tracking-[-0.025em] md:text-[28px] md:leading-[34px] md:tracking-[-0.03em]">
            Görevlerin yüklenemedi
          </h2>
          <p className="lm-sub m-0">Bağlantı düzelince sıradaki görevin burada görünür.</p>
        </div>
      ) : task ? (
        <FocusTask task={task} phase={phase} burst={burst} nowMinutes={nowMinutes} onComplete={onComplete} />
      ) : taskCount > 0 ? (
        <div className="lm-rise relative flex flex-col gap-d-6">
          <p className="lm-cap">Gün tamam</p>
          <h2
            ref={endHeadingRef}
            tabIndex={-1}
            className="m-0 text-[23px] font-[650] leading-7 tracking-[-0.025em] outline-none md:text-[28px] md:leading-[34px] md:tracking-[-0.03em]"
          >
            Bugünü tamamladın
          </h2>
          <p className="lm-sub m-0">
            {doneCount} / {taskCount} görev · seri devam ediyor
          </p>
          <button
            type="button"
            className="lm-btn2 glass-tint lm-hv mt-[10px] h-[48px] rounded-[16px] md:mt-3 md:self-start md:px-5"
            onClick={onAddTask}
          >
            Görev ekle
          </button>
        </div>
      ) : (
        <div className="lm-rise relative flex flex-col gap-d-6">
          <p className="lm-cap">Bugün</p>
          <h2
            ref={endHeadingRef}
            tabIndex={-1}
            className="m-0 text-[23px] font-[650] leading-7 tracking-[-0.025em] outline-none md:text-[28px] md:leading-[34px] md:tracking-[-0.03em]"
          >
            Bugün için görev yok
          </h2>
          <p className="lm-sub m-0">İlk görevini ekle; günün akışı burada başlasın.</p>
          <button
            type="button"
            className="lm-btn lm-hv mt-[10px] h-[52px] md:mt-3 md:self-start"
            onClick={onAddTask}
          >
            Görev ekle
          </button>
        </div>
      )}
    </section>
  );
}

function FocusSkeleton() {
  return (
    <div role="status" className="relative">
      <span className="sr-only">Görevler yükleniyor…</span>
      <div aria-hidden="true" className="flex flex-col gap-[12px]">
        <span className="h-[14px] w-[46%] rounded-full bg-lm-track motion-safe:animate-pulse" />
        <span className="h-[26px] w-[72%] rounded-full bg-lm-track motion-safe:animate-pulse" />
        <span className="h-[14px] w-[38%] rounded-full bg-lm-track motion-safe:animate-pulse" />
        <span className="mt-[4px] h-[56px] w-full rounded-[20px] bg-lm-track motion-safe:animate-pulse md:h-[58px]" />
      </div>
    </div>
  );
}

function FocusTask({
  task,
  phase,
  burst,
  nowMinutes,
  onComplete,
}: {
  task: AppTask;
  phase: FocusPhase;
  burst: boolean;
  nowMinutes: number | null;
  onComplete: (task: AppTask) => void;
}) {
  const [holding, setHolding] = useState(false);
  const holdTimer = useRef<number | null>(null);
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

  useEffect(() => clearHold, [clearHold]);

  const holdStart = (event: PointerEvent<HTMLButtonElement>) => {
    if (busy || event.button > 0) return;
    setHolding(true);
    clearHold();
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = null;
      setHolding(false);
      onComplete(task);
    }, HOLD_MS);
  };

  const holdEnd = () => {
    if (!holding) return;
    clearHold();
    setHolding(false);
  };

  const label = success ? `Tamamlandı · +${task.xpReward} XP` : holding ? "Bırakma…" : "Tamamlamak için basılı tut";
  const eta = nowMinutes === null ? null : etaLabel(task, nowMinutes);

  return (
    <>
      <div className="relative" style={phaseStyle[phase]}>
        {/* Dar ekranda (320) saat aralığı kırpılmaz: kalan süre hapı alt satıra geçer. */}
        <div className="flex flex-wrap items-center justify-between gap-x-[10px] gap-y-[6px]">
          <p className="lm-cap min-w-0">Sıradaki · {timeRangeLabel(task)}</p>
          {eta ? (
            <span className="glass-tint flex-none rounded-full px-[9px] py-[4px] text-[12px] font-semibold leading-4 md:px-[10px]">
              {eta}
            </span>
          ) : null}
        </div>
        <h2 className="m-0 mt-[12px] break-words text-[23px] font-[650] leading-7 tracking-[-0.025em] md:mt-[14px] md:text-[28px] md:leading-[34px] md:tracking-[-0.03em]">
          {task.title}
        </h2>
        <p className="lm-sub md:text-[15px]">{focusMetaLabel(task)}</p>
      </div>
      <div className="relative mt-[16px] md:mt-[20px]">
        {success ? (
          <>
            <span
              aria-hidden="true"
              className="absolute right-[18px] top-[-10px] z-[2] text-[15px] font-bold text-[var(--pri-text)]"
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
                    boxShadow: `0 0 10px ${color}`,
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
          className={cn(styles.holdButton, "h-[56px] rounded-[20px] md:h-[58px]")}
          style={{ background: success ? "#17133A" : "#6D4AFF", transform: holding ? "scale(0.97)" : undefined }}
          aria-label={`${task.title}: tamamlamak için basılı tut`}
          aria-describedby={hintId}
          aria-disabled={busy || undefined}
          onPointerDown={holdStart}
          onPointerUp={holdEnd}
          onPointerLeave={holdEnd}
          onPointerCancel={holdEnd}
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
            className="absolute left-[10%] right-[10%] top-[2px] h-[22px] rounded-full"
            style={{ background: "linear-gradient(180deg, rgba(255, 255, 255, 0.4), rgba(255, 255, 255, 0))" }}
          />
          <span
            aria-hidden="true"
            className="absolute bottom-0 left-0 top-0"
            style={{
              width: holding || success ? "100%" : "0%",
              background: "rgba(255, 255, 255, 0.24)",
              transition: holding ? `width ${HOLD_MS}ms linear` : success ? "none" : "width 260ms ease",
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
    </>
  );
}
