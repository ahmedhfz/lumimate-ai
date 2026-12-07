"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { MutationResult, TaskDateKey } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { Button, ErrorNotice, SegmentedControl, Sheet } from "@/components/ui/glass";
import { formatKg, formatSignedKg } from "@/lib/features/nutrition/view-model";
import {
  WEIGHT_RANGES,
  buildWeightHistory,
  nearestWeightPoint,
  weightHistoryChart,
  weightLogDayLabel,
  weightMonthGroups,
  weightReadout,
  type WeightChart,
  type WeightHistory,
  type WeightListEntry,
  type WeightLog,
  type WeightRange,
} from "@/lib/features/nutrition/weight-history";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import { cn } from "@/lib/utils";
import { HoldStepButton } from "./HoldStepButton";
import { WEIGHT_TONE_CLASS } from "./meal-visuals";
import styles from "./nutrition.module.css";
import { useAfterFirstFrame } from "./use-first-frame";

const MIN_TENTHS = 200;
const MAX_TENTHS = 4000;

type WeightHistoryContentProps = {
  /** Bütün kilo kayıtları (eskiden yeniye); henüz okunmadıysa null. */
  logs: WeightLog[] | null;
  loading: boolean;
  error: string;
  onRetry: () => void;
  goal: string | null;
  todayKey: TaskDateKey;
  /** Bir günün kilosunu düzeltir (aynı gün yeniden yazılır). */
  onSave: (day: TaskDateKey, kg: number) => Promise<MutationResult<void>>;
  /** Bir günün kilo kaydını siler (geri alma toast'ı çağıranın işidir). */
  onDelete: (log: WeightLog) => Promise<MutationResult<void>>;
  /** Hiç kayıt yokken "Kilo ekle". */
  onAdd: () => void;
};

// ---------- Grafik ---------------------------------------------------------------------------------------

type ChartProps = {
  history: WeightHistory;
  chart: WeightChart;
  selectedIndex: number;
  /** Seçili kaydın ekran okuyucu metni (kaydırıcının değeri). */
  valueText: string;
  todayKey: TaskDateKey;
  onSelect: (index: number) => void;
};

/** Eksen etiketinin kenarda taşmaması: soldaki sola, sağdaki sağa yaslanır, diğerleri noktanın altında ortalanır. */
function edgeAlign(x: number) {
  if (x < 12) return { left: 0 };
  if (x > 88) return { right: 0 };
  return { left: `${x}%`, transform: "translateX(-50%)" };
}

// Kilo geçmişinin grafiği, hafta görünümündeki kilo teknesinin büyüğü: geniş cam kapta sıvının yüzeyi kiloyu izler.
// x gerçek tarihtir (kayıtsız günler sıkışmaz), y kilo; sıvı ilk ve son kayıt arasındadır. Dokununca, parmakla yatay
// sürükleyince ya da farenin altında en yakın kayıt seçilir (dikey sürükleme paneli kaydırır: touch-action pan-y); seçili
// kayıt beyaz inci ve dikey kılavuz çizgiyle işaretlenir, değeri ve tarihi grafiğin üstünde okunur. Klavyede kaydırıcıdır
// (ok tuşları, Home/End); ekran okuyucu seçili kaydın tarihini ve kilosunu duyar. Kayıtların metin karşılığı listededir.
function WeightHistoryChart({ history, chart, selectedIndex, valueText, todayKey, onSelect }: ChartProps) {
  const gradientId = useId().replace(/:/g, "");
  const ready = useAfterFirstFrame();
  const plotRef = useRef<HTMLDivElement>(null);
  // Dokunuş: kayıt parmak kalkınca ya da yatay sürükleme başlayınca seçilir; dikey kaydırmaya başlayan dokunuş
  // (tarayıcı pointercancel gönderir) seçimi değiştirmez.
  const gesture = useRef<{ pointerId: number; startX: number; scrubbing: boolean } | null>(null);
  const { points, segments, yTicks, xTicks, showDots } = chart;
  const selected = points[selectedIndex] ?? null;

  const selectAt = (clientX: number) => {
    const rect = plotRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const index = nearestWeightPoint(points, ((clientX - rect.left) / rect.width) * 100);
    if (index >= 0 && index !== selectedIndex) onSelect(index);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const scrubbing = event.pointerType === "mouse";
    gesture.current = { pointerId: event.pointerId, startX: event.clientX, scrubbing };
    if (scrubbing) selectAt(event.clientX);
  };
  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    // Farede üstünde gezinmek de okur (masaüstü).
    if (!current && event.pointerType === "mouse") {
      selectAt(event.clientX);
      return;
    }
    if (!current || current.pointerId !== event.pointerId) return;
    if (!current.scrubbing && Math.abs(event.clientX - current.startX) > 6) current.scrubbing = true;
    if (current.scrubbing) selectAt(event.clientX);
  };
  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    gesture.current = null;
    selectAt(event.clientX);
  };
  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (gesture.current?.pointerId === event.pointerId) gesture.current = null;
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = points.length - 1;
    const next =
      event.key === "ArrowLeft" || event.key === "ArrowDown"
        ? selectedIndex - 1
        : event.key === "ArrowRight" || event.key === "ArrowUp"
          ? selectedIndex + 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    onSelect(Math.min(last, Math.max(0, next)));
  };

  const surface = points.map((point) => `${point.x},${point.y}`);
  const first = points[0];
  const lastPoint = points[points.length - 1];

  return (
    <div className="mt-4">
      <div className="flex gap-[8px]">
        <div
          ref={plotRef}
          role="slider"
          tabIndex={0}
          aria-label="Kilo grafiği"
          aria-orientation="horizontal"
          aria-valuemin={1}
          aria-valuemax={Math.max(1, points.length)}
          aria-valuenow={selectedIndex + 1}
          aria-valuetext={valueText}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onKeyDown={handleKeyDown}
          className={cn("lm-vessel", styles.whPlot, ready && styles.whReady)}
        >
          {yTicks.map((tick) => (
            <span key={tick.kg} aria-hidden="true" className={styles.whGrid} style={{ top: `${tick.y}%` }} />
          ))}
          <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className={styles.whLiquid}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#d3caff" />
                <stop offset="1" stopColor="#a898ff" />
              </linearGradient>
            </defs>
            {points.length > 1 ? (
              <polygon points={[`${first.x},100`, ...surface, `${lastPoint.x},100`].join(" ")} fill={`url(#${gradientId})`} />
            ) : null}
            {segments.map((segment) => (
              <line
                key={segment.to.day}
                x1={segment.from.x}
                y1={segment.from.y}
                x2={segment.to.x}
                y2={segment.to.y}
                stroke="var(--pri)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={segment.gap ? "3 5" : undefined}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {selected ? (
            <span aria-hidden="true" className={styles.whGuide} style={{ left: `${selected.x}%` }} />
          ) : null}
          <span aria-hidden="true" className={styles.whDots}>
            {points.map((point, index) =>
              index === selectedIndex || showDots ? (
                <span
                  key={point.day}
                  className={cn(styles.wtDot, index === selectedIndex && styles.wtDotSelected)}
                  style={{ left: `${point.x}%`, top: `${point.y}%` }}
                />
              ) : null,
            )}
          </span>
          <span aria-hidden="true" className={styles.wtShine} />
        </div>
        <div aria-hidden="true" className={styles.whYAxis}>
          {yTicks.map((tick) => (
            <span key={tick.kg} className="lm-mut text-lm-caption font-medium" style={{ top: `${tick.y}%` }}>
              {tick.label}
            </span>
          ))}
        </div>
      </div>
      <div aria-hidden="true" className={styles.whXAxis}>
        {xTicks.map((tick) => (
          <span key={tick.day} className="lm-mut whitespace-nowrap text-lm-caption font-medium" style={edgeAlign(tick.x)}>
            {tick.label}
          </span>
        ))}
      </div>
      {/* Aralığın tamamı ekran okuyucuya özet olarak: kayıtlar tek tek aşağıdaki listededir. */}
      <p className="sr-only">
        {history.first && history.last
          ? `${weightLogDayLabel(history.first.day, todayKey).full} ile ${weightLogDayLabel(history.last.day, todayKey).full} arasında ${history.logs.length} kayıt.`
          : ""}
      </p>
    </div>
  );
}

// ---------- Liste ----------------------------------------------------------------------------------------

type EditState = { day: TaskDateKey; tenths: number };

type LogListProps = {
  groups: ReturnType<typeof weightMonthGroups>;
  selectedDay: TaskDateKey | null;
  /** Satıra dokununca kayıt grafikte de seçilir. */
  onPick: (day: TaskDateKey) => void;
  onSave: WeightHistoryContentProps["onSave"];
  onDelete: WeightHistoryContentProps["onDelete"];
};

// Kayıtlar: ay ay (birden çok ay varsa başlıklı) ince çizgili satırlar; tarih, önceki kayda göre fark ve kilo. Satıra
// dokununca kayıt grafikte seçilir ve altında düzenleyici açılır (öğün detayındaki kalem düzenlemesi gibi): 0,1 kg adımlı
// ± (basılı tutunca hızlanır), "Sil", "Vazgeç", "Kaydet". Silme hemen yazılır; "Geri al" toast'ı çağıranındır.
function WeightLogList({ groups, selectedDay, onPick, onSave, onDelete }: LogListProps) {
  const canWrite = useCanWriteOnline();
  const [editing, setEditing] = useState<EditState | null>(null);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState("");

  const start = (entry: WeightListEntry) => {
    setError("");
    onPick(entry.day);
    setEditing(editing?.day === entry.day ? null : { day: entry.day, tenths: Math.round(entry.kg * 10) });
  };

  const step = (delta: number) =>
    setEditing((current) => (current ? { ...current, tenths: Math.min(MAX_TENTHS, Math.max(MIN_TENTHS, current.tenths + delta)) } : current));

  const run = async (kind: "save" | "delete", action: () => Promise<MutationResult<void>>) => {
    if (busy) return;
    setBusy(kind);
    setError("");
    const result = await action();
    setBusy(null);
    if (result.ok) setEditing(null);
    else setError(result.error);
  };

  return (
    <section aria-labelledby="weight-history-list-title" className="mt-6">
      {/* Uzun liste ay ay başlıklıdır: görünür başlıklar ayların adı olur, "Kayıtlar" yalnız ekran okuyucuya kalır. */}
      <h3 id="weight-history-list-title" className={groups.length > 1 ? "sr-only" : "lm-cap mx-1 mb-2"}>
        Kayıtlar
      </h3>
      {groups.map((group) => (
        <div key={group.key} className="mt-3 first-of-type:mt-0">
          {group.label ? <p className="lm-cap mx-1 mb-2">{group.label}</p> : null}
          <ul aria-label={group.label ?? "Kilo kayıtları"} className={cn("glass-tint", styles.whRows)}>
            {group.entries.map((entry) => {
              const isEditing = editing?.day === entry.day;
              const editorId = `weight-log-editor-${entry.day}`;
              const kg = isEditing && editing ? editing.tenths / 10 : entry.kg;
              return (
                <li key={entry.day} className={styles.whRow}>
                  <button
                    type="button"
                    aria-expanded={isEditing}
                    aria-controls={isEditing ? editorId : undefined}
                    onClick={() => start(entry)}
                    disabled={busy !== null}
                    className={cn(styles.whRowButton, entry.day === selectedDay && styles.whRowSelected)}
                  >
                    <span className="min-w-0 flex-1 truncate text-lm-body font-medium">{entry.label}</span>
                    {entry.diffKg !== null ? (
                      <span className="lm-mut flex-none text-lm-footnote font-medium">
                        <span className="sr-only">, önceki kayda göre </span>
                        {formatSignedKg(entry.diffKg)}
                      </span>
                    ) : null}
                    <span className="lm-num w-[74px] flex-none text-right text-lm-body">
                      {formatKg(entry.kg)} <span className="lm-mut text-lm-footnote font-medium">kg</span>
                    </span>
                    <span className="sr-only">{isEditing ? ", düzenlemeyi kapat" : ", düzenle"}</span>
                  </button>
                  {isEditing && editing ? (
                    <div id={editorId} className={styles.whEditor}>
                      <div className="flex items-center justify-between gap-2">
                        <HoldStepButton
                          variant="plain"
                          label="0,1 kg azalt"
                          onStep={() => step(-1)}
                          disabled={editing.tenths <= MIN_TENTHS || busy !== null}
                        >
                          <SolarIcon name="minus" size={20} />
                        </HoldStepButton>
                        <output aria-live="polite" className="lm-num text-lm-title2">
                          {formatKg(kg)}
                          <span className="lm-mut text-lm-footnote font-medium"> kg</span>
                        </output>
                        <HoldStepButton
                          variant="plain"
                          label="0,1 kg artır"
                          onStep={() => step(1)}
                          disabled={editing.tenths >= MAX_TENTHS || busy !== null}
                        >
                          <SolarIcon name="add" size={20} />
                        </HoldStepButton>
                      </div>
                      {error ? (
                        <p className="lm-err" role="alert">
                          {error}
                        </p>
                      ) : null}
                      {!canWrite ? <OnlineRequiredNote className="mt-2" text="Değiştirmek için internet gerekli" /> : null}
                      <div className="mt-2 flex items-center gap-2">
                        <Button
                          variant="ghost"
                          className="-ml-1 mr-auto gap-[6px] px-1 text-lm-rose-text"
                          onClick={() => void run("delete", () => onDelete(entry))}
                          loading={busy === "delete"}
                          disabled={!canWrite || busy === "save"}
                        >
                          <SolarIcon name="trash-bin-minimalistic" size={17} />
                          Sil
                        </Button>
                        <Button variant="tint" onClick={() => setEditing(null)} disabled={busy !== null}>
                          Vazgeç
                        </Button>
                        <Button
                          size="md"
                          onClick={() => void run("save", () => onSave(entry.day, editing.tenths / 10))}
                          loading={busy === "save"}
                          disabled={!canWrite || busy === "delete" || editing.tenths === Math.round(entry.kg * 10)}
                        >
                          Kaydet
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

// ---------- İçerik ---------------------------------------------------------------------------------------

function HistorySkeleton() {
  return (
    <div role="status" aria-label="Kilo kayıtları yükleniyor" className="animate-pulse">
      <span className="block h-[38px] w-[120px] rounded-[10px] bg-lm-track" />
      <span className="mt-2 block h-[13px] w-[160px] rounded-full bg-lm-track" />
      <span className={cn("mt-4 block rounded-[20px] bg-lm-track", styles.whPlotSkeleton)} />
      <span className="mt-6 block h-[150px] rounded-[18px] bg-lm-track" />
    </div>
  );
}

/**
 * Kilo geçmişinin içeriği (panelden bağımsız): aralık seçimi (yalnız geçmiş 1 aydan uzunsa), seçili kaydın kilosu ve
 * tarihi, aralıktaki değişim, grafik ve kayıt listesi.
 */
export function WeightHistoryContent({
  logs,
  loading,
  error,
  onRetry,
  goal,
  todayKey,
  onSave,
  onDelete,
  onAdd,
}: WeightHistoryContentProps) {
  const [range, setRange] = useState<WeightRange>("all");
  const [selectedDay, setSelectedDay] = useState<TaskDateKey | null>(null);

  const history = useMemo(() => (logs ? buildWeightHistory(logs, { range, todayKey, goal }) : null), [logs, range, todayKey, goal]);
  const chart = useMemo(() => (history ? weightHistoryChart(history, todayKey) : null), [history, todayKey]);
  const groups = useMemo(() => (logs && history ? weightMonthGroups(logs, history, todayKey) : []), [logs, history, todayKey]);

  if (!logs || !history || !chart) {
    if (loading || !error) return <HistorySkeleton />;
    return <ErrorNotice compact title="Kilo kayıtları alınamadı." onRetry={onRetry} retrying={loading} />;
  }

  if (history.logs.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4 pb-1 pt-1">
        <p className="lm-mut text-lm-body">Henüz kilo kaydı yok.</p>
        <Button variant="tint" onClick={onAdd} className="gap-[6px] pl-[12px] pr-[16px] text-lm-pri-text">
          <SolarIcon name="add" size={16} />
          Kilo ekle
        </Button>
      </div>
    );
  }

  // Seçim günle tutulur (veri yenilenince kaymaz); aralıkta yoksa son kayıt seçilidir.
  const foundIndex = selectedDay ? history.logs.findIndex((log) => log.day === selectedDay) : -1;
  const selectedIndex = foundIndex >= 0 ? foundIndex : history.logs.length - 1;
  const selected = history.logs[selectedIndex];
  // Başlık seçili kayda göredir: fark da seçili kayıt ile aralığın ilk kaydı arasındadır.
  const readout = weightReadout(history, selectedIndex, { todayKey, goal });
  const rangeOptions = WEIGHT_RANGES.filter((option) => history.available.includes(option.value));
  // Kaydırıcının değeri: "7 Eylül Pazartesi: 66,6 kilogram, −1,2 kg, 4 Ağustos'a göre".
  const valueText = [`${readout?.dayLabel ?? ""}: ${formatKg(selected.kg)} kilogram`, readout?.changeText, readout?.caption]
    .filter(Boolean)
    .join(", ");

  return (
    <div>
      {error ? <ErrorNotice compact title={error} onRetry={onRetry} retrying={loading} className="mb-3" /> : null}
      {rangeOptions.length > 1 ? (
        <SegmentedControl
          label="Aralık"
          options={rangeOptions}
          value={history.range}
          onChange={(next) => {
            setRange(next);
            setSelectedDay(null);
          }}
          className="mb-4"
        />
      ) : null}
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="lm-num text-lm-title1">
            {formatKg(selected.kg)} <span className="lm-mut text-lm-footnote font-medium">kg</span>
          </p>
          <p className="lm-mut text-lm-footnote font-medium">{readout?.dayLabel}</p>
        </div>
        {readout ? (
          <div className="flex-none text-right">
            {readout.changeText ? (
              <p className={cn("text-lm-headline font-semibold", WEIGHT_TONE_CLASS[readout.tone])}>{readout.changeText}</p>
            ) : null}
            <p className="lm-mut text-lm-footnote font-medium">{readout.caption}</p>
          </div>
        ) : null}
      </div>
      <WeightHistoryChart
        key={history.range}
        history={history}
        chart={chart}
        selectedIndex={selectedIndex}
        valueText={valueText}
        todayKey={todayKey}
        onSelect={(index) => setSelectedDay(history.logs[index]?.day ?? null)}
      />
      <WeightLogList groups={groups} selectedDay={selected.day} onPick={setSelectedDay} onSave={onSave} onDelete={onDelete} />
    </div>
  );
}

type WeightHistorySheetProps = WeightHistoryContentProps & { open: boolean; onClose: () => void };

// Kilo geçmişi paneli: Beslenme'deki kilo kartına (gün ve hafta görünümü) dokununca açılır.
export function WeightHistorySheet({ open, onClose, ...content }: WeightHistorySheetProps) {
  return (
    <Sheet open={open} onClose={onClose} title="Kilo geçmişi" size="lg">
      <WeightHistoryContent {...content} />
    </Sheet>
  );
}
