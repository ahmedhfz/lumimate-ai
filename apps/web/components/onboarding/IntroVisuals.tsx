"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { MacroVial, KcalRing, MiniWaterGlass } from "@/components/nutrition/vessels";
import { LiquidTube, useLmReducedMotion } from "@/components/ui/glass";
import {
  birthYearBounds,
  daysInMonth,
  MONTH_NAMES,
  type BirthParts,
} from "@/lib/onboarding/birth-date";
import { GOAL_STEPS, stepGoalValue } from "@/lib/features/nutrition/view-model";
import {
  bodyMassIndex,
  clampHeightCm,
  clampWeightDg,
  figureScale,
  HEIGHT_BOX_PX,
  HEIGHT_MAX_CM,
  HEIGHT_MIN_CM,
  HEIGHT_PX_PER_CM,
  heightBoxZoom,
  heightReadLine,
  heightRulerOffset,
  WEIGHT_MAX_DG,
  WEIGHT_MIN_DG,
  WEIGHT_PX_PER_DG,
  weightRulerOffset,
  WHEEL_ROW_PX,
} from "@/lib/onboarding/body-metrics";
import type { ChoiceDef } from "@/lib/onboarding/intro-copy";
import { cn } from "@/lib/utils";
import { AvatarFace, type FaceEyes, type FaceKind } from "./AvatarFace";
import {
  SHORT_SCREEN_QUERY,
  stepForKey,
  useDragValue,
  useElementWidth,
  useMediaQuery,
  useTweenedNumber,
  VERY_SHORT_SCREEN_QUERY,
} from "./intro-hooks";
import type { PersonalSex } from "./OnboardingContext";
import styles from "./onboarding.module.css";

const numberFormat = new Intl.NumberFormat("tr-TR");
const oneDecimal = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function formatInt(value: number) {
  return numberFormat.format(Math.round(value));
}

export function formatOneDecimal(value: number) {
  return oneDecimal.format(value);
}

/* ---------------------------------------------------------------------------------------------
   Karşılama / tanışma sonu küresi (sonda konfeti) ve tanıtım sonu işareti
   --------------------------------------------------------------------------------------------- */

// Prototip P2 konfeti parçaları (renk, boyut, hedef, gecikme) aynen.
const CONFETTI: [string, number, number, number, number, number, number, number][] = [
  ["#F06AA6", 6, 10, 124, 38, 160, 1700, 240],
  ["#6D4AFF", 8, 15, 111, 103, 197, 1850, 280],
  ["#F6A23A", 10, 13, 63, 162, 234, 2000, 320],
  ["#4E8DF7", 6, 11, -10, 130, 271, 2150, 360],
  ["#37C978", 8, 16, -76, 132, 308, 1700, 400],
  ["#8670FF", 10, 14, -144, 98, 345, 1850, 240],
  ["#F06AA6", 6, 12, -129, 19, 382, 2000, 280],
  ["#6D4AFF", 8, 10, -145, -45, 419, 2150, 320],
  ["#F6A23A", 10, 15, -127, -118, 456, 1700, 360],
  ["#4E8DF7", 6, 13, -47, -121, 493, 1850, 400],
  ["#37C978", 8, 11, 11, -152, 530, 2000, 240],
  ["#8670FF", 10, 16, 87, -151, 567, 2150, 280],
  ["#F06AA6", 6, 14, 107, -73, 604, 1700, 320],
  ["#6D4AFF", 8, 12, 150, -23, 641, 1850, 360],
];

// Karşılama ve tanışma sonu: Lumi'nin küresi cam bir kürenin içinde durur (Asistan'ın boş sohbet karşılamasıyla aynı
// kap). Boşta döngüler `var(--lm-loop, infinite)` tur oynar: dokunmatikte katman --lm-loop: 2 verir
// (onboarding.module.css), döngü iki turda başlangıç pozunda durur.
export function IntroOrb({ confetti }: { confetti: boolean }) {
  return (
    <div className={styles.orb} aria-hidden="true">
      <span className={styles.orbGlow} style={{ animation: "lmBreath 4.2s ease-in-out var(--lm-loop, infinite)" }} />
      <span className={cn("lm-vessel", styles.orbGlobe)}>
        <span className={styles.orbBall} style={{ animation: "lmBreath 6s ease-in-out var(--lm-loop, infinite)" }}>
          <span className={styles.orbSpin} style={{ animation: "lmSpin 9s linear var(--lm-loop, infinite)" }} />
          <span className={styles.orbDrift} style={{ animation: "lmDriftB 7s ease-in-out var(--lm-loop, infinite) alternate" }} />
          <span className={styles.orbShine} />
          <span className={styles.orbRim} />
        </span>
      </span>
      <span className={styles.orbFloor} />
      {confetti ? (
        <span className={styles.confetti}>
          {CONFETTI.map(([color, w, h, tx, ty, rot, duration, delay], index) => (
            <span
              key={index}
              style={
                {
                  width: w,
                  height: h,
                  background: color,
                  "--tx": `${tx}px`,
                  "--ty": `${ty}px`,
                  "--rot": `${rot}deg`,
                  animation: `lmBurst ${duration}ms var(--ease-premium) ${delay}ms both`,
                } as CSSProperties
              }
            />
          ))}
        </span>
      ) : null}
    </div>
  );
}

// İşaretlerin lmTick'i "backwards" doldurur (prototipte "both"): son kare zaten öğenin kendi stiliyle aynıdır. "both" ile
// Chromium'da, cam mercek geçişi sürerken başlayan işaretin bazen hiç boyanmadığı görüldü (768 px'te 3/18 çekim);
// "backwards" ile 0/32.
export function IntroSummaryTick() {
  // Cam küre açılışta sıvıyla dolar ("her şey hazır"), işaret sıvı yükselirken belirir.
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setFilled(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className={styles.summary} aria-hidden="true">
      <span className={cn("lm-vessel", styles.summaryGlobe)}>
        <span className={cn("lm-liquid", styles.summaryLiquid)} style={{ height: filled ? "84%" : "0%" }}>
          <svg
            className={styles.summaryWave}
            viewBox="0 0 256 12"
            width="256"
            height="12"
            style={{ animation: "lmWaveS 2.6s linear var(--lm-loop, infinite)" }}
          >
            <path d="M0 6 Q 16 0 32 6 T 64 6 T 96 6 T 128 6 T 160 6 T 192 6 T 224 6 T 256 6 V 12 H 0 Z" />
          </svg>
        </span>
        <span className={styles.summaryTick} style={{ animation: "lmTick 700ms 520ms var(--ease-spring) backwards" }}>
          <SolarIcon name="check" size={56} />
        </span>
      </span>
      <span className={styles.orbFloor} />
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------
   Cinsiyet: avatarlar. Seçilen renkli ve büyük (sevinir), diğeri gri ve küçük (seçilene bakar).
   Boştayken bakınır ve göz kırpar; fareli cihazda imleci izler, 2,5 sn hareketsizlikte boşta davranışa döner.
   --------------------------------------------------------------------------------------------- */

// Bakınma ve göz kırpma dokunmatikte iki tur oynar (--lm-loop, IntroOrb ile aynı); son kareler nötr pozdur.
const LOOK: Record<FaceKind, string> = {
  female: "lmLookA 9s ease-in-out var(--lm-loop, infinite)",
  male: "lmLookB 10.4s ease-in-out -3.1s var(--lm-loop, infinite)",
};
const BLINK: Record<FaceKind, string> = {
  female: "lmBlinkA 4.6s ease-in-out 0.6s var(--lm-loop, infinite)",
  male: "lmBlinkB 5.4s ease-in-out -1.9s var(--lm-loop, infinite)",
};
const BLINK_AFTER_HAPPY: Record<FaceKind, string> = {
  female: "lmBlinkA 4.6s ease-in-out 1.4s var(--lm-loop, infinite)",
  male: "lmBlinkB 5.4s ease-in-out 1.4s var(--lm-loop, infinite)",
};
const PUPIL_SPRING = "transform 420ms var(--ease-spring)";

/** İzleme sırasında göz bebeği kayması yüz kabındaki CSS değişkenlerinden okunur (useEyeFollow yazar). */
const TRACKED_PUPIL = "translate(var(--eye-x, 0px), var(--eye-y, 0px))";

/**
 * Fareli cihazda gözler imleci izler. Kare başına React render'ı yoktur: kayma her yüz kabına CSS değişkeni (--eye-x/--eye-y)
 * olarak yazılır; state yalnız izlemeye girerken ve 2,5 sn hareketsizlikten sonra boşta davranışa dönerken değişir.
 */
function useEyeFollow(faces: RefObject<Record<FaceKind, HTMLElement | null>>) {
  const reduceMotion = useLmReducedMotion();
  const finePointer = useMediaQuery("(hover: hover) and (pointer: fine)");
  const [tracking, setTracking] = useState(false);

  useEffect(() => {
    if (reduceMotion || !finePointer) return;
    let frame = 0;
    let idleTimer = 0;
    let active = false;
    let point: { x: number; y: number } | null = null;

    // Yön, yüzün göz hizasındaki merkezinden imlece; kayma sınırı dx ±4,5, dy ±3 (viewBox), 220 px'te tam. Kare başına bir güncelleme.
    const update = () => {
      frame = 0;
      const current = faces.current;
      if (!point || !current) return;
      for (const kind of ["female", "male"] as const) {
        const element = current[kind];
        if (!element) return;
        const rect = element.getBoundingClientRect();
        const scale = rect.width / 140;
        const dx = point.x - (rect.left + 70 * scale);
        const dy = point.y - (rect.top + 81 * scale);
        const distance = Math.hypot(dx, dy) || 1;
        const reach = Math.min(1, distance / 220);
        element.style.setProperty("--eye-x", `${Math.round((dx / distance) * 4.5 * reach * 10) / 10}px`);
        element.style.setProperty("--eye-y", `${Math.round((dy / distance) * 3 * reach * 10) / 10}px`);
      }
      if (!active) {
        active = true;
        setTracking(true);
      }
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        active = false;
        setTracking(false);
      }, 2500);
    };

    const handleMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      point = { x: event.clientX, y: event.clientY };
      if (!frame) frame = requestAnimationFrame(update);
    };

    window.addEventListener("pointermove", handleMove);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      cancelAnimationFrame(frame);
      window.clearTimeout(idleTimer);
      setTracking(false);
    };
  }, [faces, reduceMotion, finePointer]);

  return !reduceMotion && finePointer && tracking;
}

export function SexPicker({ value, onChange }: { value: PersonalSex | null; onChange: (value: PersonalSex) => void }) {
  const faces = useRef<Record<FaceKind, HTMLElement | null>>({ female: null, male: null });
  const tracking = useEyeFollow(faces);
  // Seçilmeyen yüz seçilene bakar: geniş ekranda (ve kısa telefon ekranında) yan yana (Kadın solda), dar ekranda alt alta
  // (Kadın üstte). Sorgu onboarding.module.css'teki .sexWrap kırılımlarıyla aynıdır.
  const sideBySide = useMediaQuery("(min-width: 640px), (max-height: 640px)");

  const toward = (kind: FaceKind) =>
    sideBySide
      ? kind === "female"
        ? "translate(4.5px, 0px)"
        : "translate(-4.5px, 0px)"
      : kind === "female"
        ? "translate(0px, 3px)"
        : "translate(0px, -3px)";

  const render = (kind: FaceKind, label: string) => {
    const on = value === kind;
    const none = value === null;
    const eyes: FaceEyes = tracking
      ? {
          pupilTransform: TRACKED_PUPIL,
          pupilAnimation: "none",
          pupilTransition: "transform 140ms ease-out",
          lidAnimation: on ? `lmHappy 900ms ease-in-out both, ${BLINK_AFTER_HAPPY[kind]}` : BLINK[kind],
        }
      : {
          pupilTransform: on || none ? "translate(0px, 0px)" : toward(kind),
          pupilAnimation: on || none ? LOOK[kind] : "none",
          pupilTransition: PUPIL_SPRING,
          lidAnimation: on ? `lmHappy 900ms ease-in-out both, ${BLINK_AFTER_HAPPY[kind]}` : BLINK[kind],
        };
    return (
      <button type="button" className={styles.sexBtn} aria-pressed={on} onClick={() => onChange(kind)}>
        <span
          ref={(element) => {
            faces.current[kind] = element;
          }}
          aria-hidden="true"
          className={styles.face}
          style={{
            transform: `scale(${on ? 1 : none ? 0.9 : 0.74})`,
            filter: on || none ? "none" : "grayscale(1)",
            opacity: on || none ? 1 : 0.45,
          }}
        >
          <span className={styles.faceGlow} style={{ opacity: on ? 1 : 0 }} />
          <AvatarFace kind={kind} eyes={eyes} />
        </span>
        <span
          className={styles.sexLabel}
          style={{ fontWeight: on ? 600 : 500, color: on || none ? "var(--ink)" : "var(--ink2)" }}
        >
          {label}
        </span>
      </button>
    );
  };

  return (
    <div className={styles.sexWrap} role="group" aria-label="Cinsiyet">
      {render("female", "Kadın")}
      {render("male", "Erkek")}
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------
   Doğum günü: gün / ay / yıl çarkı (satır 44 px, ortadaki satır 96 px'te), ortada cam mercek.
   Her sütunun klavye ve ekran okuyucu karşılığı gizli bir range input'tur (aria-valuetext ile).
   --------------------------------------------------------------------------------------------- */

type WheelColumnProps = {
  label: string;
  values: number[];
  value: number;
  text: (value: number) => string;
  page: number;
  onChange: (value: number) => void;
  onFocusChange: (focused: boolean) => void;
};

function WheelColumn({ label, values, value, text, page, onChange, onFocusChange }: WheelColumnProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const min = values[0];
  const max = values[values.length - 1];
  const clamp = (next: number) => Math.max(min, Math.min(max, Math.round(next)));
  const { dragging, handlers } = useDragValue({
    getValue: () => value,
    // Yukarı sürükleyince sonraki değer ortaya gelir.
    toDelta: (_dx, dy) => -dy / WHEEL_ROW_PX,
    setValue: (next) => onChange(clamp(next)),
    // Dokunulan satıra kayar (orta satır sütunun dikey ortasında; kısa ekranda çark kısalır). Ortadaki satıra dokunmak
    // değeri değiştirmez ama seçimi onaylar (çark "seçilmedi" açıldıysa varsayılan tarih de seçilebilsin).
    onTap: ({ y, rect }) => {
      const row = Math.round((y - rect.top - rect.height / 2) / WHEEL_ROW_PX);
      onChange(clamp(value + row));
    },
    focusTarget: () => inputRef.current,
  });
  const index = Math.max(0, values.indexOf(value));

  // Çarkta küçük değer yukarıdadır: ↑ / Page Up önceki, ↓ / Page Down sonraki değeri ortaya getirir (prototip keyMap).
  // ← / → aralık girdisindeki gibi azaltır / artırır.
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const step = stepForKey(event.key, page);
    if (step === null) return;
    event.preventDefault();
    if (step === "min" || step === "max") {
      onChange(step === "min" ? min : max);
      return;
    }
    const vertical = event.key === "ArrowUp" || event.key === "ArrowDown" || event.key === "PageUp" || event.key === "PageDown";
    onChange(clamp(value + (vertical ? -step : step)));
  };

  return (
    <div className={cn(styles.wheelCol, styles.drag, dragging && styles.noAnim)} {...handlers}>
      <span aria-hidden="true" className={styles.wheelList} style={{ transform: `translateY(${-index * WHEEL_ROW_PX}px)` }}>
        {values.map((item, itemIndex) => {
          const offset = itemIndex - index;
          const distance = Math.abs(offset);
          return (
            <span
              key={item}
              className={styles.wheelItem}
              style={{
                fontSize: distance === 0 ? 20 : 17,
                fontWeight: distance === 0 ? 600 : 500,
                opacity: distance > 3 ? 0 : [1, 0.5, 0.24, 0.1][distance],
                transform: `rotateX(${-offset * 20}deg) scale(${(1 - Math.min(distance, 3) * 0.05).toFixed(2)})`,
              }}
            >
              {text(item)}
            </span>
          );
        })}
      </span>
      <input
        ref={inputRef}
        type="range"
        className="sr-only"
        min={min}
        max={max}
        step={1}
        value={value}
        aria-label={label}
        aria-valuetext={text(value)}
        onChange={(event) => onChange(clamp(Number(event.target.value)))}
        onKeyDown={handleKeyDown}
        onFocus={() => onFocusChange(true)}
        onBlur={() => onFocusChange(false)}
      />
    </div>
  );
}

/**
 * pristine: kullanıcı henüz seçmedi (kayıtlı doğum günü yok); değerler sönük gösterilir. Her etkileşim (sürükleme, dokunma,
 * ok tuşları) onChange'i çağırır, değer aynı kalsa da: üst bileşen bunu seçim sayar.
 */
export function BirthdayWheel({
  value,
  todayKey,
  pristine = false,
  describedBy,
  onChange,
}: {
  value: BirthParts;
  todayKey: string;
  pristine?: boolean;
  /** Çarkın durum satırı (yaş ya da "Henüz seçilmedi"). */
  describedBy?: string;
  onChange: (value: BirthParts) => void;
}) {
  const [focused, setFocused] = useState<"d" | "m" | "y" | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const bounds = birthYearBounds(todayKey);
  const dayCount = daysInMonth(value.m, value.y);
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

  const set = (key: "d" | "m" | "y", next: number) => {
    const draft = { ...value, [key]: next };
    draft.d = Math.min(draft.d, daysInMonth(draft.m, draft.y));
    onChange(draft);
  };

  // Odak halkası yalnız klavyeyle odaklanınca (dokunuş/fare ile odaklanan gizli input halka göstermez).
  useEffect(() => {
    const onKey = () => setKeyboard(true);
    const onPointer = () => setKeyboard(false);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, []);

  const focusHandler = (key: "d" | "m" | "y") => (on: boolean) => setFocused((current) => (on ? key : current === key ? null : current));

  return (
    <div className={cn(styles.box350, styles.wheel)} data-pristine={pristine || undefined}>
      <span aria-hidden="true" className={cn("glass-control", styles.wheelLens)} />
      <div className={styles.wheelGrid} role="group" aria-label="Doğum günü" aria-describedby={describedBy}>
        <WheelColumn
          label="Gün"
          values={range(1, dayCount)}
          value={value.d}
          text={String}
          page={5}
          onChange={(next) => set("d", next)}
          onFocusChange={focusHandler("d")}
        />
        <WheelColumn
          label="Ay"
          values={range(1, 12)}
          value={value.m}
          text={(month) => MONTH_NAMES[month - 1]}
          page={3}
          onChange={(next) => set("m", next)}
          onFocusChange={focusHandler("m")}
        />
        <WheelColumn
          label="Yıl"
          values={range(bounds.min, bounds.max)}
          value={value.y}
          text={String}
          page={10}
          onChange={(next) => set("y", next)}
          onFocusChange={focusHandler("y")}
        />
      </div>
      <div aria-hidden="true" className={styles.wheelRings}>
        {(["d", "m", "y"] as const).map((key) => (
          <span key={key} className={styles.wheelRing} data-focus={keyboard && focused === key} />
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------
   Boy: manken (0,84–1,08 ölçek) ve dikey cetvel (6 px/cm). Değer, figürün başıyla aynı hizadaki okuma çizgisinde.
   --------------------------------------------------------------------------------------------- */

/** Kısa ekranda boy kutusu (prototipte 340 px): cetvel ölçeği aynı kalır, figür kutuyla orantılı küçülür. */
const HEIGHT_BOX_SHORT_PX = 280;
const HEIGHT_BOX_VERY_SHORT_PX = 216;

export function HeightRuler({ value, onChange }: { value: number; onChange: (value: number, instant: boolean) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const short = useMediaQuery(SHORT_SCREEN_QUERY);
  const veryShort = useMediaQuery(VERY_SHORT_SCREEN_QUERY);
  const box = veryShort ? HEIGHT_BOX_VERY_SHORT_PX : short ? HEIGHT_BOX_SHORT_PX : HEIGHT_BOX_PX;
  const zoom = heightBoxZoom(box);
  const readY = heightReadLine(value, box);
  const { dragging, handlers } = useDragValue({
    getValue: () => value,
    // Aşağı sürükleyince cetvel iner, büyük değer okuma çizgisine gelir.
    toDelta: (_dx, dy) => dy / HEIGHT_PX_PER_CM,
    setValue: (next, instant) => onChange(clampHeightCm(next), instant),
    onTap: ({ y, rect }) => onChange(clampHeightCm(value + (readY - (y - rect.top)) / HEIGHT_PX_PER_CM), false),
    focusTarget: () => inputRef.current,
  });
  const shown = useTweenedNumber(value, 320, { instant: dragging });
  const ticks = [];
  for (let cm = HEIGHT_MIN_CM; cm <= HEIGHT_MAX_CM; cm += 1) {
    const major = cm % 10 === 0;
    const mid = cm % 5 === 0;
    const near = major && Math.abs(cm - value) < 5;
    const y = (HEIGHT_MAX_CM - cm) * HEIGHT_PX_PER_CM;
    ticks.push(
      <span key={cm}>
        <span className={styles.hTick} style={{ top: y, width: major ? 26 : mid ? 18 : 10, opacity: major ? 0.9 : mid ? 0.6 : 0.32 }} />
        {major ? (
          <span className={styles.hLabel} style={{ top: y - 8, fontWeight: near ? 600 : 500, color: near ? "var(--pri-text)" : "var(--ink2)" }}>
            {cm}
          </span>
        ) : null}
      </span>,
    );
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const step = stepForKey(event.key, 5);
    if (step === null) return;
    event.preventDefault();
    onChange(step === "min" ? HEIGHT_MIN_CM : step === "max" ? HEIGHT_MAX_CM : clampHeightCm(value + step), false);
  };

  return (
    <>
      <p aria-hidden="true" className={styles.bigValue}>
        {Math.round(shown)}
        <span className={cn("lm-mut", styles.unit)}> cm</span>
      </p>
      <div className={cn(styles.box350, styles.heightBox, dragging && styles.noAnim)} style={{ height: box }}>
        <span aria-hidden="true" className={styles.figShadow} style={zoom === 1 ? undefined : { transform: `scaleX(${zoom.toFixed(3)})` }} />
        <span aria-hidden="true" className={styles.figure} style={{ transform: `scale(${(figureScale(value) * zoom).toFixed(3)})` }}>
          <HeightFigure />
        </span>
        <span aria-hidden="true" className={styles.readLine} style={{ top: readY }} />
        {/* Cetvel bir cam tüptür: sıvı, figürün başıyla aynı hizadaki okuma çizgisine kadar dolar. */}
        <div aria-hidden="true" className={styles.hRuler}>
          <span className={cn("lm-liquid", styles.hLiquid)} data-tone="soft" style={{ top: readY }} />
          <span className={styles.hShine} />
          <div className={styles.hRulerMask}>
            <div className={styles.hTicks} style={{ transform: `translateY(${heightRulerOffset(value, box)}px)` }}>
              {ticks}
            </div>
          </div>
          <span className={styles.hPointer} style={{ top: readY }} />
        </div>
        <div className={cn(styles.hDrag, styles.drag, styles.focusRing)} {...handlers}>
          <input
            ref={inputRef}
            type="range"
            className="sr-only"
            min={HEIGHT_MIN_CM}
            max={HEIGHT_MAX_CM}
            step={1}
            value={value}
            aria-label="Boy"
            aria-orientation="vertical"
            aria-valuetext={`${value} santimetre`}
            onChange={(event) => onChange(clampHeightCm(Number(event.target.value)), false)}
            onKeyDown={handleKeyDown}
          />
        </div>
      </div>
      <p className={cn("lm-mut", styles.hint)}>
        <SolarIcon name="sort-vertical" size={16} />
        Cetveli yukarı ya da aşağı kaydır
      </p>
    </>
  );
}

const FIGURE_BODY =
  "M66.5 46.0 C68.8 47.5 65.6 52.6 67.5 55.0 C69.4 57.4 74.2 58.9 78.0 60.5 C81.8 62.1 86.9 62.6 90.0 64.5 C93.1 66.4 95.0 67.4 96.5 72.0 C98.0 76.6 98.3 84.0 99.0 92.0 C99.7 100.0 100.1 111.8 100.5 120.0 C100.9 128.2 101.1 133.5 101.5 141.0 C101.9 148.5 102.6 157.3 103.0 165.0 C103.4 172.7 103.9 181.3 104.0 187.0 C104.1 192.7 103.5 195.3 103.8 199.0 C104.1 202.7 105.4 205.3 105.6 209.0 C105.8 212.7 105.6 217.9 104.8 221.0 C104.0 224.1 102.3 227.2 101.0 227.5 C99.7 227.8 97.8 225.4 97.0 222.5 C96.2 219.6 96.3 213.9 96.2 210.0 C96.1 206.1 96.8 204.7 96.6 199.0 C96.4 193.3 95.7 184.3 95.2 176.0 C94.7 167.7 94.3 158.5 93.6 149.0 C92.9 139.5 92.0 129.2 91.0 119.0 C90.0 108.8 88.3 90.5 87.6 88.0 C86.9 85.5 87.5 97.3 87.0 104.0 C86.5 110.7 85.4 121.0 84.6 128.0 C83.8 135.0 82.0 139.7 82.2 146.0 C82.4 152.3 84.8 159.8 85.6 166.0 C86.4 172.2 86.9 176.5 87.0 183.0 C87.1 189.5 86.9 196.2 86.0 205.0 C85.1 213.8 82.3 227.8 81.6 236.0 C80.9 244.2 82.5 247.3 82.0 254.0 C81.5 260.7 79.8 270.3 78.6 276.0 C77.4 281.7 74.8 284.9 74.6 288.0 C74.4 291.1 77.7 292.8 77.6 294.5 C77.5 296.2 76.0 297.8 74.0 298.5 C72.0 299.2 67.0 299.9 65.6 298.5 C64.2 297.1 65.2 292.8 65.4 290.0 C65.6 287.2 66.5 287.3 67.0 282.0 C67.5 276.7 68.5 265.7 68.6 258.0 C68.7 250.3 68.2 244.7 67.6 236.0 C67.0 227.3 66.3 213.5 65.0 206.0 C63.7 198.5 61.7 191.0 60.0 191.0 C58.3 191.0 56.3 198.5 55.0 206.0 C53.7 213.5 53.0 227.3 52.4 236.0 C51.8 244.7 51.3 250.3 51.4 258.0 C51.5 265.7 52.5 276.7 53.0 282.0 C53.5 287.3 54.4 287.2 54.6 290.0 C54.8 292.8 55.8 297.1 54.4 298.5 C53.0 299.9 48.0 299.2 46.0 298.5 C44.0 297.8 42.5 296.2 42.4 294.5 C42.3 292.8 45.6 291.1 45.4 288.0 C45.2 284.9 42.6 281.7 41.4 276.0 C40.2 270.3 38.5 260.7 38.0 254.0 C37.5 247.3 39.1 244.2 38.4 236.0 C37.7 227.8 34.9 213.8 34.0 205.0 C33.1 196.2 32.9 189.5 33.0 183.0 C33.1 176.5 33.6 172.2 34.4 166.0 C35.2 159.8 37.6 152.3 37.8 146.0 C38.0 139.7 36.2 135.0 35.4 128.0 C34.6 121.0 33.5 110.7 33.0 104.0 C32.5 97.3 33.1 85.5 32.4 88.0 C31.7 90.5 30.0 108.8 29.0 119.0 C28.0 129.2 27.1 139.5 26.4 149.0 C25.7 158.5 25.3 167.7 24.8 176.0 C24.3 184.3 23.6 193.3 23.4 199.0 C23.2 204.7 23.9 206.1 23.8 210.0 C23.7 213.9 23.8 219.6 23.0 222.5 C22.2 225.4 20.3 227.8 19.0 227.5 C17.7 227.2 16.0 224.1 15.2 221.0 C14.4 217.9 14.2 212.7 14.4 209.0 C14.6 205.3 15.9 202.7 16.2 199.0 C16.5 195.3 15.9 192.7 16.0 187.0 C16.1 181.3 16.6 172.7 17.0 165.0 C17.4 157.3 18.1 148.5 18.5 141.0 C18.9 133.5 19.1 128.2 19.5 120.0 C19.9 111.8 20.3 100.0 21.0 92.0 C21.7 84.0 22.0 76.6 23.5 72.0 C25.0 67.4 26.9 66.4 30.0 64.5 C33.1 62.6 38.2 62.1 42.0 60.5 C45.8 58.9 50.6 57.4 52.5 55.0 C54.4 52.6 51.2 47.5 53.5 46.0 C55.8 44.5 64.2 44.5 66.5 46.0Z";

function HeightFigure() {
  const raw = `lmFig${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const ids = { v: `${raw}-v`, h: `${raw}-h` };
  return (
    <svg width="120" height="300" viewBox="0 0 120 300" style={{ display: "block", overflow: "visible" }}>
      <defs>
        <linearGradient id={ids.v} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--fig-a)" }} />
          <stop offset="1" style={{ stopColor: "var(--fig-b)" }} />
        </linearGradient>
        <linearGradient id={ids.h} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" style={{ stopColor: "var(--fig-s)" }} />
          <stop offset="0.4" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="0.6" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="1" style={{ stopColor: "var(--fig-s)" }} />
        </linearGradient>
      </defs>
      <ellipse cx="60" cy="25" rx="15.5" ry="19" fill={`url(#${ids.v})`} />
      <path d={FIGURE_BODY} fill={`url(#${ids.v})`} />
      <ellipse cx="60" cy="25" rx="15.5" ry="19" fill={`url(#${ids.h})`} />
      <path d={FIGURE_BODY} fill={`url(#${ids.h})`} />
      <ellipse cx="54" cy="16" rx="6" ry="4" fill="#FFFFFF" opacity="0.7" transform="rotate(-24 54 16)" />
    </svg>
  );
}

/* ---------------------------------------------------------------------------------------------
   Kilo: büyük değer, VKİ ve yatay cetvel (0,5 kg çizgi, 5 kg etiket, 14 px/kg), ortada sabit ibre.
   --------------------------------------------------------------------------------------------- */

export function WeightRuler({
  value,
  heightCm,
  onChange,
}: {
  value: number;
  heightCm: number;
  onChange: (value: number, instant: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { ref: boxRef, width } = useElementWidth<HTMLDivElement>(350);
  const { dragging, handlers } = useDragValue({
    getValue: () => value,
    // Sola sürükleyince cetvel sola kayar, değer artar.
    toDelta: (dx) => -dx / WEIGHT_PX_PER_DG,
    setValue: (next, instant) => onChange(clampWeightDg(next), instant),
    onTap: ({ x, rect }) => onChange(clampWeightDg(value + (x - rect.left - rect.width / 2) / WEIGHT_PX_PER_DG), false),
    focusTarget: () => inputRef.current,
  });
  const shown = useTweenedNumber(value, 320, { instant: dragging });
  const kg = value / 10;
  const ticks = [];
  for (let index = 0; index <= (WEIGHT_MAX_DG - WEIGHT_MIN_DG) / 5; index += 1) {
    const tickKg = WEIGHT_MIN_DG / 10 + index / 2;
    const major = tickKg % 5 === 0;
    const whole = tickKg % 1 === 0;
    const near = major && Math.abs(tickKg - kg) < 2.5;
    const x = index * 7;
    ticks.push(
      <span key={index}>
        <span className={styles.wTick} style={{ left: x, height: major ? 40 : whole ? 26 : 14, opacity: major ? 0.9 : whole ? 0.55 : 0.3 }} />
        {major ? (
          <span className={styles.wLabel} style={{ left: x - 20, fontWeight: near ? 600 : 500, color: near ? "var(--pri-text)" : "var(--ink2)" }}>
            {tickKg}
          </span>
        ) : null}
      </span>,
    );
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const step = stepForKey(event.key, 10);
    if (step === null) return;
    event.preventDefault();
    onChange(step === "min" ? WEIGHT_MIN_DG : step === "max" ? WEIGHT_MAX_DG : clampWeightDg(value + step), false);
  };

  return (
    <>
      <p aria-hidden="true" className={styles.bigValue}>
        {formatOneDecimal(Math.round(shown) / 10)}
        <span className={cn("lm-mut", styles.unit)}> kg</span>
      </p>
      <span className={cn("glass-tint", styles.bmi)}>VKİ {formatOneDecimal(bodyMassIndex(kg, heightCm))}</span>
      <div ref={boxRef} className={cn(styles.box350, styles.weightBox, dragging && styles.noAnim)}>
        <div aria-hidden="true" className={styles.wRuler}>
          <span className={styles.wShine} />
          <div className={styles.wRulerMask}>
            <div className={styles.wTicks} style={{ transform: `translateX(${weightRulerOffset(value, width)}px)` }}>
              {ticks}
            </div>
          </div>
        </div>
        <span aria-hidden="true" className={styles.wNeedle} />
        <span aria-hidden="true" className={styles.wNeedleDot} />
        <div className={cn(styles.wDrag, styles.drag, styles.focusRing)} {...handlers}>
          <input
            ref={inputRef}
            type="range"
            className="sr-only"
            min={WEIGHT_MIN_DG}
            max={WEIGHT_MAX_DG}
            step={1}
            value={value}
            aria-label="Kilo"
            aria-valuetext={`${formatOneDecimal(kg)} kilogram`}
            onChange={(event) => onChange(clampWeightDg(Number(event.target.value)), false)}
            onKeyDown={handleKeyDown}
          />
        </div>
      </div>
      <p className={cn("lm-mut", styles.hint, styles.weightHint)}>Cetveli sağa ya da sola kaydır</p>
    </>
  );
}

/* ---------------------------------------------------------------------------------------------
   Seçim: büyük satırlar; seçilenin arkasında yaylı kayan cam mercek, açıklama yalnız seçilende açılır.
   --------------------------------------------------------------------------------------------- */

export function ChoiceList({
  def,
  value,
  onChange,
  labelledBy,
}: {
  def: ChoiceDef;
  value: string | null;
  onChange: (value: string) => void;
  labelledBy: string;
}) {
  const short = useMediaQuery(SHORT_SCREEN_QUERY);
  const hasDescriptions = def.options.some((option) => option.description);
  // Prototip: bütün satırlar eşit (açıklamalıysa 68, değilse 56 px), aralık 8. Kısa ekranda yalnız seçili satır açıklamayla
  // büyük kalır (68; iki satırlık açıklama da sığar), diğerleri 48 px (dokunma hedefi ≥44) ve aralık 4: ör. 5 etkinlik
  // seçeneği 320×568'de ilk bakışta görünür.
  const gap = short ? 4 : 8;
  const rowHeight = short ? 48 : hasDescriptions ? 68 : 56;
  const selectedHeight = hasDescriptions ? 68 : rowHeight;
  const selectedIndex = def.options.findIndex((option) => option.value === value);

  return (
    <div className={styles.box460}>
      <span
        aria-hidden="true"
        className={cn("glass-control", styles.lens)}
        style={{
          height: selectedHeight,
          // Seçilenden öncekilerin hepsi seçili olmayan yükseklikte.
          transform: `translateY(${Math.max(0, selectedIndex) * (rowHeight + gap)}px)`,
          opacity: selectedIndex >= 0 ? 1 : 0,
        }}
      />
      <div className={styles.rows} style={{ gap }} role="group" aria-labelledby={labelledBy}>
        {def.options.map((option, optionIndex) => {
          const on = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={on}
              className={styles.row}
              style={{ height: on ? selectedHeight : rowHeight, color: on ? "var(--ink)" : "var(--ink2)" }}
              onClick={() => onChange(option.value)}
            >
              {def.scale ? (
                // Sıralı düzey (azdan çoğa): seviye, satırın solundaki küçük cam şişede.
                <span className={styles.rowVial}>
                  <LiquidTube
                    value={((optionIndex + 1) / def.options.length) * 100}
                    tone={on ? "pri" : "soft"}
                    className="h-[28px] w-[10px]"
                  />
                </span>
              ) : null}
              <span className={styles.rowLabel} style={{ fontWeight: on ? 600 : 500 }}>
                {option.label}
              </span>
              {option.description ? (
                <span className={styles.rowDesc} style={{ maxHeight: on ? 36 : 0, opacity: on ? 1 : 0 }} aria-hidden={!on}>
                  {option.description}
                </span>
              ) : null}
              {on ? (
                <span
                  aria-hidden="true"
                  className={styles.rowTick}
                  style={{ animation: "lmTick 460ms var(--ease-spring) backwards" }}
                >
                  <SolarIcon name="check" size={16} />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Ton örneği. Canlı bölge değildir: duyuru, ton adımı boyunca duran kaptan gelir (IntroFlow, aria-live). */
export function ToneSample({ text }: { text: string }) {
  return (
    <div className={cn("glass-tint lm-rise", styles.sample)}>
      <p className={styles.sampleLabel}>Örnek cevap</p>
      <p className={styles.sampleText}>{text}</p>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------
   Beslenme sonucu: kalori ve makrolar (sayaç), ya da elle düzenleme satırları.
   --------------------------------------------------------------------------------------------- */

export type GoalTargets = { kcal: number; protein: number; carbs: number; fat: number };

/** Hedef adları. Sınırlar ve adımlar Beslenme'deki hedef düzenleme ile aynı kaynaktan (GOAL_STEPS, stepGoalValue). */
const GOAL_FIELDS: Record<keyof GoalTargets, { name: string; unit: string }> = {
  kcal: { name: "Kalori", unit: "kcal" },
  protein: { name: "Protein", unit: "g" },
  carbs: { name: "Karbonhidrat", unit: "g" },
  fat: { name: "Yağ", unit: "g" },
};

export function NutritionResultView({ targets, waterMl }: { targets: GoalTargets; waterMl: number }) {
  const kcal = useTweenedNumber(targets.kcal, 1200, { from: 0 });
  const protein = useTweenedNumber(targets.protein, 1200, { from: 0 });
  const carbs = useTweenedNumber(targets.carbs, 1200, { from: 0 });
  const fat = useTweenedNumber(targets.fat, 1200, { from: 0 });
  const water = useTweenedNumber(waterMl, 1200, { from: 0 });
  const reduceMotion = useLmReducedMotion();
  // Çubuklar bir kare sonra dolar (genişlik geçişi görünsün).
  const [filled, setFilled] = useState(reduceMotion);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setFilled(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const total = Math.max(1, targets.kcal);
  const macros = [
    { key: "protein", name: "Protein", value: protein, share: (targets.protein * 4) / total },
    { key: "carbs", name: "Karb.", value: carbs, share: (targets.carbs * 4) / total },
    { key: "fat", name: "Yağ", value: fat, share: (targets.fat * 9) / total },
  ] as const;

  // Beslenme ekranının kapları: kalori halkası (günlük hedef, dolu), üç makro şişesi (kalori payı kadar dolu) ve su
  // bardağı. Kullanıcı hedeflerini, ekranda her gün dolduracağı kaplarda görür.
  return (
    <>
      <div className={styles.goalHero}>
        <KcalRing percent={filled ? 100 : 0}>
          <span className="lm-num text-lm-title1">{formatInt(kcal)}</span>
          <span className="lm-mut text-lm-footnote font-medium">kcal / gün</span>
        </KcalRing>
        <div className={styles.goalVials}>
          {macros.map((macro) => {
            const percent = Math.round(macro.share * 100);
            return (
              <div key={macro.key} className={styles.goalVialCol}>
                <MacroVial tone={macro.key} percent={filled ? Math.min(100, percent) : 0} />
                <span className={cn("lm-mut", styles.macroName)}>{macro.name}</span>
                <span className={styles.macroValue}>
                  {formatInt(macro.value)}
                  <span className={cn("lm-mut", styles.macroUnit)}> g</span>
                </span>
                {/* Kalori payı şişedeki sıvı seviyesidir; yüzde yalnız ekran okuyucuya. */}
                <span className="sr-only">Kalori payı %{percent}</span>
              </div>
            );
          })}
        </div>
      </div>
      <p className={cn("lm-mut", styles.water)}>
        <MiniWaterGlass percent={filled ? 100 : 0} className={styles.waterGlass} />
        Su hedefi · {formatInt(water)} ml
      </p>
    </>
  );
}

export function NutritionGoalEditor({ value, onChange }: { value: GoalTargets; onChange: (value: GoalTargets) => void }) {
  const keys = ["kcal", "protein", "carbs", "fat"] as const;
  return (
    <div className={styles.goalRows}>
      {keys.map((key) => {
        const field = GOAL_FIELDS[key];
        const limit = GOAL_STEPS[key];
        // Adımın katına oturur (2.676 → 2.700 ya da 2.650), Beslenme hedef panelindeki gibi.
        // Sınırda düğme disabled değil aria-disabled olur: odaktaki düğme disabled olunca odak body'ye düşer ve katmanın
        // Tab tuzağı kullanıcıyı ilk öğeye atar. Sınırdaki basış etkisizdir.
        const atMin = value[key] <= limit.min;
        const atMax = value[key] >= limit.max;
        const set = (direction: 1 | -1) => {
          if (direction < 0 ? atMin : atMax) return;
          onChange({ ...value, [key]: stepGoalValue(key, value[key], direction) });
        };
        return (
          <div key={key} className={styles.goalRow}>
            <span className={styles.goalName}>{field.name}</span>
            <button
              type="button"
              className={cn("lm-ib", styles.stepBtn)}
              aria-label={`${field.name} hedefini azalt`}
              aria-disabled={atMin || undefined}
              onClick={() => set(-1)}
            >
              <SolarIcon name="minus-circle" size={24} />
            </button>
            <span className={styles.goalValue} aria-live="polite">
              {formatInt(value[key])} {field.unit}
            </span>
            <button
              type="button"
              className={cn("lm-ib", styles.stepBtn)}
              aria-label={`${field.name} hedefini artır`}
              aria-disabled={atMax || undefined}
              onClick={() => set(1)}
            >
              <SolarIcon name="add-circle" size={24} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
