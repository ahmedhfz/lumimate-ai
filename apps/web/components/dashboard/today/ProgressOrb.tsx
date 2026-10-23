"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";
import { CountUp } from "./CountUp";
import { orbTicks } from "./today-model";
import styles from "./today.module.css";

type ProgressOrbProps = {
  /** 0–1 gerçek oran (sıvı seviyesi). */
  ratio: number;
  /** Hedef yüzde (tam sayı); etiket 0'dan buna sayar. */
  percent: number;
  doneCount: number;
  taskCount: number;
  /** Giriş animasyonu: false iken sıvı boş başlar (P2 levelReady). */
  ready: boolean;
  /** Görev listesinin durumu: yüklenirken ya da hata varken yüzde ve sayı yerine "—" gösterilir (yanıltıcı %0 yok). */
  status?: "ready" | "loading" | "error";
  /** Tamamlama anında küre çevresinde halka atımı (P2 pulse). */
  pulse?: boolean;
  /** Mobil: küre arka planın üstünde, kendi bulanıklığı var. Web: cam kartın içinde, bulanıklık yok. */
  glassy?: boolean;
};

// P2/P3 sıvı küre: 224 px kutu, çevrede görev işaretleri, 176 px küre içinde iki dalga katmanı ve yüzde etiketi.
export function ProgressOrb({
  ratio,
  percent,
  doneCount,
  taskCount,
  ready,
  status = "ready",
  pulse = false,
  glassy = false,
}: ProgressOrbProps) {
  const id = useId().replace(/:/g, "");
  const ticks = orbTicks(taskCount, doneCount);
  const liquidY = ready ? Math.round(176 * (1 - ratio) - 12) : 186;

  return (
    <div className="relative h-[224px] w-[224px] flex-none">
      {ticks.map((tick, index) => (
        <span
          key={index}
          aria-hidden="true"
          className="absolute h-[9px] w-[9px] rounded-full"
          style={{
            left: tick.x,
            top: tick.y,
            background: tick.done ? "#6D4AFF" : "var(--tint)",
            boxShadow: tick.done
              ? "0 0 0 2px rgba(255, 255, 255, 0.9), 0 0 14px rgba(109, 74, 255, 0.8)"
              : "inset 0 0 0 1px var(--track)",
            transition: "background 500ms ease, box-shadow 500ms ease",
          }}
        />
      ))}
      {pulse ? (
        <span
          aria-hidden="true"
          className="absolute left-[24px] top-[24px] h-[176px] w-[176px] rounded-full"
          style={{
            border: "2px solid var(--glass-hi)",
            boxShadow: "0 0 24px rgba(109, 74, 255, 0.5)",
            animation: "lmPulse 1100ms var(--ease-premium) both",
          }}
        />
      ) : null}
      <div className={cn("absolute left-[24px] top-[24px] h-[176px] w-[176px]", styles.orbBreath)}>
        <div className={cn(styles.orbSphere, glassy && styles.orbSphereGlass)}>
          <div aria-hidden="true" className={styles.orbLiquid} style={{ transform: `translateY(${liquidY}px)` }}>
            <svg
              width="352"
              height="230"
              viewBox="0 0 352 230"
              className="absolute left-0 top-0"
              style={{ opacity: 0.6, animation: "lmWave 7s linear infinite reverse" }}
            >
              <defs>
                <linearGradient id={`${id}-back`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#4E8DF7" />
                  <stop offset="1" stopColor="#6D4AFF" />
                </linearGradient>
              </defs>
              <path d="M0 14 Q 44 2 88 14 T 176 14 T 264 14 T 352 14 V 230 H 0 Z" fill={`url(#${id}-back)`} />
            </svg>
            <svg
              width="352"
              height="230"
              viewBox="0 0 352 230"
              className="absolute left-0 top-[6px]"
              style={{ opacity: 0.88, animation: "lmWave 4.6s linear infinite" }}
            >
              <defs>
                <linearGradient id={`${id}-front`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#8670FF" />
                  <stop offset="0.55" stopColor="#6D4AFF" />
                  <stop offset="1" stopColor="#4A2FD0" />
                </linearGradient>
              </defs>
              <path d="M0 12 Q 44 0 88 12 T 176 12 T 264 12 T 352 12 V 230 H 0 Z" fill={`url(#${id}-front)`} />
            </svg>
          </div>
          <span
            aria-hidden="true"
            className="absolute left-[24px] top-[16px] h-[44px] w-[84px] rounded-full"
            style={{
              background: "radial-gradient(ellipse, rgba(255, 255, 255, 0.85) 0%, rgba(255, 255, 255, 0) 70%)",
              transform: "rotate(-28deg)",
            }}
          />
          <span
            aria-hidden="true"
            className="absolute left-[70px] top-[128px] h-[34px] w-[80px] rounded-full"
            style={{ background: "radial-gradient(ellipse, rgba(255, 255, 255, 0.42) 0%, rgba(255, 255, 255, 0) 70%)" }}
          />
          <div className="absolute inset-0 grid place-items-center">
            <p
              className={cn(
                "glass-tint m-0 flex flex-col items-center gap-[2px] rounded-[22px] px-[16px] pb-[9px] pt-[6px]",
                styles.orbLabel,
              )}
              style={{ boxShadow: "inset 0 1px 0 var(--glass-hi), 0 8px 20px -8px rgba(65, 40, 130, 0.35)" }}
            >
              {status === "ready" ? (
                <>
                  <span className="text-[40px] font-[650] leading-[50px] tracking-[-0.04em]">
                    %<CountUp value={ready ? percent : 0} />
                  </span>
                  <span className={cn("lm-mut text-[12px] font-semibold leading-4", styles.orbSub)}>
                    {doneCount} / {taskCount} görev<span className="sr-only"> tamamlandı</span>
                  </span>
                </>
              ) : (
                <>
                  <span aria-hidden="true" className="text-[40px] font-[650] leading-[50px] tracking-[-0.04em]">
                    —
                  </span>
                  <span className={cn("lm-mut text-[12px] font-semibold leading-4", styles.orbSub)}>
                    <span className="sr-only">Görevler </span>
                    {status === "error" ? "yüklenemedi" : "yükleniyor…"}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
