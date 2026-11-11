import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";
import type { PlanDay } from "./plan-dates";
import styles from "./plan.module.css";

// Şişe en az bu kadar görevde dolar: tek görevli sakin bir haftada şişeler ağzına kadar dolu görünmesin.
const MIN_SCALE = 4;
// Görev varsa sıvı en az bu kadar görünür (yuvarlak dipte kaybolmasın); en yoğun günde de ağzına kadar dolmaz ki
// sıvının yüzeyi görünsün.
const MIN_LEVEL = 16;
const MAX_LEVEL = 84;

export type DayLoad = { total: number; done: number };

export function dayLoad(tasks: AppTask[] | null): DayLoad {
  if (!tasks) return { total: 0, done: 0 };
  return { total: tasks.length, done: tasks.filter((task) => task.status === "done").length };
}

/** Haftanın şişe ölçeği: en yoğun günün görev sayısı (en az MIN_SCALE). */
export function loadScale(days: PlanDay[]): number {
  return Math.max(MIN_SCALE, ...days.map((day) => day.tasks?.length ?? 0));
}

type PlanVialProps = {
  load: DayLoad;
  /** Şişeyi dolduran görev sayısı (loadScale). */
  scale: number;
  /** false iken şişe boş bekler (açılışta 0'dan dolar). */
  ready: boolean;
  /** Sıvının üstünde dalga (yalnız bugünün şişesi). */
  wave?: boolean;
  className?: string;
};

/**
 * Hafta şişesi: Plan'ın imza görseli. Bir günün yükü, cam şişedeki sıvı seviyesidir (haftanın en yoğun gününe oranla).
 * Soluk mor planlanan görevler, dipteki koyu mor tamamlananlar: gün ilerledikçe şişe koyulaşır (Bugün küresindeki
 * "koyu sıvı = tamamlanan" ile aynı anlam). Süstür; sayıları gün düğmesinin erişilebilir adı söyler.
 */
export function PlanVial({ load, scale, ready, wave = false, className }: PlanVialProps) {
  const level = load.total > 0 ? Math.max(MIN_LEVEL, (load.total / scale) * MAX_LEVEL) : 0;
  const doneLevel = load.total > 0 ? (level * load.done) / load.total : 0;
  const allDone = load.total > 0 && load.done === load.total;
  // Dar şişeye göre kısa dalga (16 px'te tekrarlanır); genel .lm-tube-wave geniş kaplar içindir.
  const waveSvg = (
    <svg className={styles.vialWave} viewBox="0 0 64 8" width="64" height="8">
      <path d="M0 4 Q 4 0 8 4 T 16 4 T 24 4 T 32 4 T 40 4 T 48 4 T 56 4 T 64 4 V 8 H 0 Z" />
    </svg>
  );

  return (
    <span aria-hidden="true" className={cn("lm-vessel", styles.vial, className)}>
      <span className={cn("lm-liquid", styles.vialFill)} data-tone="soft" style={{ height: `${ready ? level : 0}%` }}>
        {wave && load.total > 0 && !allDone ? waveSvg : null}
      </span>
      <span className={cn("lm-liquid", styles.vialFill)} data-tone="pri" style={{ height: `${ready ? doneLevel : 0}%` }}>
        {wave && allDone ? waveSvg : null}
      </span>
      <span className="lm-tube-shine" />
    </span>
  );
}
