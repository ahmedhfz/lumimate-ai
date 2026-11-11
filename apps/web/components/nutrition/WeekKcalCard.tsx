"use client";

import type { CSSProperties } from "react";
import type { TaskDateKey } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { Button, LiquidTube } from "@/components/ui/glass";
import { formatDateKey, formatWeekdayKey } from "@/lib/features/nutrition/labels";
import { formatInteger } from "@/lib/features/nutrition/view-model";
import { formatKcalDiff, type WeekKcalDay, type WeekKcalSummary } from "@/lib/features/nutrition/weekly";
import { cn } from "@/lib/utils";
import styles from "./nutrition.module.css";
import { useAfterFirstFrame } from "./use-first-frame";

type WeekKcalCardProps = {
  summary: WeekKcalSummary;
  /** İçinde bulunulan hafta: boş durumda "Öğün ekle" yalnız burada (geçmiş güne gün görünümünden eklenir). */
  isCurrentWeek: boolean;
  onOpenDay: (dayKey: TaskDateKey) => void;
  onAddMeal: () => void;
};

/** Fark değerinin rengi hedefe göre (kcalDiffTone): iyi yeşil, dikkat turuncu, bilinmiyorsa metin rengi. */
const DIFF_TONE_CLASS = { good: "text-lm-ok-text", warn: "text-lm-warn-text", neutral: "text-lm-ink" } as const;

const WEEKDAY_LONG = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

function weekdayLong(dateKey: string) {
  return WEEKDAY_LONG[new Date(`${dateKey}T00:00:00Z`).getUTCDay()];
}

/** Çubuğun ekran okuyucu metni: "Pazartesi 26 Ekim: 1.850 kcal, hedefin üstünde, bugün". */
function daySpoken(day: WeekKcalDay) {
  const status = day.isFuture ? "henüz gelmedi" : day.logged ? `${formatInteger(day.kcal)} kcal${day.over ? ", hedefin üstünde" : ""}` : "kayıt yok";
  return `${weekdayLong(day.day)} ${formatDateKey(day.day)}: ${status}${day.isToday ? ", bugün" : ""}`;
}

// Haftanın kalorisi: kayıtlı tamamlanmış günlerin ortalaması (kcal/gün), hedefe göre günlük ortalama ve haftalık toplam
// açık/fazla (renk hedefe göre: kilo verirken açık iyi, alırken fazla iyi, korurken hedefe yakınlık iyi; metin
// "açık"/"fazla" olduğu için renk tek ipucu değil), kayıt istikrarı ("5/7 gün kayıt"; içinde bulunulan haftada payda
// bugüne kadarki gün) ve 7 günün çubukları. İçinde bulunulan haftada bugün ortalamaya ve farka girmez ("bugün hariç");
// hesaba girecek gün yoksa farklar yerine kısa bir not durur, bugünün çubuğu yine çizilir. Çubuklar WeeklyKcalCard
// (Son 7 gün) ile aynı düz dildedir: bugün dolu mor, diğer günler soluk, hedef üstü turuncu. Renk dışında da ayrılır:
// hedef çizgisi (ince, kesik), bugün kalın gün adı ve altında nokta, kayıtsız günde taban çizgisinde kısa iz, gelecek
// günde hiç çubuk yok. Gün görünümünde açılabilen güne (gelecek değil, en çok 30 gün önce) dokununca o gün açılır. Hiç
// kayıt yoksa sakin boş durum; bu haftada "Öğün ekle".
export function WeekKcalCard({ summary, isCurrentWeek, onOpenDay, onAddMeal }: WeekKcalCardProps) {
  const ready = useAfterFirstFrame();
  const empty = summary.loggedDays === 0;
  const overDays = summary.days.filter((day) => day.over).length;
  const chartVars = (summary.targetPct === null ? {} : { "--chart-target": summary.targetPct / 100 }) as CSSProperties;
  const averageOver = summary.averageKcal !== null && summary.target !== null && summary.averageKcal > summary.target;
  const averagePct =
    summary.averageKcal !== null && summary.target ? Math.min(100, (summary.averageKcal / summary.target) * 100) : null;

  return (
    <section
      aria-labelledby="nutrition-week-kcal-title"
      // Boş kart yan karttaki grafiğin yüksekliğine uzamaz.
      className={cn("glass-card lm-rise flex min-w-0 flex-col rounded-[24px] p-d-20 md:p-d-22", empty && "md:self-start")}
      style={{ animationDelay: "60ms" }}
    >
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 id="nutrition-week-kcal-title" className="lm-h2">
          Kalori
        </h2>
        {empty ? null : (
          <p className="lm-mut whitespace-nowrap text-lm-footnote font-medium">{`${summary.loggedDays}/${summary.elapsedDays} gün kayıt`}</p>
        )}
      </div>

      {empty ? (
        <div className="mt-1 flex flex-col items-start gap-4">
          <p className="lm-mut text-lm-body">{isCurrentWeek ? "Bu hafta henüz öğün kaydı yok." : "Bu tarihlerde öğün kaydı yok."}</p>
          {isCurrentWeek ? (
            <Button variant="tint" onClick={onAddMeal} className="gap-[6px] pl-[12px] pr-[16px] text-lm-pri-text">
              <SolarIcon name="add" size={16} />
              Öğün ekle
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          {summary.averageKcal === null ? (
            <p className="lm-mut mt-1 text-lm-body">Ortalama, bugün bitince başlar.</p>
          ) : (
            <>
              <dl className="m-0 mt-1 flex flex-col-reverse">
                <dt className="lm-mut text-lm-footnote font-medium">
                  {summary.excludesToday ? "Günlük ortalama · bugün hariç" : "Günlük ortalama"}
                </dt>
                <dd className="lm-num m-0 text-lm-title1">
                  {formatInteger(summary.averageKcal)} <span className="lm-mut text-lm-footnote font-medium">kcal</span>
                </dd>
              </dl>
              {/* Ortalamanın hedefe oranı: yatay cam tüp, tam dolu = günlük hedef. Hedefi aşan ortalama turuncu sıvıdır
                  (günlük tüplerle aynı kural). Süstür; değerleri üstündeki ve altındaki metin söyler. */}
              {averagePct !== null ? (
                <LiquidTube
                  orientation="horizontal"
                  value={ready ? averagePct : 0}
                  tone={averageOver ? "warn" : "ok"}
                  shine
                  className="mt-3 h-[14px] w-full"
                />
              ) : null}
              {/* Farklar kutu değil, çizgiyle ayrılmış iki sütun; 360 px altında yan yana sığmaz ("1.320 kcal fazla"
                  kırılır): alt alta. */}
              {summary.avgDiff !== null && summary.totalDiff !== null ? (
                <dl className="m-0 mt-3 grid grid-cols-2 border-t border-[var(--line)] pt-3 max-[359px]:grid-cols-1 max-[359px]:gap-2">
                  <div className="flex min-w-0 flex-col-reverse justify-end pr-3 max-[359px]:pr-0">
                    <dt className="lm-mut text-lm-caption font-medium">Günde ortalama</dt>
                    <dd className={cn("m-0 text-lm-headline font-semibold", DIFF_TONE_CLASS[summary.tone])}>{formatKcalDiff(summary.avgDiff)}</dd>
                  </div>
                  <div className="flex min-w-0 flex-col-reverse justify-end border-l border-[var(--line)] pl-3 max-[359px]:border-l-0 max-[359px]:pl-0">
                    <dt className="lm-mut text-lm-caption font-medium">Haftalık toplam</dt>
                    <dd className={cn("m-0 text-lm-headline font-semibold", DIFF_TONE_CLASS[summary.tone])}>{formatKcalDiff(summary.totalDiff)}</dd>
                  </div>
                </dl>
              ) : null}
            </>
          )}

          <div className={cn(styles.chart, "mt-5 md:mt-auto md:pt-6")} style={chartVars}>
            <p className="sr-only">
              {summary.target === null
                ? "Günlük kalori."
                : `Günlük kalori. Hedef ${formatInteger(summary.target)} kcal; ${overDays} gün hedefin üstünde.`}
            </p>
            <ul aria-label="Günlük kalori" className={styles.wkBars}>
              {summary.days.map((day) => {
                const content = (
                  <>
                    <span aria-hidden="true" className={cn(styles.weekValue, day.isToday ? "text-lm-ink" : "text-lm-ink2")}>
                      {day.logged ? formatInteger(day.kcal) : null}
                    </span>
                    <span aria-hidden="true" className={styles.barTrack}>
                      {day.logged ? (
                        <span
                          className={cn(styles.bar, day.over ? styles.barOver : day.isToday && styles.barNow)}
                          style={{ height: `${ready ? day.heightPct : 0}%` }}
                        />
                      ) : day.isFuture ? null : (
                        <span className={cn(styles.bar, styles.barEmpty)} />
                      )}
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        styles.weekDay,
                        day.isToday ? cn("font-semibold text-lm-ink", styles.weekToday) : "font-medium text-lm-ink2",
                      )}
                    >
                      {formatWeekdayKey(day.day)}
                    </span>
                  </>
                );
                return (
                  <li key={day.day} className="min-w-0">
                    {day.canOpen ? (
                      <button
                        type="button"
                        aria-label={`${daySpoken(day)}. Günü aç`}
                        onClick={() => onOpenDay(day.day)}
                        className={cn(styles.wkBar, "lm-press")}
                      >
                        {content}
                      </button>
                    ) : (
                      <div className={styles.wkBar}>
                        {content}
                        <span className="sr-only">{daySpoken(day)}</span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {summary.targetPct !== null ? <span aria-hidden="true" className={cn(styles.chartTarget, styles.wkTarget)} /> : null}
          </div>
          {summary.target !== null ? (
            <p aria-hidden="true" className="lm-mut mt-3 flex items-center gap-2 text-lm-caption font-medium">
              <span className={styles.chartTargetKey} />
              {`Hedef ${formatInteger(summary.target)} kcal`}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
