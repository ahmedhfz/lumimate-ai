"use client";

import { useState, type CSSProperties } from "react";
import { isTaskDateKey } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { useUserMeta } from "@/components/onboarding/OnboardingContext";
import { IconButton } from "@/components/ui/glass";
import styles from "./today.module.css";

const DISMISS_KEY = "lumimate:birthday-dismissed";

// Konfeti (P2/P3): 8 parça, kartın üstünden düşer; 3 tur sonra durur.
const confetti = [
  { left: "8%", w: 5, h: 9, color: "#F06AA6", tx: 6, rot: 180, dur: 2400, delay: 0 },
  { left: "19.5%", w: 6, h: 12, color: "#6D4AFF", tx: -8, rot: 220, dur: 2660, delay: 170 },
  { left: "31%", w: 7, h: 10, color: "#F6A23A", tx: 10, rot: 260, dur: 2920, delay: 340 },
  { left: "42.5%", w: 5, h: 13, color: "#4E8DF7", tx: -12, rot: 300, dur: 3180, delay: 510 },
  { left: "54%", w: 6, h: 11, color: "#37C978", tx: 14, rot: 340, dur: 2400, delay: 680 },
  { left: "65.5%", w: 7, h: 9, color: "#8670FF", tx: -16, rot: 380, dur: 2660, delay: 850 },
  { left: "77%", w: 5, h: 12, color: "#F06AA6", tx: 18, rot: 420, dur: 2920, delay: 1020 },
  { left: "88.5%", w: 6, h: 10, color: "#F6A23A", tx: -20, rot: 460, dur: 3180, delay: 1190 },
];

function isLeapYear(year: number) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Doğum günü bugün mü (Europe/Istanbul günü)? 29 Şubat doğumlular artık yıl olmayan yıllarda 28 Şubat'ta kutlanır. */
export function isBirthdayToday(birthDate: string | null, todayKey: string): boolean {
  if (!birthDate || !isTaskDateKey(birthDate) || !isTaskDateKey(todayKey)) return false;
  const birthMonthDay = birthDate.slice(5);
  const todayMonthDay = todayKey.slice(5);
  if (birthMonthDay === todayMonthDay) return true;
  return birthMonthDay === "02-29" && todayMonthDay === "02-28" && !isLeapYear(Number(todayKey.slice(0, 4)));
}

function readDismissed(todayKey: string) {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === todayKey;
  } catch {
    return false;
  }
}

/**
 * Doğum günü kartı: yalnız kullanıcının doğum gününde (auth meta verisindeki birth_date, İstanbul bugünü).
 * "Kutlamayı kapat" o gün için bu tarayıcıda hatırlanır.
 */
export function BirthdayCard({ firstName, todayKey }: { firstName: string; todayKey: string }) {
  const { meta, loading } = useUserMeta();
  const [dismissedDay, setDismissedDay] = useState<string | null>(null);

  if (loading || !isBirthdayToday(meta.birthDate, todayKey)) return null;
  if (dismissedDay === todayKey || readDismissed(todayKey)) return null;

  const age = Number(todayKey.slice(0, 4)) - Number(meta.birthDate?.slice(0, 4));

  const dismiss = () => {
    setDismissedDay(todayKey);
    try {
      window.localStorage.setItem(DISMISS_KEY, todayKey);
    } catch {
      // Depolama kapalıysa kart yalnız bu oturumda kapanır.
    }
  };

  return (
    <section
      aria-label="Doğum günü"
      className="glass-card lm-rise relative mt-[12px] flex items-center gap-[12px] overflow-hidden rounded-[24px] py-[12px] pl-[12px] pr-[6px] md:mt-0 lg:gap-[14px] lg:rounded-[26px] lg:py-[calc(14px*var(--dS))] lg:pl-[calc(16px*var(--dS))] lg:pr-[calc(8px*var(--dS))]"
      style={{ animationDelay: "40ms" }}
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-0">
        {confetti.map((piece, index) => (
          <span
            key={index}
            className="absolute top-0 rounded-[2px]"
            style={
              {
                left: piece.left,
                width: piece.w,
                height: piece.h,
                background: piece.color,
                "--tx": `${piece.tx}px`,
                "--rot": `${piece.rot}deg`,
                animation: `lmConfetti ${piece.dur}ms ease-in ${piece.delay}ms 3 both`,
              } as CSSProperties
            }
          />
        ))}
      </span>
      <span
        aria-hidden="true"
        className={`relative grid h-[46px] w-[46px] flex-none place-items-center rounded-full text-[var(--on-pri)] lg:h-[48px] lg:w-[48px] ${styles.birthdayBreath}`}
        style={{
          background: "linear-gradient(140deg, #F06AA6, #6D4AFF)",
          boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.45), 0 10px 22px -10px rgba(240, 106, 166, 0.9)",
        }}
      >
        <SolarIcon name="gift" size={24} />
      </span>
      <span className="relative block min-w-0 flex-1">
        <span className="block text-lm-headline font-semibold">
          İyi ki doğdun{firstName ? `, ${firstName}` : ""}!
        </span>
        {/* Tek kısa cümle: yaş biliniyorsa kutlama, bilinmiyorsa iyi dilek. */}
        <span className="mt-[2px] block text-lm-footnote text-lm-ink2">
          {age > 0 ? `${age}. yaşın kutlu olsun.` : "Bugün kendine iyi bak."}
        </span>
      </span>
      <IconButton label="Kutlamayı kapat" variant="plain" className="relative text-lm-ink2" onClick={dismiss}>
        <SolarIcon name="close" size={18} />
      </IconButton>
    </section>
  );
}
